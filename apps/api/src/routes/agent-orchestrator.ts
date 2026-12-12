import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const taskStates = ['DRAFT', 'QUEUED', 'RUNNING', 'BLOCKED', 'NEEDS_APPROVAL', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
type TaskState = typeof taskStates[number];

const createTaskInput = z.object({
  taskName: z.string().trim().min(3).max(180),
  roleName: z.string().trim().min(2).max(120).default('AI Workforce Orchestrator'),
  agentType: z.string().trim().min(2).max(80).default('orchestrated_parent'),
  message: z.string().trim().max(1000).default('Parent task created; specialist assignments may be attached.'),
  input: z.record(z.unknown()).optional(),
  evidenceRefs: z.array(z.string().url().max(1000)).max(30).optional(),
  requiresApproval: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).max(5).default(1),
});
const childInput = z.object({
  assignments: z.array(z.object({
    taskName: z.string().trim().min(3).max(180),
    roleName: z.string().trim().min(2).max(120),
    agentType: z.string().trim().min(2).max(80).default('specialist_child'),
    message: z.string().trim().max(1000).default('Assigned by the workforce orchestrator.'),
    input: z.record(z.unknown()).optional(),
    evidenceRefs: z.array(z.string().url().max(1000)).max(30).optional(),
    dependsOnTaskIds: z.array(z.string().min(1).max(128)).max(20).refine(ids => new Set(ids).size === ids.length, 'Dependency IDs must be unique.').default([]),
    requiresApproval: z.boolean().default(true),
    maxAttempts: z.number().int().min(1).max(5).default(1),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
  })).min(1).max(20),
});
const transitionInput = z.object({
  status: z.enum(taskStates),
  note: z.string().trim().max(2000).default(''),
  evidenceRefs: z.array(z.string().url().max(1000).refine(value => value.startsWith('https://'), 'Evidence references must use HTTPS.')).max(30).optional(),
}).superRefine((value, ctx) => {
  if (value.status === 'COMPLETED') {
    if (value.note.length < 3) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'A completion summary is required.' });
    if (!value.evidenceRefs?.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['evidenceRefs'], message: 'At least one HTTPS acceptance-evidence reference is required to complete a task.' });
  }
});
const approveInput = z.object({
  approved: z.literal(true),
  note: z.string().trim().max(2000).default(''),
});

const allowedTransitions: Record<TaskState, TaskState[]> = {
  DRAFT: ['QUEUED', 'NEEDS_APPROVAL', 'CANCELLED'],
  QUEUED: ['RUNNING', 'BLOCKED', 'NEEDS_APPROVAL', 'CANCELLED'],
  RUNNING: ['COMPLETED', 'FAILED', 'BLOCKED', 'NEEDS_APPROVAL', 'CANCELLED'],
  BLOCKED: ['QUEUED', 'CANCELLED'],
  NEEDS_APPROVAL: ['QUEUED', 'CANCELLED'],
  COMPLETED: [],
  FAILED: ['QUEUED', 'CANCELLED'],
  CANCELLED: [],
};

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function createAgentOrchestratorRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  router.get('/tasks', async (req, res) => {
    try {
      const status = typeof req.query.status === 'string' && taskStates.includes(req.query.status as TaskState)
        ? req.query.status : undefined;
      const [tasks, counts] = await Promise.all([
        prisma.agentTaskRun.findMany({
          where: {
            agentType: { in: ['orchestrated_parent', 'specialist_child'] },
            ...(status ? { status } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true, parentTaskId: true, agentName: true, agentType: true, taskName: true,
            status: true, message: true, assignedRoleName: true, attemptNumber: true, maxAttempts: true,
            approvalStatus: true, blockedReason: true, resultSummary: true, dependsOnTaskIds: true,
            startedAt: true, completedAt: true, createdAt: true,
          },
        }),
        Promise.all(taskStates.map(async state => ({
          status: state,
          count: await prisma.agentTaskRun.count({
            where: { agentType: { in: ['orchestrated_parent', 'specialist_child'] }, status: state },
          }),
        }))),
      ]);
      return res.json({ source: 'live_database', tasks, counts });
    } catch (error) {
      console.error('Agent orchestrator task list failed', error);
      return res.status(500).json({ error: 'Unable to load orchestrated tasks.' });
    }
  });

  router.get('/tasks/:id', async (req, res) => {
    try {
      const task = await prisma.agentTaskRun.findUnique({
        where: { id: req.params.id },
        include: {
          childTasks: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true, taskName: true, agentName: true, assignedRoleName: true, status: true,
              approvalStatus: true, attemptNumber: true, maxAttempts: true, dependsOnTaskIds: true,
              blockedReason: true, resultSummary: true, createdAt: true, completedAt: true,
            },
          },
          events: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!task || !['orchestrated_parent', 'specialist_child'].includes(task.agentType)) {
        return res.status(404).json({ error: 'Orchestrated task not found.' });
      }
      return res.json({ task });
    } catch (error) {
      console.error('Agent orchestrator task detail failed', error);
      return res.status(500).json({ error: 'Unable to load task details.' });
    }
  });

  router.post('/tasks', async (req, res) => {
    const parsed = createTaskInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a valid parent task.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const data = parsed.data;
      const task = await prisma.$transaction(async tx => {
        const created = await tx.agentTaskRun.create({
          data: {
            agentName: data.roleName,
            agentType: data.agentType,
            taskName: data.taskName,
            status: 'DRAFT',
            message: data.message,
            assignedRoleName: data.roleName,
            approvalStatus: data.requiresApproval ? 'REQUIRED' : 'NOT_REQUIRED',
            maxAttempts: data.maxAttempts,
            ...(data.input ? { input: data.input as any } : {}),
            ...(data.evidenceRefs ? { evidenceRefs: data.evidenceRefs as any } : {}),
          },
        });
        await tx.agentTaskEvent.create({
          data: {
            taskId: created.id, actorRole: 'admin', eventType: 'TASK_CREATED',
            note: data.message || 'Parent task created.',
            payload: { createdByUserId: user.id, requiresApproval: data.requiresApproval } as any,
          },
        });
        return created;
      });
      return res.status(201).json({ ok: true, task });
    } catch (error) {
      console.error('Agent orchestrator parent task creation failed', error);
      return res.status(500).json({ error: 'Unable to create the parent task.' });
    }
  });

  router.post('/tasks/:id/children', async (req, res) => {
    const parsed = childInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide valid specialist assignments.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const parent = await prisma.agentTaskRun.findUnique({ where: { id: req.params.id } });
      if (!parent || !['orchestrated_parent', 'specialist_child'].includes(parent.agentType)) {
        return res.status(404).json({ error: 'Parent task not found.' });
      }
      if (['COMPLETED', 'CANCELLED'].includes(parent.status)) {
        return res.status(409).json({ error: 'Cannot add assignments to a terminal parent task.' });
      }
      const requestedDependencies = [...new Set(parsed.data.assignments.flatMap(item => item.dependsOnTaskIds))];
      const existingDependencies = requestedDependencies.length
        ? await prisma.agentTaskRun.findMany({
            where: { id: { in: requestedDependencies }, parentTaskId: parent.id },
            select: { id: true },
          })
        : [];
      if (existingDependencies.length !== requestedDependencies.length) {
        return res.status(400).json({ error: 'Dependencies must reference existing specialist siblings under this parent task.' });
      }
      const created = await prisma.$transaction(async tx => {
        const rows = [];
        for (const assignment of parsed.data.assignments) {
          const approvalStatus = assignment.requiresApproval ? 'REQUIRED' : 'NOT_REQUIRED';
          const child = await tx.agentTaskRun.create({
            data: {
              parentTaskId: parent.id,
              agentName: assignment.roleName,
              assignedRoleName: assignment.roleName,
              agentType: 'specialist_child',
              taskName: assignment.taskName,
              status: assignment.requiresApproval ? 'NEEDS_APPROVAL' : 'DRAFT',
              message: assignment.message,
              approvalStatus,
              maxAttempts: assignment.maxAttempts,
              dependsOnTaskIds: assignment.dependsOnTaskIds as any,
              ...(assignment.input ? { input: assignment.input as any } : {}),
              ...(assignment.evidenceRefs ? { evidenceRefs: assignment.evidenceRefs as any } : {}),
              ...(assignment.idempotencyKey ? { idempotencyKey: assignment.idempotencyKey } : {}),
            },
          });
          await tx.agentTaskEvent.create({
            data: {
              taskId: child.id, actorRole: 'orchestrator', eventType: 'SPECIALIST_ASSIGNED',
              note: assignment.message,
              payload: { parentTaskId: parent.id, assignedRoleName: assignment.roleName, createdByUserId: user.id } as any,
            },
          });
          rows.push(child);
        }
        await tx.agentTaskEvent.create({
          data: {
            taskId: parent.id, actorRole: 'orchestrator', eventType: 'CHILD_TASKS_ASSIGNED',
            note: `${rows.length} specialist task(s) assigned.`,
            payload: { childTaskIds: rows.map(row => row.id), createdByUserId: user.id } as any,
          },
        });
        return rows;
      });
      return res.status(201).json({ ok: true, parentTaskId: parent.id, assignments: created });
    } catch (error: any) {
      if (error?.code === 'P2002') return res.status(409).json({ error: 'An assignment with that idempotency key already exists.' });
      console.error('Agent orchestrator assignment failed', error);
      return res.status(500).json({ error: 'Unable to create specialist assignments.' });
    }
  });

  router.post('/tasks/:id/approve', async (req, res) => {
    const parsed = approveInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Explicit approval is required.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const task = await tx.agentTaskRun.findUnique({ where: { id: req.params.id } });
        if (!task || !['orchestrated_parent', 'specialist_child'].includes(task.agentType)) return { kind: 'missing' as const };
        if (task.approvalStatus !== 'REQUIRED' || !['DRAFT', 'NEEDS_APPROVAL'].includes(task.status)) {
          return { kind: 'invalid' as const };
        }
        const updated = await tx.agentTaskRun.update({
          where: { id: task.id },
          data: { approvalStatus: 'APPROVED', status: 'QUEUED', blockedReason: null },
        });
        await tx.agentTaskEvent.create({
          data: {
            taskId: task.id, actorRole: 'admin', eventType: 'APPROVAL_GRANTED',
            note: parsed.data.note || 'Administrator approved this task for internal queueing.',
            payload: { approvedByUserId: user.id } as any,
          },
        });
        return { kind: 'approved' as const, task: updated };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Orchestrated task not found.' });
      if (result.kind === 'invalid') return res.status(409).json({ error: 'Task is not awaiting approval.' });
      return res.json({ ok: true, task: result.task });
    } catch (error) {
      console.error('Agent orchestrator approval failed', error);
      return res.status(500).json({ error: 'Unable to approve task.' });
    }
  });

  router.post('/tasks/:id/transition', async (req, res) => {
    const parsed = transitionInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a valid task state.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const task = await tx.agentTaskRun.findUnique({ where: { id: req.params.id } });
        if (!task || !['orchestrated_parent', 'specialist_child'].includes(task.agentType)) return { kind: 'missing' as const };
        const current = task.status as TaskState;
        const target = parsed.data.status;
        if (!taskStates.includes(current) || !allowedTransitions[current].includes(target)) {
          return { kind: 'invalid' as const, current };
        }
        if (target === 'RUNNING') {
          if (task.approvalStatus === 'REQUIRED' || task.approvalStatus === 'PENDING') {
            return { kind: 'approval' as const };
          }
          if (task.approvalStatus !== 'APPROVED' && task.approvalStatus !== 'NOT_REQUIRED') {
            return { kind: 'approval' as const };
          }
          const dependencyIds = asStringArray(task.dependsOnTaskIds);
          if (dependencyIds.length) {
            const dependencies = await tx.agentTaskRun.findMany({
              where: { id: { in: dependencyIds } }, select: { id: true, status: true },
            });
            if (dependencies.length !== dependencyIds.length || dependencies.some(item => item.status !== 'COMPLETED')) {
              return { kind: 'dependencies' as const };
            }
          }
        }
        if (target === 'QUEUED' && current === 'FAILED' && task.attemptNumber >= task.maxAttempts) {
          return { kind: 'retry_limit' as const };
        }
        const updated = await tx.agentTaskRun.update({
          where: { id: task.id },
          data: {
            status: target,
            ...(target === 'FAILED' || target === 'BLOCKED' || target === 'NEEDS_APPROVAL' ? { blockedReason: parsed.data.note || target } : {}),
            ...(target === 'COMPLETED' ? { completedAt: new Date(), resultSummary: parsed.data.note, evidenceRefs: parsed.data.evidenceRefs as any } : {}),
            ...(target === 'RUNNING' ? { blockedReason: null, completedAt: null } : {}),
            ...(target === 'QUEUED' && current === 'FAILED' ? { attemptNumber: { increment: 1 }, completedAt: null } : {}),
          },
        });
        await tx.agentTaskEvent.create({
          data: {
            taskId: task.id, actorRole: 'admin', eventType: `STATUS_${target}`,
            note: parsed.data.note || `Task moved from ${current} to ${target}.`,
            payload: { from: current, to: target, changedByUserId: user.id, ...(target === 'COMPLETED' ? { evidenceRefs: parsed.data.evidenceRefs } : {}) } as any,
          },
        });
        return { kind: 'updated' as const, task: updated };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Orchestrated task not found.' });
      if (result.kind === 'invalid') return res.status(409).json({ error: `Transition from ${result.current} is not allowed.` });
      if (result.kind === 'approval') return res.status(409).json({ error: 'Task must be explicitly approved before it can start.' });
      if (result.kind === 'dependencies') return res.status(409).json({ error: 'All dependency tasks must be completed before this task can start.' });
      if (result.kind === 'retry_limit') return res.status(409).json({ error: 'The configured retry limit has been reached.' });
      return res.json({ ok: true, task: result.task, execution: 'state_recorded_only' });
    } catch (error) {
      console.error('Agent orchestrator transition failed', error);
      return res.status(500).json({ error: 'Unable to transition task.' });
    }
  });

  return router;
}
