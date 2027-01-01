import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

function isHttpsUrl(value: string): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

const gateIds = [
  'BUSINESS_VERIFICATION',
  'PRODUCTION_VERIFICATION',
  'QUALITY_VERIFICATION',
  'LOGISTICS_VERIFICATION',
  'BUYER_QUALIFICATION',
] as const;

const createInput = z.object({
  supplierName: z.string().trim().min(2).max(180),
  country: z.string().trim().min(2).max(120),
  region: z.string().trim().max(160).default(''),
  product: z.string().trim().min(2).max(160).default('Crude avocado oil'),
  oilGrade: z.string().trim().max(120).default('Not verified'),
  extractionMethod: z.string().trim().max(180).default('Not verified'),
  monthlyCapacityKg: z.number().int().nonnegative().nullable().optional(),
  availableMonthlyKg: z.number().int().nonnegative().nullable().optional(),
  certifications: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  buyerName: z.string().trim().max(180).default(''),
  buyerCountry: z.string().trim().max(120).default(''),
  buyerRequiredKg: z.number().int().positive().nullable().optional(),
  buyerSpecification: z.string().trim().max(3000).default(''),
  notes: z.string().trim().max(4000).default(''),
});

const gateInput = z.object({
  status: z.enum(['PASS', 'CONDITIONAL', 'FAIL', 'NOT_VERIFIED']),
  evidenceNote: z.string().trim().min(5).max(3000),
  sourceName: z.string().trim().max(180).default(''),
  sourceUrl: z.string().trim().max(1500).refine(isHttpsUrl, 'Evidence links must be valid HTTPS URLs.').default(''),
  limitations: z.string().trim().max(2000).default(''),
}).superRefine((value, ctx) => {
  if ((value.status === 'PASS' || value.status === 'CONDITIONAL') && value.sourceName.length < 2) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sourceName'], message: 'A named evidence source is required before a gate can be marked PASS or CONDITIONAL.' });
  }
});

const evidenceInput = z.object({
  title: z.string().trim().min(3).max(240),
  sourceName: z.string().trim().min(2).max(180),
  sourceUrl: z.string().trim().max(1500).refine(isHttpsUrl, 'Evidence links must be valid HTTPS URLs.').default(''),
  evidenceType: z.enum(['OFFICIAL_RECORD', 'GOVERNMENT_RECORD', 'CUSTOMS_OR_SHIPPING', 'COMPANY_CLAIM', 'TRADE_DATABASE', 'CERTIFICATE_OR_COA', 'DIRECT_CORRESPONDENCE', 'OTHER']),
  confidence: z.enum(['VERIFIED', 'STRONGLY_SUPPORTED', 'UNCONFIRMED', 'DISPROVEN']).default('UNCONFIRMED'),
  details: z.string().trim().min(5).max(5000),
});

const matchInput = z.object({
  buyerName: z.string().trim().min(2).max(180),
  buyerCountry: z.string().trim().min(2).max(120),
  requiredKg: z.number().int().positive(),
  requiredGrade: z.string().trim().max(160).default('Not specified'),
  deliveryTerm: z.string().trim().max(80).default('Not specified'),
  specification: z.string().trim().max(3000).default(''),
  rationale: z.string().trim().min(5).max(3000),
});

export function createSupplierReadinessRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();

  router.use(auth, (req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  router.get('/cases', async (_req, res) => {
    try {
      const cases = await prisma.agentTaskRun.findMany({
        where: { agentType: 'supplier_readiness_case' },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', cases, gateIds });
    } catch (error) {
      console.error('Supplier readiness cases load failed', error);
      return res.status(500).json({ error: 'Unable to load supplier readiness records.' });
    }
  });

  router.post('/cases', async (req, res) => {
    const parsed = createInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a supplier name and country. Other fields may remain unverified.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const created = await prisma.$transaction(async tx => {
        const record = await tx.agentTaskRun.create({
          data: {
            agentName: 'Supplier Readiness & Buyer Matching Node',
            agentType: 'supplier_readiness_case',
            taskName: parsed.data.supplierName,
            status: 'ACTIVE',
            message: 'Supplier assessment opened. All five gates begin unverified; evidence and buyer fit require review.',
            assignedRoleName: 'Supplier Qualification',
            approvalStatus: 'NOT_REQUIRED',
            input: {
              ...parsed.data,
              createdByUserId: user.id,
              gates: gateIds.reduce((acc, id) => ({ ...acc, [id]: 'NOT_VERIFIED' }), {} as Record<string, string>),
            } as any,
          },
          include: { events: true },
        });
        await tx.agentTaskEvent.create({
          data: {
            taskId: record.id,
            actorRole: 'Supplier Readiness Node',
            eventType: 'CASE_CREATED',
            note: 'Supplier qualification record created. No supplier contact or commercial commitment was made.',
            payload: { createdByUserId: user.id, gateIds, createdAt: new Date().toISOString() } as any,
          },
        });
        return record;
      });
      return res.status(201).json({ ok: true, assessment: created });
    } catch (error) {
      console.error('Supplier readiness case create failed', error);
      return res.status(500).json({ error: 'Unable to create the supplier assessment.' });
    }
  });

  router.patch('/cases/:id/gates/:gateId', async (req, res) => {
    const gateId = String(req.params.gateId || '').toUpperCase();
    if (!gateIds.includes(gateId as typeof gateIds[number])) return res.status(400).json({ error: 'Unknown qualification gate.' });
    const parsed = gateInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a status and evidence note for this gate.', details: parsed.error.flatten() });
    try {
      const record = await prisma.agentTaskRun.findFirst({
        where: { id: req.params.id, agentType: 'supplier_readiness_case' },
        select: { id: true },
      });
      if (!record) return res.status(404).json({ error: 'Supplier assessment not found.' });
      const reviewerId = (req as AuthReq).user!.id;
      const event = await prisma.$transaction(async tx => {
        const saved = await tx.agentTaskEvent.create({
          data: {
            taskId: record.id,
            actorRole: 'Supplier Readiness Node',
            eventType: 'GATE_REVIEWED',
            note: gateId + ': ' + parsed.data.status,
            payload: { gateId, ...parsed.data, reviewedByUserId: reviewerId, reviewedAt: new Date().toISOString() } as any,
          },
        });
        await tx.agentTaskRun.update({ where: { id: record.id }, data: { recordsSaved: { increment: 1 } } });
        return saved;
      });
      return res.status(201).json({ ok: true, gateReview: event });
    } catch (error) {
      console.error('Supplier readiness gate review failed', error);
      return res.status(500).json({ error: 'Unable to save the gate review.' });
    }
  });

  router.post('/cases/:id/evidence', async (req, res) => {
    const parsed = evidenceInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Evidence requires a title, source, type and details.', details: parsed.error.flatten() });
    try {
      const record = await prisma.agentTaskRun.findFirst({
        where: { id: req.params.id, agentType: 'supplier_readiness_case' },
        select: { id: true },
      });
      if (!record) return res.status(404).json({ error: 'Supplier assessment not found.' });
      const recorderId = (req as AuthReq).user!.id;
      const event = await prisma.$transaction(async tx => {
        const saved = await tx.agentTaskEvent.create({
          data: {
            taskId: record.id,
            actorRole: 'Supplier Readiness Node',
            eventType: 'EVIDENCE_ADDED',
            note: parsed.data.title,
            payload: { ...parsed.data, recordedByUserId: recorderId, recordedAt: new Date().toISOString() } as any,
          },
        });
        await tx.agentTaskRun.update({ where: { id: record.id }, data: { recordsSaved: { increment: 1 } } });
        return saved;
      });
      return res.status(201).json({ ok: true, evidence: event });
    } catch (error) {
      console.error('Supplier readiness evidence save failed', error);
      return res.status(500).json({ error: 'Unable to save supplier evidence.' });
    }
  });

  router.post('/cases/:id/matches', async (req, res) => {
    const parsed = matchInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a buyer, destination, required quantity and match rationale.', details: parsed.error.flatten() });
    try {
      const record = await prisma.agentTaskRun.findFirst({
        where: { id: req.params.id, agentType: 'supplier_readiness_case' },
        select: { id: true, input: true },
      });
      if (!record) return res.status(404).json({ error: 'Supplier assessment not found.' });
      const recorderId = (req as AuthReq).user!.id;
      const supplier = (record.input && typeof record.input === 'object' ? record.input : {}) as Record<string, unknown>;
      const availableKg = typeof supplier.availableMonthlyKg === 'number' ? supplier.availableMonthlyKg : null;
      const capacityAssessment = availableKg === null ? 'UNVERIFIED' : availableKg >= parsed.data.requiredKg ? 'CAPACITY_MATCH' : 'CAPACITY_GAP';
      const coveragePercent = availableKg === null ? null : Math.round((availableKg / parsed.data.requiredKg) * 100);
      const event = await prisma.$transaction(async tx => {
        const saved = await tx.agentTaskEvent.create({
          data: {
            taskId: record.id,
            actorRole: 'Supplier Readiness Node',
            eventType: 'BUYER_MATCH_RECORDED',
            note: parsed.data.buyerName + ' — ' + capacityAssessment,
            payload: {
              ...parsed.data,
              capacityAssessment,
              capacityCoveragePercent: coveragePercent,
              qualificationStatus: 'REVIEW_REQUIRED',
              recordedByUserId: recorderId,
              recordedAt: new Date().toISOString(),
              disclaimer: 'Capacity arithmetic is indicative only. Product grade, quality, certification, availability, buyer demand and delivery feasibility require independent verification.',
            } as any,
          },
        });
        await tx.agentTaskRun.update({ where: { id: record.id }, data: { recordsSaved: { increment: 1 } } });
        return saved;
      });
      return res.status(201).json({ ok: true, match: event, capacityAssessment, capacityCoveragePercent: coveragePercent });
    } catch (error) {
      console.error('Supplier buyer match save failed', error);
      return res.status(500).json({ error: 'Unable to save the buyer match.' });
    }
  });

  return router;
}
