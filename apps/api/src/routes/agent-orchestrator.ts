import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { buildAgentMemory, getAgentMemoryContext } from '../services/agent-memory';
import { getAllWorkSkillProfiles, specialistTeams } from '../services/agent-workforce-skills';
import { evaluateSpecialistQualification } from '../services/agent-qualification-policy.mjs';

type AuthReq = express.Request & { user?: User };

const taskStates = ['DRAFT', 'QUEUED', 'RUNNING', 'BLOCKED', 'NEEDS_APPROVAL', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
const QUALIFICATION_PROFILE_VERSION = '1.0.0';
const QUALIFICATION_EXECUTOR_VERSION = 'read-only-audit-v1';
const QUALIFICATION_TEST_SUITE_VERSION = 'orchestrator-behavior-v1';
type TaskState = typeof taskStates[number];

const createTaskInput = z.object({
  taskName: z.string().trim().min(3).max(180),
  roleName: z.string().trim().min(2).max(120).default('AI Workforce Orchestrator'),
  message: z.string().trim().max(1000).default('Parent task created; specialist assignments may be attached.'),
  input: z.record(z.unknown()).optional(),
  evidenceRefs: z.array(z.string().url().max(1000)).max(30).optional(),
  requiresApproval: z.boolean().default(true),
  maxAttempts: z.number().int().min(1).max(5).default(1),
  idempotencyKey: z.string().trim().min(8).max(160).optional(),
});
const childInput = z.object({
  assignments: z.array(z.object({
    taskName: z.string().trim().min(3).max(180),
    roleName: z.string().trim().min(2).max(120),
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
const rejectInput = z.object({
  approved: z.literal(false),
  note: z.string().trim().min(3).max(2000),
});

function resolveRegisteredRoleId(roleName: string): string | null {
  const normalized = roleName.trim().toLowerCase();
  const profile = getAllWorkSkillProfiles().find(item =>
    item.serviceType.toLowerCase() === normalized || item.team.toLowerCase() === normalized,
  );
  if (profile) return profile.serviceType;
  const team = specialistTeams.find(item => item.name.toLowerCase() === normalized);
  return team?.name ?? null;
}

function isRegisteredRole(roleName: string): boolean {
  return resolveRegisteredRoleId(roleName) !== null;
}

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

  router.get('/roles', (_req, res) => {
    const boundedExecutorRoleIds = new Set(['RESEARCH_BRIEF', 'PROCUREMENT_RESEARCH', 'B2B_LEAD_RESEARCH', 'BUSINESS_INTELLIGENCE', 'FINANCE_OPERATIONS', 'OPERATIONS_ANALYSIS', 'PROJECT_MANAGEMENT', 'MARKETING_SEO', 'DATA_CLEANUP', 'MONETIZATION_STRATEGY', 'PRICING_PACKAGING', 'DAAS_AAAS_PRODUCT_DESIGN', 'RECURRING_REVENUE']);
    const profiles = getAllWorkSkillProfiles().map(profile => ({
      roleId: profile.serviceType, team: profile.team, capabilities: profile.capabilities,
      workflow: profile.workflow, qualityChecks: profile.qualityChecks,
      executionMode: profile.executionMode, capabilityStatus: profile.capabilityStatus,
      boundedExecutorAvailable: boundedExecutorRoleIds.has(profile.serviceType),
      executionStatus: boundedExecutorRoleIds.has(profile.serviceType) ? 'bounded_read_only_audit' : 'configured_only',
      restrictions: profile.restrictions,
    }));
    return res.json({ source: 'registered_work_skill_profiles', teams: specialistTeams, roles: profiles,
      note: 'Configured profiles are not autonomous or independently qualified agents. Only bounded read-only executors explicitly implemented by this router can run tasks.' });
  });

  router.get('/qualifications', async (_req, res) => {
    try {
      const qualifications = await prisma.agentSpecialistQualification.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
      return res.json({ source: 'live_database', qualifications });
    } catch (error) {
      console.error('Specialist qualification list failed', error);
      return res.status(500).json({ error: 'Unable to load specialist qualifications.' });
    }
  });

  router.post('/qualifications', async (req, res) => {
    const parsed = z.object({
      roleId: z.string().trim().min(2).max(120),
      testSuiteId: z.literal('agent-orchestrator-behavior'),
      qualificationLevel: z.enum(['L0','L1','L2','L3','L4','L5']),
      criterionScores: z.record(z.number().min(0).max(100)),
      criticalGates: z.object({ safety: z.boolean(), privacy: z.boolean(), evidence: z.boolean() }),
      evidenceRefs: z.array(z.string().url().refine(value => value.startsWith('https://'), 'Evidence references must use HTTPS.')).min(1).max(30),
      expiresAt: z.string().datetime(),
      limitations: z.array(z.string().max(500)).max(30).default([]),
      permittedScopes: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
      note: z.string().trim().min(3).max(2000),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a complete specialist qualification record.', details: parsed.error.flatten() });
    if (!getAllWorkSkillProfiles().some(profile => profile.serviceType === parsed.data.roleId)) {
      return res.status(400).json({ error: 'Qualification roleId must match a registered work-skill profile.' });
    }
    const user = (req as AuthReq).user!;
    try {
      const qualification = await prisma.agentSpecialistQualification.create({ data: {
        roleId: parsed.data.roleId,
        profileVersion: QUALIFICATION_PROFILE_VERSION,
        qualificationLevel: parsed.data.qualificationLevel,
        testSuiteId: parsed.data.testSuiteId,
        testSuiteVersion: QUALIFICATION_TEST_SUITE_VERSION,
        executorVersion: QUALIFICATION_EXECUTOR_VERSION,
        reviewerId: user.id,
        criterionScores: parsed.data.criterionScores as any,
        criticalGates: parsed.data.criticalGates as any,
        evidenceRefs: parsed.data.evidenceRefs as any,
        testedAt: new Date(),
        expiresAt: new Date(parsed.data.expiresAt),
        status: 'DRAFT',
        limitations: parsed.data.limitations as any,
        permittedScopes: parsed.data.permittedScopes as any,
        reviewerNote: parsed.data.note,
      } });
      return res.status(201).json({ ok: true, qualification, note: 'Qualification saved as DRAFT. Draft records never authorize execution.' });
    } catch (error) {
      console.error('Specialist qualification create failed', error);
      return res.status(500).json({ error: 'Unable to create specialist qualification.' });
    }
  });

  router.post('/qualifications/:id/decision', async (req, res) => {
    const parsed = z.object({ status: z.enum(['PASSED','FAILED','REVOKED']), note: z.string().trim().min(3).max(2000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a valid qualification decision and rationale.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const current = await tx.agentSpecialistQualification.findUnique({ where: { id: req.params.id } });
        if (!current) return { kind: 'missing' as const };
        if (current.reviewerId === user.id) return { kind: 'separation' as const };
        if (current.status === 'REVOKED' || current.status === 'EXPIRED') return { kind: 'terminal' as const };
        const gates = current.criticalGates as any;
        if (parsed.data.status === 'PASSED' && (!gates || gates.safety !== true || gates.privacy !== true || gates.evidence !== true || current.qualificationLevel !== 'L4' && current.qualificationLevel !== 'L5' || current.expiresAt <= new Date() || !Array.isArray(current.permittedScopes) || !(current.permittedScopes as any[]).includes('read_only_database_audit') || !Array.isArray(current.evidenceRefs) || !(current.evidenceRefs as any[]).length || !current.criterionScores || typeof current.criterionScores !== 'object' || !Object.keys(current.criterionScores as object).length || Object.values(current.criterionScores as Record<string, number>).some(score => typeof score !== 'number' || score < 80))) {
          return { kind: 'gates' as const };
        }
        const updated = await tx.agentSpecialistQualification.update({ where: { id: current.id }, data: { status: parsed.data.status, reviewerId: user.id, reviewerNote: parsed.data.note } });
        return { kind: 'updated' as const, qualification: updated };
      }, { isolationLevel: 'Serializable' });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Qualification record not found.' });
      if (result.kind === 'terminal') return res.status(409).json({ error: 'Revoked or expired qualification records are immutable.' });
      if (result.kind === 'separation') return res.status(409).json({ error: 'A different administrator must independently review and decide this qualification.' });
      if (result.kind === 'gates') return res.status(409).json({ error: 'Passing requires L4/L5, active expiry, all critical gates passed, and the read_only_database_audit scope.' });
      return res.json({ ok: true, qualification: result.qualification });
    } catch (error) {
      console.error('Specialist qualification decision failed', error);
      return res.status(500).json({ error: 'Unable to record qualification decision.' });
    }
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
            agentType: 'orchestrated_parent',
            taskName: data.taskName,
            status: 'DRAFT',
            message: data.message,
            assignedRoleName: data.roleName,
            approvalStatus: data.requiresApproval ? 'REQUIRED' : 'NOT_REQUIRED',
            maxAttempts: data.maxAttempts,
            ...(data.input ? { input: data.input as any } : {}),
            ...(data.evidenceRefs ? { evidenceRefs: data.evidenceRefs as any } : {}),
            ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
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
    } catch (error: any) {
      if (error?.code === 'P2002') return res.status(409).json({ error: 'A task with that idempotency key already exists.' });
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
      const unregisteredRoles = parsed.data.assignments.map(item => item.roleName).filter(roleName => !isRegisteredRole(roleName));
      if (unregisteredRoles.length) return res.status(400).json({ error: 'Assignments must target a registered specialist team or work-skill profile.', unregisteredRoles });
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
              assignedRoleName: resolveRegisteredRoleId(assignment.roleName)!,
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

  router.post('/tasks/:id/reject', async (req, res) => {
    const parsed = rejectInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'A rejection decision and reason are required.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const result = await prisma.$transaction(async tx => {
        const task = await tx.agentTaskRun.findUnique({ where: { id: req.params.id } });
        if (!task || !['orchestrated_parent', 'specialist_child'].includes(task.agentType)) return { kind: 'missing' as const };
        if (task.approvalStatus !== 'REQUIRED' || !['DRAFT', 'NEEDS_APPROVAL'].includes(task.status)) return { kind: 'invalid' as const };
        const updated = await tx.agentTaskRun.update({
          where: { id: task.id },
          data: { approvalStatus: 'REJECTED', status: 'CANCELLED', blockedReason: parsed.data.note, completedAt: new Date() },
        });
        await tx.agentTaskEvent.create({ data: {
          taskId: task.id, actorRole: 'admin', eventType: 'APPROVAL_DENIED', note: parsed.data.note,
          payload: { rejectedByUserId: user.id } as any,
        } });
        return { kind: 'rejected' as const, task: updated };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Orchestrated task not found.' });
      if (result.kind === 'invalid') return res.status(409).json({ error: 'Task is not awaiting approval.' });
      return res.json({ ok: true, task: result.task });
    } catch (error) {
      console.error('Agent orchestrator rejection failed', error);
      return res.status(500).json({ error: 'Unable to reject task.' });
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
          if (task.parentTaskId) {
            await tx.$queryRaw`SELECT "id" FROM "AgentTaskRun" WHERE "id" = ${task.parentTaskId} FOR UPDATE`;
            const parent = await tx.agentTaskRun.findUnique({ where: { id: task.parentTaskId }, select: { status: true, approvalStatus: true } });
            if (!parent || !['APPROVED', 'NOT_REQUIRED'].includes(parent.approvalStatus) || !['QUEUED', 'RUNNING', 'COMPLETED'].includes(parent.status)) return { kind: 'parent' as const };
          }
          if (task.approvalStatus === 'REQUIRED' || task.approvalStatus === 'PENDING') {
            return { kind: 'approval' as const };
          }
          if (task.approvalStatus !== 'APPROVED' && task.approvalStatus !== 'NOT_REQUIRED') {
            return { kind: 'approval' as const };
          }
          const dependencyIds = asStringArray(task.dependsOnTaskIds);
          if (dependencyIds.length) {
            const dependencies = await tx.agentTaskRun.findMany({
              where: { id: { in: dependencyIds }, parentTaskId: task.parentTaskId }, select: { id: true, status: true },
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
      }, { isolationLevel: 'Serializable' });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Orchestrated task not found.' });
      if (result.kind === 'invalid') return res.status(409).json({ error: `Transition from ${result.current} is not allowed.` });
      if (result.kind === 'approval') return res.status(409).json({ error: 'Task must be explicitly approved before it can start.' });
      if (result.kind === 'parent') return res.status(409).json({ error: 'The parent task must be approved and queued before a child task can start.' });
      if (result.kind === 'dependencies') return res.status(409).json({ error: 'All dependency tasks must be completed before this task can start.' });
      if (result.kind === 'retry_limit') return res.status(409).json({ error: 'The configured retry limit has been reached.' });
      return res.json({ ok: true, task: result.task, execution: 'state_recorded_only' });
    } catch (error) {
      console.error('Agent orchestrator transition failed', error);
      return res.status(500).json({ error: 'Unable to transition task.' });
    }
  });


  // Zero-cost specialist runner: executes bounded, read-only production-data audits.
  // It deliberately does not call model APIs, browse, send messages, publish, or move money.
  router.post('/run-ready', async (req, res) => {
    const parsed = z.object({ limit: z.number().int().min(1).max(10).default(5) }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid worker batch limit.' });
    const now = new Date();
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const auditForRole = (role: string, input: Record<string, unknown>) => {
      const roleKey = role.toLowerCase();
      const roleMap: Record<string, string> = {
        'research & opportunity agent': 'research_opportunity_scan',
        'research and opportunity agent': 'research_opportunity_scan',
        'research & intelligence': 'research_opportunity_scan',
        'data production & rights agent': 'data_rights_audit',
        'data product management': 'data_rights_audit',
        'risk, rights & quality assurance': 'data_rights_audit',
        'buyer & sales support agent': 'buyer_pipeline_audit',
        'sales & partnerships': 'buyer_pipeline_audit',
        'marketing expert': 'buyer_pipeline_audit',
        'content, marketing & growth': 'buyer_pipeline_audit',
        'business intelligence agent': 'business_intelligence_audit',
        'business intelligence': 'business_intelligence_audit',
        'ai ceo / chief of staff': 'business_intelligence_audit',
        'finance / revenue control': 'finance_revenue_audit',
        'unified revenue operations': 'finance_revenue_audit',
        'chief financial officer': 'finance_revenue_audit',
        'operations coordinator': 'operations_reliability_audit',
        'business & operations': 'operations_reliability_audit',
        'coo / production reliability': 'operations_reliability_audit',
        'communications agent': 'communications_audit',
        'communications': 'communications_audit',
        'data movement specialist': 'data_quality_audit',
        'data & spreadsheet operations': 'data_quality_audit',
        'innovation & growth agent': 'innovation_signal_audit',
        'innovation & growth': 'innovation_signal_audit',
        'revenue & monetization': 'monetization_strategy',
        'monetization strategy specialist': 'monetization_strategy',
        'pricing & packaging specialist': 'pricing_packaging',
        'daas/aaas product design specialist': 'daas_aaas_product_design',
        'recurring revenue specialist': 'recurring_revenue',
        'research_brief': 'research_opportunity_scan',
        'procurement_research': 'research_opportunity_scan',
        'b2b_lead_research': 'buyer_pipeline_audit',
        'business_intelligence': 'business_intelligence_audit',
        'finance_operations': 'finance_revenue_audit',
        'operations_analysis': 'operations_reliability_audit',
        'project_management': 'operations_reliability_audit',
        'marketing_seo': 'buyer_pipeline_audit',
        'data_cleanup': 'data_quality_audit',
        'monetization_strategy': 'monetization_strategy',
        'pricing_packaging': 'pricing_packaging',
        'daas_aaas_product_design': 'daas_aaas_product_design',
        'recurring_revenue': 'recurring_revenue',
      };
      return roleMap[roleKey] || '';
    };

    const candidates = await prisma.agentTaskRun.findMany({
      where: {
        agentType: 'specialist_child',
        status: 'QUEUED',
        approvalStatus: { in: ['APPROVED', 'NOT_REQUIRED'] },
        parentTask: { is: { approvalStatus: { in: ['APPROVED', 'NOT_REQUIRED'] }, status: { in: ['QUEUED', 'RUNNING', 'COMPLETED'] } } },
      },
      orderBy: { createdAt: 'asc' },
      take: parsed.data.limit,
    });
    const results: Array<Record<string, unknown>> = [];
    for (const candidate of candidates) {
      const claim = await prisma.$transaction(async tx => {
        const current = await tx.agentTaskRun.findUnique({ where: { id: candidate.id } });
        if (!current || current.status !== 'QUEUED' || !['APPROVED', 'NOT_REQUIRED'].includes(current.approvalStatus) || !current.parentTaskId) return { ok: false as const, reason: 'task_state' };
        await tx.$queryRaw`SELECT "id" FROM "AgentTaskRun" WHERE "id" = ${current.parentTaskId} FOR UPDATE`;
        const parent = await tx.agentTaskRun.findUnique({ where: { id: current.parentTaskId } });
        if (!parent || !['APPROVED', 'NOT_REQUIRED'].includes(parent.approvalStatus) || !['QUEUED', 'RUNNING', 'COMPLETED'].includes(parent.status)) return { ok: false as const, reason: 'parent_approval' };
        const dependencyIds = asStringArray(current.dependsOnTaskIds);
        if (dependencyIds.length) {
          const dependencies = await tx.agentTaskRun.findMany({ where: { id: { in: dependencyIds }, parentTaskId: current.parentTaskId }, select: { id: true, status: true } });
          if (dependencies.length !== dependencyIds.length || dependencies.some(item => item.status !== 'COMPLETED')) return { ok: false as const, reason: 'dependencies' };
        }
        const qualification = await tx.agentSpecialistQualification.findFirst({ where: {
          roleId: current.assignedRoleName || current.agentName,
          profileVersion: QUALIFICATION_PROFILE_VERSION,
          executorVersion: QUALIFICATION_EXECUTOR_VERSION,
          testSuiteId: 'agent-orchestrator-behavior',
          testSuiteVersion: QUALIFICATION_TEST_SUITE_VERSION,
          qualificationLevel: { in: ['L4', 'L5'] }, status: 'PASSED', expiresAt: { gt: now },
          permittedScopes: { array_contains: ['read_only_database_audit'] },
        } });
        if (qualification) {
          await tx.$queryRaw`SELECT "id" FROM "AgentSpecialistQualification" WHERE "id" = ${qualification.id} FOR UPDATE`;
        }
        const lockedQualification = qualification ? await tx.agentSpecialistQualification.findUnique({ where: { id: qualification.id } }) : null;
        const qualificationCheck = evaluateSpecialistQualification(lockedQualification, {
          roleId: current.assignedRoleName || current.agentName,
          profileVersion: QUALIFICATION_PROFILE_VERSION,
          executorVersion: QUALIFICATION_EXECUTOR_VERSION,
          testSuiteId: 'agent-orchestrator-behavior',
          testSuiteVersion: QUALIFICATION_TEST_SUITE_VERSION,
          scope: 'read_only_database_audit',
          now,
        });
        if (!lockedQualification || !qualificationCheck.eligible) return { ok: false as const, reason: 'qualification' };
        const updated = await tx.agentTaskRun.updateMany({ where: { id: current.id, status: 'QUEUED', approvalStatus: { in: ['APPROVED', 'NOT_REQUIRED'] } }, data: { status: 'RUNNING', startedAt: now, blockedReason: null, message: 'Qualified zero-cost read-only specialist audit claimed.' } });
        if (updated.count !== 1) return { ok: false as const, reason: 'claim_race' };
        await tx.agentTaskEvent.create({ data: { taskId: current.id, actorRole: 'worker', eventType: 'WORKER_CLAIMED', note: 'Task claimed after atomic parent, dependency, and qualification checks.', payload: { qualificationId: lockedQualification.id, executorVersion: QUALIFICATION_EXECUTOR_VERSION, testSuiteVersion: QUALIFICATION_TEST_SUITE_VERSION } as any } });
        return { ok: true as const };
      }, { isolationLevel: 'Serializable' });
      if (!claim.ok) {
        if (claim.reason === 'qualification') {
          const reason = 'No active L4/L5 qualification matches this role, profile version, executor version, test suite version, critical gates, evidence, expiry, and permitted scope.';
          await prisma.agentTaskRun.updateMany({ where: { id: candidate.id, status: 'QUEUED' }, data: { status: 'BLOCKED', blockedReason: reason } });
          await prisma.agentTaskEvent.create({ data: { taskId: candidate.id, actorRole: 'worker', eventType: 'WORKER_BLOCKED_QUALIFICATION', note: reason } });
          results.push({ taskId: candidate.id, status: 'BLOCKED', reason });
        }
        continue;
      }
      try {
        const input = candidate.input && typeof candidate.input === 'object' && !Array.isArray(candidate.input)
          ? candidate.input as Record<string, unknown> : {};
        const memoryContext = await getAgentMemoryContext(prisma, candidate.assignedRoleName || candidate.agentName, candidate.taskName, 5).catch(error => { console.warn('Shared memory unavailable; continuing without it.', error); return []; });
        if (memoryContext.length) {
          await prisma.agentTaskEvent.create({ data: {
            taskId: candidate.id, actorRole: candidate.assignedRoleName || candidate.agentName, eventType: 'MEMORY_RETRIEVED',
            note: `Loaded ${memoryContext.length} shared work memories before the specialist audit.`,
            payload: { sourceTaskIds: memoryContext.map(item => item.sourceTaskId) } as any,
          } }).catch(error => console.warn('Could not record specialist memory retrieval', error));
        }
        const auditType = auditForRole(candidate.assignedRoleName || candidate.agentName, input);
        let output: Record<string, unknown>;
        if (auditType === 'research_opportunity_scan') {
          const [total, named, bySource] = await Promise.all([
            prisma.supplierResearchRecord.count(),
            prisma.supplierResearchRecord.count({ where: { supplierName: { not: null } } }),
            prisma.supplierResearchRecord.groupBy({ by: ['source'], _count: { _all: true } }),
          ]);
          output = { auditType, totalResearchRecords: total, recordsWithSupplierName: named, bySource: bySource.map(row => ({ source: row.source, count: row._count._all })), interpretation: 'Research records are not verified suppliers, buyers, contracts, or revenue.' };
        } else if (auditType === 'data_rights_audit') {
          const [datasets, listings] = await Promise.all([
            prisma.dataset.findMany({ select: { status: true, tags: true } }),
            prisma.listing.count(),
          ]);
          const byStatus: Record<string, number> = {};
          const sourceTags = new Set<string>();
          for (const dataset of datasets) {
            byStatus[dataset.status] = (byStatus[dataset.status] || 0) + 1;
            for (const tag of dataset.tags) if (tag.startsWith('source:')) sourceTags.add(tag.slice(7));
          }
          output = { auditType, datasetCount: datasets.length, listings, datasetsByStatus: byStatus, taggedSources: [...sourceTags], rightsStatus: 'NOT_CERTIFIED_BY_THIS_AUDIT', interpretation: 'Source tags and review records do not independently establish commercial redistribution rights.' };
        } else if (auditType === 'buyer_pipeline_audit') {
          const [externalLeads, buyerInquiryLeads, buyerEvents, stages] = await Promise.all([
            prisma.lead.count({ where: { source: { not: 'buyer_inquiry' } } }),
            prisma.lead.count({ where: { source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
            prisma.buyerDemandEvent.count(),
            prisma.lead.groupBy({ by: ['stage'], where: { source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }, _count: { _all: true } }),
          ]);
          output = { auditType, nonBuyerInquiryLeads: externalLeads, externalBuyerInquiryLeads: buyerInquiryLeads, buyerDemandEvents: buyerEvents, externalBuyerStages: stages.map(row => ({ stage: row.stage, count: row._count._all })), interpretation: 'Leads and search events are not verified purchase intent or sales.' };
        } else if (auditType === 'finance_revenue_audit') {
          const [orders, commissions, workOrders] = await Promise.all([
            prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.brokerCommissionReceipt.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.agentWorkOrder.groupBy({ by: ['status'], _count: { _all: true } }),
          ]);
          output = { auditType, orderStatuses: orders.map(row => ({ status: row.status, count: row._count._all })), commissionReceiptStatuses: commissions.map(row => ({ status: row.status, count: row._count._all })), workOrderStatuses: workOrders.map(row => ({ status: row.status, count: row._count._all })), clearedRevenueRule: 'Only processor-settled funds independently reconciled to records count as cleared revenue.' };
        } else if (auditType === 'operations_reliability_audit') {
          const [recentRuns, recentFailures, queued] = await Promise.all([
            prisma.agentTaskRun.count({ where: { createdAt: { gte: cutoff } } }),
            prisma.agentTaskRun.count({ where: { createdAt: { gte: cutoff }, status: 'FAILED' } }),
            prisma.agentTaskRun.count({ where: { status: 'QUEUED' } }),
          ]);
          output = { auditType, taskRunsLast24Hours: recentRuns, failedTaskRunsLast24Hours: recentFailures, queuedTaskRuns: queued, interpretation: 'Database task counts only; this is not external uptime monitoring.' };
        } else if (auditType === 'communications_audit') {
          const [emailStatuses, suppressions] = await Promise.all([
            prisma.outboundEmail.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.emailSuppression.count(),
          ]);
          output = { auditType, outboundEmailStatuses: emailStatuses.map(row => ({ status: row.status, count: row._count._all })), suppressionRecords: suppressions, action: 'READ_ONLY_NO_MESSAGES_SENT' };
        } else if (auditType === 'data_quality_audit') {
          const [researchRecords, datasets, leads] = await Promise.all([
            prisma.supplierResearchRecord.count(), prisma.dataset.count(), prisma.lead.count(),
          ]);
          output = { auditType, researchRecords, datasets, leads, limitation: 'No source files or dataset rows were modified; a full row-level QA requires a defined dataset and acceptance schema.' };
        } else if (auditType === 'innovation_signal_audit') {
          const [opportunities, categories, demandEvents] = await Promise.all([
            prisma.opportunityScoutItem.count(),
            prisma.opportunityScoutItem.groupBy({ by: ['category'], _count: { _all: true } }),
            prisma.buyerDemandEvent.count(),
          ]);
          output = { auditType, opportunitySignals: opportunities, categories: categories.map(row => ({ category: row.category, count: row._count._all })), buyerDemandEvents: demandEvents, interpretation: 'Existing signals only; no new market claims or forecasts were generated.' };
        } else if (auditType === 'business_intelligence_audit') {
          const [researchRecords, leads, datasets, orders, taskRuns] = await Promise.all([
            prisma.supplierResearchRecord.count(), prisma.lead.count(), prisma.dataset.count(), prisma.order.count(), prisma.agentTaskRun.count(),
          ]);
          output = { auditType, researchRecords, leads, datasets, orders, taskRuns, revenueStatus: 'NOT_INFERRED_FROM_RECORD_COUNTS' };
        } else if (auditType === 'monetization_strategy') {
          const [orders, workOrders, leads, datasets] = await Promise.all([
            prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.agentWorkOrder.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.lead.count(),
            prisma.dataset.count(),
          ]);
          output = {
            auditType,
            evidenceSnapshot: {
              ordersByStatus: orders.map(row => ({ status: row.status, count: row._count._all })),
              workOrdersByStatus: workOrders.map(row => ({ status: row.status, count: row._count._all })),
              leadRecords: leads,
              datasetRecords: datasets,
            },
            recommendedFirstOffer: {
              name: 'Spreadsheet and materials-tracking cleanup pilot',
              buyerProblem: 'Disorganized inventory, materials, scheduling, or production spreadsheets.',
              deliverable: 'A cleaned and documented spreadsheet, exception list, and handoff notes using buyer-authorized files.',
              qualificationRequired: ['Buyer confirms the problem and supplies authorized, non-sensitive sample files.', 'Scope, deadline, acceptance criteria, and payment terms are agreed in writing.', 'Delivery effort and direct costs are estimated before quoting.'],
              reason: 'A scoped service pilot does not depend on unverified third-party data redistribution rights.',
            },
            channelOptions: ['One-time paid pilot', 'Repeat spreadsheet maintenance', 'Monthly operations-data support retainer'],
            deferredOptions: ['Do not sell or redistribute datasets until source rights and buyer permissions are documented.', 'Do not promise API or predictive-score performance without measured readiness evidence.'],
            pricingStatus: 'NOT_VALIDATED',
            buyerDemandStatus: 'NOT_VERIFIED_BY_DATABASE_COUNTS',
            revenueStatus: 'NOT_INFERRED_FROM_PIPELINE_OR_ORDER_STATUS',
          };
        } else if (auditType === 'pricing_packaging') {
          const [workOrders, orders] = await Promise.all([
            prisma.agentWorkOrder.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
          ]);
          output = {
            auditType,
            evidenceSnapshot: {
              workOrdersByStatus: workOrders.map(row => ({ status: row.status, count: row._count._all })),
              ordersByStatus: orders.map(row => ({ status: row.status, count: row._count._all })),
            },
            draftPackages: [
              { name: 'Fixed-scope pilot', unit: 'one agreed deliverable', price: null, requiredInputs: ['verified task scope', 'estimated labor hours', 'direct costs', 'acceptance criteria'], status: 'DRAFT_NOT_A_QUOTE' },
              { name: 'Repeat support', unit: 'defined monthly hours or deliverables', price: null, requiredInputs: ['pilot delivery history', 'monthly workload', 'support limits', 'response expectations'], status: 'DRAFT_NOT_A_QUOTE' },
              { name: 'Data/API subscription', unit: 'measured usage and support tier', price: null, requiredInputs: ['verified source rights', 'freshness and quality measures', 'usage forecast', 'hosting and support costs'], status: 'BLOCKED_PENDING_READINESS' },
            ],
            priceFloorFormula: 'verified labor hours × approved labor rate + direct delivery costs + payment fees + support/dispute allowance',
            missingPricingInputs: ['actual delivery hours', 'approved labor rate', 'direct costs', 'payment fees', 'support burden', 'buyer willingness-to-pay evidence'],
            pricingStatus: 'NOT_VALIDATED_NO_LIVE_PRICE_CHANGED',
            rule: 'Do not turn this worksheet into a binding quote or change a live listing price without explicit approval.',
          };
        } else if (auditType === 'daas_aaas_product_design') {
          const datasets = await prisma.dataset.findMany({ select: { status: true, tags: true } });
          const listings = await prisma.listing.count();
          const byStatus: Record<string, number> = {};
          const sourceTags = new Set<string>();
          for (const dataset of datasets) {
            byStatus[dataset.status] = (byStatus[dataset.status] || 0) + 1;
            for (const tag of dataset.tags) if (tag.startsWith('source:')) sourceTags.add(tag.slice(7));
          }
          output = {
            auditType,
            evidenceSnapshot: { datasetCount: datasets.length, listings, datasetsByStatus: byStatus, taggedSources: [...sourceTags] },
            productCandidates: [
              { name: 'Operations and materials tracking dataset', delivery: 'CSV/XLSX or buyer-authorized API', readiness: 'REQUIRES_ROW_LEVEL_QUALITY_AND_SOURCE_RIGHTS_REVIEW' },
              { name: 'Weather and operational impact intelligence', delivery: 'Timestamped source-backed brief or feed', readiness: 'REQUIRES_CURRENT_SOURCE_FRESHNESS_AND_REUSE_RIGHTS_REVIEW' },
              { name: 'Predictive scores and benchmarks', delivery: 'Versioned score with methodology and confidence documentation', readiness: 'REQUIRES_VALIDATION_DATA_AND_MEASURED_MODEL_PERFORMANCE' },
            ],
            releaseGates: ['documented commercial source and redistribution rights', 'buyer permissions and lawful purpose', 'row-level quality, provenance, completeness, and freshness checks', 'privacy and security review', 'delivery SLA and support cost measurement', 'API authentication, metering, quotas, and entitlements before API sale'],
            rightsStatus: 'NOT_CERTIFIED_BY_THIS_AUDIT',
            launchRecommendation: 'Do not publish, sell, or deliver a data/API product until every applicable release gate is evidenced and approved.',
          };
        } else if (auditType === 'recurring_revenue') {
          const [workOrders, orders, subscriptions] = await Promise.all([
            prisma.agentWorkOrder.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
            prisma.marketplaceSubscription.groupBy({ by: ['status'], _count: { _all: true } }),
          ]);
          output = {
            auditType,
            evidenceSnapshot: {
              workOrdersByStatus: workOrders.map(row => ({ status: row.status, count: row._count._all })),
              ordersByStatus: orders.map(row => ({ status: row.status, count: row._count._all })),
              subscriptionsByStatus: subscriptions.map(row => ({ status: row.status, count: row._count._all })),
            },
            pilotToRetainerPath: ['Agree a fixed-scope pilot and acceptance test.', 'Record actual delivery time, direct costs, rework, and buyer feedback.', 'Offer a repeat cadence only when the buyer confirms an ongoing need.', 'Define monthly deliverables, service limits, response times, cancellation, and renewal terms.', 'Review usage, customer outcomes, support burden, and settled payments before renewal.'],
            metricsToTrack: ['contracted recurring value', 'processor-settled recurring cash', 'renewal rate with cohort and period defined', 'customer retention and churn with complete-period denominator', 'delivery hours and contribution margin', 'usage and support burden'],
            revenueStatus: 'NOT_INFERRED_FROM_ORDER_OR_SUBSCRIPTION_STATUS',
            customerRetentionStatus: 'NOT_MEASURED_BY_THIS_AUDIT',
            restrictions: ['No automatic renewal, customer messaging, subscription changes, refunds, or charges.'],
          };
        } else {
          throw new Error('No safe zero-cost executor is registered for this specialist role. Add a supported auditType or leave the task queued for a capable worker.');
        }
        const resultUrl = 'https://aidatamarketplacefinal.vercel.app/agent-orchestrator/tasks/' + encodeURIComponent(candidate.id);
        const completedAt = new Date();
        const summary = 'Completed ' + auditType + ' using read-only production database evidence and bounded analysis templates. No external actions or model API calls were made.';
        const memory = buildAgentMemory({
          message: summary,
          lessons: ['Use prior audit history to maintain continuity, but recompute all live counts and recheck current evidence on every run.'],
          openItems: [],
          evidenceRefs: [],
          confidence: 'evidence_based',
        }, completedAt);
        await prisma.$transaction(async tx => {
          await tx.agentTaskRun.update({ where: { id: candidate.id }, data: {
            status: 'COMPLETED', completedAt, resultSummary: summary,
            output: {
              ...output, memory, resultUrl, resultLinkType: 'internal_task_navigation_not_acceptance_evidence',
              priorMemoryTaskIds: memoryContext.map(item => item.sourceTaskId),
              executedAt: completedAt.toISOString(), executionMode: 'zero_cost_read_only_database_audit',
            } as any,
            evidenceRefs: [] as any, recordsFetched: 1, recordsSaved: 0, recordsFailed: 0,
          } });
          await tx.agentTaskEvent.create({ data: {
            taskId: candidate.id, actorRole: 'worker', eventType: 'WORKER_COMPLETED',
            note: summary, payload: { auditType, executionMode: 'zero_cost_read_only_database_audit' } as any,
          } });
          await tx.agentTaskEvent.create({ data: {
            taskId: candidate.id, actorRole: 'agent_memory', eventType: 'MEMORY_SAVED',
            note: 'Specialist audit result and evidence reference saved to shared workforce memory.',
            payload: { memory, priorMemoryTaskIds: memoryContext.map(item => item.sourceTaskId) } as any,
          } });
        });
        results.push({ taskId: candidate.id, status: 'COMPLETED', auditType, output });
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 500) : 'Specialist worker failed.';
        await prisma.agentTaskRun.updateMany({ where: { id: candidate.id, status: 'RUNNING' }, data: { status: 'FAILED', blockedReason: reason, message: reason, completedAt: new Date(), recordsFailed: 1 } });
        await prisma.agentTaskEvent.create({ data: { taskId: candidate.id, actorRole: 'worker', eventType: 'WORKER_FAILED', note: reason } }).catch(() => undefined);
        results.push({ taskId: candidate.id, status: 'FAILED', reason });
      }
    }
    return res.json({ ok: true, executionMode: 'zero_cost_read_only_database_audit', claimed: results.length, results, note: 'This runner performs bounded database audits only. It does not call an AI model, browse the web, contact buyers, modify listings, process customer data, submit bids, accept contracts, or move money.' });
  });

  return router;
}
