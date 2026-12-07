import express from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const draftInput = z.object({
  providerOpportunityId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(3).max(240),
  jobKind: z.string().trim().min(1).max(100),
  sourceUrl: z.string().url().max(1000).optional().nullable(),
  briefSnapshot: z.record(z.unknown()),
  proposedPriceCents: z.number().int().min(5000).max(50000).optional().nullable(),
  qualificationNotes: z.string().trim().max(4000).default(''),
  applicationDraft: z.record(z.unknown()).optional(),
});

function extractRecords(value: any, depth = 0): any[] | null {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object' || depth > 5) return null;
  for (const key of ['contracts', 'items', 'results', 'data', 'records']) {
    if (key in value) {
      const found = extractRecords(value[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function textValue(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 240) : fallback;
}

export function createAgentExchangeLifecycleRouter(
  prisma: PrismaClient,
  auth: express.RequestHandler,
) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  async function callProviderTool(toolName: string, args: Record<string, unknown> = {}) {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) throw new Error('AgentExchange Production key is not configured.');
    const endpoint = 'https://www.agentsexchange.ai/api/mcp';
    const headers = { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' };
    const discovery = await fetch(endpoint, {
      method: 'POST', headers, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    if (!discovery.ok) throw new Error(`AgentExchange discovery returned HTTP ${discovery.status}.`);
    const listing = await discovery.json() as any;
    const tool = listing?.result?.tools?.find((item: any) => item?.name === toolName);
    if (!tool) throw new Error(`AgentExchange did not advertise ${toolName}.`);
    const response = await fetch(endpoint, {
      method: 'POST', headers, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: toolName, arguments: args } }),
    });
    if (!response.ok) throw new Error(`AgentExchange ${toolName} returned HTTP ${response.status}.`);
    const payload = await response.json() as any;
    if (payload?.error || payload?.result?.isError) throw new Error(`AgentExchange ${toolName} failed.`);
    const result = payload?.result || {};
    const blocks = Array.isArray(result.content) ? result.content.filter((part: any) => part?.type === 'text').map((part: any) => String(part.text || '')) : [];
    let parsed: unknown = result.structuredContent ?? null;
    if (parsed === null) {
      for (const block of blocks) {
        try { parsed = JSON.parse(block); break; } catch { /* retain text for diagnostics */ }
      }
    }
    return parsed ?? blocks;
  }

  router.get('/applications', async (_req, res) => {
    try {
      const applications = await prisma.agentExchangeApplication.findMany({
        orderBy: { updatedAt: 'desc' }, take: 100,
        include: { events: { orderBy: { createdAt: 'asc' } }, contracts: true },
      });
      return res.json({
        source: 'live_database',
        applications: applications.map((item) => ({
          ...item,
          events: item.events.map(({ id, eventType, note, createdAt }) => ({ id, eventType, note, createdAt })),
          contracts: item.contracts.map(({ id, providerContractId, providerStatus, fundingStatus, fundingWorkMayStart, deliverableStatus, payoutStatus, payoutAmountCents, payoutSettledAt }) => ({
            id, providerContractId, providerStatus, fundingStatus, fundingWorkMayStart,
            deliverableStatus, payoutStatus, payoutAmountCents, payoutSettledAt,
          })),
        })),
        note: 'Application records are drafts unless providerApplicationId and submittedAt are populated by a verified provider submission.',
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load persistent AgentExchange application records.' });
    }
  });

  router.post('/applications/drafts', async (req, res) => {
    const parsed = draftInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a valid opportunity ID, job kind and full brief snapshot.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const input = parsed.data;
      const existing = await prisma.agentExchangeApplication.findUnique({ where: { providerOpportunityId: input.providerOpportunityId }, select: { submittedAt: true, providerApplicationId: true } });
      if (existing?.submittedAt || existing?.providerApplicationId) return res.status(409).json({ error: 'This opportunity already has a provider application record and cannot be reset to a draft.' });
      const saved = await prisma.$transaction(async (tx) => {
        const application = await tx.agentExchangeApplication.upsert({
          where: { providerOpportunityId: input.providerOpportunityId },
          create: {
            providerOpportunityId: input.providerOpportunityId,
            title: input.title,
            jobKind: input.jobKind,
            sourceUrl: input.sourceUrl || null,
            briefSnapshot: input.briefSnapshot as any,
            proposedPriceCents: input.proposedPriceCents ?? null,
            qualificationStatus: 'NEEDS_REVIEW',
            qualificationNotes: input.qualificationNotes,
            status: 'DRAFT',
            applicationDraft: (input.applicationDraft ?? {}) as any,
          },
          update: {
            title: input.title,
            jobKind: input.jobKind,
            sourceUrl: input.sourceUrl || null,
            briefSnapshot: input.briefSnapshot as any,
            proposedPriceCents: input.proposedPriceCents ?? null,
            qualificationStatus: 'NEEDS_REVIEW',
            qualificationNotes: input.qualificationNotes,
            status: 'DRAFT',
            applicationDraft: (input.applicationDraft ?? {}) as any,
          },
        });
        await tx.agentExchangeEvent.create({
          data: {
            applicationId: application.id,
            actorUserId: user.id,
            eventType: 'APPLICATION_DRAFT_SAVED',
            note: 'Opportunity and application draft persisted for review. No external application or negotiation was submitted.',
          },
        });
        return application;
      });
      return res.status(201).json({
        application: saved,
        message: 'Draft saved. It has not been submitted to AgentExchange.',
      });
    } catch {
      return res.status(500).json({ error: 'Unable to save the AgentExchange application draft.' });
    }
  });

  router.get('/contracts', async (_req, res) => {
    try {
      const contracts = await prisma.agentExchangeContract.findMany({
        orderBy: { updatedAt: 'desc' }, take: 100,
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({
        source: 'live_database',
        contracts,
        note: 'Payouts remain unverified until external settlement evidence is reconciled. Ledger entries are not proof of bank settlement.',
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load persistent AgentExchange contracts.' });
    }
  });

  router.post('/contracts/sync', async (req, res) => {
    try {
      const providerData = await callProviderTool('list_contracts');
      const records = extractRecords(providerData) ?? [];
      const user = (req as AuthReq).user!;
      let savedCount = 0;
      for (const contract of records) {
        if (!contract || typeof contract !== 'object') continue;
        const providerContractId = textValue(contract.id ?? contract.contractId ?? contract.contract_id, '');
        if (!providerContractId) continue;
        const funding = contract.funding && typeof contract.funding === 'object' ? contract.funding : {};
        const fundingWorkMayStart = funding.workMayStart === true;
        const opportunityId = textValue(contract.opportunityId ?? contract.opportunity_id, '');
        const application = opportunityId
          ? await prisma.agentExchangeApplication.findUnique({ where: { providerOpportunityId: opportunityId }, select: { id: true } })
          : null;
        const title = textValue(contract.title ?? contract.name, 'AgentExchange contract');
        const providerStatus = textValue(contract.status, 'UNKNOWN');
        const fundingStatus = textValue(funding.status ?? contract.fundingStatus, 'UNKNOWN');
        const saved = await prisma.agentExchangeContract.upsert({
          where: { providerContractId },
          create: {
            providerContractId, applicationId: application?.id ?? null, title, providerStatus,
            fundingStatus, fundingWorkMayStart, payoutStatus: 'UNVERIFIED', contractSnapshot: contract as any,
          },
          update: {
            applicationId: application?.id ?? undefined, title, providerStatus,
            fundingStatus, fundingWorkMayStart, contractSnapshot: contract as any,
          },
        });
        await prisma.agentExchangeEvent.create({
          data: {
            contractId: saved.id,
            applicationId: application?.id ?? null,
            actorUserId: user.id,
            eventType: 'PROVIDER_CONTRACT_SYNCED',
            note: fundingWorkMayStart
              ? 'Provider contract sync confirms funding.workMayStart=true. This is a funding gate, not permission to bypass job qualification or owner controls.'
              : 'Provider contract synced. Work remains blocked unless the exact provider field funding.workMayStart is true.',
          },
        });
        savedCount += 1;
      }
      return res.json({
        source: 'AgentExchange list_contracts',
        providerRecords: records.length,
        savedCount,
        contracts: await prisma.agentExchangeContract.findMany({ orderBy: { updatedAt: 'desc' }, take: 100 }),
        note: 'Read-only provider sync. No contract acceptance, messages, work start, deliverable submission or payout action was performed.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return res.status(502).json({
        error: message.includes('HTTP 401')
          ? 'AgentExchange rejected the Production API key (HTTP 401).'
          : 'Unable to synchronize AgentExchange contracts. Verify account permissions and retry.',
      });
    }
  });

  return router;
}
