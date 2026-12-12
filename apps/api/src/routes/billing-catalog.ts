import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { z } from 'zod';

type AuthReq = express.Request & { user?: User };

const codeSchema = z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
const verticalSchema = z.string().trim().min(2).max(64).default('GLOBAL');

const planSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  vertical: verticalSchema,
  billingInterval: z.enum(['MONTH', 'YEAR']),
  amountCents: z.number().int().positive().nullable().optional(),
  currency: z.string().trim().length(3).default('USD'),
  includedRequests: z.number().int().nonnegative().nullable().optional(),
  includedRecords: z.number().int().nonnegative().nullable().optional(),
}).strict();

const usageRateSchema = z.object({
  code: codeSchema,
  metricKey: codeSchema,
  displayName: z.string().trim().min(2).max(120),
  vertical: verticalSchema,
  unitName: z.string().trim().min(1).max(80),
  unitsPerBlock: z.number().int().positive().max(100000000).default(1000),
  pricePerBlockCents: z.number().int().positive().nullable().optional(),
  currency: z.string().trim().length(3).default('USD'),
}).strict();

export function createBillingCatalogRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  const requireAdmin = (req: AuthReq, res: express.Response): User | null => {
    if (!req.user) { res.status(401).json({ error: 'Authentication required.' }); return null; }
    if (req.user.status !== 'active' || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Active administrator access is required.' });
      return null;
    }
    return req.user;
  };

  router.get('/available', auth, async (req: AuthReq, res) => {
    if (!req.user || req.user.status !== 'active') {
      return res.status(req.user ? 403 : 401).json({ error: 'An active signed-in account is required.' });
    }
    try {
      const plans = await prisma.billingPlanCatalog.findMany({
        where: { status: 'ACTIVE', approvalRequired: false },
        select: {
          id: true, code: true, name: true, description: true, vertical: true,
          billingInterval: true, amountCents: true, currency: true,
          includedRequests: true, includedRecords: true,
        },
        orderBy: [{ vertical: 'asc' }, { amountCents: 'asc' }],
      });
      return res.json({
        plans,
        checkoutEnabled: false,
        note: 'This catalog is informational only. Checkout remains disabled pending separate approval and verified payment integration.',
      });
    } catch (error) {
      console.error('Buyer billing catalog read failed', error);
      return res.status(500).json({ error: 'Unable to load available plans.' });
    }
  });

  router.get('/', auth, async (req: AuthReq, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const [plans, usageRateCards] = await Promise.all([
        prisma.billingPlanCatalog.findMany({ orderBy: [{ vertical: 'asc' }, { code: 'asc' }] }),
        prisma.usageRateCard.findMany({ orderBy: [{ vertical: 'asc' }, { code: 'asc' }] }),
      ]);
      return res.json({ plans, usageRateCards, activationEnabled: false, note: 'All catalog entries remain drafts. No Stripe or Metronome objects, invoices, or charges are created.' });
    } catch (error) {
      console.error('Billing catalog read failed', error);
      return res.status(500).json({ error: 'Unable to load billing catalog.' });
    }
  });

  router.post('/plans', auth, async (req: AuthReq, res) => {
    const user = requireAdmin(req, res);
    if (!user) return;
    const parsed = planSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    try {
      const plan = await prisma.billingPlanCatalog.create({
        data: {
          ...parsed.data,
          description: parsed.data.description ?? '',
          amountCents: parsed.data.amountCents ?? null,
          includedRequests: parsed.data.includedRequests ?? null,
          includedRecords: parsed.data.includedRecords ?? null,
          status: 'DRAFT',
          approvalRequired: true,
          stripeProductId: null,
          stripePriceId: null,
        },
      });
      await prisma.billingCatalogEvent.create({
        data: { actorUserId: user.id, entityType: 'PLAN', entityId: plan.id, eventType: 'DRAFT_CREATED', note: 'Draft plan created; no Stripe object was created.', payload: { code: plan.code, vertical: plan.vertical, billingInterval: plan.billingInterval } },
      });
      return res.status(201).json({ plan, activationEnabled: false });
    } catch (error) {
      console.error('Billing plan draft creation failed', error);
      return res.status(409).json({ error: 'Unable to create this plan draft. The plan code may already exist.' });
    }
  });

  router.post('/usage-rates', auth, async (req: AuthReq, res) => {
    const user = requireAdmin(req, res);
    if (!user) return;
    const parsed = usageRateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    try {
      const rate = await prisma.usageRateCard.create({
        data: {
          ...parsed.data,
          pricePerBlockCents: parsed.data.pricePerBlockCents ?? null,
          status: 'DRAFT',
          approvalRequired: true,
          billingProvider: 'METRONOME_PENDING',
          externalRateCardId: null,
        },
      });
      await prisma.billingCatalogEvent.create({
        data: { actorUserId: user.id, entityType: 'USAGE_RATE', entityId: rate.id, eventType: 'DRAFT_CREATED', note: 'Draft usage rate created; no Metronome or Stripe object was created.', payload: { code: rate.code, metricKey: rate.metricKey, vertical: rate.vertical } },
      });
      return res.status(201).json({ usageRateCard: rate, activationEnabled: false });
    } catch (error) {
      console.error('Usage rate draft creation failed', error);
      return res.status(409).json({ error: 'Unable to create this usage rate draft. The rate code may already exist.' });
    }
  });

  return router;
}
