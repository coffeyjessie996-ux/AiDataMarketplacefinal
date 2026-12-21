import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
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
  logoObjectKey: z.string().min(1).max(500).regex(/^[a-zA-Z0-9/_-]+$/).nullable().optional(),
}).refine(value => Object.keys(value).length > 0, 'At least one branding field is required.');

export function createBuyerDealRoomsRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);

  // Only the buyer and vendor recorded on the order may see the room.
  router.get('/:roomId', async (req, res, next) => {
    if (req.params.roomId === 'vendor') return next();
    const user = (req as AuthReq).user!;
    try {
      const room = await prisma.buyerDealRoom.findFirst({
        where: { id: req.params.roomId, OR: [{ buyerId: user.id }, { vendorId: user.id }] },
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
          viewer: { id: user.id, isBuyer: user.id === room.buyerId, isVendor: user.id === room.vendorId },
          dataset: room.dataset, order: room.order,
          branding: { brandColor: branding?.brandColor ?? '#1F2937', legalText: branding?.legalText ?? '', legalTextVersion: branding?.legalTextVersion ?? 1, logoConfigured: Boolean(branding?.logoObjectKey) },
          payer: { status: room.payerStatus, name: room.payerName, company: room.payerCompany, email: room.payerEmail },
          scope: { status: room.scopeStatus, reference: room.signedScopeReference ?? room.scopeReference, version: room.signedScopeVersion ?? room.scopeVersion, text: room.scopeText, hash: room.scopeHash, signerName: room.signedScopeSignerName, signedAt: room.signedScopeSignedAt },
          fee: { cents: room.agreedFeeCents, currency: room.currency },
          acceptance: { status: room.acceptanceStatus, criteria: room.acceptanceCriteria, version: room.acceptanceVersion, hash: room.acceptanceHash },
          payment: { status: room.paymentStatus, verifiedAt: room.paymentVerifiedAt, method: room.paymentVerificationMethod },
          checks,
          releaseEligible: checks.every(check => check.passed),
          preview: { available: false, reason: 'A rights-cleared preview file has not yet been attached to this deal room.' },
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
      return res.json({ ok: true, branding: branding ?? { brandColor: '#1F2937', legalText: '', legalTextVersion: 1, logoObjectKey: null } });
    } catch (error) {
      console.error('Vendor branding read failed', error);
      return res.status(500).json({ error: 'Unable to load vendor branding.' });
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

  return router;
}
