import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const scopeProposalInput = z.object({
  scopeText: z.string().trim().min(40).max(12000),
  scopeReference: z.string().trim().min(3).max(500),
});
const acceptanceProposalInput = z.object({
  acceptanceCriteria: z.string().trim().min(20).max(8000),
});
const agreementAcceptanceInput = z.object({
  accepted: z.literal(true),
  signerName: z.string().trim().min(2).max(160),
});
const hashAgreement = (type: string, version: number, reference: string, content: string) =>
  createHash('sha256').update([type, version, reference, content].join('\n')).digest('hex');

const brandingInput = z.object({
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  legalText: z.string().max(12000).optional(),
}).refine(value => Object.keys(value).length > 0, 'At least one branding field is required.');

export function createBuyerDealRoomsRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);


  const storageConfig = () => {
    const base = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!base || !key) throw new Error('Private logo storage is not configured on this API deployment.');
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) throw new Error('Supabase storage URL is invalid.');
    return { base: parsed.origin, key };
  };
  const storageHeaders = (key: string) => ({ apikey: key, Authorization: `Bearer ${key}` });
  const allowedLogoTypes: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  async function signLogoRead(objectKey: string) {
    const { base, key } = storageConfig();
    const response = await fetch(`${base}/storage/v1/object/sign/vendor-logos/${objectKey.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST', headers: { ...storageHeaders(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 300 }),
    });
    if (!response.ok) throw new Error('Unable to create a private logo viewing link.');
    const data = await response.json() as { signedURL?: string; signedUrl?: string };
    const signed = data.signedURL ?? data.signedUrl;
    if (!signed) throw new Error('Storage did not return a signed logo URL.');
    const resolved = /^https:\/\//i.test(signed) ? new URL(signed) : new URL(signed.startsWith('/storage/v1/') ? signed : `/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`, base);
    if (resolved.protocol !== 'https:' || resolved.origin !== base) throw new Error('Storage returned an unexpected signed URL origin.');
    return resolved.toString();
  }

  // Only the buyer and vendor recorded on the order may see the room.
  router.get('/:roomId', async (req, res, next) => {
    if (req.params.roomId === 'vendor') return next();
    const user = (req as AuthReq).user!;
    try {
      const room = await prisma.buyerDealRoom.findFirst({
        where: user.role === 'admin' ? { id: req.params.roomId } : { id: req.params.roomId, OR: [{ buyerId: user.id }, { vendorId: user.id }] },
        include: {
          dataset: { select: { id: true, title: true, category: true, description: true, status: true, sellerId: true } },
          order: { select: { id: true, buyerId: true, totalCents: true, currency: true, status: true, createdAt: true } },
          auditEvents: { orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, actorType: true, eventType: true, outcome: true, metadata: true, createdAt: true } },
          agreements: { orderBy: { acceptedAt: 'desc' }, take: 50, select: { id: true, documentType: true, partyRole: true, signerName: true, documentVersion: true, documentHash: true, legalTextVersion: true, legalTextHash: true, acceptedAt: true } },
        },
      });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      if (room.dataset.sellerId !== room.vendorId || room.order.buyerId !== room.buyerId) {
        return res.status(409).json({ error: 'Deal room ownership does not match its order and dataset. Access is blocked pending administrator review.' });
      }
      const branding = await prisma.organizationBranding.findUnique({ where: { vendorId: room.vendorId } });
      let logoUrl: string | null = null;
      if (branding?.logoObjectKey && branding.logoObjectKey.startsWith(`${room.vendorId}/`)) {
        try { logoUrl = await signLogoRead(branding.logoObjectKey); } catch (error) { console.error('Buyer room vendor logo signing failed', error); }
      }
      await prisma.buyerDealRoomAuditEvent.create({
        data: { dealRoomId: room.id, actorType: user.role.toUpperCase(), actorId: user.id, eventType: 'ROOM_VIEWED', outcome: 'SUCCESS' },
      });
      const checks = [
        { key: 'identified_payer', label: 'Identified Payer', passed: room.payerStatus === 'VERIFIED', status: room.payerStatus },
        { key: 'signed_scope', label: 'Signed Scope', passed: room.scopeStatus === 'SIGNED' && Boolean(room.signedScopeReference) && Boolean(room.signedScopeSignedAt), status: room.scopeStatus },
        { key: 'agreed_fee', label: 'Agreed Fee', passed: Number.isInteger(room.agreedFeeCents) && (room.agreedFeeCents ?? 0) > 0 && /^[A-Z]{3}$/.test(room.currency), status: room.agreedFeeCents ? 'RECORDED' : 'MISSING' },
        { key: 'acceptance_criteria', label: 'Acceptance Criteria', passed: room.acceptanceStatus === 'APPROVED' && Boolean(room.acceptanceCriteria?.trim()), status: room.acceptanceStatus },
        { key: 'payment_status', label: 'Payment Status', passed: room.paymentStatus === 'PAID' || room.paymentStatus === 'OVERRIDDEN', status: room.paymentStatus },
      ];
      return res.json({
        ok: true,
        room: {
          id: room.id, status: room.status, buyerId: room.buyerId, vendorId: room.vendorId,
          viewer: { id: user.id, isBuyer: user.id === room.buyerId, isVendor: user.id === room.vendorId, isAdmin: user.role === 'admin' },
          dataset: room.dataset, order: room.order,
          branding: { brandColor: branding?.brandColor ?? '#1F2937', legalText: branding?.legalText ?? '', legalTextVersion: branding?.legalTextVersion ?? 1, logoConfigured: Boolean(branding?.logoObjectKey), logoUrl },
          payer: { status: room.payerStatus, name: room.payerName, company: room.payerCompany, email: room.payerEmail },
          scope: { status: room.scopeStatus, reference: room.signedScopeReference ?? room.scopeReference, version: room.signedScopeVersion ?? room.scopeVersion, text: room.scopeText, hash: room.scopeHash, signerName: room.signedScopeSignerName, signedAt: room.signedScopeSignedAt },
          fee: { cents: room.agreedFeeCents, currency: room.currency },
          acceptance: { status: room.acceptanceStatus, criteria: room.acceptanceCriteria, version: room.acceptanceVersion, hash: room.acceptanceHash },
          payment: { status: room.paymentStatus, verifiedAt: room.paymentVerifiedAt, method: room.paymentVerificationMethod },
          checks,
          releaseEligible: checks.every(check => check.passed),
          preview: room.previewStatus === 'APPROVED' && room.previewSchema && room.previewRows
            ? { available: true, schema: room.previewSchema, rows: room.previewRows, version: room.previewVersion, approvedAt: room.previewApprovedAt }
            : {
                available: false, status: room.previewStatus,
                reason: 'No preview is available until a seller submits sanitized sample data and an administrator approves its source-rights and privacy review.',
                ...(user.role === 'admin' && room.previewStatus === 'PENDING_REVIEW' ? {
                  review: { schema: room.previewSchema, rows: room.previewRows, sourceEvidence: room.previewSourceEvidence, piiReview: room.previewPiiReview, version: room.previewVersion },
                } : {}),
              },
          auditEvents: room.auditEvents, agreements: room.agreements,
          createdAt: room.createdAt, updatedAt: room.updatedAt,
        },
      });
    } catch (error) {
      console.error('Buyer Deal Room read failed', error);
      return res.status(500).json({ error: 'Unable to load deal room.' });
    }
  });


  // Vendors propose versioned scope text. A changed proposal invalidates prior signatures.
  router.put('/:roomId/scope', async (req, res) => {
    const user = (req as AuthReq).user!;
    const parsed = scopeProposalInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid scope proposal.', details: parsed.error.flatten() });
    try {
      const room = await prisma.buyerDealRoom.findUnique({ where: { id: req.params.roomId } });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      if (room.vendorId !== user.id && user.role !== 'admin') return res.status(403).json({ error: 'Only the deal vendor may propose scope.' });
      const nextVersion = Math.max(room.scopeVersion ?? 0, room.signedScopeVersion ?? 0) + 1;
      const branding = await prisma.organizationBranding.findUnique({ where: { vendorId: room.vendorId } });
      const hash = hashAgreement('SCOPE', nextVersion, parsed.data.scopeReference, parsed.data.scopeText);
      await prisma.$transaction([
        prisma.buyerDealRoom.update({ where: { id: room.id }, data: {
          scopeText: parsed.data.scopeText, scopeReference: parsed.data.scopeReference,
          scopeVersion: nextVersion, scopeHash: hash,
          scopeLegalTextVersion: branding?.legalTextVersion ?? 1,
          scopeLegalTextHash: createHash('sha256').update(branding?.legalText ?? '').digest('hex'),
          scopeStatus: 'PENDING_SIGNATURE',
          signedScopeReference: null, signedScopeVersion: null,
          signedScopeSignerName: null, signedScopeSignedAt: null,
        } }),
        prisma.buyerDealRoomAuditEvent.create({ data: {
          dealRoomId: room.id, actorType: user.role.toUpperCase(), actorId: user.id,
          eventType: 'SCOPE_PROPOSED', outcome: 'SUCCESS',
          metadata: { version: nextVersion, hash, scopeReference: parsed.data.scopeReference },
        } }),
      ]);
      return res.json({ ok: true, documentType: 'SCOPE', version: nextVersion, hash, status: 'PENDING_SIGNATURE' });
    } catch (error) {
      console.error('Scope proposal failed', error);
      return res.status(500).json({ error: 'Unable to save scope proposal.' });
    }
  });

  // Vendor proposes acceptance criteria; both parties must affirm the same version.
  router.put('/:roomId/acceptance-criteria', async (req, res) => {
    const user = (req as AuthReq).user!;
    const parsed = acceptanceProposalInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid acceptance criteria.', details: parsed.error.flatten() });
    try {
      const room = await prisma.buyerDealRoom.findUnique({ where: { id: req.params.roomId } });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      if (room.vendorId !== user.id && user.role !== 'admin') return res.status(403).json({ error: 'Only the deal vendor may propose acceptance criteria.' });
      const nextVersion = (room.acceptanceVersion ?? 0) + 1;
      const branding = await prisma.organizationBranding.findUnique({ where: { vendorId: room.vendorId } });
      const hash = hashAgreement('ACCEPTANCE_CRITERIA', nextVersion, '', parsed.data.acceptanceCriteria);
      await prisma.$transaction([
        prisma.buyerDealRoom.update({ where: { id: room.id }, data: {
          acceptanceCriteria: parsed.data.acceptanceCriteria,
          acceptanceVersion: nextVersion, acceptanceHash: hash,
          acceptanceLegalTextVersion: branding?.legalTextVersion ?? 1,
          acceptanceLegalTextHash: createHash('sha256').update(branding?.legalText ?? '').digest('hex'),
          acceptanceStatus: 'PENDING_SIGNATURE',
        } }),
        prisma.buyerDealRoomAuditEvent.create({ data: {
          dealRoomId: room.id, actorType: user.role.toUpperCase(), actorId: user.id,
          eventType: 'ACCEPTANCE_CRITERIA_PROPOSED', outcome: 'SUCCESS',
          metadata: { version: nextVersion, hash },
        } }),
      ]);
      return res.json({ ok: true, documentType: 'ACCEPTANCE_CRITERIA', version: nextVersion, hash, status: 'PENDING_SIGNATURE' });
    } catch (error) {
      console.error('Acceptance criteria proposal failed', error);
      return res.status(500).json({ error: 'Unable to save acceptance criteria.' });
    }
  });

  // Explicit, authenticated assent is recorded as immutable evidence for the exact version/hash.
  router.post('/:roomId/agreements/:documentType/accept', async (req, res) => {
    const user = (req as AuthReq).user!;
    const documentType = String(req.params.documentType).toUpperCase();
    if (documentType !== 'SCOPE' && documentType !== 'ACCEPTANCE_CRITERIA') {
      return res.status(400).json({ error: 'Unsupported agreement type.' });
    }
    const parsed = agreementAcceptanceInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Explicit acceptance and signer name are required.', details: parsed.error.flatten() });
    if (parsed.data.signerName.toLocaleLowerCase() !== user.name.trim().toLocaleLowerCase()) {
      return res.status(400).json({ error: 'Signer name must match the authenticated account name.' });
    }
    try {
      const room = await prisma.buyerDealRoom.findUnique({ where: { id: req.params.roomId } });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      const partyRole = room.buyerId === user.id ? 'BUYER' : room.vendorId === user.id ? 'VENDOR' : null;
      if (!partyRole) return res.status(403).json({ error: 'Only the recorded buyer or vendor may accept. Administrator review is not a party signature.' });
      const version = documentType === 'SCOPE' ? room.scopeVersion : room.acceptanceVersion;
      const hash = documentType === 'SCOPE' ? room.scopeHash : room.acceptanceHash;
      const legalTextVersion = documentType === 'SCOPE' ? room.scopeLegalTextVersion : room.acceptanceLegalTextVersion;
      const legalTextHash = documentType === 'SCOPE' ? room.scopeLegalTextHash : room.acceptanceLegalTextHash;
      const content = documentType === 'SCOPE' ? room.scopeText : room.acceptanceCriteria;
      const reference = documentType === 'SCOPE' ? (room.scopeReference ?? '') : '';
      if (!version || !hash || !content || !legalTextVersion || !legalTextHash ||
          hashAgreement(documentType, version, reference, content) !== hash) {
        return res.status(409).json({ error: 'There is no valid current proposal to accept.' });
      }
      const acceptedAt = new Date();
      await prisma.$transaction([
        prisma.buyerDealRoomAgreement.create({ data: {
          dealRoomId: room.id, documentType, partyRole, actorUserId: user.id,
          signerName: parsed.data.signerName, documentVersion: version,
          documentHash: hash, legalTextVersion, legalTextHash, acceptedAt,
        } }),
        prisma.buyerDealRoomAuditEvent.create({ data: {
          dealRoomId: room.id, actorType: user.role.toUpperCase(), actorId: user.id,
          eventType: documentType === 'SCOPE' ? 'SCOPE_ACCEPTED' : 'ACCEPTANCE_CRITERIA_ACCEPTED',
          outcome: 'SUCCESS', metadata: { documentType, partyRole, version, hash, legalTextVersion },
        } }),
      ]);
      // Read after commit so simultaneous buyer/vendor acceptances cannot miss one another.
      const agreements = await prisma.buyerDealRoomAgreement.findMany({
        where: { dealRoomId: room.id, documentType, documentVersion: version, documentHash: hash },
        select: { partyRole: true, signerName: true },
      });
      const bothPartiesAccepted = agreements.some(a => a.partyRole === 'BUYER') &&
        agreements.some(a => a.partyRole === 'VENDOR');
      if (bothPartiesAccepted && documentType === 'SCOPE') {
        await prisma.buyerDealRoom.update({ where: { id: room.id }, data: {
          scopeStatus: 'SIGNED', signedScopeReference: room.scopeReference,
          signedScopeVersion: version,
          signedScopeSignerName: agreements.map(a => a.partyRole + ': ' + a.signerName).join('; '),
          signedScopeSignedAt: acceptedAt,
        } });
      }
      if (bothPartiesAccepted && documentType === 'ACCEPTANCE_CRITERIA') {
        await prisma.buyerDealRoom.update({ where: { id: room.id }, data: { acceptanceStatus: 'APPROVED' } });
      }
      const result = { bothPartiesAccepted, agreementCount: agreements.length };
      return res.status(201).json({
        ok: true, documentType, version, hash, acceptedAt,
        status: result.bothPartiesAccepted ? (documentType === 'SCOPE' ? 'SIGNED' : 'APPROVED') : 'AWAITING_OTHER_PARTY',
        ...result,
      });
    } catch (error: any) {
      if (error?.code === 'P2002') return res.status(409).json({ error: 'This party has already accepted this version.' });
      console.error('Agreement acceptance failed', error);
      return res.status(500).json({ error: 'Unable to record agreement acceptance.' });
    }
  });

  router.get('/vendor/branding', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (user.role !== 'seller' && user.role !== 'admin') return res.status(403).json({ error: 'Vendor access required.' });
    try {
      const branding = await prisma.organizationBranding.findUnique({ where: { vendorId: user.id } });
      let logoUrl: string | null = null;
      if (branding?.logoObjectKey && branding.logoObjectKey.startsWith(`${user.id}/`)) {
        try { logoUrl = await signLogoRead(branding.logoObjectKey); } catch (error) { console.error('Private vendor logo signing failed', error); }
      }
      return res.json({ ok: true, branding: { ...(branding ?? { brandColor: '#1F2937', legalText: '', legalTextVersion: 1, logoObjectKey: null }), logoUrl } });
    } catch (error) {
      console.error('Vendor branding read failed', error);
      return res.status(500).json({ error: 'Unable to load vendor branding.' });
    }
  });


  // Issue a one-use, vendor-scoped signed upload URL. The service credential never leaves this API.
  router.post('/vendor/branding/logo/upload-url', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (user.role !== 'seller' && user.role !== 'admin') return res.status(403).json({ error: 'Vendor access required.' });
    const parsed = z.object({ contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Only PNG, JPEG, or WebP logos are allowed.' });
    try {
      const { base, key } = storageConfig();
      const objectKey = `${user.id}/${randomUUID()}.${allowedLogoTypes[parsed.data.contentType]}`;
      const path = objectKey.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(`${base}/storage/v1/object/upload/sign/vendor-logos/${path}`, {
        method: 'POST', headers: { ...storageHeaders(key), 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        console.error('Supabase signed upload URL failed', response.status, detail.slice(0, 300));
        return res.status(502).json({ error: 'Unable to prepare a secure logo upload.' });
      }
      const data = await response.json() as { url?: string; token?: string };
      if (!data.url) return res.status(502).json({ error: 'Storage did not return a signed upload URL.' });
      const signedUrl = /^https:\/\//i.test(data.url) ? new URL(data.url) : new URL(data.url.startsWith('/storage/v1/') ? data.url : `/storage/v1${data.url.startsWith('/') ? data.url : `/${data.url}`}`, base);
      if (signedUrl.protocol !== 'https:' || signedUrl.origin !== base) return res.status(502).json({ error: 'Storage returned an unexpected signed upload URL origin.' });
      const uploadToken = data.token ?? signedUrl.searchParams.get('token');
      if (!uploadToken) return res.status(502).json({ error: 'Storage did not return a signed upload token.' });
      signedUrl.searchParams.set('token', uploadToken);
      return res.json({ ok: true, objectKey, signedUrl: signedUrl.toString(), contentType: parsed.data.contentType, maxBytes: 1048576 });
    } catch (error) {
      console.error('Vendor logo upload URL failed', error);
      return res.status(503).json({ error: 'Private logo storage is not configured or unavailable.' });
    }
  });

  // Finalize only after checking the uploaded object in private storage and its vendor-owned path.
  router.post('/vendor/branding/logo/complete', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (user.role !== 'seller' && user.role !== 'admin') return res.status(403).json({ error: 'Vendor access required.' });
    const parsed = z.object({ objectKey: z.string().min(8).max(300) }).safeParse(req.body);
    if (!parsed.success || !parsed.data.objectKey.startsWith(`${user.id}/`) || parsed.data.objectKey.includes('..')) {
      return res.status(400).json({ error: 'Invalid vendor logo object path.' });
    }
    const extension = parsed.data.objectKey.split('.').pop()?.toLowerCase();
    const expectedType = extension === 'png' ? 'image/png' : extension === 'jpg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : null;
    if (!expectedType) return res.status(400).json({ error: 'Unsupported logo file type.' });
    try {
      const { base, key } = storageConfig();
      const path = parsed.data.objectKey.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(`${base}/storage/v1/object/vendor-logos/${path}`, { method: 'GET', headers: storageHeaders(key) });
      if (!response.ok) return res.status(409).json({ error: 'Uploaded logo was not found in private storage.' });
      const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      const bytes = Buffer.from(await response.arrayBuffer());
      const validMagic = expectedType === 'image/png'
        ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        : expectedType === 'image/jpeg'
          ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
          : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
      if (contentType !== expectedType || !validMagic || bytes.length === 0 || bytes.length > 1048576) {
        return res.status(400).json({ error: 'Stored logo content, type, or size does not meet the 1 MB image policy.' });
      }
      const branding = await prisma.organizationBranding.upsert({
        where: { vendorId: user.id },
        create: { vendorId: user.id, logoObjectKey: parsed.data.objectKey, updatedByUserId: user.id },
        update: { logoObjectKey: parsed.data.objectKey, updatedByUserId: user.id },
      });
      return res.json({ ok: true, logoConfigured: true, branding: { brandColor: branding.brandColor, legalTextVersion: branding.legalTextVersion } });
    } catch (error) {
      console.error('Vendor logo completion failed', error);
      return res.status(503).json({ error: 'Unable to verify and save the uploaded logo.' });
    }
  });

  router.put('/vendor/branding', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (user.role !== 'seller' && user.role !== 'admin') return res.status(403).json({ error: 'Vendor access required.' });
    const parsed = brandingInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid branding settings.', details: parsed.error.flatten() });
    try {
      const current = await prisma.organizationBranding.findUnique({ where: { vendorId: user.id } });
      const legalTextChanged = parsed.data.legalText !== undefined && parsed.data.legalText !== (current?.legalText ?? '');
      const branding = await prisma.organizationBranding.upsert({
        where: { vendorId: user.id },
        create: { vendorId: user.id, ...parsed.data, updatedByUserId: user.id },
        update: { ...parsed.data, ...(legalTextChanged ? { legalTextVersion: { increment: 1 } } : {}), updatedByUserId: user.id },
      });
      return res.json({ ok: true, branding, note: 'Branding settings saved. Logo object keys must refer to vendor-owned storage; this endpoint does not upload files.' });
    } catch (error) {
      console.error('Vendor branding update failed', error);
      return res.status(500).json({ error: 'Unable to save vendor branding.' });
    }
  });


  // Sellers submit a sanitized, maximum-five-row preview for independent administrator review.
  const previewInput = z.object({
    schema: z.array(z.object({
      name: z.string().trim().min(1).max(120),
      type: z.string().trim().min(1).max(80),
      description: z.string().trim().max(500).optional(),
    })).min(1).max(80),
    rows: z.array(z.record(z.unknown())).min(1).max(5),
    sourceEvidence: z.string().trim().min(20).max(4000),
    piiReview: z.string().trim().min(20).max(4000),
  }).superRefine((value, ctx) => {
    const encoded = JSON.stringify({ schema: value.schema, rows: value.rows });
    if (Buffer.byteLength(encoded, 'utf8') > 30000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Preview content must be 30 KB or smaller.' });
    const sensitiveKey = /(password|secret|token|ssn|social.?security|email|phone|address|birth.?date|credit.?card|bank.?account)/i;
    if (value.schema.some(field => sensitiveKey.test(field.name)) ||
        value.rows.some(row => Object.keys(row).some(key => sensitiveKey.test(key)))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Potential personal or sensitive fields are not allowed in preview data.' });
    }
    const names = value.schema.map(field => field.name);
    if (value.rows.some(row => Object.values(row).some(value =>
      value !== null && !['string', 'number', 'boolean'].includes(typeof value)))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Preview cells must contain only scalar text, number, boolean, or null values.' });
    }
    if (value.rows.some(row => Object.keys(row).some(key => !names.includes(key)))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Every preview row key must be declared in the schema.' });
    }
  });

  router.put('/:roomId/preview', async (req, res) => {
    const user = (req as AuthReq).user!;
    const parsed = previewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid sanitized preview.', details: parsed.error.flatten() });
    try {
      const room = await prisma.buyerDealRoom.findUnique({ where: { id: req.params.roomId } });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      if (room.vendorId !== user.id && user.role !== 'admin') return res.status(403).json({ error: 'Only the recorded vendor may submit a preview.' });
      const version = (room.previewVersion ?? 0) + 1;
      await prisma.$transaction([
        prisma.buyerDealRoom.update({ where: { id: room.id }, data: {
          previewSchema: parsed.data.schema as Prisma.InputJsonValue, previewRows: parsed.data.rows as Prisma.InputJsonValue,
          previewSourceEvidence: parsed.data.sourceEvidence, previewPiiReview: parsed.data.piiReview,
          previewVersion: version, previewStatus: 'PENDING_REVIEW',
          previewApprovedByUserId: null, previewApprovedAt: null,
        } }),
        prisma.buyerDealRoomAuditEvent.create({ data: {
          dealRoomId: room.id, actorType: user.role.toUpperCase(), actorId: user.id,
          eventType: 'PREVIEW_SUBMITTED', outcome: 'SUCCESS',
          metadata: { version, rowCount: parsed.data.rows.length, fieldCount: parsed.data.schema.length },
        } }),
      ]);
      return res.status(202).json({ ok: true, status: 'PENDING_REVIEW', version, rowCount: parsed.data.rows.length });
    } catch (error) {
      console.error('Preview submission failed', error);
      return res.status(500).json({ error: 'Unable to submit preview for review.' });
    }
  });

  router.post('/:roomId/preview/approve', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator approval is required.' });
    const reviewerNote = z.string().trim().min(20).max(2000).safeParse(req.body?.reviewerNote);
    if (!reviewerNote.success) return res.status(400).json({ error: 'A substantive source-rights and privacy review note is required.' });
    try {
      const room = await prisma.buyerDealRoom.findUnique({ where: { id: req.params.roomId } });
      if (!room) return res.status(404).json({ error: 'Deal room not found.' });
      if (room.previewStatus !== 'PENDING_REVIEW' || !room.previewSchema || !room.previewRows ||
          !room.previewSourceEvidence || !room.previewPiiReview) {
        return res.status(409).json({ error: 'A complete pending preview submission is required.' });
      }
      const rightsEvidence = await prisma.datasetRightsReview.findFirst({
        where: { datasetId: room.datasetId, sellerId: room.vendorId },
        orderBy: { reviewedAt: 'desc' },
      });
      if (!rightsEvidence || !rightsEvidence.source.trim() || !rightsEvidence.termsUrl.trim() || !rightsEvidence.evidenceNote.trim()) {
        return res.status(409).json({ error: 'A complete seller-linked rights review with source, terms URL, and evidence note is required before preview approval.' });
      }
      await prisma.$transaction([
        prisma.buyerDealRoom.update({ where: { id: room.id }, data: {
          previewStatus: 'APPROVED', previewApprovedByUserId: user.id, previewApprovedAt: new Date(),
        } }),
        prisma.buyerDealRoomAuditEvent.create({ data: {
          dealRoomId: room.id, actorType: 'ADMIN', actorId: user.id,
          eventType: 'PREVIEW_APPROVED', outcome: 'SUCCESS',
          metadata: { version: room.previewVersion, reviewerNote: reviewerNote.data, rightsReviewId: rightsEvidence.id },
        } }),
      ]);
      return res.json({ ok: true, status: 'APPROVED', version: room.previewVersion });
    } catch (error) {
      console.error('Preview approval failed', error);
      return res.status(500).json({ error: 'Unable to approve preview.' });
    }
  });

  return router;
}
