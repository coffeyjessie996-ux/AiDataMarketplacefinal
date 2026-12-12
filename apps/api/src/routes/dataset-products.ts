import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const profileInput = z.object({
  ownerUserId: z.string().trim().min(1).max(128).nullable().optional(),
  freshnessSlaHours: z.number().int().min(1).max(8760).optional(),
  completenessTargetPct: z.number().min(0).max(100).optional(),
  qualityTargetScore: z.number().int().min(0).max(100).optional(),
  note: z.string().trim().max(1000).default('Profile updated by authorized administrator.'),
}).refine(value => value.ownerUserId !== undefined || value.freshnessSlaHours !== undefined ||
  value.completenessTargetPct !== undefined || value.qualityTargetScore !== undefined, 'At least one profile field is required.');

const reviewInput = z.object({
  completenessPct: z.number().min(0).max(100),
  qualityScore: z.number().int().min(0).max(100),
  freshnessCheckedAt: z.string().datetime().refine(value => new Date(value).getTime() <= Date.now(), 'Freshness check cannot be in the future.').optional(),
  note: z.string().trim().min(3).max(1000),
  evidenceRefs: z.array(z.string().url().max(1000)).max(20).default([]),
});

export function createDatasetProductRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    next();
  });

  router.get('/', async (_req, res) => {
    try {
      const datasets = await prisma.dataset.findMany({
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true, title: true, category: true, status: true, qualityScore: true,
          updatedAt: true, productProfile: { include: { owner: { select: { id: true, name: true, email: true } } } },
          rightsReviews: { select: { id: true, source: true, reviewedAt: true } },
        },
        take: 250,
      });
      return res.json({ source: 'live_database', datasets });
    } catch (error) {
      console.error('Dataset product list failed', error);
      return res.status(500).json({ error: 'Unable to load dataset product records.' });
    }
  });

  router.put('/:datasetId/profile', async (req, res) => {
    const parsed = profileInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide valid product ownership or SLA fields.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const dataset = await tx.dataset.findUnique({ where: { id: req.params.datasetId }, select: { id: true } });
        if (!dataset) return null;
        if (parsed.data.ownerUserId) {
          const owner = await tx.user.findUnique({ where: { id: parsed.data.ownerUserId }, select: { id: true, status: true } });
          if (!owner || owner.status !== 'ACTIVE') throw new Error('OWNER_NOT_ACTIVE');
        }
        const { note, ...fields } = parsed.data;
        const profile = await tx.datasetProductProfile.upsert({
          where: { datasetId: dataset.id },
          create: { datasetId: dataset.id, ...fields },
          update: fields,
          include: { owner: { select: { id: true, name: true, email: true } } },
        });
        await tx.datasetProductEvent.create({
          data: { datasetId: dataset.id, actorUserId: user.id, eventType: 'PRODUCT_PROFILE_UPDATED', note,
            evidence: { changedFields: Object.keys(fields) } as any },
        });
        return profile;
      });
      if (!result) return res.status(404).json({ error: 'Dataset not found.' });
      return res.json({ ok: true, profile: result });
    } catch (error: any) {
      if (error?.message === 'OWNER_NOT_ACTIVE') return res.status(400).json({ error: 'Product owner must be an active user.' });
      console.error('Dataset product profile update failed', error);
      return res.status(500).json({ error: 'Unable to update dataset product profile.' });
    }
  });

  router.post('/:datasetId/reviews', async (req, res) => {
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a documented product quality review.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const dataset = await tx.dataset.findUnique({ where: { id: req.params.datasetId }, select: { id: true, qualityScore: true } });
        if (!dataset) return null;
        const profile = await tx.datasetProductProfile.findUnique({ where: { datasetId: dataset.id } });
        const reviewedAt = new Date();
        const freshnessCheckedAt = parsed.data.freshnessCheckedAt ? new Date(parsed.data.freshnessCheckedAt) : undefined;
        const event = await tx.datasetProductEvent.create({
          data: {
            datasetId: dataset.id, actorUserId: user.id, eventType: 'QUALITY_SLA_REVIEW',
            note: parsed.data.note,
            evidence: { completenessPct: parsed.data.completenessPct, qualityScore: parsed.data.qualityScore,
              evidenceRefs: parsed.data.evidenceRefs, freshnessCheckedAt: freshnessCheckedAt?.toISOString() } as any,
          },
        });
        const sla = profile ? {
          completenessMet: parsed.data.completenessPct >= profile.completenessTargetPct,
          qualityMet: parsed.data.qualityScore >= profile.qualityTargetScore,
          freshnessMet: freshnessCheckedAt ? Date.now() - freshnessCheckedAt.getTime() <= profile.freshnessSlaHours * 3600000 : null,
        } : null;
        await tx.datasetProductProfile.updateMany({
          where: { datasetId: dataset.id },
          data: { lastQualityReviewedAt: reviewedAt, ...(freshnessCheckedAt ? { lastFreshnessCheckedAt: freshnessCheckedAt } : {}) },
        });
        return { event, sla, profileConfigured: Boolean(profile) };
      });
      if (!result) return res.status(404).json({ error: 'Dataset not found.' });
      return res.status(201).json({ ok: true, review: result });
    } catch (error) {
      console.error('Dataset product review failed', error);
      return res.status(500).json({ error: 'Unable to record dataset quality review.' });
    }
  });

  return router;
}
