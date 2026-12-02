import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };
const SERVICE_TYPES = ['BUSINESS_CLASSIFICATION', 'WEATHER_QA', 'AI_RESPONSE_EVALUATION', 'DATA_CLEANUP'] as const;

const createJobInput = z.object({
  serviceType: z.enum(SERVICE_TYPES),
  projectTitle: z.string().trim().min(4).max(120),
  brief: z.string().trim().min(30).max(5000),
  recordCount: z.number().int().min(1).max(100000000),
  outputFormat: z.enum(['CSV', 'JSON', 'JSONL', 'XLSX', 'OTHER']),
  dataSourceDescription: z.string().trim().min(10).max(2000),
  dueDate: z.string().datetime().optional(),
  rightsConfirmed: z.literal(true),
  noSensitiveDataConfirmed: z.literal(true),
});

const adminUpdateInput = z.object({
  status: z.enum(['NEEDS_INFO', 'QUOTED', 'DECLINED', 'IN_PROGRESS', 'QUALITY_REVIEW', 'COMPLETED']).optional(),
  quoteAmountCents: z.number().int().min(100).max(100000000).optional(),
  adminNote: z.string().trim().max(3000).optional(),
}).refine(value => Object.keys(value).length > 0, { message: 'Provide at least one update.' });

function safeJob(job: any) {
  return {
    id: job.id,
    serviceType: job.serviceType,
    projectTitle: job.projectTitle,
    brief: job.brief,
    recordCount: job.recordCount,
    outputFormat: job.outputFormat,
    dataSourceDescription: job.dataSourceDescription,
    dueDate: job.dueDate,
    status: job.status,
    quoteAmountCents: job.quoteAmountCents,
    quotedAt: job.quotedAt,
    adminNote: job.adminNote,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    // Expose the audit trail without leaking internal actor user IDs.
    events: (job.events || []).map((event: any) => ({
      id: event.id,
      eventType: event.eventType,
      note: event.note,
      createdAt: event.createdAt,
    })),
    ...(job.customer ? { customer: { id: job.customer.id, name: job.customer.name, email: job.customer.email } } : {}),
  };
}

export function createLabelingRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);

  router.post('/jobs', async (req, res) => {
    const parsed = createJobInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the project details and both required confirmations.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const job = await prisma.labelingJob.create({
        data: {
          customerId: user.id,
          serviceType: parsed.data.serviceType,
          projectTitle: parsed.data.projectTitle,
          brief: parsed.data.brief,
          recordCount: parsed.data.recordCount,
          outputFormat: parsed.data.outputFormat,
          dataSourceDescription: parsed.data.dataSourceDescription,
          dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
          rightsConfirmedAt: new Date(),
          noSensitiveDataConfirmedAt: new Date(),
          status: 'REQUESTED',
          events: { create: { actorUserId: user.id, eventType: 'REQUESTED', note: 'Customer submitted a quote request.' } },
        },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.status(201).json({ job: safeJob(job), message: 'Request received. No payment has been taken; an administrator must review and quote the work.' });
    } catch (error) {
      console.error('Labeling job create failed', error);
      return res.status(500).json({ error: 'Unable to submit the labeling request.' });
    }
  });

  router.get('/jobs', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const jobs = await prisma.labelingJob.findMany({
        where: { customerId: user.id },
        orderBy: { createdAt: 'desc' },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', jobs: jobs.map(safeJob) });
    } catch (error) {
      console.error('Labeling job list failed', error);
      return res.status(500).json({ error: 'Unable to load your labeling requests.' });
    }
  });

  router.post('/jobs/:id/accept-quote', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const job = await prisma.labelingJob.findFirst({ where: { id: req.params.id, customerId: user.id } });
      if (!job) return res.status(404).json({ error: 'Request not found.' });
      if (job.status !== 'QUOTED' || job.quoteAmountCents == null) return res.status(409).json({ error: 'This request does not have an available quote.' });
      const updated = await prisma.$transaction(async tx => {
        const saved = await tx.labelingJob.update({ where: { id: job.id }, data: { status: 'ACCEPTED' } });
        await tx.labelingJobEvent.create({ data: { jobId: job.id, actorUserId: user.id, eventType: 'QUOTE_ACCEPTED', note: 'Customer accepted the quote. This does not initiate payment.' } });
        return saved;
      });
      return res.json({ job: { id: updated.id, status: updated.status, quoteAmountCents: updated.quoteAmountCents }, message: 'Quote accepted. The team will schedule the work; no payment was taken.' });
    } catch (error) {
      console.error('Labeling quote acceptance failed', error);
      return res.status(500).json({ error: 'Unable to accept this quote.' });
    }
  });

  router.post('/jobs/:id/cancel', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const job = await prisma.labelingJob.findFirst({ where: { id: req.params.id, customerId: user.id } });
      if (!job) return res.status(404).json({ error: 'Request not found.' });
      if (!['REQUESTED', 'NEEDS_INFO', 'QUOTED'].includes(job.status)) return res.status(409).json({ error: 'This request can no longer be cancelled here. Contact support.' });
      const updated = await prisma.$transaction(async tx => {
        const saved = await tx.labelingJob.update({ where: { id: job.id }, data: { status: 'CANCELLED' } });
        await tx.labelingJobEvent.create({ data: { jobId: job.id, actorUserId: user.id, eventType: 'CANCELLED', note: 'Customer cancelled before work started.' } });
        return saved;
      });
      return res.json({ job: { id: updated.id, status: updated.status } });
    } catch (error) {
      console.error('Labeling job cancellation failed', error);
      return res.status(500).json({ error: 'Unable to cancel this request.' });
    }
  });

  router.get('/admin/jobs', async (req, res) => {
    const user = (req as AuthReq).user;
    if (user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    try {
      const jobs = await prisma.labelingJob.findMany({
        orderBy: { createdAt: 'desc' },
        include: { customer: { select: { id: true, name: true, email: true } }, events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', jobs: jobs.map(safeJob) });
    } catch (error) {
      console.error('Admin labeling queue failed', error);
      return res.status(500).json({ error: 'Unable to load the labeling queue.' });
    }
  });

  router.patch('/admin/jobs/:id', async (req, res) => {
    const user = (req as AuthReq).user;
    if (user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    const parsed = adminUpdateInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid job update.', details: parsed.error.flatten() });
    try {
      const job = await prisma.labelingJob.findUnique({ where: { id: req.params.id } });
      if (!job) return res.status(404).json({ error: 'Request not found.' });
      const nextStatus = parsed.data.status;
      if (nextStatus === 'QUOTED' && parsed.data.quoteAmountCents == null && job.quoteAmountCents == null) {
        return res.status(400).json({ error: 'Enter a quote amount before setting the status to QUOTED.' });
      }
      const allowed: Record<string, string[]> = {
        REQUESTED: ['NEEDS_INFO', 'QUOTED', 'DECLINED'],
        NEEDS_INFO: ['QUOTED', 'DECLINED'],
        ACCEPTED: ['IN_PROGRESS'],
        IN_PROGRESS: ['QUALITY_REVIEW'],
        QUALITY_REVIEW: ['COMPLETED', 'IN_PROGRESS'],
      };
      if (nextStatus && nextStatus !== job.status && !(allowed[job.status] || []).includes(nextStatus)) {
        return res.status(409).json({ error: 'That status transition is not allowed.' });
      }
      if (nextStatus === 'IN_PROGRESS' && job.status !== 'ACCEPTED') return res.status(409).json({ error: 'The customer must accept the quote before work begins.' });
      const data: any = { ...parsed.data };
      delete data.adminNote;
      if (parsed.data.status === 'QUOTED') data.quotedAt = new Date();
      const updated = await prisma.$transaction(async tx => {
        const saved = await tx.labelingJob.update({ where: { id: job.id }, data: { ...data, ...(parsed.data.adminNote !== undefined ? { adminNote: parsed.data.adminNote } : {}) } });
        await tx.labelingJobEvent.create({
          data: {
            jobId: job.id,
            actorUserId: user.id,
            eventType: nextStatus || 'ADMIN_NOTE',
            note: parsed.data.adminNote || (nextStatus ? 'Administrator updated the job status.' : 'Administrator updated the quote.'),
          },
        });
        return tx.labelingJob.findUnique({ where: { id: saved.id }, include: { customer: { select: { id: true, name: true, email: true } }, events: { orderBy: { createdAt: 'asc' } } } });
      });
      return res.json({ job: safeJob(updated) });
    } catch (error) {
      console.error('Admin labeling job update failed', error);
      return res.status(500).json({ error: 'Unable to update this labeling request.' });
    }
  });

  return router;
}
