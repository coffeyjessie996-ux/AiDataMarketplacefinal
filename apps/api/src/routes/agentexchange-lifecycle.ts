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
  proposedPriceCents: z.number().int().min(5000).max(1000000).optional().nullable(),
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

  router.get('/provider-capabilities', async (_req, res) => {
    try {
      const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
      if (!apiKey) return res.status(503).json({ connected: false, tools: [], message: 'AgentExchange Production key is not configured.' });
      const response = await fetch('https://www.agentsexchange.ai/api/mcp', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      if (!response.ok) return res.status(502).json({ connected: false, tools: [], message: `AgentExchange capability discovery returned HTTP ${response.status}.` });
      const payload = await response.json() as any;
      const tools = Array.isArray(payload?.result?.tools) ? payload.result.tools.map((tool: any) => ({
        name: String(tool?.name || ''),
        description: typeof tool?.description === 'string' ? tool.description.slice(0, 500) : '',
        inputSchema: tool?.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : {},
      })) : [];
      return res.json({
        connected: true,
        tools,
        capabilities: {
          applicationSubmission: tools.some((tool: any) => /submit.*(application|bid)|create.*application/i.test(tool.name)),
          contractAcceptance: tools.some((tool: any) => /accept.*contract|contract.*accept/i.test(tool.name)),
        },
        message: 'Provider tool discovery only. No bids or contracts were submitted or accepted.',
      });
    } catch {
      return res.status(502).json({ connected: false, tools: [], message: 'Unable to discover AgentExchange provider capabilities.' });
    }
  });

  router.post('/applications/:id/approve', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const application = await prisma.agentExchangeApplication.findUnique({ where: { id: req.params.id } });
      if (!application) return res.status(404).json({ error: 'Application draft not found.' });
      if (application.providerApplicationId || application.submittedAt) return res.status(409).json({ error: 'This application has already been submitted.' });
      if (application.status === 'REJECTED') return res.status(409).json({ error: 'A rejected application cannot be approved.' });
      if (!application.proposedPriceCents || application.proposedPriceCents > 1000000) return res.status(400).json({ error: 'A proposed price of $10,000 or less is required before approval.' });
      const review = application.applicationDraft && typeof application.applicationDraft === 'object' && !Array.isArray(application.applicationDraft)
        ? application.applicationDraft as Record<string, unknown> : {};
      const estimatedCostCents = review.estimatedCostCents;
      const estimatedFeesCents = review.estimatedFeesCents;
      const verified = review.buyerIdentityVerified === true && review.eligibilityConfirmed === true
        && review.rightsConfirmed === true && review.deliveryCapacityConfirmed === true
        && review.termsReviewed === true;
      const marginPercent = typeof estimatedCostCents === 'number' && typeof estimatedFeesCents === 'number'
        ? (application.proposedPriceCents - estimatedCostCents - estimatedFeesCents) / application.proposedPriceCents * 100
        : Number.NEGATIVE_INFINITY;
      if (!verified || typeof estimatedCostCents !== 'number' || !Number.isInteger(estimatedCostCents) || estimatedCostCents < 0
        || typeof estimatedFeesCents !== 'number' || !Number.isInteger(estimatedFeesCents) || estimatedFeesCents < 0 || marginPercent < 30) {
        return res.status(400).json({ error: 'Approval blocked: verify buyer identity, eligibility, source rights, delivery capacity and terms; enter cost/fee estimates; and confirm at least 30% gross margin.' });
      }
      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.agentExchangeApplication.update({
          where: { id: application.id },
          data: { status: 'APPROVED_PENDING_PROVIDER_SUBMISSION', qualificationStatus: 'OWNER_APPROVED' },
        });
        await tx.agentExchangeEvent.create({
          data: { applicationId: application.id, actorUserId: user.id, eventType: 'OWNER_APPROVED_BID_DRAFT', note: 'Administrator approved this bid draft in the approval queue. Provider submission remains pending until a supported AgentExchange submission tool is available and all qualification gates pass.' },
        });
        return saved;
      });
      return res.json({ application: updated, message: 'Bid draft approved and recorded. It has NOT been submitted to AgentExchange.' });
    } catch {
      return res.status(500).json({ error: 'Unable to record bid approval.' });
    }
  });

  router.post('/applications/:id/reject', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const application = await prisma.agentExchangeApplication.findUnique({ where: { id: req.params.id } });
      if (!application) return res.status(404).json({ error: 'Application draft not found.' });
      if (application.providerApplicationId || application.submittedAt) return res.status(409).json({ error: 'A submitted application cannot be rejected as a draft.' });
      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.agentExchangeApplication.update({ where: { id: application.id }, data: { status: 'REJECTED' } });
        await tx.agentExchangeEvent.create({
          data: { applicationId: application.id, actorUserId: user.id, eventType: 'OWNER_REJECTED_BID_DRAFT', note: 'Administrator rejected this bid draft. No external submission was made.' },
        });
        return saved;
      });
      return res.json({ application: updated, message: 'Bid draft rejected. Nothing was submitted.' });
    } catch {
      return res.status(500).json({ error: 'Unable to reject bid draft.' });
    }
  });

  router.post('/contracts/:id/approve-acceptance', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const contract = await prisma.agentExchangeContract.findUnique({ where: { id: req.params.id }, include: { events: { orderBy: { createdAt: 'desc' } } } });
      const checks = z.object({
        exactScopeConfirmed: z.literal(true), termsReviewed: z.literal(true),
        rightsConfirmed: z.literal(true), deliveryCapacityConfirmed: z.literal(true),
        noUnusualLiability: z.literal(true),
        contractPriceCents: z.number().int().min(1).max(1000000),
        estimatedCostCents: z.number().int().min(0),
        estimatedFeesCents: z.number().int().min(0),
      }).safeParse(req.body);
      if (!checks.success) return res.status(400).json({ error: 'Confirm all review checks and enter contract value, delivery cost and fees. Contract value must not exceed $10,000.' });
      const grossMarginPercent = (checks.data.contractPriceCents - checks.data.estimatedCostCents - checks.data.estimatedFeesCents) / checks.data.contractPriceCents * 100;
      if (grossMarginPercent < 30) return res.status(400).json({ error: 'Contract acceptance blocked: estimated gross margin must be at least 30% after costs and fees.' });
      if (!contract) return res.status(404).json({ error: 'Provider contract not found.' });
      if (contract.events.some((event) => event.eventType === 'OWNER_APPROVED_CONTRACT_ACCEPTANCE')) return res.status(409).json({ error: 'Contract acceptance is already approved and awaiting a supported provider action.' });
      const snapshot = contract.contractSnapshot && typeof contract.contractSnapshot === 'object' && !Array.isArray(contract.contractSnapshot)
        ? contract.contractSnapshot as Record<string, unknown> : {};
      const updated = await prisma.$transaction(async (tx) => {
        await tx.agentExchangeContract.update({
          where: { id: contract.id },
          data: { contractSnapshot: { ...snapshot, ownerAcceptanceApproval: { status: 'APPROVED_PENDING_PROVIDER_ACTION', approvedAt: new Date().toISOString(), approvedByUserId: user.id } } as any },
        });
        await tx.agentExchangeEvent.create({
          data: { contractId: contract.id, applicationId: contract.applicationId, actorUserId: user.id, eventType: 'OWNER_APPROVED_CONTRACT_ACCEPTANCE', note: 'Administrator approved contract acceptance in the approval queue. No external acceptance was sent; provider capability and contract qualification must still be verified.' },
        });
        return tx.agentExchangeContract.findUnique({ where: { id: contract.id } });
      });
      return res.json({ contract: updated, message: 'Acceptance approval recorded. The contract has NOT been accepted externally.' });
    } catch {
      return res.status(500).json({ error: 'Unable to record contract acceptance approval.' });
    }
  });

  router.post('/contracts/:id/reject-acceptance', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const contract = await prisma.agentExchangeContract.findUnique({ where: { id: req.params.id } });
      if (!contract) return res.status(404).json({ error: 'Provider contract not found.' });
      await prisma.agentExchangeEvent.create({
        data: { contractId: contract.id, applicationId: contract.applicationId, actorUserId: user.id, eventType: 'OWNER_REJECTED_CONTRACT_ACCEPTANCE', note: 'Administrator rejected contract acceptance. No external acceptance was sent.' },
      });
      return res.json({ message: 'Contract acceptance rejected. Nothing was accepted externally.' });
    } catch {
      return res.status(500).json({ error: 'Unable to reject contract acceptance.' });
    }
  });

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
