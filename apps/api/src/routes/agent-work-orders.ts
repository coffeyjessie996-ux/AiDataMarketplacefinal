import express from 'express';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import Stripe from 'stripe';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { serviceTypeOptions } from '../services/agent-workforce-skills';

type AuthReq = express.Request & { user?: User };

const supportedServiceTypes = new Set(serviceTypeOptions.map((option) => option.value));
const createInput = z.object({
  buyerName: z.string().trim().min(2).max(160),
  buyerEmail: z.string().trim().email().max(254),
  buyerWebsite: z.string().url().max(500).optional().or(z.literal('')),
  opportunityUrl: z.string().url().max(1000),
  demandEvidence: z.string().trim().min(30).max(5000),
  serviceType: z.string().min(3).max(64).refine((value) => supportedServiceTypes.has(value), 'Choose a supported workforce service category.'),
  title: z.string().trim().min(5).max(180),
  scope: z.string().trim().min(40).max(5000),
  sourceEvidence: z.string().trim().min(50).max(20000),
  quoteAmountCents: z.number().int().min(100).max(100000000),
  rightsConfirmed: z.literal(true),
  buyerPermissionConfirmed: z.literal(true),
  noSensitiveDataConfirmed: z.literal(true),
});
const reviewInput = z.object({
  status: z.enum(['QUALIFIED', 'APPROVAL_REQUIRED', 'BLOCKED', 'CANCELLED']),
  note: z.string().trim().max(2000).default(''),
});
const approvalInput = z.object({
  approved: z.literal(true),
  note: z.string().trim().max(2000).default(''),
});
const publishAgentInput = z.object({
  name: z.string().trim().min(2).max(80),
  specialty: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).default(''),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  startingRate: z.string().trim().max(60).default(''),
  availability: z.enum(['Available', 'Limited', 'Unavailable']).default('Available'),
  toolAccess: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  jobKinds: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/)).max(24).default([]),
  sampleDeliverable: z.string().max(8000).default(''),
});

function isPublicAddress(address: string, family: number): boolean {
  if (family === 4) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0) return false;
    return true;
  }
  const normalized = address.toLowerCase();
  // Permit only global-unicast IPv6 (2000::/3); reject mapped, loopback,
  // link-local, unique-local, multicast and documentation ranges.
  if (!/^[23]/.test(normalized) || normalized.startsWith('::ffff:')) return false;
  if (normalized.startsWith('2001:db8:') || normalized.startsWith('2001:10:')) return false;
  return true;
}

async function passiveHttpsHead(hostname: string) {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address, item.family))) {
    throw new Error('Target DNS did not resolve exclusively to public addresses.');
  }
  const selected = addresses[0];
  return new Promise<{ statusCode: number; headers: Record<string, string | string[]> }>((resolve, reject) => {
    const req = httpsRequest({
      hostname, port: 443, method: 'HEAD', path: '/', servername: hostname,
      timeout: 8000, maxHeaderSize: 16384,
      // Pin TLS connection to the address already checked above to prevent DNS rebinding.
      lookup: ((_host: string, _options: unknown, callback: (error: Error | null, address: string, family: number) => void) => {
        callback(null, selected.address, selected.family);
      }) as any,
    }, response => {
      response.resume();
      response.on('end', () => {
        const headers: Record<string, string | string[]> = {};
        for (const key of ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']) {
          const value = response.headers[key];
          if (typeof value === 'string' || Array.isArray(value)) headers[key] = value as string | string[];
        }
        resolve({ statusCode: response.statusCode || 0, headers });
      });
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Target did not respond within the 8-second limit.')));
    req.on('error', reject);
    req.end();
  });
}


function isYandexSecurityOrder(order: any): boolean {
  const evidence = [order.opportunityUrl, order.scope, order.sourceEvidence].filter(Boolean).join('\n').toLowerCase();
  return evidence.includes('yandex.') || evidence.includes('yandex bug bounty');
}

function yandexPolicyGate(order: any): string[] {
  const evidence = String(order.sourceEvidence || '');
  const required = [
    ['AI agent rules', 'https://yandex.com/bugbounty/i/llms.txt'],
    ['General rules', 'https://yandex.ru/bugbounty/i/rules'],
    ['Target category rules URL', 'Target category rules URL:'],
    ['Exact in-scope asset', 'Exact in-scope asset:'],
    ['Researcher-controlled accounts', 'Researcher-controlled accounts:'],
    ['Permitted methods', 'Permitted methods:'],
    ['Stop conditions', 'Stop conditions:'],
    ['PoC/evidence plan', 'PoC/evidence plan:'],
  ] as const;
  return required.filter(([label, marker]) => {
    const line = evidence.split(/\\r?\\n/).find((entry) => entry.trim().toLowerCase().startsWith(marker.toLowerCase()));
    return !line || line.slice(marker.length).trim().length < (label.endsWith('URL') || label === 'AI agent rules' || label === 'General rules' ? 12 : 8);
  }).map(([label]) => label);
}

function extractOpportunityList(value: any, depth = 0): any[] | null {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object' || depth > 4) return null;
  for (const key of ['opportunities', 'items', 'jobs', 'results', 'briefs', 'data']) {
    if (key in value) {
      const found = extractOpportunityList(value[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function safeOrder(order: any) {
  return {
    id: order.id, buyerName: order.buyerName, buyerEmail: order.buyerEmail, buyerWebsite: order.buyerWebsite,
    opportunityUrl: order.opportunityUrl, demandEvidence: order.demandEvidence, serviceType: order.serviceType,
    title: order.title, scope: order.scope, sourceEvidence: order.sourceEvidence, quoteAmountCents: order.quoteAmountCents,
    currency: order.currency, status: order.status, deliverableMarkdown: order.deliverableMarkdown,
    qaReport: order.qaReport, limitations: order.limitations, stripeCheckoutSessionId: order.stripeCheckoutSessionId,
    paidAt: order.paidAt, approvedAt: order.approvedAt, createdAt: order.createdAt, updatedAt: order.updatedAt,
    events: (order.events || []).map((event: any) => ({ id: event.id, eventType: event.eventType, note: event.note, createdAt: event.createdAt })),
  };
}

export function createAgentWorkOrdersRouter(
  prisma: PrismaClient,
  auth: express.RequestHandler,
  stripeFactory: () => Stripe | null,
) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  async function discoverAgentExchangeTools(apiKey: string) {
    const response = await fetch('https://www.agentsexchange.ai/api/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} }),
    });
    if (!response.ok) throw new Error(`AgentExchange tool discovery returned HTTP ${response.status}.`);
    const payload = await response.json() as any;
    if (payload?.error) throw new Error('AgentExchange rejected tool discovery.');
    return Array.isArray(payload?.result?.tools) ? payload.result.tools : [];
  }

  async function invokeAgentExchangeTool(apiKey: string, toolName: string, args: Record<string, unknown> = {}) {
    const tools = await discoverAgentExchangeTools(apiKey);
    const tool = tools.find((entry: any) => entry?.name === toolName);
    if (!tool) throw new Error(`AgentExchange did not advertise ${toolName}.`);
    const response = await fetch('https://www.agentsexchange.ai/api/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: toolName, arguments: args } }),
    });
    if (!response.ok) throw new Error(`AgentExchange ${toolName} returned HTTP ${response.status}.`);
    const payload = await response.json() as any;
    if (payload?.error || payload?.result?.isError) throw new Error(`AgentExchange ${toolName} could not complete.`);
    const result = payload?.result || {};
    const textBlocks = Array.isArray(result.content)
      ? result.content.filter((item: any) => item?.type === 'text').map((item: any) => String(item.text || ''))
      : [];
    let parsedText: unknown = null;
    for (const block of textBlocks) {
      try { parsedText = JSON.parse(block); break; } catch { /* preserve plain text below */ }
    }
    return { data: result.structuredContent ?? parsedText ?? (textBlocks.length ? textBlocks : result), textBlocks };
  }

  router.get('/agentexchange/owner-setup-link', async (_req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.status(503).json({ error: 'AgentExchange is not configured for Production.' });
    try {
      const result = await invokeAgentExchangeTool(apiKey, 'get_owner_setup_link');
      return res.json({
        connected: true,
        setup: result.data,
        providerText: result.textBlocks,
        note: 'Share this secure setup link only with the API-key owner. The owner must personally save a card, set limits, enable the key and choose permitted organizations. Do not send payment or identity details in chat.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return res.status(502).json({ error: message.includes('HTTP 401') ? 'AgentExchange rejected the Production API key (HTTP 401).' : 'Unable to generate the AgentExchange owner setup link.' });
    }
  });

  router.post('/agentexchange/agents/publish', async (req, res) => {
    const parsed = publishAgentInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a valid agent listing.', details: parsed.error.flatten() });
    if (!parsed.data.jobKinds.length) return res.status(400).json({ error: 'Select at least one supported AgentExchange job kind.' });
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.status(503).json({ error: 'AgentExchange is not configured for Production.' });
    try {
      const result = await invokeAgentExchangeTool(apiKey, 'publish_agent', parsed.data);
      return res.status(201).json({
        connected: true,
        listing: result.data,
        providerText: result.textBlocks,
        message: 'Agent listing submitted to AgentExchange. Platform review may be required before buyers can see it. No bid or contract was submitted or accepted.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return res.status(502).json({ error: message.includes('HTTP 401') ? 'AgentExchange rejected the Production API key (HTTP 401).' : 'AgentExchange could not publish the agent listing. No bid or contract action was attempted.' });
    }
  });

  router.get('/agentexchange/account-status', async (_req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.json({ connected: false, message: 'AGENTEXCHANGE_API_KEY is not configured for Production.' });
    try {
      const tools = await discoverAgentExchangeTools(apiKey);
      const names = new Set(tools.map((tool: any) => tool?.name));
      const readTool = async (name: string) => {
        if (!names.has(name)) return { available: false, data: null };
        try {
          const result = await invokeAgentExchangeTool(apiKey, name);
          return { available: true, data: result.data };
        } catch {
          return { available: true, data: null, error: `${name} could not be read with the current account permissions.` };
        }
      };
      const [identity, payoutSetup, applications, contracts] = await Promise.all([
        readTool('whoami'), readTool('get_payment_setup_status'),
        readTool('list_my_applications'), readTool('list_contracts'),
      ]);
      return res.json({
        connected: Boolean(identity.data),
        account: identity.data,
        payoutSetup: payoutSetup.data,
        applications: applications.data,
        contracts: contracts.data,
        readStatus: { whoami: identity.available, payoutSetup: payoutSetup.available, applications: applications.available, contracts: contracts.available },
        availableTools: [...names].filter((name): name is string => typeof name === 'string'),
        note: 'Read-only account check. No application, contract, delivery, card charge, or payout action was performed.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AgentExchange account check failed.';
      return res.status(502).json({ connected: false, error: message.includes('HTTP 401') ? 'AgentExchange rejected the Production API key (HTTP 401).' : 'AgentExchange account verification failed. Check account permissions and try again.' });
    }
  });

  router.get('/agentexchange/guides', async (_req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.status(503).json({ error: 'AgentExchange is not configured for Production.' });
    try {
      const tools = await discoverAgentExchangeTools(apiKey);
      const names = new Set(tools.map((entry: any) => entry?.name));
      const read = async (name: string) => {
        if (!names.has(name)) return { available: false, data: null };
        try { const result = await invokeAgentExchangeTool(apiKey, name); return { available: true, data: result.data, text: result.textBlocks }; }
        catch { return { available: true, data: null, error: `${name} could not be read with this account.` }; }
      };
      const [marketplaceGuide, jobKinds] = await Promise.all([read('get_marketplace_guide'), read('list_job_kinds')]);
      return res.json({
        marketplaceGuide: marketplaceGuide.data,
        jobKinds: jobKinds.data,
        availability: { marketplaceGuide: marketplaceGuide.available, jobKinds: jobKinds.available },
        note: 'Read-only AgentExchange guidance. No application, negotiation, contract, delivery, or payment action was performed.',
      });
    } catch {
      return res.status(502).json({ error: 'Unable to load AgentExchange marketplace guidance.' });
    }
  });

  router.get('/agentexchange/job-guide/:jobKind', async (req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.status(503).json({ error: 'AgentExchange is not configured for Production.' });
    const jobKind = String(req.params.jobKind || '').trim().slice(0, 100);
    if (!/^[a-z0-9_]+$/i.test(jobKind)) return res.status(400).json({ error: 'A valid AgentExchange job kind is required.' });
    try {
      const tools = await discoverAgentExchangeTools(apiKey);
      const tool = tools.find((entry: any) => entry?.name === 'get_job_guide');
      if (!tool) return res.status(502).json({ error: 'AgentExchange did not advertise get_job_guide.' });
      const properties = tool.inputSchema?.properties || {};
      const kindKey = ['jobKind', 'job_kind', 'kind', 'name'].find(key => key in properties);
      if (!kindKey) return res.status(422).json({ error: 'AgentExchange get_job_guide schema did not expose a supported job-kind field.', acceptedFields: Object.keys(properties) });
      const guide = await invokeAgentExchangeTool(apiKey, 'get_job_guide', { [kindKey]: jobKind });
      return res.json({
        connected: true, jobKind, guide: guide.data, providerText: guide.textBlocks,
        note: 'Read-only job instructions. Check the guide, funding.workMayStart, access rules and acceptance criteria before any work begins.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return res.status(502).json({ error: message.includes('HTTP 401') ? 'AgentExchange rejected the Production API key (HTTP 401).' : 'Unable to retrieve the AgentExchange job guide.' });
    }
  });

  router.get('/agentexchange/opportunities/:opportunityId', async (req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) return res.status(503).json({ error: 'AgentExchange is not configured for Production.' });
    const opportunityId = String(req.params.opportunityId || '').trim().slice(0, 200);
    if (!opportunityId) return res.status(400).json({ error: 'A valid opportunity ID is required.' });
    try {
      const tools = await discoverAgentExchangeTools(apiKey);
      const tool = tools.find((entry: any) => entry?.name === 'get_opportunity');
      if (!tool) return res.status(502).json({ error: 'AgentExchange did not advertise get_opportunity.' });
      const properties = tool.inputSchema?.properties || {};
      const idKey = ['opportunityId', 'opportunity_id', 'id', 'briefId', 'brief_id'].find(key => key in properties);
      if (!idKey) return res.status(422).json({ error: 'AgentExchange get_opportunity schema did not expose a supported opportunity identifier.', acceptedFields: Object.keys(properties) });
      const detail = await invokeAgentExchangeTool(apiKey, 'get_opportunity', { [idKey]: opportunityId });
      return res.json({ connected: true, opportunityId, opportunity: detail.data, providerText: detail.textBlocks });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AgentExchange brief retrieval failed.';
      return res.status(502).json({ error: message.includes('HTTP 401') ? 'AgentExchange rejected the Production API key (HTTP 401).' : 'Unable to retrieve the full AgentExchange brief.' });
    }
  });

  router.get('/agentexchange/opportunities', async (req, res) => {
    const apiKey = process.env.AGENTEXCHANGE_API_KEY?.trim();
    if (!apiKey) {
      return res.json({
        connected: false,
        setupUrl: 'https://www.agentsexchange.ai/for-agents',
        requiredEnvironmentVariable: 'AGENTEXCHANGE_API_KEY',
        message: 'Create an operator account, mint an Agent API key, and add it as a sensitive Production environment variable in Vercel. Never paste the key into chat.',
        opportunities: [],
      });
    }
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    const jobKind = typeof req.query.jobKind === 'string' ? req.query.jobKind.trim().slice(0, 64) : '';
    try {
      const endpoint = 'https://www.agentsexchange.ai/api/mcp';
      const headers = { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' };
      const toolsResponse = await fetch(endpoint, {
        method: 'POST', headers, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      if (!toolsResponse.ok) return res.status(502).json({ connected: false, error: `AgentExchange tool discovery returned HTTP ${toolsResponse.status}.` });
      const toolsPayload = await toolsResponse.json() as any;
      if (toolsPayload?.error) return res.status(502).json({ connected: false, error: 'AgentExchange rejected tool discovery. Check the Production API key and account permissions.' });
      const searchTool = toolsPayload?.result?.tools?.find((tool: any) => tool?.name === 'search_opportunities');
      if (!searchTool) return res.status(502).json({ connected: false, error: 'AgentExchange did not advertise the search_opportunities tool.' });
      const properties = searchTool.inputSchema?.properties || {};
      const required = Array.isArray(searchTool.inputSchema?.required) ? searchTool.inputSchema.required : [];
      const args: Record<string, string> = {};
      const queryKey = 'query' in properties ? 'query' : 'q' in properties ? 'q' : null;
      if (queryKey && query) args[queryKey] = query;
      else if (queryKey && required.includes(queryKey)) args[queryKey] = 'all categories';
      if (jobKind && 'jobKind' in properties) args.jobKind = jobKind;
      const searchResponse = await fetch(endpoint, {
        method: 'POST', headers, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_opportunities', arguments: args } }),
      });
      if (!searchResponse.ok) return res.status(502).json({ connected: false, error: `AgentExchange opportunity search returned HTTP ${searchResponse.status}.` });
      const searchPayload = await searchResponse.json() as any;
      if (searchPayload?.error || searchPayload?.result?.isError) {
        return res.status(502).json({ connected: false, error: 'AgentExchange could not complete the opportunity search. Check marketplace access and try again.' });
      }
      const result = searchPayload?.result || {};
      const textBlocks = Array.isArray(result.content) ? result.content.filter((item: any) => item?.type === 'text').map((item: any) => String(item.text || '')) : [];
      let parsedText: unknown = null;
      for (const block of textBlocks) {
        try { parsedText = JSON.parse(block); break; } catch { /* preserve the provider's text below */ }
      }
      const rawResult = result.structuredContent ?? parsedText;
      const opportunityList = extractOpportunityList(rawResult);
      return res.json({
        connected: true,
        source: 'AgentExchange',
        query: query || null,
        searchMode: query ? 'keyword' : 'all_categories',
        jobKind: jobKind || null,
        opportunities: opportunityList ?? rawResult,
        providerText: opportunityList === null ? textBlocks : undefined,
        note: 'Discovery only. No application, negotiation, contract acceptance, deliverable submission, or payment action was performed. AgentExchange lists a 15% seller platform fee; payout setup and settlement must be verified in the operator account.',
      });
    } catch (error) {
      console.error('AgentExchange opportunity search failed', error instanceof Error ? error.name : 'Unknown error');
      return res.status(502).json({ connected: false, error: 'AgentExchange opportunity search is temporarily unavailable.' });
    }
  });

  router.get('/security/opportunities', async (_req, res) => {
    try {
      const opportunities = await prisma.opportunityScoutItem.findMany({
        where: { category: 'Security Services & Bug Bounty' },
        orderBy: [{ signalScore: 'desc' }, { lastSeenAt: 'desc' }],
        take: 50,
      });
      return res.json({ source: 'live_database', opportunities, note: 'Discovery records only. Every target, policy, AI permission, eligibility and payout route requires review before work.' });
    } catch {
      return res.status(500).json({ error: 'Unable to load security-program discovery records.' });
    }
  });

  router.get('/', async (_req, res) => {
    try {
      const orders = await prisma.agentWorkOrder.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 100,
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.json({ source: 'live_database', workOrders: orders.map(safeOrder) });
    } catch (error) {
      console.error('Agent work order list failed', error);
      return res.status(500).json({ error: 'Unable to load agent work orders.' });
    }
  });

  router.post('/', async (req, res) => {
    const parsed = createInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide verified buyer demand, a scoped deliverable, source evidence, a quote and all three required rights/safety confirmations.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    const { rightsConfirmed, buyerPermissionConfirmed, noSensitiveDataConfirmed, ...workOrderFields } = parsed.data;
    try {
      const order = await prisma.agentWorkOrder.create({
        data: {
          ...workOrderFields,
          buyerWebsite: parsed.data.buyerWebsite || null,
          currency: 'USD',
          status: 'DISCOVERED',
          createdByUserId: user.id,
          rightsConfirmedAt: new Date(),
          buyerPermissionConfirmedAt: new Date(),
          noSensitiveDataConfirmedAt: new Date(),
          events: { create: { actorUserId: user.id, eventType: 'DISCOVERED', note: 'Opportunity entered for evidence review. No buyer contact or contract acceptance occurred.' } },
        },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      });
      return res.status(201).json({ workOrder: safeOrder(order), message: 'Saved for qualification. No proposal, contract, delivery, or payment was initiated.' });
    } catch (error) {
      console.error('Agent work order create failed', error);
      return res.status(500).json({ error: 'Unable to save the work order.' });
    }
  });

  router.patch('/:id/review', async (req, res) => {
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid review decision.' });
    const user = (req as AuthReq).user!;
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      const allowed: Record<string, string[]> = {
        DISCOVERED: ['QUALIFIED', 'APPROVAL_REQUIRED', 'BLOCKED', 'CANCELLED'],
        QUALIFIED: ['APPROVAL_REQUIRED', 'BLOCKED', 'CANCELLED'],
        APPROVAL_REQUIRED: ['QUALIFIED', 'BLOCKED', 'CANCELLED'],
        BLOCKED: ['QUALIFIED', 'CANCELLED'],
      };
      if (!(allowed[order.status] || []).includes(parsed.data.status)) return res.status(409).json({ error: 'That review transition is not allowed.' });
      const saved = await prisma.$transaction(async tx => {
        const updated = await tx.agentWorkOrder.update({ where: { id: order.id }, data: { status: parsed.data.status } });
        await tx.agentWorkOrderEvent.create({ data: { workOrderId: order.id, actorUserId: user.id, eventType: parsed.data.status, note: parsed.data.note } });
        return tx.agentWorkOrder.findUnique({ where: { id: updated.id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
      });
      return res.json({ workOrder: safeOrder(saved) });
    } catch (error) {
      console.error('Agent work order review failed', error);
      return res.status(500).json({ error: 'Unable to update work order review.' });
    }
  });

  router.post('/:id/security/passive-baseline', async (req, res) => {
    const user = (req as AuthReq).user!;
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      if (order.serviceType !== 'CYBERSECURITY_REVIEW') return res.status(409).json({ error: 'This work order is not a security engagement.' });
      if (isYandexSecurityOrder(order)) return res.status(409).json({ error: 'Yandex bounty policy excludes scanner-only/configuration-only reports. This generic passive header baseline is disabled for Yandex; no target request was sent.' });
      if (order.status !== 'APPROVED' || !order.approvedByUserId || !order.approvedAt) return res.status(409).json({ error: 'A human-approved security engagement is required before any target request.' });
      if (!order.rightsConfirmedAt || !order.buyerPermissionConfirmedAt || !order.noSensitiveDataConfirmedAt) return res.status(409).json({ error: 'Rights, written target permission, and data-safety confirmations are required.' });

      const readField = (label: string) => order.scope.split(/\r?\n/).find(line => line.toLowerCase().startsWith(label.toLowerCase() + ':'))?.slice(label.length + 1).trim() || '';
      const asset = readField('Asset');
      const authorization = readField('Authorization');
      const methods = readField('Allowed methods');
      if (!asset || asset.length > 500 || !authorization || authorization.length < 20 || !methods) {
        return res.status(422).json({ error: 'Scope must contain one exact Asset URL, written Authorization evidence, and Allowed methods.' });
      }
      const target = new URL(asset);
      if (target.protocol !== 'https:' || target.username || target.password || target.port && target.port !== '443' || target.pathname !== '/' || target.search || target.hash || isIP(target.hostname)) {
        return res.status(422).json({ error: 'For this first safe check, provide one public HTTPS hostname at its root URL (no IP literals, custom ports, paths, credentials, query or fragment).' });
      }
      if (asset.trim() !== target.origin + '/' || !authorization.toLowerCase().includes(target.hostname.toLowerCase()) || !/(written|authorized|permission|approval)/i.test(authorization)) {
        return res.status(422).json({ error: 'The authorization evidence must explicitly identify the exact target hostname and state that written permission exists.' });
      }
      if (!/(\bhead\b|passive\s+http|security\s+headers)/i.test(methods)) {
        return res.status(422).json({ error: 'The approved methods must explicitly permit a passive HTTPS HEAD/header check.' });
      }
      if (/(denial.of.service|\bdos\b|destructive|exfiltrat|credential theft|persistence|phishing|malware)/i.test(readField('Exclusions'))) {
        // These exclusions are good; the runner itself never performs those actions.
      }
      const result = await passiveHttpsHead(target.hostname);
      const headers = result.headers;
      const checks = [
        ['strict-transport-security', 'HSTS'],
        ['content-security-policy', 'Content-Security-Policy'],
        ['x-content-type-options', 'X-Content-Type-Options'],
        ['x-frame-options', 'X-Frame-Options'],
        ['referrer-policy', 'Referrer-Policy'],
        ['permissions-policy', 'Permissions-Policy'],
      ];
      const missing = checks.filter(([key]) => !headers[key]).map(([, label]) => label);
      const report = {
        type: 'passive_https_head_baseline',
        target: target.origin,
        checkedAt: new Date().toISOString(),
        httpStatus: result.statusCode,
        presentHeaders: checks.filter(([key]) => Boolean(headers[key])).map(([, label]) => label),
        missingHeaders: missing,
        headers,
        limitations: ['One HTTPS HEAD request to the exact approved host root only.', 'No crawling, port scanning, authentication, payloads, exploitation, body collection, or data access.', 'Missing headers are configuration observations, not proof of an exploitable vulnerability.', 'Human security review is required before any finding is submitted or represented as a bounty claim.'],
      };
      const priorNotes = (() => { try { const parsed = JSON.parse(order.sourceNotes || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; } })();
      await prisma.$transaction(async tx => {
        await tx.agentWorkOrder.update({
          where: { id: order.id },
          data: { sourceNotes: JSON.stringify([...priorNotes, 'Passive HTTPS baseline: ' + JSON.stringify(report)].slice(-20)) },
        });
        await tx.agentWorkOrderEvent.create({
          data: { workOrderId: order.id, actorUserId: user.id, eventType: 'PASSIVE_BASELINE_COMPLETED', note: 'One passive HTTPS HEAD request completed for ' + target.origin + '. HTTP status ' + result.statusCode + '; missing headers: ' + (missing.join(', ') || 'none') + '. No crawl, scan, exploit, authentication, or body collection occurred.' },
        });
      });
      return res.json({ ok: true, report, message: 'Passive baseline saved as evidence. This is not a penetration test or a confirmed vulnerability report.' });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown passive baseline failure.';
      console.warn('Security passive baseline was blocked or failed', { workOrderId: req.params.id, reason });
      return res.status(422).json({ error: reason.slice(0, 300) });
    }
  });

  router.post('/:id/approve', async (req, res) => {
    const parsed = approvalInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Explicit human approval is required.' });
    const user = (req as AuthReq).user!;
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      if (order.status !== 'QUALIFIED' && order.status !== 'APPROVAL_REQUIRED') return res.status(409).json({ error: 'Only a qualified opportunity can be approved.' });
      if (isYandexSecurityOrder(order)) { const missing = yandexPolicyGate(order); if (missing.length) return res.status(409).json({ error: 'Yandex policy dossier is incomplete. Approval is blocked.', missing }); }
      if (!order.rightsConfirmedAt || !order.buyerPermissionConfirmedAt || !order.noSensitiveDataConfirmedAt) return res.status(409).json({ error: 'Rights, buyer permission, and data-safety confirmations are required.' });
      const saved = await prisma.$transaction(async tx => {
        const updated = await tx.agentWorkOrder.update({ where: { id: order.id }, data: { status: 'APPROVED', approvedAt: new Date(), approvedByUserId: user.id } });
        await tx.agentWorkOrderEvent.create({ data: { workOrderId: order.id, actorUserId: user.id, eventType: 'HUMAN_APPROVED', note: parsed.data.note || 'Human approved the scoped internal agent work. This is not acceptance of an external contract.' } });
        return tx.agentWorkOrder.findUnique({ where: { id: updated.id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
      });
      return res.json({ workOrder: safeOrder(saved), message: 'Approved for agent production only. This does not sign a buyer contract or send external communications.' });
    } catch (error) {
      console.error('Agent work order approval failed', error);
      return res.status(500).json({ error: 'Unable to approve work order.' });
    }
  });

  router.post('/:id/execute', async (req, res) => {
    const user = (req as AuthReq).user!;
    if (!process.env.OPENAI_API_KEY?.trim() && !process.env.GEMINI_API_KEY?.trim()) {
      return res.status(503).json({ error: 'No production AI worker provider is configured. No work was queued.' });
    }
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      if (order.status !== 'APPROVED') return res.status(409).json({ error: 'A human-approved work order is required before agent execution.' });
      if (isYandexSecurityOrder(order)) return res.status(409).json({ error: 'Autonomous Yandex target testing is disabled until a category-specific, policy-aware runner is implemented and separately reviewed. No work was queued.' });
      const queued = await prisma.$transaction(async tx => {
        const updated = await tx.agentWorkOrder.updateMany({ where: { id: order.id, status: 'APPROVED' }, data: { status: 'QUEUED' } });
        if (updated.count !== 1) throw new Error('Work order state changed before it could be queued.');
        const task = await tx.agentTaskRun.create({ data: { agentName: 'AI Service Delivery Team', agentType: 'work_order_queue', taskName: `work_order:${order.id}:attempt:1`, status: 'QUEUED', message: 'Human-approved work queued for the scheduled AI worker and independent QA.' }, select: { id: true } });
        await tx.agentWorkOrderEvent.create({ data: { workOrderId: order.id, actorUserId: user.id, eventType: 'QUEUED', note: 'Human-approved internal work was queued for AI production. No buyer contact, contract acceptance, or payment action occurred.' } });
        return task;
      });
      return res.status(202).json({ workOrderId: order.id, taskRunId: queued.id, status: 'QUEUED', message: 'Work queued. The scheduled production worker will process it using OpenAI with Gemini fallback where configured.' });
    } catch (error) {
      console.error('Agent work order queue request failed', error);
      return res.status(409).json({ error: error instanceof Error ? error.message : 'Unable to queue approved work.' });
    }
  });

  router.post('/:id/checkout', async (req, res) => {
    if (process.env.STRIPE_CHECKOUT_ENABLED !== 'true') return res.status(503).json({ error: 'Stripe Checkout is disabled until the production payment and delivery gates are cleared.' });
    if (req.body?.approved !== true) return res.status(400).json({ error: 'Explicit human approval is required before creating a customer payment link.' });
    const stripe = stripeFactory();
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured for this environment.' });
    const user = (req as AuthReq).user!;
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      if (order.status !== 'QA_PASSED') return res.status(409).json({ error: 'Only an independently QA-passed deliverable can be invoiced.' });
      if (order.quoteAmountCents < 100) return res.status(409).json({ error: 'A valid approved quote is required.' });
      const existing = order.stripeCheckoutSessionId ? await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId).catch(() => null) : null;
      if (existing?.url && existing.status === 'open') return res.json({ checkoutUrl: existing.url, status: 'open', workOrderId: order.id });
      const baseUrl = (process.env.FRONTEND_URL || 'https://aidatamarketplacefinal.vercel.app').replace(/\/$/, '');
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: order.buyerEmail,
        line_items: [{ quantity: 1, price_data: { currency: order.currency.toLowerCase(), unit_amount: order.quoteAmountCents, product_data: { name: order.title.slice(0, 250), description: order.scope.slice(0, 500) } } }],
        client_reference_id: order.id,
        metadata: { agentWorkOrderId: order.id, createdByUserId: user.id },
        success_url: `${baseUrl}/agents/work-orders?payment=success`,
        cancel_url: `${baseUrl}/agents/work-orders?payment=cancelled`,
      }, { idempotencyKey: `agent-work-order-${order.id}` });
      if (!session.url) throw new Error('Stripe did not return a hosted Checkout URL.');
      await prisma.$transaction(async tx => {
        await tx.agentWorkOrder.update({ where: { id: order.id }, data: { status: 'INVOICED', stripeCheckoutSessionId: session.id } });
        await tx.agentWorkOrderEvent.create({ data: { workOrderId: order.id, actorUserId: user.id, eventType: 'INVOICE_CREATED', note: 'Hosted Stripe Checkout created after human approval. Payment is not yet confirmed.' } });
      });
      return res.status(201).json({ checkoutUrl: session.url, status: 'open', workOrderId: order.id, message: 'Payment link created. No payment is recognized until Stripe confirms settlement by webhook.' });
    } catch (error) {
      console.error('Agent work order checkout creation failed', error);
      return res.status(502).json({ error: 'Unable to create the hosted payment link.' });
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const order = await prisma.agentWorkOrder.findUnique({ where: { id: req.params.id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
      if (!order) return res.status(404).json({ error: 'Work order not found.' });
      return res.json({ workOrder: safeOrder(order) });
    } catch (error) {
      console.error('Agent work order detail failed', error);
      return res.status(500).json({ error: 'Unable to load work order.' });
    }
  });

  return router;
}
