import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };
const confidence = z.enum(['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN']);
const containerInput = z.object({
  containerNumber: z.string().trim().min(4).max(24),
  sealNumber: z.string().trim().max(80).default(''),
  containerOwner: z.string().trim().max(180).default(''),
  operator: z.string().trim().max(180).default(''),
  sizeType: z.string().trim().max(40).default(''),
});
const caseInput = z.object({
  title: z.string().trim().min(4).max(180),
  billOfLading: z.string().trim().max(100).default(''),
  shipper: z.string().trim().max(180).default(''),
  consignee: z.string().trim().max(180).default(''),
  cargo: z.string().trim().max(240).default(''),
  hsCode: z.string().trim().max(32).default(''),
  batchNumber: z.string().trim().max(100).default(''),
  vessel: z.string().trim().max(120).default(''),
  voyage: z.string().trim().max(80).default(''),
  origin: z.string().trim().max(180).default(''),
  portOfLoading: z.string().trim().max(180).default(''),
  destination: z.string().trim().max(180).default(''),
  arrivalDate: z.string().trim().max(40).default(''),
  containers: z.array(containerInput).max(100).default([]),
  scopeNotes: z.string().trim().max(4000).default(''),
});
const eventInput = z.object({
  category: z.enum(['IDENTITY','MOVEMENT','CARGO','CUSTODY_TRANSFER','INSPECTION_REPAIR','CLEANING','FLEXITANK_RECOVERY','WASTE_DISPOSITION','DOCUMENT','OTHER']),
  title: z.string().trim().min(3).max(220),
  eventDate: z.string().trim().max(40).default(''),
  company: z.string().trim().max(180).default(''),
  location: z.string().trim().max(220).default(''),
  reference: z.string().trim().max(180).default(''),
  sourceName: z.string().trim().max(180).default(''),
  sourceUrl: z.string().trim().url().max(1500).refine(v => v.startsWith('https://'), 'Evidence links must use HTTPS.').optional().or(z.literal('')),
  confidence: confidence.default('UNCONFIRMED'),
  details: z.string().trim().min(5).max(5000),
});
export function createShippingContainerRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth, (req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    next();
  });
  router.get('/cases', async (_req, res) => {
    try {
      const cases = await prisma.agentTaskRun.findMany({
        where: { agentType: 'shipping_container_case' },
        orderBy: { createdAt: 'desc' }, take: 50,
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', cases });
    } catch (error) {
      console.error('Shipping container cases load failed', error);
      return res.status(500).json({ error: 'Unable to load shipping container cases.' });
    }
  });
  router.post('/cases', async (req, res) => {
    const parsed = caseInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a case title and valid shipment details.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const created = await prisma.agentTaskRun.create({
        data: {
          agentName: 'Shipping Container Intelligence Node',
          agentType: 'shipping_container_case',
          taskName: parsed.data.title,
          status: 'ACTIVE',
          message: 'Container trace opened. Record each movement, custody change, inspection, cleaning, and recovery with source-backed evidence.',
          assignedRoleName: 'Freight & Container Intelligence',
          approvalStatus: 'NOT_REQUIRED',
          input: { ...parsed.data, createdByUserId: user.id, recordVersion: 1 } as any,
        },
        include: { events: true },
      });
      return res.status(201).json({ ok: true, researchCase: created });
    } catch (error) {
      console.error('Shipping container case create failed', error);
      return res.status(500).json({ error: 'Unable to create shipping container case.' });
    }
  });
  router.post('/cases/:id/events', async (req, res) => {
    const parsed = eventInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide an event category, title, and details.', details: parsed.error.flatten() });
    try {
      const researchCase = await prisma.agentTaskRun.findFirst({
        where: { id: req.params.id, agentType: 'shipping_container_case' }, select: { id: true },
      });
      if (!researchCase) return res.status(404).json({ error: 'Shipping container case not found.' });
      const event = await prisma.agentTaskEvent.create({
        data: {
          taskId: researchCase.id,
          actorRole: 'Shipping Container Intelligence Node',
          eventType: 'CONTAINER_TRACE_EVENT',
          note: parsed.data.title,
          payload: { ...parsed.data, recordedAt: new Date().toISOString() } as any,
        },
      });
      await prisma.agentTaskRun.update({ where: { id: researchCase.id }, data: { recordsSaved: { increment: 1 } } });
      return res.status(201).json({ ok: true, event });
    } catch (error) {
      console.error('Shipping container event save failed', error);
      return res.status(500).json({ error: 'Unable to save container trace event.' });
    }
  });
  return router;
}
