import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { createBuyerProspectsRouter } from './buyer-prospects';

type AuthReq = express.Request & { user?: User };

const opportunityInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  programType: z.enum(['DATA_PROVIDER', 'AFFILIATE', 'REFERRAL', 'RESELLER']),
  officialUrl: z.string().url(),
  termsUrl: z.string().url(),
  status: z.enum(['DISCOVERED', 'TERMS_REVIEW', 'RIGHTS_REVIEW', 'APPLICATION_DRAFT', 'SUBMITTED', 'APPROVED', 'ACTIVE', 'REJECTED', 'PAYOUT_RECONCILED']).default('DISCOVERED'),
  eligibilityNotes: z.string().max(4000).default(''),
  rightsNotes: z.string().max(4000).default(''),
  commercialTerms: z.string().max(4000).default(''),
  referralUrl: z.string().url().nullable().optional(),
});

const opportunityPatch = opportunityInput.partial();
const eventInput = z.object({
  eventType: z.enum(['LEAD', 'CONVERSION', 'COMMISSION_PENDING', 'COMMISSION_APPROVED', 'CASH_RECEIVED', 'FEE', 'REVERSED']),
  amountCents: z.number().int().min(0).max(1000000000).nullable().optional(),
  currency: z.string().length(3).default('USD'),
  externalRef: z.string().trim().min(1).max(200).nullable().optional(),
  note: z.string().max(2000).default(''),
  occurredAt: z.string().datetime().optional(),
}).superRefine((value, ctx) => {
  if (['COMMISSION_PENDING', 'COMMISSION_APPROVED', 'CASH_RECEIVED', 'FEE', 'REVERSED'].includes(value.eventType) && value.amountCents == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amountCents'], message: 'An amount is required for financial events.' });
  }
});

function summarize(events: Array<{ eventType: string; amountCents: number | null }>) {
  const sum = (type: string) => events.filter(event => event.eventType === type).reduce((total, event) => total + (event.amountCents ?? 0), 0);
  return {
    leads: events.filter(event => event.eventType === 'LEAD').length,
    conversions: events.filter(event => event.eventType === 'CONVERSION').length,
    pendingCommissionCents: sum('COMMISSION_PENDING'),
    approvedCommissionCents: sum('COMMISSION_APPROVED'),
    cashReceivedCents: sum('CASH_RECEIVED'),
    feesCents: sum('FEE'),
    reversedCents: sum('REVERSED'),
  };
}

export function createPartnerRevenueRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  router.get('/opportunities', async (_req, res) => {
    try {
      const opportunities = await prisma.partnerOpportunity.findMany({
        orderBy: [{ updatedAt: 'desc' }],
        include: { events: { orderBy: { occurredAt: 'desc' }, take: 100 } },
      });
      return res.json({
        source: 'live_database',
        opportunities: opportunities.map(item => ({ ...item, revenue: summarize(item.events) })),
        policy: 'Applications, legal acceptance, partner outreach, data listings, and referral promotion remain manual approval steps. Estimates are not cash received.',
      });
    } catch (error) {
      console.error('Partner revenue list failed', error);
      return res.status(500).json({ error: 'Unable to load partner opportunities.' });
    }
  });

  router.post('/opportunities', async (req, res) => {
    const parsed = opportunityInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid opportunity details.', details: parsed.error.flatten() });
    try {
      const created = await prisma.partnerOpportunity.create({ data: parsed.data });
      return res.status(201).json({ opportunity: created });
    } catch (error) {
      console.error('Partner opportunity create failed', error);
      return res.status(500).json({ error: 'Unable to save partner opportunity.' });
    }
  });

  router.patch('/opportunities/:id', async (req, res) => {
    const parsed = opportunityPatch.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) return res.status(400).json({ error: 'Provide valid opportunity fields to update.' });
    try {
      const data = { ...parsed.data, ...(parsed.data.status === 'APPROVED' || parsed.data.status === 'ACTIVE' ? { approvedAt: new Date() } : {}) };
      const updated = await prisma.partnerOpportunity.update({ where: { id: req.params.id }, data });
      return res.json({ opportunity: updated });
    } catch (error) {
      console.error('Partner opportunity update failed', error);
      return res.status(404).json({ error: 'Opportunity not found or could not be updated.' });
    }
  });

  router.post('/opportunities/:id/events', async (req, res) => {
    const parsed = eventInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid revenue event.', details: parsed.error.flatten() });
    try {
      const event = await prisma.partnerRevenueEvent.create({
        data: {
          opportunityId: req.params.id,
          ...parsed.data,
          occurredAt: parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : undefined,
        },
      });
      return res.status(201).json({ event });
    } catch (error) {
      console.error('Partner revenue event create failed', error);
      return res.status(409).json({ error: 'Could not record event. Check the opportunity ID and ensure the external reference has not already been used.' });
    }
  });

  router.use('/buyer-prospects', createBuyerProspectsRouter(prisma, auth));
  return router;
}
