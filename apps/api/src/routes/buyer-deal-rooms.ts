import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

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
          dataset: room.dataset, order: room.order,
          branding: { brandColor: branding?.brandColor ?? '#1F2937', legalText: branding?.legalText ?? '', legalTextVersion: branding?.legalTextVersion ?? 1, logoConfigured: Boolean(branding?.logoObjectKey) },
          payer: { status: room.payerStatus, name: room.payerName, company: room.payerCompany, email: room.payerEmail },
          scope: { status: room.scopeStatus, reference: room.signedScopeReference, version: room.signedScopeVersion, signerName: room.signedScopeSignerName, signedAt: room.signedScopeSignedAt },
          fee: { cents: room.agreedFeeCents, currency: room.currency },
          acceptance: { status: room.acceptanceStatus, criteria: room.acceptanceCriteria },
          payment: { status: room.paymentStatus, verifiedAt: room.paymentVerifiedAt, method: room.paymentVerificationMethod },
          checks,
          releaseEligible: checks.every(check => check.passed),
          preview: { available: false, reason: 'A rights-cleared preview file has not yet been attached to this deal room.' },
          auditEvents: room.auditEvents,
          createdAt: room.createdAt, updatedAt: room.updatedAt,
        },
      });
    } catch (error) {
      console.error('Buyer Deal Room read failed', error);
      return res.status(500).json({ error: 'Unable to load deal room.' });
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
