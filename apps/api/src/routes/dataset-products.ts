import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { getDatasetProductGate } from '../services/dataset-product-gates';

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
  evidenceRefs: z.array(z.string().url().max(1000).refine(value => value.startsWith('https://'), 'Evidence references must use HTTPS.')).min(1).max(20),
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

  router.get('/revops', async (_req, res) => {
    try {
      const [leadStages, orderStatuses, subscriptionStatuses, totalLeads, totalOrders, totalSubscriptions, paidOrderTotals, products] = await Promise.all([
        prisma.lead.groupBy({ by: ['stage'], _count: { _all: true } }),
        prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.marketplaceSubscription.groupBy({ by: ['status', 'billingInterval'], _count: { _all: true } }),
        prisma.lead.count(), prisma.order.count(), prisma.marketplaceSubscription.count(),
        prisma.order.aggregate({ where: { status: 'PAID' }, _sum: { totalCents: true } }),
        prisma.dataset.findMany({ select: { id: true, title: true, status: true }, take: 250, orderBy: { updatedAt: 'desc' } }),
      ]);
      const gates = await Promise.all(products.map(async product => ({ ...product, gate: await getDatasetProductGate(prisma, product.id) })));
      const leadSummary = leadStages.map(item => ({ stage: item.stage, count: item._count._all }));
      const orderSummary = orderStatuses.map(item => ({ status: item.status, count: item._count._all }));
      const subscriptionSummary = subscriptionStatuses.map(item => ({ status: item.status, interval: item.billingInterval, count: item._count._all }));
      return res.json({
        source: 'live_database',
        leads: { total: totalLeads, byStage: leadSummary },
        orders: { total: totalOrders, byStatus: orderSummary,
          paidOrderGrossCents: Number(paidOrderTotals._sum.totalCents ?? 0),
          note: 'PAID order status and gross order value are not proof of processor settlement, cleared funds, refunds, fees, or net revenue.' },
        subscriptions: { total: totalSubscriptions, byStatusAndInterval: subscriptionSummary },
        productReadiness: { total: gates.length, eligible: gates.filter(item => item.gate.allowed).length,
          blocked: gates.filter(item => !item.gate.allowed).length,
          blockedProducts: gates.filter(item => !item.gate.allowed).map(item => ({ id: item.id, title: item.title, blockers: item.gate.reasons })) },
        unavailableMetrics: ['cohort-based net dollar retention', 'metered API consumption and overages', 'support-ticket accuracy/churn metrics', 'processor settlement reconciliation'],
      });
    } catch (error) {
      console.error('Unified RevOps dashboard failed', error);
      return res.status(500).json({ error: 'Unable to load unified RevOps dashboard.' });
    }
  });

  router.get('/dashboard', async (_req, res) => {
    try {
      const datasets = await prisma.dataset.findMany({
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true, title: true, category: true, status: true, qualityScore: true, updatedAt: true,
          productProfile: { include: { owner: { select: { id: true, name: true, email: true, status: true } } } },
          productEvents: { where: { eventType: 'QUALITY_SLA_REVIEW' }, orderBy: { createdAt: 'desc' }, take: 1 },
          governanceDecisions: { orderBy: { createdAt: 'desc' }, take: 1 },
          rightsReviews: { select: { id: true, source: true, reviewedAt: true } },
        },
        take: 250,
      });
      const rows = datasets.map(dataset => {
        const latest = dataset.productEvents[0];
        const evidence = latest?.evidence && typeof latest.evidence === 'object' && !Array.isArray(latest.evidence)
          ? latest.evidence as Record<string, unknown> : {};
        const profile = dataset.productProfile;
        const completeness = typeof evidence.completenessPct === 'number' ? evidence.completenessPct : null;
        const qualityScore = typeof evidence.qualityScore === 'number' ? evidence.qualityScore : null;
        const freshnessDate = typeof evidence.freshnessCheckedAt === 'string' ? new Date(evidence.freshnessCheckedAt) : null;
        const checks = {
          ownerAssigned: Boolean(profile?.owner && profile.owner.status === 'ACTIVE'),
          completenessMet: profile && completeness !== null ? completeness >= profile.completenessTargetPct : null,
          qualityMet: profile && qualityScore !== null ? qualityScore >= profile.qualityTargetScore : null,
          freshnessMet: profile && freshnessDate && !Number.isNaN(freshnessDate.getTime())
            ? Date.now() - freshnessDate.getTime() <= profile.freshnessSlaHours * 3600000 : null,
          reviewRecorded: Boolean(latest),
          rightsReviewCount: dataset.rightsReviews.length,
          governanceDecision: dataset.governanceDecisions[0]?.decision ?? 'MISSING',
        };
        const blockers = [];
        if (!profile) blockers.push('Missing product profile');
        if (!checks.ownerAssigned) blockers.push('No active product owner');
        if (!checks.reviewRecorded) blockers.push('Missing quality review');
        if (checks.governanceDecision !== 'APPROVED') blockers.push('Governance council approval missing or blocked');
        if (checks.completenessMet === false) blockers.push('Completeness below target');
        if (checks.qualityMet === false) blockers.push('Quality below target');
        if (checks.freshnessMet === false) blockers.push('Freshness SLA missed');
        if (checks.completenessMet === null && profile) blockers.push('Missing completeness evidence');
        if (checks.qualityMet === null && profile) blockers.push('Missing quality evidence');
        if (checks.freshnessMet === null && profile) blockers.push('Missing freshness evidence');
        return { id: dataset.id, title: dataset.title, category: dataset.category, status: dataset.status,
          owner: profile?.owner ? { id: profile.owner.id, name: profile.owner.name } : null,
          targets: profile ? { freshnessSlaHours: profile.freshnessSlaHours, completenessTargetPct: profile.completenessTargetPct, qualityTargetScore: profile.qualityTargetScore } : null,
          checks, publishOrDeliveryEligible: blockers.length === 0, blockers };
      });
      return res.json({ source: 'live_database', totals: {
        datasets: rows.length, eligible: rows.filter(row => row.publishOrDeliveryEligible).length,
        blocked: rows.filter(row => !row.publishOrDeliveryEligible).length,
        missingOwner: rows.filter(row => !row.checks.ownerAssigned).length,
        missingReview: rows.filter(row => !row.checks.reviewRecorded).length,
      }, datasets: rows });
    } catch (error) {
      console.error('Dataset product dashboard failed', error);
      return res.status(500).json({ error: 'Unable to load dataset product dashboard.' });
    }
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

  router.post('/:datasetId/governance-decision', async (req, res) => {
    const parsed = z.object({
      decision: z.enum(['APPROVED', 'BLOCKED']),
      scope: z.string().trim().min(10).max(2000),
      note: z.string().trim().min(10).max(2000),
      evidenceRefs: z.array(z.string().url().max(1000).refine(value => value.startsWith('https://'), 'Evidence references must use HTTPS.')).min(1).max(20),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'A decision, review scope, rationale, and evidence references are required.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const dataset = await prisma.dataset.findUnique({ where: { id: req.params.datasetId }, select: { id: true } });
      if (!dataset) return res.status(404).json({ error: 'Dataset not found.' });
      const decision = await prisma.datasetGovernanceDecision.create({
        data: { datasetId: dataset.id, reviewerUserId: user.id, decision: parsed.data.decision,
          scope: parsed.data.scope, note: parsed.data.note, evidenceRefs: parsed.data.evidenceRefs },
      });
      return res.status(201).json({ ok: true, decision, note: 'Recorded administrator governance decision; this is an internal workflow record, not legal advice or a substitute for counsel.' });
    } catch (error) {
      console.error('Dataset governance decision failed', error);
      return res.status(500).json({ error: 'Unable to record governance decision.' });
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
