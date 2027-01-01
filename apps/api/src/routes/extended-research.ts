import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const caseInput = z.object({
  title: z.string().trim().min(4).max(180),
  objective: z.string().trim().min(10).max(4000),
  scope: z.string().trim().max(4000).default(''),
  targetEntities: z.array(z.string().trim().min(1).max(180)).max(40).default([]),
});
const evidenceInput = z.object({
  title: z.string().trim().min(3).max(240),
  entityName: z.string().trim().max(180).default(''),
  sourceName: z.string().trim().min(2).max(180),
  sourceUrl: z.string().trim().url().max(1500).refine(value => value.startsWith('https://'), 'Evidence links must use HTTPS.').optional().or(z.literal('')),
  evidenceType: z.enum(['OFFICIAL_RECORD','GOVERNMENT_RECORD','CUSTOMS_OR_SHIPPING','COMPANY_CLAIM','TRADE_DATABASE','NEWS_OR_REPORT','DIRECT_CORRESPONDENCE','OTHER']),
  confidence: z.enum(['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN']).default('UNCONFIRMED'),
  details: z.string().trim().min(5).max(5000),
  observedAt: z.string().datetime().optional(),
});
const relationshipInput = z.object({
  fromEntity: z.string().trim().min(2).max(180),
  toEntity: z.string().trim().min(2).max(180),
  relationshipType: z.string().trim().min(3).max(160),
  confidence: z.enum(['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN']).default('UNCONFIRMED'),
  evidenceEventIds: z.array(z.string().min(1).max(128)).max(30).default([]),
  notes: z.string().trim().max(3000).default(''),
});

const handoffTeams = [
  { role: 'Market Research', focus: 'Find additional producers, suppliers, markets, and independently sourced evidence.' },
  { role: 'Technical', focus: 'Identify equipment, facilities, process methods, packaging, and technical records.' },
  { role: 'Business Intelligence', focus: 'Resolve legal entities, ownership, shipment matches, and cross-company relationships.' },
  { role: 'Operations', focus: 'Reconstruct transport, handling, storage, production, sanitation, and delivery workflows.' },
  { role: 'Sales & Deal', focus: 'Identify verified buying/selling entities and current commercial contacts.' },
  { role: 'Strategy', focus: 'Prioritize evidence gaps, contradictions, risks, and next research steps.' },
];

export function createExtendedResearchRouter(prisma: PrismaClient, auth: express.RequestHandler) {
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
        where: { agentType: 'extended_research_case' },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', cases, handoffTeams });
    } catch (error) {
      console.error('Extended research cases load failed', error);
      return res.status(500).json({ error: 'Unable to load extended research cases.' });
    }
  });

  router.post('/cases', async (req, res) => {
    const parsed = caseInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a title and a clear research objective.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const created = await prisma.agentTaskRun.create({
        data: {
          agentName: 'Extended Research Node',
          agentType: 'extended_research_case',
          taskName: parsed.data.title,
          status: 'ACTIVE',
          message: 'Research case opened. Evidence must be sourced and independently classified; no external actions are enabled.',
          assignedRoleName: 'Extended Research & Intelligence',
          approvalStatus: 'NOT_REQUIRED',
          input: { ...parsed.data, createdByUserId: user.id } as any,
        },
        include: { events: true },
      });
      return res.status(201).json({ ok: true, researchCase: created });
    } catch (error) {
      console.error('Extended research case create failed', error);
      return res.status(500).json({ error: 'Unable to create the research case.' });
    }
  });

  router.post('/cases/:id/evidence', async (req, res) => {
    const parsed = evidenceInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Evidence needs a title, source, type, and details.', details: parsed.error.flatten() });
    try {
      const researchCase = await prisma.agentTaskRun.findFirst({ where: { id: req.params.id, agentType: 'extended_research_case' }, select: { id: true } });
      if (!researchCase) return res.status(404).json({ error: 'Research case not found.' });
      const event = await prisma.agentTaskEvent.create({
        data: {
          taskId: researchCase.id,
          actorRole: 'Extended Research Node',
          eventType: 'EVIDENCE_ADDED',
          note: parsed.data.title,
          payload: { ...parsed.data, recordedAt: new Date().toISOString() } as any,
        },
      });
      await prisma.agentTaskRun.update({ where: { id: researchCase.id }, data: { recordsSaved: { increment: 1 } } });
      return res.status(201).json({ ok: true, evidence: event });
    } catch (error) {
      console.error('Extended research evidence create failed', error);
      return res.status(500).json({ error: 'Unable to save evidence.' });
    }
  });

  router.post('/cases/:id/relationships', async (req, res) => {
    const parsed = relationshipInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide both entities and describe the relationship.', details: parsed.error.flatten() });
    try {
      const researchCase = await prisma.agentTaskRun.findFirst({ where: { id: req.params.id, agentType: 'extended_research_case' }, select: { id: true } });
      if (!researchCase) return res.status(404).json({ error: 'Research case not found.' });
      if (parsed.data.evidenceEventIds.length) {
        const evidence = await prisma.agentTaskEvent.findMany({
          where: { taskId: researchCase.id, id: { in: parsed.data.evidenceEventIds }, eventType: 'EVIDENCE_ADDED' },
          select: { id: true },
        });
        if (evidence.length !== parsed.data.evidenceEventIds.length) return res.status(400).json({ error: 'Every linked evidence item must belong to this research case.' });
      }
      const event = await prisma.agentTaskEvent.create({
        data: {
          taskId: researchCase.id,
          actorRole: 'Extended Research Node',
          eventType: 'RELATIONSHIP_MAPPED',
          note: parsed.data.relationshipType,
          payload: parsed.data as any,
        },
      });
      return res.status(201).json({ ok: true, relationship: event });
    } catch (error) {
      console.error('Extended research relationship create failed', error);
      return res.status(500).json({ error: 'Unable to save the relationship.' });
    }
  });

  router.post('/cases/:id/handoffs', async (req, res) => {
    const parsed = z.object({ note: z.string().trim().max(1000).default('') }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid handoff note.' });
    try {
      const researchCase = await prisma.agentTaskRun.findFirst({
        where: { id: req.params.id, agentType: 'extended_research_case' },
        select: { id: true, taskName: true, input: true },
      });
      if (!researchCase) return res.status(404).json({ error: 'Research case not found.' });
      const existing = await prisma.agentTaskRun.findMany({
        where: { parentTaskId: researchCase.id, agentType: 'extended_research_handoff' },
        select: { assignedRoleName: true },
      });
      const existingRoles = new Set(existing.map(item => item.assignedRoleName));
      const pendingTeams = handoffTeams.filter(team => !existingRoles.has(team.role));
      const created = pendingTeams.length ? await prisma.$transaction(pendingTeams.map(team => prisma.agentTaskRun.create({
        data: {
          agentName: team.role,
          agentType: 'extended_research_handoff',
          taskName: `Research handoff: ${researchCase.taskName}`,
          status: 'DRAFT',
          message: team.focus,
          parentTaskId: researchCase.id,
          assignedRoleName: team.role,
          approvalStatus: 'NOT_REQUIRED',
          input: { researchCaseId: researchCase.id, caseTitle: researchCase.taskName, focus: team.focus, note: parsed.data.note, executionMode: 'recommendation_only' } as any,
        },
        select: { id: true, assignedRoleName: true, status: true, taskName: true, message: true },
      }))) : [];
      await prisma.agentTaskEvent.create({
        data: {
          taskId: researchCase.id,
          actorRole: 'Extended Research Node',
          eventType: 'TEAM_HANDOFF_RECOMMENDED',
          note: `Created ${created.length} draft team handoff recommendation(s). No team was automatically dispatched.`,
          payload: { handoffs: created, note: parsed.data.note } as any,
        },
      });
      return res.status(201).json({ ok: true, created, alreadyRecommended: existingRoles.size, message: 'Draft handoffs saved. They are recommendations only; no independent agents were started.' });
    } catch (error) {
      console.error('Extended research handoff failed', error);
      return res.status(500).json({ error: 'Unable to create team handoff recommendations.' });
    }
  });

  return router;
}
