import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

export function createAgentWorkQueueRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  router.get('/', async (_req, res) => {
    try {
      const [queued, running, completed, failed, tasks] = await Promise.all([
        prisma.agentTaskRun.count({ where: { agentType: 'work_order_queue', status: 'QUEUED' } }),
        prisma.agentTaskRun.count({ where: { agentType: 'work_order_queue', status: 'RUNNING' } }),
        prisma.agentTaskRun.count({ where: { agentType: 'work_order_queue', status: 'COMPLETED' } }),
        prisma.agentTaskRun.count({ where: { agentType: 'work_order_queue', status: 'FAILED' } }),
        prisma.agentTaskRun.findMany({
          where: { agentType: 'work_order_queue' }, orderBy: { createdAt: 'desc' }, take: 30,
          select: { id: true, taskName: true, status: true, message: true, recordsFetched: true, recordsSaved: true, recordsFailed: true, startedAt: true, completedAt: true, createdAt: true },
        }),
      ]);
      return res.json({ queue: { queued, running, completed, failed }, tasks });
    } catch (error) {
      console.error('Agent work queue status failed', error);
      return res.status(500).json({ error: 'Unable to load the agent work queue.' });
    }
  });

  router.post('/:id/enqueue', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const active = await tx.agentTaskRun.findFirst({
          where: {
            agentType: 'work_order_queue',
            taskName: { startsWith: `work_order:${req.params.id}:` },
            status: { in: ['QUEUED', 'RUNNING'] },
          },
          select: { id: true, status: true },
        });
        if (active) return { conflict: true as const, active };
        const order = await tx.agentWorkOrder.findUnique({ where: { id: req.params.id } });
        if (!order) return { missing: true as const };
        if (order.status !== 'APPROVED') return { invalid: true as const, status: order.status };
        const moved = await tx.agentWorkOrder.updateMany({
          where: { id: order.id, status: 'APPROVED' }, data: { status: 'QUEUED' },
        });
        if (moved.count !== 1) return { invalid: true as const, status: order.status };
        const task = await tx.agentTaskRun.create({
          data: {
            agentName: 'AI Service Delivery Team', agentType: 'work_order_queue',
            taskName: `work_order:${order.id}:attempt:1`, status: 'QUEUED',
            message: 'Approved work order queued for scheduled AI production and independent QA.',
            startedAt: new Date(),
          },
          select: { id: true, status: true, taskName: true },
        });
        await tx.agentWorkOrderEvent.create({
          data: {
            workOrderId: order.id, actorUserId: user.id, eventType: 'QUEUED',
            note: 'Administrator placed the approved work order in the durable production queue. No external delivery or buyer contact.',
          },
        });
        return { queued: true as const, task };
      });
      if ('missing' in result) return res.status(404).json({ error: 'Work order not found.' });
      if ('conflict' in result) return res.status(409).json({ error: 'This work order already has an active queue task.', task: result.active });
      if ('invalid' in result) return res.status(409).json({ error: `Only an APPROVED work order can be queued. Current status: ${result.status}.` });
      return res.status(202).json({ ok: true, task: result.task, message: 'Work order queued. The scheduled production worker will claim it; keep this page open to see status updates.' });
    } catch (error) {
      console.error('Agent work order enqueue failed', error);
      return res.status(500).json({ error: 'Unable to enqueue the approved work order.' });
    }
  });

  return router;
}
