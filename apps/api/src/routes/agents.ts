import express from 'express';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { SOURCE_RIGHTS_POLICY } from '../services/source-rights';
import { analyzePublicResearchRecord } from '../services/ai-research-agent';
import { classifyCommercialQualification } from '../services/opportunity-qualification';
import { getAllWorkSkillProfiles, specialistTeams } from '../services/agent-workforce-skills';
import { technicalCapabilityFramework, technicalCapabilityDisclosure } from '../services/technical-capability-framework';
import { getAgentMemoryContext } from '../services/agent-memory';
import { finishAgentTask, startAgentTask } from '../services/agent-activity';

type AuthReq = express.Request & { user?: User };
const agentJobs = ['research_opportunity_scan', 'data_rights_audit', 'buyer_pipeline_audit'] as const;
type AgentJob = (typeof agentJobs)[number];

const executiveCouncil = [
  { id: 'ceo_chief_of_staff', title: 'AI CEO / Chief of Staff', mandate: 'Set evidence-based priorities, coordinate executive reviews, and resolve conflicting recommendations.', frameworks: ['balanced scorecard', 'OKRs', 'scenario planning'], authority: 'Read-only synthesis; cannot override approval gates.' },
  { id: 'cfo', title: 'Chief Financial Officer', mandate: 'Reconcile paid orders, refunds, fees, costs, and contribution margin; separate actuals from forecasts.', frameworks: ['cash-flow analysis', 'unit economics', 'contribution margin', 'scenario analysis'], authority: 'Read-only financial reporting; cannot move money or alter prices.' },
  { id: 'coo', title: 'Chief Operating Officer', mandate: 'Monitor production reliability, job execution, incidents, release readiness, and operational bottlenecks.', frameworks: ['SOPs', 'service-level objectives', 'root-cause analysis', 'capacity planning'], authority: 'Read-only operations review; cannot deploy or change production.' },
  { id: 'cro', title: 'Chief Revenue Officer', mandate: 'Prioritize qualified buyer demand, pipeline conversion, sales-cycle health, and buyer feedback.', frameworks: ['customer discovery', 'pipeline management', 'MEDDIC qualification', 'conversion analysis'], authority: 'May contact opted-in prospects and negotiate preliminary terms within owner-approved policy once a supported channel is connected; cannot sign, accept binding terms, or exceed approved limits.' },
  { id: 'cmo', title: 'Chief Marketing Officer', mandate: 'Evaluate positioning, acquisition channels, product messaging, and measurable acquisition efficiency.', frameworks: ['STP', 'positioning', 'funnel analysis', 'CAC/LTV'], authority: 'Draft recommendations only; no public posting or ad spend.' },
  { id: 'chief_product_data', title: 'Chief Product & Data Officer', mandate: 'Evaluate buyer value, data quality, freshness, geographic coverage, provenance, and product-market fit.', frameworks: ['jobs-to-be-done', 'RICE prioritization', 'data quality dimensions', 'product-market fit'], authority: 'Read-only product review; cannot publish listings.' },
  { id: 'chief_risk_compliance', title: 'Chief Risk, Rights & Compliance Officer', mandate: 'Identify source-rights, privacy, terms, marketing-consent, and product-claims risks.', frameworks: ['risk register', 'control testing', 'data provenance', 'privacy-by-design'], authority: 'May flag a hold; only a human can clear legal or rights holds.' },
  { id: 'chief_technology_security', title: 'Chief Technology & Security Officer', mandate: 'Review application security, access controls, secrets hygiene, dependency risk, backups, and deployment integrity.', frameworks: ['threat modeling', 'least privilege', 'secure SDLC', 'incident response'], authority: 'Read-only technical review; cannot alter secrets or deploy.' },
  { id: 'independent_auditor', title: 'Independent Audit / Red Team', mandate: 'Challenge executive conclusions, identify missing evidence, double counting, contradictions, and unsafe assumptions.', frameworks: ['three lines of defense', 'evidence sampling', 'adversarial review', 'control assurance'], authority: 'Can mark a recommendation BLOCKED for human review; cannot execute actions.' },
] as const;


export function createAgentsRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);

  const requireAgentRole: express.RequestHandler = (req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'seller' && user.role !== 'admin') {
      return res.status(403).json({ error: 'Marketplace agents are available to seller and administrator accounts.' });
    }
    next();
  };

  router.get('/memory', requireAgentRole, async (req, res) => {
    if ((req as AuthReq).user?.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required for shared workforce memory.' });
    }
    try {
      const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 180) : '';
      const memories = search
        ? await getAgentMemoryContext(prisma, search, '', 10)
        : await getAgentMemoryContext(prisma, '', '', 10);
      return res.json({
        source: 'agent_task_history',
        retrieval: 'keyword relevance plus recency; no paid embeddings',
        count: memories.length,
        memories,
        note: 'Shared memory contains task summaries and evidence references. Confidence labels and completion dates are retained; old or unverified notes must be checked before reuse.',
      });
    } catch (error) {
      console.error('Shared agent memory retrieval failed', error);
      return res.status(500).json({ error: 'Unable to load shared workforce memory.' });
    }
  });

  router.get('/catalog', requireAgentRole, (_req, res) => res.json({
    agents: [
      { id: 'research_opportunity_scan', name: 'Research & Opportunity Agent', purpose: 'Summarizes existing internal research records and identifies missing evidence.', actions: 'Read-only database analysis; no scraping or external contact.' },
      { id: 'data_rights_audit', name: 'Data Production & Rights Agent', purpose: 'Checks datasets, listings, and source tags against the source-rights register.', actions: 'Read-only compliance audit; cannot publish or price data.' },
      { id: 'buyer_pipeline_audit', name: 'Buyer & Sales Support Agent', purpose: 'Summarizes buyer inquiries and sales-pipeline stages for human follow-up.', actions: 'Read-only pipeline analysis; cannot send messages or change deal stages.' },
    ],
    executiveCouncil,
    specialistTeams,
    workSkillProfiles: getAllWorkSkillProfiles(),
    technicalCapabilityFramework,
    technicalCapabilityDisclosure,
    capabilityDisclosure: { configuredProfiles: getAllWorkSkillProfiles().length, specialistTeams: specialistTeams.length, status: 'configured_not_independently_certified', executionMode: 'draft_from_supplied_evidence', note: 'The catalog describes configured task profiles, not independently tested credentials or proof of external tool access. Work requiring browsing, file mutation, software deployment, customer account access, or third-party actions remains unavailable unless a supported connector is separately enabled and approved.' },
    operatingAuthority: {
      status: 'OWNER_AUTHORIZED_BOUNDED_EXTERNAL_OPERATIONS',
      authorizedBy: 'account_owner',
      standingPermissions: [
        { id: 'discover_buyers', scope: 'Discover potential buyers and public procurement or sourcing demand across industries and geographies.' },
        { id: 'verify_evidence', scope: 'Collect and assess attributable public evidence; preserve source URLs and flag uncertainty.' },
        { id: 'qualify_pipeline', scope: 'Score buyer intent, fit, urgency, scope, and budget signals; maintain internal prospect records.' },
        { id: 'prepare_sales_materials', scope: 'Prepare research briefs, proposals, quotes, and sales materials.' },
        { id: 'buyer_outreach', scope: 'Contact prospective buyers and send researched sales emails and follow-ups, subject to applicable consent, privacy, anti-spam, and platform rules.' },
        { id: 'preliminary_negotiation', scope: 'Negotiate preliminary, non-binding commercial terms within preapproved pricing, scope, and delivery limits.' },
        { id: 'bounded_bid_submission', scope: 'Submit eligible bids and procurement responses only when all owner-approved limits and bid-readiness checks pass.' },
        { id: 'internal_operations', scope: 'Coordinate agent tasks, maintain internal records, perform quality checks, and report operational issues.' },
      ],
      approvalRequired: [
        'Contact prospects where consent, lawful basis, platform rules, or recipient preferences do not permit it',
        'Submit bids outside preapproved pricing, scope, eligibility, delivery capability, or terms',
        'Accept or sign contracts, terms, or legal commitments',
        'Spend money, create charges, move funds, or issue payouts',
        'Publish listings, public posts, or customer-facing deliverables',
        'Change production configuration, secrets, or deployments',
      ],
      safeguards: [
        'Buyer intent evidence is not consent to contact; agents must verify lawful contact permission and honor opt-outs.',
        'A research match is not a confirmed buyer or a sale.',
        'Bids require documented eligibility, deadline, pricing, scope, delivery, and terms checks; exceptions require owner approval.',
        'No contract signing, binding acceptance, or financial commitments are authorized.',
        'Only cleared payments count as revenue.',
      ],
    },
    governance: {
      internalResearchEnabled: true,
      internalQualificationEnabled: true,
      internalDraftPreparationEnabled: true,
      internalOperationsEnabled: true,
      externalActionsEnabled: false,
      outreachOwnerAuthorized: true,
      outreachExecutionEnabled: false,
      bidSubmissionOwnerAuthorized: true,
      bidSubmissionExecutionEnabled: false,
      boundedByOwnerApprovedLimits: true,
      contractAcceptanceEnabled: false,
      paymentExecutionEnabled: false,
      publicPublishingEnabled: false,
      productionDeploymentEnabled: false,
      operatingMode: 'OWNER_AUTHORIZED_BOUNDED_EXTERNAL_OPERATIONS_PENDING_INTEGRATION',
    },
    executionMode: 'manual_on_demand',
    externalActionsEnabled: false,
    paymentExecutionEnabled: false,
  }));

  router.post('/run', requireAgentRole, async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const isAdmin = user.role === 'admin';
    const job = req.body?.agentId as AgentJob;
    if (!agentJobs.includes(job)) return res.status(400).json({ error: 'Choose one of the available agent jobs.' });

    const definitions: Record<AgentJob, { name: string; task: string }> = {
      research_opportunity_scan: { name: 'Research & Opportunity Agent', task: 'Review internal research records' },
      data_rights_audit: { name: 'Data Production & Rights Agent', task: 'Audit dataset publication rights' },
      buyer_pipeline_audit: { name: 'Buyer & Sales Support Agent', task: 'Review buyer demand and sales pipeline' },
    };
    let taskId: string | null = null;
    try {
      taskId = await startAgentTask(prisma, definitions[job].name, definitions[job].task, 'ai_agent');
      let message = '';
      let recordsFetched = 0;
      let lessons: string[] = ['Recompute current database counts for every run; historical counts are context, not current facts.'];
      let decisions: string[] = [];
      let openItems: string[] = [];
      if (job === 'research_opportunity_scan') {
        const [total, bySource, namedSuppliers] = await Promise.all([
          prisma.supplierResearchRecord.count(),
          prisma.supplierResearchRecord.groupBy({ by: ['source'], _count: { _all: true }, orderBy: { _count: { source: 'desc' } } }),
          prisma.supplierResearchRecord.count({ where: { supplierName: { not: null } } }),
        ]);
        recordsFetched = total;
        const sources = bySource.map((item) => `${item.source}: ${item._count._all}`).join('; ') || 'No saved source records';
        message = `Research scan complete. ${total} saved records; ${namedSuppliers} include a supplier name. Source breakdown: ${sources}. These are research records, not verified prospects or revenue.`;
        lessons = [
          'Saved public-record research is an intelligence input, not a verified supplier, buyer, or revenue opportunity.',
          'A populated supplier name is only a lead field; verify identity, current activity, fit, and a lawful contact route before prospecting.',
        ];
        openItems = total > 0
          ? ['Prioritize recent records with a source URL and a clear commercial fit; verify a small sample before scaling outreach.']
          : ['Connect an authorized public source and confirm ingestion before treating the research pipeline as active.'];
      } else if (job === 'data_rights_audit') {
        const [datasets, listings, published, openAuctions] = await Promise.all([
          prisma.dataset.findMany({
            where: isAdmin ? {} : { sellerId: user.id },
            select: { id: true, status: true, tags: true },
          }),
          prisma.listing.count({ where: isAdmin ? {} : { dataset: { sellerId: user.id } } }),
          prisma.dataset.count({ where: { ...(isAdmin ? {} : { sellerId: user.id }), status: 'PUBLISHED' } }),
          prisma.auction.count({ where: { status: 'OPEN', ...(isAdmin ? {} : { dataset: { sellerId: user.id } }) } }),
        ]);
        const sourceNames = new Set<string>();
        for (const dataset of datasets) for (const tag of dataset.tags) if (tag.startsWith('source:')) sourceNames.add(tag.slice(7));
        const approved = [...sourceNames].filter((source) => SOURCE_RIGHTS_POLICY[source]?.status === 'commercial_reuse_approved');
        const unresolved = [...sourceNames].filter((source) => SOURCE_RIGHTS_POLICY[source]?.status !== 'commercial_reuse_approved');
        recordsFetched = datasets.length;
        message = `Rights audit complete. ${datasets.length} datasets, ${listings} listings, ${published} published datasets, ${openAuctions} open auctions. Tagged sources: ${[...sourceNames].join(', ') || 'none'}. Approved sources: ${approved.join(', ') || 'none'}. Unresolved or unregistered sources: ${unresolved.join(', ') || 'none'}. No data was published or changed.`;
        lessons = [
          'A source tag or successful ingestion does not establish commercial reuse rights.',
          'Unresolved or unregistered source rights must remain a publication and delivery hold until documented review clears them.',
        ];
        if (unresolved.length) {
          openItems = unresolved.map(source => `Obtain and record authoritative terms/licensing review for ${source} before commercial publication or delivery.`);
          decisions = ['Do not publish or sell datasets that depend on unresolved or unregistered source rights.'];
        }
      } else {
        const leadScope = isAdmin ? {} : { ownerId: user.id };
        const [supplierAndOtherLeads, externalBuyerLeads, byBuyerStage, demandSearchEvents] = await Promise.all([
          prisma.lead.count({ where: { ...leadScope, source: { not: 'buyer_inquiry' } } }),
          prisma.lead.count({ where: { ...leadScope, source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
          prisma.lead.groupBy({ by: ['stage'], where: { ...leadScope, source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }, _count: { _all: true } }),
          prisma.buyerDemandEvent.count({ where: { status: 'SEARCH', OR: [{ companyName: null }, { NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }] } }),
        ]);
        recordsFetched = supplierAndOtherLeads + externalBuyerLeads + demandSearchEvents;
        const stages = byBuyerStage.map((item) => `${item.stage}: ${item._count._all}`).join('; ') || 'No external buyer leads';
        message = `Buyer pipeline scan complete. ${externalBuyerLeads} external buyer leads; ${supplierAndOtherLeads} supplier/other leads; ${demandSearchEvents} buyer-demand search events. External buyer pipeline: ${stages}. Internal marketplace inquiries are excluded. Search events are not orders. No outreach was sent.`;
        lessons = [
          'Buyer-demand search activity is not a buyer inquiry, purchase order, paid order, or revenue.',
          'Buyer intent and permission to contact are separate checks; only use a documented lawful contact route.',
        ];
        if (externalBuyerLeads === 0) {
          openItems = ['Build a verified external buyer list from specific demand signals, then qualify need, budget, timing, decision-maker, and contact permission before outreach.'];
        }
        if (demandSearchEvents > 0) {
          decisions = ['Treat demand-search events as discovery signals only; do not forecast them as orders or pipeline value.'];
        }
      }
      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message, recordsFetched, recordsSaved: 0, recordsFailed: 0,
        lessons, decisions, openItems,
        confidence: 'evidence_based',
      });
      return res.json({ ok: true, taskId, agentId: job, message, note: 'Read-only analysis only. No external websites were accessed, no emails were sent, no listings were published, and no revenue was generated by this run.' });
    } catch (error) {
      console.error('Agent job failed', error);
      if (taskId) await finishAgentTask(prisma, taskId, 'FAILED', {
        message: 'Agent audit failed. No external actions were taken.',
        recordsFailed: 1,
        openItems: ['Inspect the recorded failure before retrying the audit.'],
        confidence: 'unverified',
      });
      return res.status(500).json({ error: 'Agent task failed. Check the activity feed for its status.' });
    }
  });


  // Authenticated manual entry point for the same budget-limited research enrichment
  // used by the cron runner. It never sends outreach, publishes listings, or handles money.
  router.post('/research-enrichment/run', requireAgentRole, async (_req, res) => {
    const limit = 10;
    let taskId: string | null = null;
    let processed = 0;
    let saved = 0;
    let failed = 0;
    let blockedByQuota = false;
    try {
      taskId = await startAgentTask(prisma, 'Public-record research triage', 'Manually enrich Data Bank research', 'ai_agent');
      const pending = await prisma.$queryRaw<Array<{
        id: string; source: string; sourceRecordId: string; supplierName: string | null;
        awardAmount: string | null; sourceUrl: string; payload: unknown;
      }>>`
        SELECT "id", "source", "sourceRecordId", "supplierName",
          "awardAmount"::text AS "awardAmount", "sourceUrl", "payload"
        FROM "SupplierResearchRecord"
        WHERE "payload" IS NULL OR "payload"->'aiResearchAnalysis' IS NULL
          OR "payload"->'aiResearchAnalysis' = 'null'::jsonb
        ORDER BY "retrievedAt" DESC
        LIMIT ${limit}
      `;
      const memoryContext = await getAgentMemoryContext(prisma, 'Public-record research triage', 'Enrich Data Bank public research records').catch(() => []);
      for (const record of pending) {
        processed += 1;
        try {
          const result = await analyzePublicResearchRecord({
            source: record.source, sourceRecordId: record.sourceRecordId,
            supplierName: record.supplierName, awardAmount: record.awardAmount,
            sourceUrl: record.sourceUrl, payload: record.payload,
          }, { skipOpenAi: blockedByQuota, memoryContext });
          if (result.fallbackReason === 'provider_quota') blockedByQuota = true;
          const metadata = {
            ...result.analysis, analysisMethod: result.analysisMethod,
            ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
            analysisType: result.analysisMethod === 'openai'
              ? 'OpenAI-assisted public-record triage - not supplier verification'
              : result.analysisMethod === 'gemini'
                ? 'Gemini-assisted public-record triage - not supplier verification'
                : 'Rules-based no-cost public-record triage - not supplier verification',
            model: result.analysisMethod === 'openai'
              ? (process.env.OPENAI_RESEARCH_MODEL || 'gpt-4o-mini')
              : result.analysisMethod === 'gemini'
                ? (process.env.GEMINI_RESEARCH_MODEL || 'gemini-3.5-flash-lite')
                : 'deterministic-rules-v1',
            generatedAt: new Date().toISOString(),
          };
          const changed = await prisma.$executeRaw`
            UPDATE "SupplierResearchRecord"
            SET "payload" = COALESCE("payload", '{}'::jsonb) ||
              jsonb_build_object('aiResearchAnalysis', ${JSON.stringify(metadata)}::jsonb),
              "updatedAt" = NOW()
            WHERE "id" = ${record.id}
          `;
          if (changed !== 1) throw new Error('Research analysis could not be saved.');
          const check = await prisma.supplierResearchRecord.findUnique({
            where: { id: record.id }, select: { payload: true },
          });
          const payload = check?.payload && typeof check.payload === 'object'
            ? check.payload as Record<string, unknown> : {};
          if (!payload.aiResearchAnalysis) throw new Error('Saved analysis could not be verified.');
          saved += 1;
        } catch (error) {
          failed += 1;
          console.error('Manual research enrichment failed', error instanceof Error ? error.message : 'Unknown error');
        }
      }
      const message = pending.length
        ? `Manual research run complete: ${saved} records analyzed, ${failed} failed. Provider quota fallback: ${blockedByQuota ? 'used' : 'not triggered'}. Maximum ten records per run. No outreach, publication, or payments.`
        : 'Manual research run found no unanalyzed Data Bank records.';
      await finishAgentTask(prisma, taskId, processed > 0 && failed === processed ? 'FAILED' : 'COMPLETED', {
        message, recordsFetched: processed, recordsSaved: saved, recordsFailed: failed,
        lessons: ['Prior completed research analyses are context only; verify every current record against its source.'],
        openItems: failed ? ['Review failed records and provider diagnostics before retrying.'] : [],
        confidence: saved > 0 && failed === 0 ? 'evidence_based' : 'unverified',
        evidenceRefs: pending.slice(0, 12).map(record => record.sourceUrl),
      });
      return res.json({ ok: failed === 0, taskId, processed, analyzed: saved, failed, perRunLimit: limit, blockedByQuota, message,
        note: 'Research triage only. It does not verify suppliers, create sales, send outreach, publish listings, or count as revenue.' });
    } catch (error) {
      console.error('Manual research enrichment could not complete', error);
      if (taskId) await finishAgentTask(prisma, taskId, 'FAILED', {
        message: 'Manual research run failed before completion.', recordsFetched: processed,
        recordsSaved: saved, recordsFailed: failed + 1, openItems: ['Inspect the failed run and retry only after the underlying issue is addressed.'],
        confidence: 'unverified',
      });
      return res.status(500).json({ error: 'Manual research run failed. Check the activity feed.' });
    }
  });

  router.get('/activity', requireAgentRole, async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const requestedLimit = Number(req.query.limit ?? 40);
    const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(100, requestedLimit)) : 40;

    try {
      const [tasks, running, completedToday, failedToday] = await Promise.all([
        prisma.agentTaskRun.findMany({
          orderBy: [{ startedAt: 'desc' }],
          take: limit,
          select: {
            id: true, agentName: true, agentType: true, taskName: true, status: true, message: true,
            recordsFetched: true, recordsSaved: true, recordsFailed: true, startedAt: true, completedAt: true,
          },
        }),
        prisma.agentTaskRun.count({ where: { status: 'RUNNING' } }),
        prisma.agentTaskRun.count({ where: { status: 'COMPLETED', startedAt: { gte: new Date(new Date().setUTCHours(0, 0, 0, 0)) } } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: new Date(new Date().setUTCHours(0, 0, 0, 0)) } } }),
      ]);

      return res.json({
        source: 'database', updatedAt: new Date().toISOString(), tasks,
        summary: { running, completedToday, failedToday },
        researchAutomation: {
          enabled: true,
          providerConfigured: Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY),
          configuredProviders: [
            ...(process.env.OPENAI_API_KEY ? ['openai'] : []),
            ...(process.env.GEMINI_API_KEY ? ['gemini'] : []),
          ],
          providerStatus: process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY ? 'configured_not_live_verified' : 'rules_fallback_only',
          autonomousAgentsConnected: false,
          scheduledOperatingCycle: [
            { agentName: 'AI CEO / Chief of Staff', cadence: 'Daily at 03:00 UTC', scope: 'Gemini-assisted executive synthesis with deterministic fallback.' },
            { agentName: 'CRO / Revenue Operations', cadence: 'Daily with CEO review', scope: 'Read-only buyer pipeline and follow-up evidence audit.' },
            { agentName: 'Product & Rights Operations', cadence: 'Daily with CEO review', scope: 'Read-only product, listing and rights-record audit.' },
            { agentName: 'Finance / Revenue Control', cadence: 'Daily with CEO review', scope: 'Read-only paid-order and subscription record audit.' },
            { agentName: 'COO / Production Reliability', cadence: 'Daily with CEO review', scope: 'Read-only failed-job and running-task audit.' },
            { agentName: 'SDR / Buyer Inquiry Intake', cadence: 'Every 30 minutes', scope: 'Idempotent internal CRM import of external inquiries with explicit contact permission and valid email; no messages sent.' },
          ],
          note: 'Gemini is configured for the scheduled CEO review; provider connectivity is not yet verified by a completed scheduled run. Specialist functions are scheduled evidence audits, not autonomous employees. Buyer intake only creates internal CRM records. No external outreach, listing changes, bids, or payments are executed.',
        },
        pollingIntervalMs: 5000,
      });
    } catch (error) {
      console.error('Agent activity feed failed', error);
      return res.status(500).json({ error: 'Unable to load agent activity.' });
    }
  });


  // Discover AI-deliverable procurement and funding opportunities from saved official notices.
  // Search terms are OR-matched after synonym expansion; this avoids exact-phrase false negatives.
  // Discovery only: no applications, bids, outreach, contracts, or payments are submitted.
  router.get('/opportunities/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const stopWords = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'or', 'the', 'to', 'work', 'opportunity', 'opportunities']);
    const rawTerms = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const terms = [...new Set(rawTerms.filter((term) => !stopWords.has(term)))];
    const aliases: Record<string, string[]> = {
      ai: ['artificial intelligence', 'machine learning', 'llm', 'model'],
      data: ['dataset', 'data processing', 'data management', 'analytics', 'database'],
      processing: ['cleaning', 'validation', 'enrichment', 'transformation', 'etl'],
      labeling: ['annotation', 'classification', 'tagging'],
      evaluation: ['model evaluation', 'testing', 'quality assurance', 'qa'],
      research: ['market research', 'business intelligence', 'competitive intelligence'],
      rfp: ['request for proposal', 'solicitation', 'procurement'],
      contract: ['contractor', 'procurement', 'solicitation'],
      weather: ['forecast', 'meteorological', 'climate', 'storm', 'flood'],
    };
    const expandedTerms = [...new Set(terms.flatMap((term) => [term, ...(aliases[term] ?? [])]))];
    const matchesQuery = (value: string) => {
      if (!expandedTerms.length) return true;
      const words = new Set(value.toLowerCase().match(/[a-z0-9]+/g) ?? []);
      return expandedTerms.some((term) => term.includes(' ') ? value.includes(term) : words.has(term));
    };
    const taskId = await prisma.agentTaskRun.create({
      data: { agentName: 'Opportunity Hunter', agentType: 'ai_agent', taskName: 'Search AI-deliverable buyer opportunities', status: 'RUNNING', message: 'Searching public procurement and funding notices.' },
      select: { id: true },
    }).then((task) => task.id).catch(() => null);

    try {
      const [samRecords, grantRecords] = await Promise.all([
        prisma.supplierResearchRecord.findMany({
          where: { source: 'sam.gov_opportunities' },
          orderBy: { retrievedAt: 'desc' }, take: 150,
          select: { sourceRecordId: true, supplierName: true, sourceUrl: true, payload: true, retrievedAt: true },
        }),
        prisma.supplierResearchRecord.findMany({
          where: { source: 'grants.gov_opportunities' },
          orderBy: { retrievedAt: 'desc' }, take: 100,
          select: { sourceRecordId: true, supplierName: true, sourceUrl: true, payload: true, retrievedAt: true },
        }),
      ]);
      const toPayload = (value: unknown): Record<string, unknown> =>
        value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
      const asText = (value: unknown): string | null =>
        typeof value === 'string' && value.trim() ? value.trim() : null;
      const samOpportunities = samRecords.flatMap((record) => {
        const payload = toPayload(record.payload);
        const title = String(payload.title ?? payload.noticeTitle ?? 'Federal solicitation').slice(0, 220);
        const description = [
          payload.description, payload.department, payload.naicsCode, payload.setAside,
          payload.type, payload.solicitationNumber, payload.responseDeadline,
        ].filter(Boolean).map(String).join(' ').replace(/<[^>]*>/g, ' ').slice(0, 700);
        if (!matchesQuery((title + ' ' + description).toLowerCase())) return [];
        const noticeType = asText(payload.type) ?? asText(payload.baseType) ?? 'Unknown notice type';
        const responseDeadline = asText(payload.responseDeadline);
        const deadlineDate = responseDeadline ? new Date(responseDeadline) : null;
        const deadlinePassed = Boolean(deadlineDate && !Number.isNaN(deadlineDate.getTime()) && deadlineDate.getTime() < Date.now());
        const noticeTypeLower = noticeType.toLowerCase();
        let procurementStage = /award/.test(noticeTypeLower) ? 'AWARD_ALREADY_MADE'
          : /sources sought|request for information|\brfi\b|market research/.test(noticeTypeLower) ? 'MARKET_RESEARCH_ONLY'
            : /presolicitation|pre-solicitation/.test(noticeTypeLower) ? 'PRE_SOLICITATION'
              : /solicitation|combined synopsis|request for quote|\brfq\b/.test(noticeTypeLower) ? 'ACTIVE_SOLICITATION'
                : 'OTHER_NOTICE';
        if (deadlinePassed && procurementStage === 'ACTIVE_SOLICITATION') procurementStage = 'DEADLINE_PASSED';
        const qualification = classifyCommercialQualification({
          source: 'SAM.gov', title,
          description: ('Solicitation ' + String(payload.solicitationNumber ?? record.sourceRecordId) + '. ' + description).slice(0, 900),
          company: typeof payload.department === 'string' ? payload.department : 'U.S. federal agency',
          url: record.sourceUrl,
          postedAt: typeof payload.postedDate === 'string' ? payload.postedDate : null,
          compensation: 'Contract value varies; see solicitation',
          type: noticeType,
        });
        return [{
          id: 'sam.gov:' + record.sourceRecordId, source: 'SAM.gov', title,
          company: typeof payload.department === 'string' ? payload.department : 'U.S. federal agency',
          description: ('Solicitation ' + String(payload.solicitationNumber ?? record.sourceRecordId) + '. ' + description).slice(0, 900),
          location: payload.placeOfPerformance ? JSON.stringify(payload.placeOfPerformance).slice(0, 180) : 'See official notice',
          url: record.sourceUrl,
          postedAt: typeof payload.postedDate === 'string' ? payload.postedDate : null,
          retrievedAt: record.retrievedAt.toISOString(),
          closingDate: responseDeadline,
          noticeStatus: asText(payload.active) ?? asText(payload.status),
          noticeType, procurementStage, qualification,
          compensation: 'Contract value varies; see solicitation',
          type: 'government-solicitation', applicationRequired: true,
          opportunityFit: procurementStage === 'ACTIVE_SOLICITATION'
            ? 'Potential active procurement; verify current status, complete scope, eligibility, registration, and deadline on the official notice.'
            : procurementStage === 'MARKET_RESEARCH_ONLY'
              ? 'Market research only. This is not an active paid-work request or an award.'
              : procurementStage === 'AWARD_ALREADY_MADE'
                ? 'Award notice: the procurement may already have been awarded. Research only; not an open bid.'
                : 'Pre-solicitation or other notice: monitor and verify before treating it as an active purchase request.',
          workOrderEligible: false,
        }];
      });
      const grantOpportunities = grantRecords.flatMap((record) => {
        const payload = toPayload(record.payload);
        const title = String(payload.title ?? payload.opportunityTitle ?? payload.opportunityName ?? 'Grant funding notice').slice(0, 220);
        const description = [payload.description, payload.agency, payload.opportunityNumber, payload.category]
          .filter(Boolean).map(String).join(' ').replace(/<[^>]*>/g, ' ').slice(0, 700);
        if (!matchesQuery((title + ' ' + description).toLowerCase())) return [];
        return [{
          id: 'grants.gov:' + record.sourceRecordId, source: 'Grants.gov', title,
          company: typeof payload.agency === 'string' ? payload.agency : 'U.S. grant-making agency',
          description, location: 'See official funding notice', url: record.sourceUrl,
          postedAt: typeof payload.openDate === 'string' ? payload.openDate : null,
          retrievedAt: record.retrievedAt.toISOString(),
          closingDate: typeof payload.closeDate === 'string' ? payload.closeDate : null,
          noticeStatus: typeof payload.status === 'string' ? payload.status : null,
          compensation: 'Funding amount and allowable costs vary; see notice',
          type: 'grant-opportunity', applicationRequired: true,
          opportunityFit: 'Funding opportunity, not a customer contract or guaranteed revenue; verify applicant eligibility and allowable costs.',
        }];
      });
      const opportunities = [...samOpportunities, ...grantOpportunities].slice(0, 100);
      if (taskId) await prisma.agentTaskRun.update({ where: { id: taskId }, data: {
        status: 'COMPLETED',
        message: 'Opportunity search completed: ' + opportunities.length + ' public notices (' + samOpportunities.length + ' SAM.gov solicitations, ' + grantOpportunities.length + ' Grants.gov funding notices). No buyer, award, or revenue is assumed.',
        recordsFetched: samRecords.length + grantRecords.length, recordsSaved: 0, recordsFailed: 0, completedAt: new Date(),
      } });
      return res.json({
        ok: true, opportunities,
        sources: [
          { name: 'SAM.gov', url: 'https://sam.gov/content/opportunities', count: samOpportunities.length, note: 'Saved federal solicitations; contract potential only, subject to eligibility and official notice review.' },
          { name: 'Grants.gov', url: 'https://www.grants.gov', count: grantOpportunities.length, note: 'Saved grant notices; funding is not customer revenue and may not permit commercial activity.' },
        ],
        note: 'Search expands related terms and matches any relevant term instead of requiring every word. Results come from previously collected public notices and may be stale. Verify official notices, deadlines, eligibility, source rights, and commercial scope. Remote job listings are excluded because they generally require a person to apply or perform the role. No bids, applications, outreach, contracts, or payments are automated.',
      });
    } catch (error) {
      if (taskId) await prisma.agentTaskRun.update({ where: { id: taskId }, data: {
        status: 'FAILED', message: error instanceof Error ? error.message.slice(0, 450) : 'Opportunity search failed.',
        recordsFailed: 1, completedAt: new Date(),
      } }).catch(() => undefined);
      console.error('Opportunity search failed', error);
      return res.status(502).json({ error: 'Could not retrieve saved public procurement and funding notices. Try again later.' });
    }
  });

  // Restore this user's previously saved notices so bid preparation survives page reloads.
  router.get('/opportunities/saved', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const leads = await prisma.lead.findMany({
        where: { ownerId: user.id, source: { in: ['SAM.gov', 'Grants.gov'] }, sourceKey: { startsWith: `opportunity:${user.id}:` } },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: { id: true, source: true, sourceRecordId: true, createdAt: true },
      });
      return res.json({ ok: true, leads });
    } catch (error) {
      console.error('Saved opportunity restore failed', error);
      return res.status(500).json({ error: 'Could not load saved opportunities.' });
    }
  });

  // Save a reviewed public opportunity to the signed-in user's sales pipeline.
  // Only allow source URLs from the two sources surfaced by Opportunity Hunter.
  router.post('/opportunities/save', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const body = req.body ?? {};
    const source = body.source === 'SAM.gov' ? 'SAM.gov' : body.source === 'Grants.gov' ? 'Grants.gov' : null;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 220) : '';
    const company = typeof body.company === 'string' ? body.company.trim().slice(0, 180) : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1500) : '';
    const opportunityId = typeof body.id === 'string' ? body.id.trim().slice(0, 300) : '';
    let sourceUrl: URL;
    try { sourceUrl = new URL(String(body.url ?? '')); } catch { return res.status(400).json({ error: 'A valid source listing URL is required.' }); }
    const allowedHost = source === 'SAM.gov'
      ? sourceUrl.hostname === 'sam.gov' || sourceUrl.hostname === 'www.sam.gov'
      : source === 'Grants.gov'
        ? sourceUrl.hostname === 'grants.gov' || sourceUrl.hostname === 'www.grants.gov'
        : false;
    if (!source || !title || !company || !opportunityId || sourceUrl.protocol !== 'https:' || !allowedHost) {
      return res.status(400).json({ error: 'Only valid SAM.gov or Grants.gov notices can be saved.' });
    }
    const sourceKey = `opportunity:${user.id}:${source}:${opportunityId}`;
    try {
      const lead = await prisma.lead.upsert({
        where: { sourceKey },
        create: {
          ownerId: user.id, source, sourceRecordId: opportunityId, sourceKey,
          companyName: company, website: sourceUrl.toString(), description: `[${title}] ${description}`.slice(0, 1800),
          stage: 'NEW', notes: 'Saved from Opportunity Hunter. Verify eligibility, compensation, deadlines, and source terms before contacting or applying.',
        },
        update: {},
        select: { id: true, companyName: true, source: true, stage: true, createdAt: true },
      });
      return res.json({ ok: true, lead,
        note: 'Saved as a new pipeline lead. This is not a confirmed buyer, contract, or earned revenue. No contact or application was sent.' });
    } catch (error) {
      console.error('Opportunity pipeline save failed', error);
      return res.status(500).json({ error: 'Could not save this opportunity to the sales pipeline.' });
    }
  });


  // Project EVERYTHING demand-first exchange. Contact details stay private.
  router.get('/broker/board', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const [requests, offers] = await Promise.all([
        prisma.buyerDemandEvent.findMany({
          where: { status: { in: ['BROKER_REQUEST_OPEN', 'BROKER_REQUEST_PRIVATE'] }, OR: [{ contactConsentAt: { not: null } }, { buyerEmail: user.email }] },
          orderBy: { createdAt: 'desc' }, take: 100,
          select: { id: true, query: true, category: true, companyName: true, interest: true, message: true, status: true, buyerEmail: true, createdAt: true },
        }),
        prisma.lead.findMany({
          where: { source: 'PROJECT_EVERYTHING_SUPPLY' }, orderBy: { createdAt: 'desc' }, take: 100,
          select: { id: true, ownerId: true, companyName: true, website: true, description: true, notes: true, createdAt: true },
        }),
      ]);
      const safeOffers = offers.flatMap((offer) => {
        let meta: Record<string, unknown> = {};
        try { meta = JSON.parse(offer.notes ?? '{}'); } catch { return []; }
        if (meta.ownerAuthorized !== true || meta.rightsConfirmed !== true || !meta.introConsentAt) return [];
        return [{ id: offer.id, title: String(meta.title ?? offer.companyName), category: String(meta.category ?? ''),
          companyName: offer.companyName, description: offer.description ?? '', location: String(meta.location ?? ''),
          askingPriceCents: Number(meta.askingPriceCents ?? 0) || null, website: offer.website,
          createdAt: offer.createdAt.toISOString(), isOwner: offer.ownerId === user.id, verification: 'self_attested_not_independently_verified' }];
      });
      const safeRequests = requests.map((item) => {
        let meta: Record<string, unknown> = {};
        try { meta = JSON.parse(item.interest ?? '{}'); } catch { meta = {}; }
        return { id: item.id, title: item.query, category: item.category ?? 'Uncategorized',
          companyName: item.companyName ?? '', description: item.message ?? '', location: String(meta.location ?? ''),
          budgetCents: Number(meta.budgetCents ?? 0) || null, createdAt: item.createdAt.toISOString(),
          status: item.buyerEmail === user.email ? item.status : 'BROKER_REQUEST_OPEN', isOwner: item.buyerEmail === user.email };
      }).filter((item) => item.status === 'BROKER_REQUEST_OPEN' || item.isOwner);
      const matches = safeRequests.filter((item) => item.status === 'BROKER_REQUEST_OPEN').map((request) => {
        const terms = new Set((request.title + ' ' + request.description).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
        const ranked = safeOffers.map((offer) => {
          const supplied = new Set((offer.title + ' ' + offer.description).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
          const overlap = [...terms].filter((word) => supplied.has(word)).length;
          let score = request.category.toLowerCase() === offer.category.toLowerCase() ? 40 : 0;
          score += terms.size ? Math.round(Math.min(1, overlap / Math.max(3, terms.size)) * 60) : 0;
          return { offer, score };
        }).filter((entry) => entry.score >= 25).sort((a, b) => b.score - a.score).slice(0, 10);
        return { requestId: request.id, candidates: ranked };
      });
      return res.json({ ok: true, requests: safeRequests, offers: safeOffers, matches,
        note: 'Candidate matches are not verified availability, contracts, or revenue. Contact details remain private; introductions require human review and both parties’ consent.' });
    } catch (error) {
      console.error('Broker board failed', error);
      return res.status(500).json({ error: 'Unable to load the opportunity exchange.' });
    }
  });

  router.post('/broker/requests', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1800) : '';
    if (title.length < 4 || !category || description.length < 10) return res.status(400).json({ error: 'Add a title, category, and at least 10 characters describing what you need.' });
    const budgetCents = Number(body.budgetCents ?? 0);
    if (!Number.isFinite(budgetCents) || budgetCents < 0) return res.status(400).json({ error: 'Budget must be a non-negative amount in cents.' });
    const optedIn = body.allowIntroductions === true;
    try {
      const request = await prisma.buyerDemandEvent.create({
        data: { query: title, category, buyerName: user.name, buyerEmail: user.email,
          companyName: typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 160) : null,
          message: description,
          interest: JSON.stringify({ location: typeof body.location === 'string' ? body.location.trim().slice(0, 160) : '',
            budgetCents: budgetCents || null, timing: typeof body.timing === 'string' ? body.timing.trim().slice(0, 120) : '',
            contactShareConsentAt: body.allowContactSharing === true ? new Date().toISOString() : null }),
          status: optedIn ? 'BROKER_REQUEST_OPEN' : 'BROKER_REQUEST_PRIVATE',
          contactConsentAt: optedIn ? new Date() : null },
        select: { id: true, query: true, category: true, status: true, createdAt: true },
      });
      return res.status(201).json({ ok: true, request,
        note: optedIn ? 'Request posted without exposing your contact details. No introduction has been made.' : 'Private request saved. Opt in to introductions before it appears to suppliers.' });
    } catch (error) {
      console.error('Broker request failed', error);
      return res.status(500).json({ error: 'Could not save your request.' });
    }
  });

  router.post('/broker/offers', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    const companyName = typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 160) : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1800) : '';
    if (title.length < 4 || !category || companyName.length < 2 || description.length < 10) return res.status(400).json({ error: 'Add a title, category, provider name, and a useful description.' });
    if (body.ownerAuthorized !== true || body.rightsConfirmed !== true || body.allowIntroductions !== true) {
      return res.status(400).json({ error: 'Confirm authority to offer it, the right to provide it, and consent to receive introduction requests.' });
    }
    const website = typeof body.website === 'string' ? body.website.trim() : '';
    let safeWebsite: string | null = null;
    if (website) {
      try { const parsed = new URL(website); if (parsed.protocol !== 'https:') throw new Error('HTTPS required'); safeWebsite = parsed.toString(); }
      catch { return res.status(400).json({ error: 'Website must be a valid HTTPS URL.' }); }
    }
    const meta = { title, category, location: typeof body.location === 'string' ? body.location.trim().slice(0, 160) : '',
      askingPriceCents: Number(body.askingPriceCents ?? 0) || null, ownerAuthorized: true, rightsConfirmed: true,
      introConsentAt: new Date().toISOString(),
      contactShareConsentAt: body.allowContactSharing === true ? new Date().toISOString() : null,
      attestedByUserId: user.id, attestedAt: new Date().toISOString() };
    try {
      const offer = await prisma.lead.create({
        data: { ownerId: user.id, source: 'PROJECT_EVERYTHING_SUPPLY', sourceRecordId: randomUUID(),
          sourceKey: 'project-everything-offer:' + randomUUID(), companyName, website: safeWebsite,
          description, stage: 'QUALIFIED', notes: JSON.stringify(meta),
          activities: { create: [{ type: 'BROKER_OFFER_ATTESTATION', description: 'Provider attested to authority, rights to supply, and consent to receive introduction requests.' }] } },
        select: { id: true, companyName: true, stage: true, createdAt: true },
      });
      return res.status(201).json({ ok: true, offer, note: 'Offer saved. Contact details remain private; matches are candidates pending verification.' });
    } catch (error) {
      console.error('Broker offer failed', error);
      return res.status(500).json({ error: 'Could not save your supplier offer.' });
    }
  });


  router.post('/broker/introduction-requests', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
    const offerId = typeof req.body?.offerId === 'string' ? req.body.offerId.trim() : '';
    if (!requestId || !offerId) return res.status(400).json({ error: 'A buyer request and supplier offer are required.' });
    try {
      const [buyerRequest, supplierOffer] = await Promise.all([
        prisma.buyerDemandEvent.findUnique({ where: { id: requestId } }),
        prisma.lead.findUnique({ where: { id: offerId }, select: { id: true, ownerId: true, source: true, notes: true, companyName: true } }),
      ]);
      if (!buyerRequest || buyerRequest.status !== 'BROKER_REQUEST_OPEN' || !buyerRequest.contactConsentAt) {
        return res.status(404).json({ error: 'This buyer request is not open for introductions.' });
      }
      if (!supplierOffer || supplierOffer.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'This supplier offer is not available.' });
      }
      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(supplierOffer.notes ?? '{}'); } catch { meta = {}; }
      if (meta.ownerAuthorized !== true || meta.rightsConfirmed !== true || !meta.introConsentAt) {
        return res.status(409).json({ error: 'Supplier authority, rights, or introduction consent is missing.' });
      }
      const isBuyer = buyerRequest.buyerEmail === user.email;
      const isSupplier = supplierOffer.ownerId === user.id;
      if (!isBuyer && !isSupplier && user.role !== 'admin') return res.status(403).json({ error: 'Only a participating buyer, supplier, or administrator can request this introduction.' });
      if (isBuyer && isSupplier) return res.status(400).json({ error: 'A user cannot broker an introduction between their own request and offer.' });
      const marker = requestId;
      const existing = await prisma.leadActivity.findFirst({
        where: { leadId: supplierOffer.id, type: 'BROKER_INTRODUCTION_REQUESTED', description: { contains: marker } },
        select: { id: true },
      });
      if (existing) return res.status(409).json({ error: 'An introduction review is already pending for this match.' });
      const event = {
        requestId, offerId, requesterUserId: user.id, requestTitle: buyerRequest.query,
        supplierName: supplierOffer.companyName, status: 'PENDING_HUMAN_REVIEW',
        createdAt: new Date().toISOString(),
      };
      await prisma.leadActivity.create({
        data: { leadId: supplierOffer.id, type: 'BROKER_INTRODUCTION_REQUESTED', description: JSON.stringify(event) },
      });
      return res.status(202).json({
        ok: true, status: 'PENDING_HUMAN_REVIEW',
        note: 'Introduction request recorded for human review. No contact details were shared and no message was sent.',
      });
    } catch (error) {
      console.error('Broker introduction request failed', error);
      return res.status(500).json({ error: 'Could not record the introduction request.' });
    }
  });


  const requireBrokerAdmin: express.RequestHandler = (req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
    next();
  };

  // Demand-first radar ranks internal buyer demand against authorized supplier offers.
  // It exposes no personal contact fields and treats budget/asking-price differences as unverified signals.
  router.get('/broker/admin/radar', requireBrokerAdmin, async (_req, res) => {
    try {
      const [requests, offers] = await Promise.all([
        prisma.buyerDemandEvent.findMany({
          where: { status: 'BROKER_REQUEST_OPEN', contactConsentAt: { not: null } },
          orderBy: { createdAt: 'desc' }, take: 250,
          select: { id: true, query: true, category: true, companyName: true, message: true, interest: true, createdAt: true },
        }),
        prisma.lead.findMany({
          where: { source: 'PROJECT_EVERYTHING_SUPPLY' },
          orderBy: { createdAt: 'desc' }, take: 250,
          select: { id: true, companyName: true, description: true, website: true, notes: true, createdAt: true },
        }),
      ]);
      const safeOffers = offers.flatMap((offer) => {
        let meta: Record<string, unknown> = {};
        try { meta = JSON.parse(offer.notes ?? '{}'); } catch { return []; }
        if (meta.ownerAuthorized !== true || meta.rightsConfirmed !== true || !meta.introConsentAt) return [];
        const askingPrice = Number(meta.askingPriceCents ?? 0);
        return [{
          id: offer.id, title: String(meta.title ?? offer.companyName), category: String(meta.category ?? 'Uncategorized'),
          company: offer.companyName, description: offer.description ?? '', location: String(meta.location ?? ''),
          askingPriceCents: Number.isSafeInteger(askingPrice) && askingPrice > 0 ? askingPrice : null,
          website: offer.website, createdAt: offer.createdAt,
          authority: 'self_attested_not_independently_verified',
        }];
      });
      const rows = requests.map((request) => {
        let meta: Record<string, unknown> = {};
        try { meta = JSON.parse(request.interest ?? '{}'); } catch { meta = {}; }
        const budget = Number(meta.budgetCents ?? 0);
        const buyerTerms = new Set((request.query + ' ' + (request.message ?? '')).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
        const ranked = safeOffers.map((offer) => {
          const supplierTerms = new Set((offer.title + ' ' + offer.description).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
          const overlap = [...buyerTerms].filter((word) => supplierTerms.has(word)).length;
          const termScore = buyerTerms.size ? Math.round(Math.min(1, overlap / Math.max(3, buyerTerms.size)) * 55) : 0;
          const categoryMatch = String(request.category ?? '').trim().toLowerCase() === offer.category.trim().toLowerCase();
          const location = String(meta.location ?? '').trim().toLowerCase();
          const locationMatch = Boolean(location && offer.location && location === offer.location.trim().toLowerCase());
          const priceFit = budget > 0 && offer.askingPriceCents !== null && offer.askingPriceCents <= budget;
          const score = Math.min(100, termScore + (categoryMatch ? 30 : 0) + (locationMatch ? 10 : 0) + (priceFit ? 5 : 0));
          const spreadSignalCents = budget > 0 && offer.askingPriceCents !== null ? budget - offer.askingPriceCents : null;
          return {
            offer: { id: offer.id, title: offer.title, category: offer.category, company: offer.company,
              description: offer.description, location: offer.location, askingPriceCents: offer.askingPriceCents,
              website: offer.website, authority: offer.authority },
            score, categoryMatch, locationMatch, priceFit, spreadSignalCents,
          };
        }).filter((item) => item.score >= 20).sort((a, b) => b.score - a.score).slice(0, 5);
        return {
          id: request.id, title: request.query, category: request.category ?? 'Uncategorized',
          buyerCompany: request.companyName ?? 'Buyer not listed', description: request.message ?? '',
          budgetCents: Number.isSafeInteger(budget) && budget > 0 ? budget : null,
          createdAt: request.createdAt.toISOString(), candidateCount: ranked.length, candidates: ranked,
        };
      }).sort((a, b) => b.candidateCount - a.candidateCount || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const matchCount = rows.reduce((total, row) => total + row.candidateCount, 0);
      const positiveSpreadSignals = rows.reduce((total, row) => total + row.candidates.filter((item) => item.spreadSignalCents !== null && item.spreadSignalCents > 0).length, 0);
      return res.json({
        ok: true, summary: {
          openBuyerRequests: requests.length, authorizedOffers: safeOffers.length,
          buyerRequestsWithCandidates: rows.filter((row) => row.candidateCount > 0).length,
          candidatePairs: matchCount, positiveBudgetSpreadSignals: positiveSpreadSignals,
        },
        opportunities: rows,
        note: 'Internal opt-in demand and self-attested supplier offers only. Match scores are directional. Budget-minus-asking-price is not profit, margin, available cash, or a confirmed commission. Supplier authority and rights require independent review before any introduction.',
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Broker opportunity radar failed', error);
      return res.status(500).json({ error: 'Unable to calculate the opportunity radar.' });
    }
  });

  router.get('/broker/admin/deals', requireBrokerAdmin, async (_req, res) => {
    try {
      const activities = await prisma.leadActivity.findMany({
        where: { type: 'BROKER_INTRODUCTION_REQUESTED' },
        orderBy: { createdAt: 'desc' }, take: 200,
        include: { lead: { select: { id: true, ownerId: true, companyName: true, source: true, notes: true } } },
      });
      const parsed = activities.flatMap((activity) => {
        try {
          const event = JSON.parse(activity.description) as Record<string, unknown>;
          return [{ activity, event }];
        } catch { return []; }
      });
      const buyerIds = [...new Set(parsed.map(({ event }) => String(event.requestId ?? '')).filter(Boolean))];
      const buyerRequests = await prisma.buyerDemandEvent.findMany({
        where: { id: { in: buyerIds } },
        select: { id: true, query: true, category: true, buyerName: true, buyerEmail: true, companyName: true, status: true, contactConsentAt: true, interest: true, createdAt: true },
      });
      const buyerById = new Map(buyerRequests.map((request) => [request.id, request]));
      const supplierIds = [...new Set(parsed.map(({ activity }) => activity.lead.ownerId))];
      const supplierUsers = await prisma.user.findMany({ where: { id: { in: supplierIds } }, select: { id: true, email: true } });
      const supplierEmailById = new Map(supplierUsers.map((item) => [item.id, item.email]));
      const stageEvents = await prisma.leadActivity.findMany({
        where: { type: 'BROKER_DEAL_STAGE_UPDATED' }, orderBy: { createdAt: 'desc' }, take: 500,
        select: { description: true, createdAt: true },
      });
      const actionEvents = await prisma.leadActivity.findMany({
        where: { type: 'BROKER_DEAL_ACTION_UPDATED' }, orderBy: { createdAt: 'desc' }, take: 1000,
        select: { description: true, createdAt: true },
      });
      const latestActionsByIntro = new Map<string, Map<string, Record<string, unknown>>>();
      for (const actionEvent of actionEvents) {
        try {
          const action = JSON.parse(actionEvent.description) as Record<string, unknown>;
          const introId = String(action.introductionActivityId ?? '');
          const actionId = String(action.actionId ?? '');
          if (!introId || !actionId) continue;
          if (!latestActionsByIntro.has(introId)) latestActionsByIntro.set(introId, new Map());
          const actionMap = latestActionsByIntro.get(introId)!;
          if (!actionMap.has(actionId)) actionMap.set(actionId, { ...action, updatedAt: actionEvent.createdAt.toISOString() });
        } catch { /* Ignore malformed legacy action rows. */ }
      }
      const latestStageByIntro = new Map<string, { stage: string; expectedValueCents: number | null; commissionPercent: number | null; note: string | null; evidenceReference: string | null; updatedAt: string }>();
      for (const stageEvent of stageEvents) {
        try {
          const stageData = JSON.parse(stageEvent.description) as Record<string, unknown>;
          const introId = String(stageData.introductionActivityId ?? '');
          if (!introId || latestStageByIntro.has(introId)) continue;
          latestStageByIntro.set(introId, {
            stage: String(stageData.stage ?? 'INTRODUCTION_APPROVED'),
            expectedValueCents: Number.isInteger(stageData.expectedValueCents) ? Number(stageData.expectedValueCents) : null,
            commissionPercent: typeof stageData.commissionPercent === 'number' ? stageData.commissionPercent : null,
            note: typeof stageData.note === 'string' ? stageData.note : null,
            evidenceReference: typeof stageData.evidenceReference === 'string' ? stageData.evidenceReference : null,
            updatedAt: stageEvent.createdAt.toISOString(),
          });
        } catch { /* Ignore malformed legacy activity rows. */ }
      }
      const deals = parsed.map(({ activity, event }) => {
        const request = buyerById.get(String(event.requestId ?? ''));
        let supplierMeta: Record<string, unknown> = {};
        let buyerMeta: Record<string, unknown> = {};
        try { supplierMeta = JSON.parse(activity.lead.notes ?? '{}'); } catch { supplierMeta = {}; }
        try { buyerMeta = JSON.parse(request?.interest ?? '{}'); } catch { buyerMeta = {}; }
        const status = String(event.status ?? 'PENDING_HUMAN_REVIEW');
        const buyerContactSharingAllowed = typeof buyerMeta.contactShareConsentAt === 'string' && Boolean(buyerMeta.contactShareConsentAt);
        const supplierContactSharingAllowed = typeof supplierMeta.contactShareConsentAt === 'string' && Boolean(supplierMeta.contactShareConsentAt);
        const canShowContacts = status === 'APPROVED_FOR_MANUAL_INTRODUCTION' && buyerContactSharingAllowed && supplierContactSharingAllowed;
        return {
          id: activity.id, requestId: String(event.requestId ?? ''), offerId: activity.lead.id,
          requestTitle: request?.query ?? String(event.requestTitle ?? 'Unavailable request'),
          category: request?.category ?? 'Uncategorized', buyerName: request?.buyerName ?? 'Buyer unavailable',
          buyerCompany: request?.companyName ?? null, supplierCompany: activity.lead.companyName,
          supplierUserId: activity.lead.ownerId, status, requestedAt: activity.createdAt.toISOString(),
          buyerOptedIn: request?.status === 'BROKER_REQUEST_OPEN' && Boolean(request.contactConsentAt),
          supplierAttested: supplierMeta.ownerAuthorized === true && supplierMeta.rightsConfirmed === true && Boolean(supplierMeta.introConsentAt),
          buyerContactSharingAllowed, supplierContactSharingAllowed,
          buyerContactEmail: canShowContacts ? request?.buyerEmail ?? null : null,
          supplierContactEmail: canShowContacts ? supplierEmailById.get(activity.lead.ownerId) ?? null : null,
          decisionAt: typeof event.decisionAt === 'string' ? event.decisionAt : null,
          decisionNote: typeof event.decisionNote === 'string' ? event.decisionNote : null,
          dealTracking: latestStageByIntro.get(activity.id) ?? null,
          actionItems: [...(latestActionsByIntro.get(activity.id)?.values() ?? [])],
        };
      });
      const counts = {
        pending: deals.filter((deal) => deal.status === 'PENDING_HUMAN_REVIEW').length,
        approved: deals.filter((deal) => deal.status === 'APPROVED_FOR_MANUAL_INTRODUCTION').length,
        declined: deals.filter((deal) => deal.status === 'DECLINED').length,
      };
      return res.json({ ok: true, counts, deals, updatedAt: new Date().toISOString(),
        note: 'Approval records permission for a human administrator to make a manual introduction. It does not send messages, share contact details with the other party, sign agreements, or record revenue.' });
    } catch (error) {
      console.error('Broker admin deal queue failed', error);
      return res.status(500).json({ error: 'Could not load the deal review queue.' });
    }
  });

  router.patch('/broker/admin/deals/:activityId', requireBrokerAdmin, async (req, res) => {
    const activityId = typeof req.params.activityId === 'string' ? req.params.activityId : '';
    const decision = req.body?.decision;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    if (!activityId || !['approve', 'decline'].includes(decision)) {
      return res.status(400).json({ error: 'Choose approve or decline for a valid introduction request.' });
    }
    try {
      const activity = await prisma.leadActivity.findUnique({
        where: { id: activityId },
        include: { lead: { select: { id: true, ownerId: true, source: true, notes: true } } },
      });
      if (!activity || activity.type !== 'BROKER_INTRODUCTION_REQUESTED' || activity.lead.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'Introduction request not found.' });
      }
      let event: Record<string, unknown>;
      try { event = JSON.parse(activity.description) as Record<string, unknown>; }
      catch { return res.status(409).json({ error: 'Introduction request record is invalid.' }); }
      if (event.status !== 'PENDING_HUMAN_REVIEW') return res.status(409).json({ error: 'This request has already been reviewed.' });
      const buyerRequest = await prisma.buyerDemandEvent.findUnique({ where: { id: String(event.requestId ?? '') } });
      let supplierMeta: Record<string, unknown> = {};
      try { supplierMeta = JSON.parse(activity.lead.notes ?? '{}'); } catch { supplierMeta = {}; }
      let buyerMeta: Record<string, unknown> = {};
      try { buyerMeta = JSON.parse(buyerRequest?.interest ?? '{}'); } catch { buyerMeta = {}; }
      if (!buyerRequest || buyerRequest.status !== 'BROKER_REQUEST_OPEN' || !buyerRequest.contactConsentAt ||
          supplierMeta.ownerAuthorized !== true || supplierMeta.rightsConfirmed !== true || !supplierMeta.introConsentAt ||
          typeof buyerMeta.contactShareConsentAt !== 'string' || typeof supplierMeta.contactShareConsentAt !== 'string') {
        return res.status(409).json({ error: 'Buyer opt-in, supplier authority, and both parties’ explicit contact-sharing consent are required before approval.' });
      }
      const now = new Date().toISOString();
      const nextEvent = { ...event, status: decision === 'approve' ? 'APPROVED_FOR_MANUAL_INTRODUCTION' : 'DECLINED',
        decisionAt: now, decisionNote: note || null };
      await prisma.leadActivity.update({ where: { id: activityId }, data: { description: JSON.stringify(nextEvent) } });
      return res.json({ ok: true, status: nextEvent.status,
        note: decision === 'approve'
          ? 'Approved for a human to coordinate a manual introduction. No message was sent and no contact details were shared.'
          : 'Request declined. No message was sent and no contact details were shared.' });
    } catch (error) {
      console.error('Broker introduction review failed', error);
      return res.status(500).json({ error: 'Could not update the introduction review.' });
    }
  });


  router.patch('/broker/admin/deals/:activityId/stage', requireBrokerAdmin, async (req, res) => {
    const activityId = typeof req.params.activityId === 'string' ? req.params.activityId : '';
    const stage = req.body?.stage;
    const expectedValueCents = req.body?.expectedValueCents;
    const commissionPercent = req.body?.commissionPercent;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim().slice(0, 500) : '';
    const allowedStages = ['INTRODUCTION_APPROVED', 'DISCOVERY', 'NEGOTIATION', 'CONTRACTED', 'FULFILLED', 'WON', 'LOST'];
    if (!activityId || !allowedStages.includes(stage)) return res.status(400).json({ error: 'Choose a valid deal stage.' });
    if (expectedValueCents !== null && expectedValueCents !== undefined &&
        (!Number.isSafeInteger(expectedValueCents) || expectedValueCents < 0 || expectedValueCents > 100000000000)) {
      return res.status(400).json({ error: 'Expected deal value must be a non-negative amount in cents.' });
    }
    if (commissionPercent !== null && commissionPercent !== undefined &&
        (typeof commissionPercent !== 'number' || !Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 50)) {
      return res.status(400).json({ error: 'Commission estimate must be between 0 and 50 percent.' });
    }
    try {
      const intro = await prisma.leadActivity.findUnique({
        where: { id: activityId }, include: { lead: { select: { source: true } } },
      });
      if (!intro || intro.type !== 'BROKER_INTRODUCTION_REQUESTED' || intro.lead.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'Broker introduction not found.' });
      }
      let event: Record<string, unknown>;
      try { event = JSON.parse(intro.description) as Record<string, unknown>; }
      catch { return res.status(409).json({ error: 'Introduction record is invalid.' }); }
      if (event.status !== 'APPROVED_FOR_MANUAL_INTRODUCTION') {
        return res.status(409).json({ error: 'Only approved introductions can enter deal tracking.' });
      }
      const priorStageEvents = await prisma.leadActivity.findMany({
        where: { leadId: intro.leadId, type: 'BROKER_DEAL_STAGE_UPDATED' },
        orderBy: { createdAt: 'desc' }, take: 100, select: { description: true },
      });
      const latestStage = priorStageEvents.map((item) => {
        try { return JSON.parse(item.description) as Record<string, unknown>; } catch { return {}; }
      }).find((item) => item.introductionActivityId === activityId);
      const currentStage = typeof latestStage?.stage === 'string' ? latestStage.stage : 'INTRODUCTION_APPROVED';
      const evidenceRequiredStages = ['CONTRACTED', 'FULFILLED', 'WON'];
      if (evidenceRequiredStages.includes(stage) && note.length < 30) {
        return res.status(400).json({ error: 'Add at least 30 characters describing the agreement or fulfillment evidence before recording this milestone.' });
      }
      if (evidenceRequiredStages.includes(stage) && evidenceReference.length < 6) {
        return res.status(400).json({ error: 'Add a document URL or internal evidence-record reference for this milestone.' });
      }
      if (evidenceReference.startsWith('http://') || evidenceReference.startsWith('https://')) {
        try { const evidenceUrl = new URL(evidenceReference); if (evidenceUrl.protocol !== 'https:') throw new Error('HTTPS required'); }
        catch { return res.status(400).json({ error: 'Evidence links must use HTTPS. Internal record references are also accepted.' }); }
      }
      if (stage === 'FULFILLED' && !['CONTRACTED', 'FULFILLED'].includes(currentStage)) {
        return res.status(409).json({ error: 'A deal must be recorded as CONTRACTED before it can be marked FULFILLED.' });
      }
      if (stage === 'WON' && !['FULFILLED', 'WON'].includes(currentStage)) {
        return res.status(409).json({ error: 'A deal must be recorded as FULFILLED before it can be marked WON.' });
      }
      if (currentStage === 'WON' && stage !== 'WON') {
        return res.status(409).json({ error: 'A WON deal is terminal; use the commission ledger for receipt verification or reversal.' });
      }
      const forecast = expectedValueCents == null || commissionPercent == null
        ? null : Math.round(expectedValueCents * commissionPercent / 100);
      await prisma.leadActivity.create({
        data: { leadId: intro.leadId, type: 'BROKER_DEAL_STAGE_UPDATED', description: JSON.stringify({
          introductionActivityId: activityId, requestId: event.requestId, offerId: event.offerId,
          stage, expectedValueCents: expectedValueCents ?? null, commissionPercent: commissionPercent ?? null,
          estimatedCommissionCents: forecast, note, evidenceReference: evidenceReference || null, updatedAt: new Date().toISOString(),
        }) },
      });
      return res.json({ ok: true, stage, expectedValueCents: expectedValueCents ?? null,
        commissionPercent: commissionPercent ?? null, estimatedCommissionCents: forecast,
        note: 'Deal tracking saved. Forecast commission is not actual revenue; only cleared, reconciled receipts count as revenue.' });
    } catch (error) {
      console.error('Broker deal stage update failed', error);
      return res.status(500).json({ error: 'Could not update deal tracking.' });
    }
  });



  router.post('/broker/admin/deals/:activityId/actions', requireBrokerAdmin, async (req, res) => {
    const activityId = typeof req.params.activityId === 'string' ? req.params.activityId : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 500) : '';
    const assignedTo = req.body?.assignedTo;
    const dueAt = typeof req.body?.dueAt === 'string' ? req.body.dueAt : '';
    if (!activityId || title.length < 4 || !['BUYER', 'SUPPLIER', 'BROKER'].includes(assignedTo) ||
        !dueAt || !Number.isFinite(Date.parse(dueAt))) {
      return res.status(400).json({ error: 'Provide a task title, responsible party, and valid due date.' });
    }
    try {
      const intro = await prisma.leadActivity.findUnique({
        where: { id: activityId }, include: { lead: { select: { id: true, source: true } } },
      });
      if (!intro || intro.type !== 'BROKER_INTRODUCTION_REQUESTED' || intro.lead.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'Broker introduction not found.' });
      }
      let event: Record<string, unknown>;
      try { event = JSON.parse(intro.description) as Record<string, unknown>; }
      catch { return res.status(409).json({ error: 'Introduction record is invalid.' }); }
      if (event.status !== 'APPROVED_FOR_MANUAL_INTRODUCTION') {
        return res.status(409).json({ error: 'Only approved introductions can have deal action items.' });
      }
      const actionId = randomUUID();
      const now = new Date().toISOString();
      const action = { introductionActivityId: activityId, actionId, title, details, assignedTo,
        dueAt: new Date(dueAt).toISOString(), status: 'OPEN', completionNote: null, evidenceReference: null, createdAt: now };
      await prisma.leadActivity.create({ data: { leadId: intro.leadId, type: 'BROKER_DEAL_ACTION_UPDATED', description: JSON.stringify(action) } });
      return res.status(201).json({ ok: true, action, note: 'Internal deal task created. No message was sent and no party was notified.' });
    } catch (error) {
      console.error('Broker deal action creation failed', error);
      return res.status(500).json({ error: 'Could not create deal action item.' });
    }
  });

  router.patch('/broker/admin/deals/:activityId/actions/:actionId', requireBrokerAdmin, async (req, res) => {
    const activityId = typeof req.params.activityId === 'string' ? req.params.activityId : '';
    const actionId = typeof req.params.actionId === 'string' ? req.params.actionId : '';
    const status = req.body?.status;
    const completionNote = typeof req.body?.completionNote === 'string' ? req.body.completionNote.trim().slice(0, 500) : '';
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim().slice(0, 500) : '';
    if (!activityId || !actionId || !['OPEN', 'BLOCKED', 'COMPLETED'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid deal task and status.' });
    }
    if (status === 'COMPLETED' && (completionNote.length < 30 || evidenceReference.length < 6)) {
      return res.status(400).json({ error: 'Completion requires a note of at least 30 characters and an evidence reference.' });
    }
    if (evidenceReference.startsWith('http://') || evidenceReference.startsWith('https://')) {
      try { const evidenceUrl = new URL(evidenceReference); if (evidenceUrl.protocol !== 'https:') throw new Error('HTTPS required'); }
      catch { return res.status(400).json({ error: 'Evidence links must use HTTPS. Internal record references are also accepted.' }); }
    }
    try {
      const intro = await prisma.leadActivity.findUnique({
        where: { id: activityId }, include: { lead: { select: { id: true, source: true } } },
      });
      if (!intro || intro.type !== 'BROKER_INTRODUCTION_REQUESTED' || intro.lead.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'Broker introduction not found.' });
      }
      let introEvent: Record<string, unknown>;
      try { introEvent = JSON.parse(intro.description) as Record<string, unknown>; }
      catch { return res.status(409).json({ error: 'Introduction record is invalid.' }); }
      if (introEvent.status !== 'APPROVED_FOR_MANUAL_INTRODUCTION') {
        return res.status(409).json({ error: 'Only approved introductions can update deal action items.' });
      }
      const priorEvents = await prisma.leadActivity.findMany({
        where: { leadId: intro.leadId, type: 'BROKER_DEAL_ACTION_UPDATED' },
        orderBy: { createdAt: 'desc' }, take: 1000, select: { description: true },
      });
      const current = priorEvents.map((row) => {
        try { return JSON.parse(row.description) as Record<string, unknown>; } catch { return {}; }
      }).find((row) => row.introductionActivityId === activityId && row.actionId === actionId);
      if (!current) return res.status(404).json({ error: 'Deal action item not found.' });
      if (current.status === 'COMPLETED' && status !== 'COMPLETED') {
        return res.status(409).json({ error: 'Completed action items are immutable; create a follow-up task if more work is needed.' });
      }
      const updated = { ...current, status, completionNote: status === 'COMPLETED' ? completionNote : null,
        evidenceReference: status === 'COMPLETED' ? evidenceReference : null, updatedAt: new Date().toISOString() };
      await prisma.leadActivity.create({ data: { leadId: intro.leadId, type: 'BROKER_DEAL_ACTION_UPDATED', description: JSON.stringify(updated) } });
      return res.json({ ok: true, action: updated, note: 'Deal task update saved. This is an internal record only; no party was notified.' });
    } catch (error) {
      console.error('Broker deal action update failed', error);
      return res.status(500).json({ error: 'Could not update deal action item.' });
    }
  });

  // Verified commission ledger: pending evidence is never counted as revenue.
  router.get('/broker/admin/ledger', requireBrokerAdmin, async (_req, res) => {
    try {
      const [receipts, cleared, pendingCount, reversedCount] = await Promise.all([
        prisma.brokerCommissionReceipt.findMany({
          orderBy: { createdAt: 'desc' }, take: 250,
          include: {
            introduction: { include: { lead: { select: { companyName: true } } } },
            events: { orderBy: { createdAt: 'asc' } },
          },
        }),
        prisma.brokerCommissionReceipt.aggregate({
          where: { status: 'CLEARED', currency: 'USD' }, _sum: { amountCents: true }, _count: { _all: true },
        }),
        prisma.brokerCommissionReceipt.count({ where: { status: 'PENDING_VERIFICATION' } }),
        prisma.brokerCommissionReceipt.count({ where: { status: 'REVERSED' } }),
      ]);
      return res.json({
        ok: true,
        summary: {
          clearedRevenueCents: cleared._sum.amountCents ?? 0,
          clearedReceiptCount: cleared._count._all,
          pendingVerificationCount: pendingCount,
          reversedReceiptCount: reversedCount,
        },
        receipts: receipts.map((receipt) => ({
          id: receipt.id, introductionActivityId: receipt.introductionActivityId,
          deal: receipt.introduction.lead.companyName,
          amountCents: receipt.amountCents, currency: receipt.currency, source: receipt.source,
          externalReference: receipt.externalReference, evidenceUrl: receipt.evidenceUrl,
          evidenceNote: receipt.evidenceNote, status: receipt.status,
          receivedAt: receipt.receivedAt?.toISOString() ?? null,
          verifiedAt: receipt.verifiedAt?.toISOString() ?? null,
          verifiedByUserId: receipt.verifiedByUserId, reversalReason: receipt.reversalReason,
          createdAt: receipt.createdAt.toISOString(),
          history: receipt.events.map((event) => ({ eventType: event.eventType, note: event.note, createdAt: event.createdAt.toISOString() })),
        })),
        note: 'Only administrator-verified CLEARED receipts count as commission revenue. Pending, estimated, contracted, or disputed amounts are excluded. Verification requires checking the external payment evidence outside this app.',
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Broker commission ledger read failed', error);
      return res.status(500).json({ error: 'Unable to load the commission ledger.' });
    }
  });

  router.post('/broker/admin/deals/:activityId/receipts', requireBrokerAdmin, async (req, res) => {
    const activityId = typeof req.params.activityId === 'string' ? req.params.activityId : '';
    const amountCents = req.body?.amountCents;
    const source = typeof req.body?.source === 'string' ? req.body.source.trim().toUpperCase() : '';
    const externalReference = typeof req.body?.externalReference === 'string' ? req.body.externalReference.trim().slice(0, 180) : '';
    const evidenceNote = typeof req.body?.evidenceNote === 'string' ? req.body.evidenceNote.trim().slice(0, 1200) : '';
    const evidenceUrl = typeof req.body?.evidenceUrl === 'string' ? req.body.evidenceUrl.trim().slice(0, 1000) : '';
    const receivedAt = req.body?.receivedAt ? new Date(req.body.receivedAt) : null;
    const allowedSources = ['BANK_STATEMENT', 'PARTNER_REMITTANCE', 'STRIPE', 'CHECK', 'OTHER'];
    if (!activityId || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100000000000 ||
        !allowedSources.includes(source) || externalReference.length < 3 || evidenceNote.length < 20) {
      return res.status(400).json({ error: 'Provide a positive amount, supported payment source, unique external reference, and at least 20 characters of evidence notes.' });
    }
    if (evidenceUrl) {
      try { const parsed = new URL(evidenceUrl); if (parsed.protocol !== 'https:') throw new Error('HTTPS required'); }
      catch { return res.status(400).json({ error: 'Evidence URL must be a valid HTTPS link.' }); }
    }
    if (receivedAt && Number.isNaN(receivedAt.getTime())) return res.status(400).json({ error: 'Receipt date is invalid.' });
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const intro = await prisma.leadActivity.findUnique({
        where: { id: activityId }, include: { lead: { select: { id: true, source: true } } },
      });
      if (!intro || intro.type !== 'BROKER_INTRODUCTION_REQUESTED' || intro.lead.source !== 'PROJECT_EVERYTHING_SUPPLY') {
        return res.status(404).json({ error: 'Approved broker introduction not found.' });
      }
      let introData: Record<string, unknown>;
      try { introData = JSON.parse(intro.description) as Record<string, unknown>; }
      catch { return res.status(409).json({ error: 'Introduction record is invalid.' }); }
      if (introData.status !== 'APPROVED_FOR_MANUAL_INTRODUCTION') {
        return res.status(409).json({ error: 'Only approved introductions can have commission receipts.' });
      }
      const stageEvents = await prisma.leadActivity.findMany({
        where: { leadId: intro.leadId, type: 'BROKER_DEAL_STAGE_UPDATED' },
        orderBy: { createdAt: 'desc' }, take: 100, select: { description: true },
      });
      const latestStage = stageEvents.map((item) => {
        try { return JSON.parse(item.description) as Record<string, unknown>; } catch { return {}; }
      }).find((item) => item.introductionActivityId === activityId);
      if (!latestStage || !['CONTRACTED', 'FULFILLED', 'WON'].includes(String(latestStage.stage))) {
        return res.status(409).json({ error: 'Record a contracted, fulfilled, or won deal stage before logging a commission receipt.' });
      }
      const receipt = await prisma.brokerCommissionReceipt.create({
        data: {
          introductionActivityId: activityId, amountCents, currency: 'USD', source,
          externalReference, evidenceUrl: evidenceUrl || null, evidenceNote,
          status: 'PENDING_VERIFICATION', receivedAt,
          events: { create: [{ actorUserId: user.id, eventType: 'RECEIPT_RECORDED', note: 'Receipt entered as pending external verification. Not counted as revenue.' }] },
        },
        select: { id: true, status: true, amountCents: true, externalReference: true },
      });
      return res.status(201).json({ ok: true, receipt, note: 'Receipt recorded as PENDING VERIFICATION. It is not counted as revenue until an administrator checks the external evidence and clears it.' });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'P2002') {
        return res.status(409).json({ error: 'That external payment reference is already recorded.' });
      }
      console.error('Broker commission receipt create failed', error);
      return res.status(500).json({ error: 'Unable to record the commission receipt.' });
    }
  });

  router.patch('/broker/admin/receipts/:receiptId/verify', requireBrokerAdmin, async (req, res) => {
    const receiptId = String(req.params.receiptId || '');
    const note = typeof req.body?.verificationNote === 'string' ? req.body.verificationNote.trim().slice(0, 1200) : '';
    if (!receiptId || note.length < 30) return res.status(400).json({ error: 'Explain how you independently checked the payment in at least 30 characters.' });
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const receipt = await prisma.brokerCommissionReceipt.findUnique({ where: { id: receiptId } });
      if (!receipt) return res.status(404).json({ error: 'Receipt not found.' });
      if (receipt.status !== 'PENDING_VERIFICATION') return res.status(409).json({ error: 'Only pending receipts can be verified.' });
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        const changed = await tx.brokerCommissionReceipt.updateMany({
          where: { id: receiptId, status: 'PENDING_VERIFICATION' },
          data: { status: 'CLEARED', verifiedByUserId: user.id, verifiedAt: now },
        });
        if (changed.count !== 1) throw new Error('Receipt state changed before verification completed.');
        await tx.brokerCommissionReceiptEvent.create({
          data: { receiptId, actorUserId: user.id, eventType: 'RECEIPT_CLEARED', note },
        });
      });
      return res.json({ ok: true, status: 'CLEARED', note: 'Receipt cleared and now included in verified commission revenue.' });
    } catch (error) {
      console.error('Broker commission receipt verification failed', error);
      return res.status(500).json({ error: 'Unable to verify the commission receipt.' });
    }
  });

  router.patch('/broker/admin/receipts/:receiptId/reverse', requireBrokerAdmin, async (req, res) => {
    const receiptId = String(req.params.receiptId || '');
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1200) : '';
    if (!receiptId || reason.length < 20) return res.status(400).json({ error: 'Provide a reversal reason of at least 20 characters.' });
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const receipt = await prisma.brokerCommissionReceipt.findUnique({ where: { id: receiptId } });
      if (!receipt) return res.status(404).json({ error: 'Receipt not found.' });
      if (receipt.status !== 'CLEARED') return res.status(409).json({ error: 'Only cleared receipts can be reversed.' });
      await prisma.$transaction(async (tx) => {
        const changed = await tx.brokerCommissionReceipt.updateMany({
          where: { id: receiptId, status: 'CLEARED' },
          data: { status: 'REVERSED', reversalReason: reason },
        });
        if (changed.count !== 1) throw new Error('Receipt state changed before reversal completed.');
        await tx.brokerCommissionReceiptEvent.create({
          data: { receiptId, actorUserId: user.id, eventType: 'RECEIPT_REVERSED', note: reason },
        });
      });
      return res.json({ ok: true, status: 'REVERSED', note: 'Receipt reversed and removed from verified commission revenue. The audit history is retained.' });
    } catch (error) {
      console.error('Broker commission receipt reversal failed', error);
      return res.status(500).json({ error: 'Unable to reverse the commission receipt.' });
    }
  });


  // Demand-side discovery scout: official procurement and grant notices only.
  // It does not persist scraped content, contact anyone, bid, apply, or claim profitability.
  router.get('/opportunities/scout', requireAgentRole, async (_req, res) => {
    try {
      const scan = await prisma.opportunityScoutScan.findFirst({
        where: { status: 'COMPLETED' },
        orderBy: { startedAt: 'desc' },
        include: { items: { include: { item: true }, orderBy: { observedAt: 'desc' } } },
      });
      if (!scan) {
        return res.json({
          ok: true, summary: { listings: 0, categories: 0, multipleListingCategories: 0 },
          groups: [], sources: [
            { name: 'SAM.gov', rights: 'official API notices; internal research', termsUrl: 'https://open.gsa.gov/api/get-opportunities-public-api/', note: 'Check current solicitation, registration and eligibility requirements on SAM.gov.' },
            { name: 'Grants.gov', rights: 'official public notices; internal research', termsUrl: 'https://www.grants.gov/api/terms-conditions', note: 'Check applicant eligibility, deadlines and allowable costs on Grants.gov. This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.' },
            { name: 'World Bank Procurement Notices', rights: 'official public procurement dataset; CC BY 4.0 attribution retained; internal research', termsUrl: 'https://datacatalog.worldbank.org/search/dataset/0037795/world-bank-procurement-notices', note: 'Worldwide borrower-country coverage for World Bank-financed projects. Verify the implementing agency, current deadline, procurement rules, local eligibility and source terms on the official notice. The dataset is public and listed under CC BY 4.0; attribution is required.' },
          ],
          note: 'No completed scan is stored yet. The daily global scan will populate this dashboard after the next successful source collection.',
          updatedAt: null, scanId: null,
        });
      }
      const rows = scan.items.map(({ item }) => {
        const daysObserved = Math.max(0, (item.lastSeenAt.getTime() - item.firstSeenAt.getTime()) / 86400000);
        const recurring = item.observationCount >= 3 && daysObserved >= 7;
        return {
          id: item.sourceKey, source: item.source, title: item.title, company: item.company,
          description: item.description, url: item.sourceUrl,
          postedAt: item.postedAt?.toISOString() ?? null, compensation: item.compensation,
          monetizationRoute: item.monetizationRoute, acquisitionEffort: item.acquisitionEffort,
          signalScore: item.signalScore, category: item.category,
          firstSeenAt: item.firstSeenAt.toISOString(), lastSeenAt: item.lastSeenAt.toISOString(),
          observationCount: item.observationCount, recurringObservation: recurring,
          recurrenceLabel: recurring
            ? 'Seen in 3+ scans across at least 7 days; still not proof of recurring buyer demand'
            : `Seen in ${item.observationCount} scan(s); persistence threshold not yet met`,
          rightsStatus: item.rightsStatus,
          qualification: classifyCommercialQualification({ source: item.source, title: item.title, description: item.description, company: item.company, url: item.sourceUrl, postedAt: item.postedAt?.toISOString() ?? null, compensation: item.compensation }),
          economics: { status: 'not_established', note: 'No verified buyer price, delivery cost, fees, taxes, or supplier quote are available; profit and margin cannot be estimated yet.' },
        };
      });
      const commercialRows = rows.filter((row) =>
        row.qualification.kind === 'GOVERNMENT_PROCUREMENT' ||
        row.qualification.kind === 'TASK_VENDOR_OR_SUBCONTRACT'
      );
      const inventory = {
        total: rows.length,
        procurement: rows.filter((row) => row.qualification.kind === 'GOVERNMENT_PROCUREMENT').length,
        possibleVendorWork: rows.filter((row) => row.qualification.kind === 'TASK_VENDOR_OR_SUBCONTRACT').length,
        grants: rows.filter((row) => row.qualification.kind === 'GRANT_FUNDING').length,
        employeeJobs: rows.filter((row) => row.qualification.kind === 'INDIVIDUAL_EMPLOYMENT').length,
        individualContractRoles: rows.filter((row) => row.qualification.kind === 'INDIVIDUAL_CONTRACT_ROLE').length,
        awardsExcluded: rows.filter((row) => row.qualification.kind === 'PROCUREMENT_AWARD_CLOSED').length,
        advanceNotices: rows.filter((row) => row.qualification.kind === 'PROCUREMENT_PRE_SOLICITATION').length,
        closedNotices: rows.filter((row) => row.qualification.kind === 'PROCUREMENT_CLOSED').length,
        unconfirmedProcurementNotices: rows.filter((row) => row.qualification.kind === 'PROCUREMENT_NOTICE_UNCONFIRMED').length,
        unverifiedWebDiscoveries: rows.filter((row) => row.qualification.kind === 'UNVERIFIED_WEB_DISCOVERY').length,
        otherUnclassified: rows.filter((row) => row.qualification.kind === 'UNKNOWN_PUBLIC_LISTING').length,
      };
      const grouped = new Map<string, typeof rows>();
      for (const row of commercialRows) grouped.set(row.category, [...(grouped.get(row.category) ?? []), row]);
      const groups = [...grouped.entries()].map(([category, listings]) => ({
        category, listingCount: listings.length,
        repeatSignal: listings.some((item) => item.recurringObservation)
          ? 'Some listings persisted across multiple dated scans; this is not confirmed repeat demand'
          : 'No listing has yet met the multi-scan persistence threshold',
        acquisitionEffort: listings[0].acquisitionEffort,
        averagePriorityScore: Math.round(listings.reduce((sum, item) => sum + item.signalScore, 0) / listings.length),
        listings: listings.sort((a, b) => b.signalScore - a.signalScore).slice(0, 12),
      })).sort((a, b) => b.averagePriorityScore - a.averagePriorityScore);
      return res.json({
        ok: true, scanId: scan.id,
        summary: {
          listings: rows.length, categories: groups.length, inventory,
          multipleListingCategories: groups.filter((group) => group.listingCount > 1).length,
          recurringObservedListings: rows.filter((item) => item.recurringObservation).length,
          qualification: {
            procurement: inventory.procurement,
            grants: inventory.grants,
            employeeJobs: inventory.employeeJobs,
            individualContractRoles: inventory.individualContractRoles,
            possibleVendorWork: inventory.possibleVendorWork,
            humanVerificationRequired: rows.filter((item) => item.qualification.status === 'HUMAN_VERIFICATION_REQUIRED').length,
            readyForWorkOrder: 0,
          },
        },
        groups,
        sources: [
          { name: 'SAM.gov', rights: 'official API notices; internal research', termsUrl: 'https://open.gsa.gov/api/get-opportunities-public-api/', note: 'Previously collected official notices are sampled; verify solicitation terms, eligibility and current status at SAM.gov.' },
          { name: 'Grants.gov', rights: 'official public notices; internal research', termsUrl: 'https://www.grants.gov/api/terms-conditions', note: 'Previously collected official notices are sampled; verify applicant eligibility, deadlines and allowable costs at Grants.gov. This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.' },
          { name: 'World Bank Procurement Notices', rights: 'official public procurement dataset; CC BY 4.0 attribution retained; internal research', termsUrl: 'https://datacatalog.worldbank.org/search/dataset/0037795/world-bank-procurement-notices', note: 'Worldwide borrower-country coverage for World Bank-financed projects. Verify the implementing agency, current deadline, procurement rules, local eligibility and source terms on the official notice. The dataset is public and listed under CC BY 4.0; attribution is required.' },
        ],
        note: 'Coverage currently combines U.S. federal notices, grants and World Bank-financed procurement across borrower countries; it is a growing source network, not every national procurement feed. A listing is labeled persistent only after appearing in at least 3 dated scans spanning 7 or more days. This measures listing persistence, not repeat buyer demand, awards, contract wins, revenue or profit. No applications, bids, messages, or payments are sent.',
        updatedAt: scan.completedAt?.toISOString() ?? scan.startedAt.toISOString(),
        scanStartedAt: scan.startedAt.toISOString(),
      });
    } catch (error) {
      console.error('Opportunity Scout history read failed', error);
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code) : '';
      if (code === 'P2021') {
        return res.status(503).json({ error: 'Opportunity Scout history tables are not installed in this environment yet. The dashboard becomes available after the approved database migration is applied.' });
      }
      return res.status(500).json({ error: 'Unable to load saved Opportunity Scout history.' });
    }
  });


  // Executive council directory: these are AI decision-support roles, not human credentials.
  router.get('/executive/council', requireAgentRole, (_req, res) => res.json({
    council: executiveCouncil,
    governance: {
      operatingMode: 'read_only',
      externalActionsEnabled: false,
      paymentExecutionEnabled: false,
      productionDeploymentEnabled: false,
      professionalCredentialClaim: false,
      rule: 'Agents apply documented business frameworks; they do not claim MBA, CPA, legal, or engineering licensure.',
    },
    cadence: {
      daily: ['production and job health', 'buyer signals and pipeline', 'paid orders and refunds', 'rights and product-quality exceptions'],
      weekly: ['actual receipts and contribution margin', 'conversion and retention', 'customer acquisition efficiency', 'top risks and next priorities'],
    },
  }));

  // Evidence-based executive scorecard. Missing telemetry is reported as unknown, never healthy.
  router.get('/executive/scorecard', requireAgentRole, async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const isAdmin = user.role === 'admin';
    const datasetScope = isAdmin ? {} : { sellerId: user.id };
    const leadScope = isAdmin ? {} : { ownerId: user.id };
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    try {
      const [
        publishedDatasets, listings, rightsReviews, orderGroups, activeSubscriptions,
        leadGroups, demandGroups, internalTestDemandEvents, recentTaskGroups, recentFailedTasks, runningTasks,
      ] = await Promise.all([
        prisma.dataset.count({ where: { ...datasetScope, status: 'PUBLISHED' } }),
        prisma.listing.count({ where: { dataset: datasetScope } }),
        prisma.datasetRightsReview.count({ where: { dataset: datasetScope } }),
        prisma.order.groupBy({ by: ['status'], where: { dataset: datasetScope }, _count: { _all: true }, _sum: { totalCents: true } }),
        prisma.marketplaceSubscription.findMany({
          where: { dataset: datasetScope, status: 'ACTIVE' },
          select: { unitAmountCents: true, billingInterval: true },
        }),
        prisma.lead.groupBy({ by: ['stage'], where: { ...leadScope, source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }, _count: { _all: true } }),
        prisma.buyerDemandEvent.groupBy({ by: ['status'], where: { OR: [{ companyName: null }, { NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }] }, _count: { _all: true } }),
        prisma.buyerDemandEvent.count({ where: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }),
        prisma.agentTaskRun.groupBy({ by: ['status'], where: { startedAt: { gte: since } }, _count: { _all: true } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: since } } }),
        prisma.agentTaskRun.count({ where: { status: 'RUNNING' } }),
      ]);

      const orderByStatus = Object.fromEntries(orderGroups.map((item) => [item.status, {
        count: item._count._all, amountCents: item._sum.totalCents ?? 0,
      }]));
      const paid = orderByStatus.PAID ?? { count: 0, amountCents: 0 };
      const refunded = orderByStatus.REFUNDED ?? { count: 0, amountCents: 0 };
      const leadByStage = Object.fromEntries(leadGroups.map((item) => [item.stage, item._count._all]));
      const demandByStatus = Object.fromEntries(demandGroups.map((item) => [item.status, item._count._all]));
      const tasks24h = Object.fromEntries(recentTaskGroups.map((item) => [item.status, item._count._all]));
      const monthlyEquivalentCents = activeSubscriptions.reduce((total, item) => {
        if (item.billingInterval === 'month') return total + item.unitAmountCents;
        if (item.billingInterval === 'year') return total + Math.round(item.unitAmountCents / 12);
        return total;
      }, 0);

      const priorities: Array<{ priority: string; owner: string; action: string; evidence: string }> = [];
      if (paid.count === 0) priorities.push({
        priority: 'CRITICAL', owner: 'CRO + Product', action: 'Secure the first independent buyer and verify a real paid order end-to-end.',
        evidence: 'No PAID orders are currently recorded in the scoped marketplace data.',
      });
      if ((leadByStage.QUALIFIED ?? 0) === 0) priorities.push({
        priority: 'HIGH', owner: 'CRO', action: 'Turn research into genuinely qualified buyer conversations; do not count supplier records as buyers.',
        evidence: 'No QUALIFIED pipeline leads are currently recorded in this scope.',
      });
      if (recentFailedTasks > 0) priorities.push({
        priority: 'HIGH', owner: 'COO + CTO', action: 'Review failed production jobs, identify root causes, and verify corrective actions.',
        evidence: recentFailedTasks + ' failed agent task(s) in the last 24 hours.',
      });
      if (publishedDatasets > 0 && rightsReviews === 0) priorities.push({
        priority: 'HIGH', owner: 'Risk & Product', action: 'Review source provenance and commercial rights evidence for published products.',
        evidence: 'Published products exist but no linked DatasetRightsReview records are visible in this scope.',
      });
      if (priorities.length === 0) priorities.push({
        priority: 'NORMAL', owner: 'CEO / Chief of Staff', action: 'Maintain the daily evidence review and prioritize the largest verified conversion bottleneck.',
        evidence: 'No trigger condition above was detected; this is not a certification of production health.',
      });

      const auditFlags = [
        ...(paid.count === 0 ? ['No confirmed paid orders; pipeline and demand signals are not revenue.'] : []),
        ...(activeSubscriptions.length > 0 ? ['Active subscription amounts are recurring run-rate estimates, not proof of cash collected this period.'] : []),
        ...(rightsReviews > 0 ? ['A rights-review record is evidence of a review event, not by itself proof that every source is commercially cleared.'] : []),
        'Application uptime, latency, checkout webhook delivery, and external monitoring are not measured by this database scorecard.',
        'Forecast revenue, prospect value, and expected deal value are excluded from actual revenue.',
      ];

      return res.json({
        ok: true,
        updatedAt: new Date().toISOString(),
        scope: isAdmin ? 'all_marketplace' : 'seller_owned_products_and_pipeline',
        executiveSummary: {
          status: 'EVIDENCE_REVIEW_REQUIRED',
          headline: paid.count > 0
            ? paid.count + ' paid order(s) are recorded; reconcile refunds and payment-provider settlement before reporting net cash.'
            : 'Customer acquisition is the immediate priority: no paid orders are recorded in this scope.',
          priorities,
        },
        finance: {
          paidOrders: paid.count, paidOrderGrossCents: paid.amountCents,
          refundedOrders: refunded.count, refundedOrderAmountCents: refunded.amountCents,
          recordedOrderNetCents: paid.amountCents - refunded.amountCents,
          activeSubscriptions: activeSubscriptions.length,
          activeSubscriptionMonthlyEquivalentCents: monthlyEquivalentCents,
          note: 'Order totals are database records and must be reconciled to successful Stripe payment events, fees, disputes, and settlement. Subscription monthly equivalent is run-rate only, not cash collected.',
        },
        revenuePipeline: {
          leadsByStage: leadByStage,
          buyerDemandEventsByStatus: demandByStatus,
          internalTestDemandEvents,
          note: 'leadsByStage and buyerDemandEventsByStatus exclude internal marketplace inquiries. Supplier leads, public job listings, search events, and checkout attempts are not sales or revenue.',
        },
        productOperations: { publishedDatasets, listings, rightsReviewRecords: rightsReviews },
        production: {
          agentTasksLast24HoursByStatus: tasks24h,
          failedAgentTasksLast24Hours: recentFailedTasks,
          currentlyRunningAgentTasks: runningTasks,
          applicationHealth: 'NOT_MEASURED',
          checkoutWebhookHealth: 'NOT_MEASURED',
          note: 'Database job counts do not prove application uptime or payment-webhook health.',
        },
        independentAudit: { flags: auditFlags, conclusion: 'No production-health certification or legal clearance is issued by this report.' },
        governance: { externalActionsEnabled: false, paymentsEnabled: false, deploymentsEnabled: false },
      });
    } catch (error) {
      console.error('Executive scorecard failed', error);
      return res.status(500).json({ error: 'Unable to build the executive scorecard from current production records.' });
    }
  });

  // CEO review is a deterministic, auditable read-only report over the scorecard.
  router.post('/executive/review', requireAgentRole, async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [paidOrders, failedTasks, qualifiedLeads, activeSubscriptions] = await Promise.all([
        prisma.order.count({ where: user.role === 'admin' ? { status: 'PAID' } : { status: 'PAID', dataset: { sellerId: user.id } } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: since } } }),
        prisma.lead.count({ where: { ...(user.role === 'admin' ? {} : { ownerId: user.id }), source: 'buyer_inquiry', stage: 'QUALIFIED',
          NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
        prisma.marketplaceSubscription.count({ where: user.role === 'admin' ? { status: 'ACTIVE' } : { status: 'ACTIVE', dataset: { sellerId: user.id } } }),
      ]);
      const recommendations: Array<{ owner: string; priority: string; action: string }> = [];
      if (paidOrders === 0) recommendations.push({
        owner: 'CRO', priority: 'CRITICAL',
        action: 'Acquire and convert the first independent buyer; verify the payment webhook and provider settlement before recognizing revenue.',
      });
      if (qualifiedLeads === 0) recommendations.push({
        owner: 'CRO', priority: 'HIGH',
        action: 'Qualify buyer intent, budget, use case, and decision process; separate buyers from supplier leads.',
      });
      if (failedTasks > 0) recommendations.push({
        owner: 'COO / CTO', priority: 'HIGH',
        action: 'Investigate failed jobs, document root causes, and verify fixes.',
      });
      if (recommendations.length === 0) recommendations.push({
        owner: 'CEO / Chief of Staff', priority: 'NORMAL',
        action: 'Continue daily evidence reviews and remove the largest measured conversion or reliability bottleneck.',
      });
      const auditFinding = [
        'Rules-based review only; it is not a professional certification.',
        'Database PAID status must be reconciled to Stripe settlement, fees, refunds, and disputes.',
        'Active subscriptions are not proof of cash collected in this reporting period.',
        'Application uptime, latency, checkout webhook delivery, and legal clearance are not certified by this review.',
      ];
      const report = {
        ok: true,
        generatedAt: new Date().toISOString(),
        chair: 'AI CEO / Chief of Staff',
        independentAuditor: 'Independent Audit / Red-Team Agent',
        snapshot: { paidOrders, qualifiedLeads, activeSubscriptions, failedAgentTasksLast24Hours: failedTasks },
        recommendations,
        auditFinding,
        authority: 'READ_ONLY_NO_EXTERNAL_ACTIONS',
      };
      const task = await prisma.agentTaskRun.create({
        data: {
          agentName: 'AI CEO / Chief of Staff + Independent Auditor',
          agentType: 'executive_council',
          taskName: 'Daily executive production and revenue review',
          status: 'COMPLETED',
          message: JSON.stringify({ recommendations, auditFinding }).slice(0, 500),
          recordsFetched: 4, recordsSaved: 0, recordsFailed: 0, completedAt: new Date(),
        },
        select: { id: true, startedAt: true },
      });
      return res.json({ ...report, taskId: task.id, note: 'Read-only executive review recorded. No outreach, listing changes, deployments, purchases, or payments were executed.' });
    } catch (error) {
      console.error('Executive review failed', error);
      return res.status(500).json({ error: 'Executive review could not be completed.' });
    }
  });


  // CEO demand-first briefing: evidence-backed operating metrics and a ranked,
  // consent-gated buyer inquiry queue. This is advisory only; it never changes CRM
  // stages, sends outreach, publishes products, submits bids, or moves money.
  router.get('/ceo/briefing', requireBrokerAdmin, async (_req, res) => {
    try {
      const [leadStages, consentedInquiries, publishedProducts, listings, paidOrders, activeSubscriptions, runningTasks, failedTasks24h] = await Promise.all([
        prisma.lead.groupBy({ by: ['stage'], _count: { _all: true } }),
        prisma.buyerDemandEvent.findMany({
          where: { contactConsentAt: { not: null }, status: { not: 'SEARCH' } },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, query: true, category: true, companyName: true, interest: true, message: true, buyerEmail: true, contactConsentAt: true, status: true, createdAt: true },
        }),
        prisma.dataset.count({ where: { status: 'PUBLISHED' } }),
        prisma.listing.count({ where: { listingStatus: 'PUBLISHED' } }),
        prisma.order.count({ where: { status: 'PAID' } }),
        prisma.marketplaceSubscription.count({ where: { status: 'ACTIVE' } }),
        prisma.agentTaskRun.count({ where: { status: 'RUNNING' } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
      ]);

      const stageCounts = Object.fromEntries(leadStages.map((item) => [String(item.stage), item._count._all]));
      const buyerQueue = consentedInquiries.map((item) => {
        let interest: Record<string, unknown> = {};
        try {
          const parsed = item.interest ? JSON.parse(item.interest) : {};
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) interest = parsed;
        } catch { /* malformed optional metadata is not evidence */ }
        const evidence = {
          contactConsent: Boolean(item.contactConsentAt),
          validEmailPresent: Boolean(item.buyerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.buyerEmail)),
          companyPresent: Boolean(item.companyName?.trim()),
          categoryOrInterestPresent: Boolean(item.category?.trim() || item.query.trim()),
          buyerNeedDescriptionPresent: Boolean(item.message?.trim()),
          budgetProvided: Number.isFinite(Number(interest.budgetCents)) && Number(interest.budgetCents) > 0,
          timingProvided: typeof interest.timing === 'string' && Boolean(interest.timing.trim()),
        };
        const score = (evidence.contactConsent ? 20 : 0)
          + (evidence.validEmailPresent ? 20 : 0)
          + (evidence.companyPresent ? 15 : 0)
          + (evidence.categoryOrInterestPresent ? 10 : 0)
          + (evidence.buyerNeedDescriptionPresent ? 15 : 0)
          + (evidence.budgetProvided ? 10 : 0)
          + (evidence.timingProvided ? 10 : 0);
        return {
          id: item.id,
          companyName: item.companyName ?? 'Company not supplied',
          need: item.query,
          category: item.category ?? 'Unspecified',
          status: item.status,
          createdAt: item.createdAt.toISOString(),
          evidenceScore: score,
          evidence,
          qualification: score >= 75 ? 'PRIORITY_REVIEW' : score >= 50 ? 'FOLLOW_UP_RESEARCH' : 'INCOMPLETE',
          nextAction: score >= 75
            ? 'Human review the stated need, budget/timing evidence, and contact permission before drafting an offer.'
            : 'Collect missing company, scope, budget, or timing details through the approved inquiry process.',
        };
      }).sort((a, b) => b.evidenceScore - a.evidenceScore || b.createdAt.localeCompare(a.createdAt));

      const qualifiedLeadCount = stageCounts.QUALIFIED ?? 0;
      const newLeadCount = stageCounts.NEW ?? 0;
      const priorities = [
        ...(buyerQueue.length ? ['CRO: review consented buyer inquiries first; use the evidence score as completeness triage, not proof of purchase intent.'] : ['CRO: no consented buyer inquiry is currently available; improve opt-in demand capture before expanding raw lead collection.']),
        ...(publishedProducts === 0 ? ['Product: no published products are recorded; resolve provenance and rights review before publication.'] : listings === 0 ? ['Product: published products have no published listings; verify listing readiness and buyer-facing availability.'] : []),
        ...(paidOrders === 0 ? ['Revenue: no paid orders are recorded; prioritize a verified buyer transaction before treating pipeline activity as revenue.'] : []),
        ...(newLeadCount > qualifiedLeadCount ? ['Sales operations: review NEW records for actual buyer fit; do not promote public notices or supplier research into qualified buyers without evidence.'] : []),
        ...(failedTasks24h > 0 ? ['COO: investigate failed agent tasks from the last 24 hours before increasing workload.'] : []),
      ];

      return res.json({
        ok: true,
        source: 'live_production_database',
        generatedAt: new Date().toISOString(),
        executiveSummary: {
          leadStages: stageCounts,
          newResearchOrUnqualifiedLeads: newLeadCount,
          qualifiedLeadRecords: qualifiedLeadCount,
          consentedBuyerInquiries: buyerQueue.length,
          publishedProducts,
          publishedListings: listings,
          paidOrders,
          activeSubscriptions,
          runningAgentTasks: runningTasks,
          failedAgentTasksLast24Hours: failedTasks24h,
        },
        buyerQueue,
        priorities,
        governance: {
          mode: 'recommendations_only',
          scoreMeaning: 'Inquiry completeness score based only on recorded fields; not verified budget, authority, buying intent, or a qualified sales opportunity.',
          externalContactAllowed: false,
          crmStageChangesAllowed: false,
          publicationAllowed: false,
          paymentExecutionAllowed: false,
        },
      });
    } catch (error) {
      console.error('CEO demand briefing failed', error);
      return res.status(500).json({ error: 'Unable to assemble the CEO demand briefing from production records.' });
    }
  });


  // CEO dispatch: coordinate bounded, read-only specialists through the existing task ledger.
  // These are deterministic database audits, not autonomous general-purpose agents.
  // No outreach, publishing, payments, CRM changes, bidding, or deployment actions are available.
  router.post('/ceo/dispatch', requireBrokerAdmin, async (_req, res) => {
    const dispatchId = randomUUID();
    const workers = [
      { key: 'research', agentName: 'Research & Opportunity Agent', taskName: 'Research inventory and source coverage' },
      { key: 'rights', agentName: 'Data Production & Rights Agent', taskName: 'Dataset provenance and rights register audit' },
      { key: 'sales', agentName: 'CRO / Buyer & Sales Support Agent', taskName: 'Buyer demand and sales pipeline audit' },
      { key: 'business_model', agentName: 'Business Model Agent', taskName: 'Product and verified revenue model audit' },
      { key: 'operations', agentName: 'Operations Coordinator Agent', taskName: 'Workforce task health and blockers audit' },
      { key: 'intelligence', agentName: 'Business Intelligence Agent', taskName: 'Cross-source business intelligence inventory' },
      { key: 'communications', agentName: 'Communications Agent', taskName: 'Outbound communications and suppression audit' },
      { key: 'innovation', agentName: 'Innovation & Growth Agent', taskName: 'Opportunity pipeline and growth signal audit' },
      { key: 'product_management', agentName: 'Data Product Management Agent', taskName: 'Dataset ownership, quality and lifecycle audit' },
      { key: 'revops', agentName: 'Unified Revenue Operations Agent', taskName: 'Revenue funnel, subscriptions and retention readiness audit' },
      { key: 'governance_council', agentName: 'Cross-Functional Governance Council', taskName: 'Rights, privacy and governance evidence audit' },
    ] as const;
    let executiveTaskId: string | null = null;
    try {
      const executiveTask = await prisma.agentTaskRun.create({
        data: {
          agentName: 'AI CEO / Chief of Staff',
          agentType: 'executive_dispatch',
          taskName: `CEO workforce dispatch ${dispatchId}`,
          status: 'RUNNING',
          message: 'CEO assigned eleven bounded cross-functional specialist audits. Read-only execution.',
        },
        select: { id: true },
      });
      executiveTaskId = executiveTask.id;

      const assigned = await Promise.all(workers.map(async (worker) => {
        const task = await prisma.agentTaskRun.create({
          data: {
            agentName: worker.agentName,
            agentType: 'specialist_work_order',
            taskName: `[${dispatchId}] ${worker.taskName}`,
            status: 'RUNNING',
            message: 'Assigned by AI CEO; specialist audit started.',
          },
          select: { id: true },
        });
        return { ...worker, taskId: task.id };
      }));

      const outcomes = await Promise.all(assigned.map(async (worker) => {
        try {
          let message = '';
          let recordsFetched = 0;
          if (worker.key === 'research') {
            const [total, bySource, namedSuppliers] = await Promise.all([
              prisma.supplierResearchRecord.count(),
              prisma.supplierResearchRecord.groupBy({
                by: ['source'], _count: { _all: true },
                orderBy: { _count: { source: 'desc' } },
              }),
              prisma.supplierResearchRecord.count({ where: { supplierName: { not: null } } }),
            ]);
            recordsFetched = total;
            const sources = bySource.map((item) => `${item.source}: ${item._count._all}`).join('; ') || 'No saved source records';
            message = `Research inventory: ${total} records; ${namedSuppliers} include supplier names. Source counts: ${sources}. Research records are not verified buyers or revenue.`;
          } else if (worker.key === 'rights') {
            const datasets = await prisma.dataset.findMany({ select: { id: true, tags: true, status: true } });
            const sourceNames = new Set<string>();
            for (const dataset of datasets) for (const tag of dataset.tags) {
              if (tag.startsWith('source:')) sourceNames.add(tag.slice(7));
            }
            const approved = [...sourceNames].filter((source) => SOURCE_RIGHTS_POLICY[source]?.status === 'commercial_reuse_approved');
            const unresolved = [...sourceNames].filter((source) => SOURCE_RIGHTS_POLICY[source]?.status !== 'commercial_reuse_approved');
            recordsFetched = datasets.length;
            message = `Rights audit: ${datasets.length} datasets; ${sourceNames.size} tagged sources; ${approved.length} sources marked approved in the policy register; ${unresolved.length} unresolved/unregistered. Human legal review remains required; no publication changes made.`;
          } else if (worker.key === 'business_model') {
            const [datasets, publishedListings, paidOrders, activeSubscriptions, paidTotals] = await Promise.all([
              prisma.dataset.count(),
              prisma.listing.count({ where: { listingStatus: 'PUBLISHED' } }),
              prisma.order.count({ where: { status: 'PAID' } }),
              prisma.marketplaceSubscription.count({ where: { status: 'ACTIVE' } }),
              prisma.order.aggregate({ where: { status: 'PAID' }, _sum: { totalCents: true } }),
            ]);
            recordsFetched = datasets + publishedListings + paidOrders + activeSubscriptions;
            const clearedOrderValueCents = Number(paidTotals._sum.totalCents ?? 0);
            message = `Business model audit: ${datasets} datasets; ${publishedListings} published listings; ${paidOrders} paid orders; ${activeSubscriptions} active subscriptions. Recorded paid-order gross total: ${clearedOrderValueCents} cents. This is database order status, not net profit or bank settlement reconciliation.`;
          } else if (worker.key === 'operations') {
            const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
            const [queued, running, failed, completed] = await Promise.all([
              prisma.agentTaskRun.count({ where: { status: 'QUEUED' } }),
              prisma.agentTaskRun.count({ where: { status: 'RUNNING' } }),
              prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: since } } }),
              prisma.agentTaskRun.count({ where: { status: 'COMPLETED', startedAt: { gte: since } } }),
            ]);
            recordsFetched = queued + running + failed + completed;
            message = `Operations audit: ${queued} queued; ${running} running; ${completed} completed in 24h; ${failed} failed in 24h. This is a read-only task-health snapshot; no tasks were changed or restarted.`;
          } else if (worker.key === 'intelligence') {
            const [researchRecords, sourceGroups, buyerLeads, otherLeads] = await Promise.all([
              prisma.supplierResearchRecord.count(),
              prisma.supplierResearchRecord.groupBy({ by: ['source'], _count: { _all: true }, orderBy: { _count: { source: 'desc' } } }),
              prisma.lead.count({ where: { source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
              prisma.lead.count({ where: { source: { not: 'buyer_inquiry' } } }),
            ]);
            recordsFetched = researchRecords + buyerLeads + otherLeads;
            const sources = sourceGroups.map((item) => `${item.source}: ${item._count._all}`).join('; ') || 'No saved sources';
            message = `Business intelligence inventory: ${researchRecords} research records across ${sources}; ${buyerLeads} external buyer-inquiry leads; ${otherLeads} supplier/other leads. Records are not independently verified demand or revenue.`;
          } else if (worker.key === 'communications') {
            const [sent, pending, failed, suppressed] = await Promise.all([
              prisma.outboundEmail.count({ where: { status: 'SENT' } }),
              prisma.outboundEmail.count({ where: { status: { in: ['DRAFT', 'QUEUED', 'SENDING'] } } }),
              prisma.outboundEmail.count({ where: { status: 'FAILED' } }),
              prisma.emailSuppression.count(),
            ]);
            recordsFetched = sent + pending + failed + suppressed;
            message = `Communications audit: ${sent} sent email records; ${pending} draft/queued/sending; ${failed} failed; ${suppressed} suppressed recipients. No messages were sent and no suppression records were changed.`;
          } else if (worker.key === 'innovation') {
            const [opportunities, categories, publishedListings, paidOrders] = await Promise.all([
              prisma.opportunityScoutItem.count(),
              prisma.opportunityScoutItem.groupBy({ by: ['category'], _count: { _all: true }, orderBy: { _count: { category: 'desc' } } }),
              prisma.listing.count({ where: { listingStatus: 'PUBLISHED' } }),
              prisma.order.count({ where: { status: 'PAID' } }),
            ]);
            recordsFetched = opportunities + publishedListings + paidOrders;
            const categorySummary = categories.map((item) => `${item.category}: ${item._count._all}`).join('; ') || 'No categorized opportunity records';
            message = `Innovation and growth audit: ${opportunities} saved opportunity signals (${categorySummary}); ${publishedListings} published listings; ${paidOrders} paid orders. Signals are research inputs, not validated business ideas or customer demand.`;
           } else if (worker.key === 'product_management') {
            const [datasets, rightsReviews, quality, byStatus] = await Promise.all([
              prisma.dataset.count(),
              prisma.datasetRightsReview.count(),
              prisma.dataset.aggregate({ _avg: { qualityScore: true } }),
              prisma.dataset.groupBy({ by: ['status'], _count: { _all: true } }),
            ]);
            const sellersAssigned = await prisma.dataset.count({ where: { sellerId: { not: '' } } });
            recordsFetched = datasets + rightsReviews;
            const statuses = byStatus.map((item) => `${item.status}: ${item._count._all}`).join('; ') || 'No dataset status records';
            message = `Data product management audit: ${datasets} datasets; ${sellersAssigned} have a seller account relation; ${rightsReviews} rights-review records; average recorded quality score ${quality._avg.qualityScore ?? 'unavailable'}; status counts: ${statuses}. A seller is not a designated product owner; dedicated owner assignment, freshness/completeness evidence and SLA tracking are not yet represented by this audit.`;
          } else if (worker.key === 'revops') {
            const [leadStages, orderStatuses, subscriptionStatuses, totalLeads, totalOrders, totalSubscriptions] = await Promise.all([
              prisma.lead.groupBy({ by: ['stage'], _count: { _all: true } }),
              prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
              prisma.marketplaceSubscription.groupBy({ by: ['status', 'billingInterval'], _count: { _all: true } }),
              prisma.lead.count(),
              prisma.order.count(),
              prisma.marketplaceSubscription.count(),
            ]);
            recordsFetched = totalLeads + totalOrders + totalSubscriptions;
            const leadSummary = leadStages.map((item) => `${item.stage}: ${item._count._all}`).join('; ') || 'No leads';
            const orderSummary = orderStatuses.map((item) => `${item.status}: ${item._count._all}`).join('; ') || 'No orders';
            const subscriptionSummary = subscriptionStatuses.map((item) => `${item.status}/${item.billingInterval}: ${item._count._all}`).join('; ') || 'No subscriptions';
            message = `RevOps audit: ${totalLeads} leads (${leadSummary}); ${totalOrders} orders (${orderSummary}); ${totalSubscriptions} subscriptions (${subscriptionSummary}). Cohort-based net dollar retention, metered API consumption, and support-ticket accuracy/churn metrics are unavailable unless their source records are implemented. Order status is not proof of settlement or net revenue.`;
          } else if (worker.key === 'governance_council') {
            const [datasets, rightsReviews, suppressedRecipients, rightsBySource] = await Promise.all([
              prisma.dataset.count(),
              prisma.datasetRightsReview.count(),
              prisma.emailSuppression.count(),
              prisma.datasetRightsReview.groupBy({ by: ['source'], _count: { _all: true } }),
            ]);
            recordsFetched = datasets + rightsReviews + suppressedRecipients;
            const sourceSummary = rightsBySource.map((item) => `${item.source}: ${item._count._all}`).join('; ') || 'No rights review records';
            message = `Governance evidence audit: ${datasets} datasets; ${rightsReviews} dataset-rights review records by source (${sourceSummary}); ${suppressedRecipients} email suppression records. This does not establish legal approval, consent completeness, privacy compliance, or a formal council decision. Missing or unresolved rights must continue to block publication and delivery; no records were changed.`;
          } else {
            const [externalBuyerLeads, supplierOtherLeads, consentedInquiries, stageGroups] = await Promise.all([
              prisma.lead.count({
                where: { source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } },
              }),
              prisma.lead.count({ where: { source: { not: 'buyer_inquiry' } } }),
              prisma.buyerDemandEvent.count({ where: { contactConsentAt: { not: null }, status: { not: 'SEARCH' } } }),
              prisma.lead.groupBy({
                by: ['stage'],
                where: { source: 'buyer_inquiry', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } },
                _count: { _all: true },
              }),
            ]);
            recordsFetched = externalBuyerLeads + supplierOtherLeads + consentedInquiries;
            const stages = stageGroups.map((item) => `${item.stage}: ${item._count._all}`).join('; ') || 'No external buyer inquiry leads';
            message = `Sales audit: ${consentedInquiries} consented buyer inquiries; ${externalBuyerLeads} external buyer-inquiry leads; ${supplierOtherLeads} supplier/other leads. Buyer stages: ${stages}. No outreach or CRM changes.`;
          }
          await prisma.agentTaskRun.update({
            where: { id: worker.taskId },
            data: { status: 'COMPLETED', message: message.slice(0, 500), recordsFetched, recordsSaved: 0, recordsFailed: 0, completedAt: new Date() },
          });
          return { agent: worker.agentName, taskId: worker.taskId, status: 'COMPLETED', recordsFetched, message };
        } catch (error) {
          console.error('CEO specialist work order failed', { dispatchId, agent: worker.agentName, error });
          await prisma.agentTaskRun.update({
            where: { id: worker.taskId },
            data: { status: 'FAILED', message: 'Specialist work order failed. No external actions were taken.', recordsFailed: 1, completedAt: new Date() },
          }).catch(() => undefined);
          return { agent: worker.agentName, taskId: worker.taskId, status: 'FAILED', recordsFetched: 0, message: 'Specialist audit failed; inspect task history.' };
        }
      }));

      const completed = outcomes.filter((item) => item.status === 'COMPLETED').length;
      const failed = outcomes.length - completed;
      const summary = `Dispatch ${dispatchId}: ${completed}/${outcomes.length} cross-functional specialist audits completed; ${failed} failed. This dispatch performs internal read-only analysis only.`;
      await prisma.agentTaskRun.update({
        where: { id: executiveTaskId },
        data: {
          status: failed === outcomes.length ? 'FAILED' : 'COMPLETED',
          message: summary,
          recordsFetched: outcomes.reduce((total, item) => total + item.recordsFetched, 0),
          recordsSaved: 0,
          recordsFailed: failed,
          completedAt: new Date(),
        },
      });
      return res.status(failed === outcomes.length ? 500 : 200).json({
        ok: failed === 0,
        dispatchId,
        executiveTaskId,
        assigned: outcomes.length,
        completed,
        failed,
        outcomes,
        governance: {
          mode: 'read_only_specialist_dispatch',
          externalContactAllowed: false,
          crmStageChangesAllowed: false,
          publicationAllowed: false,
          biddingAllowed: false,
          paymentExecutionAllowed: false,
          productionDeploymentAllowed: false,
        },
      });
    } catch (error) {
      console.error('CEO workforce dispatch failed', error);
      if (executiveTaskId) await prisma.agentTaskRun.update({
        where: { id: executiveTaskId },
        data: { status: 'FAILED', message: 'CEO dispatch failed before all specialist assignments completed.', recordsFailed: 1, completedAt: new Date() },
      }).catch(() => undefined);
      return res.status(500).json({ error: 'CEO could not complete the workforce dispatch. Check the task history.' });
    }
  });

  router.get('/ceo/workforce', requireBrokerAdmin, async (_req, res) => {
    try {
      const tasks = await prisma.agentTaskRun.findMany({
        where: { agentType: { in: ['executive_dispatch', 'specialist_work_order'] } },
        orderBy: { startedAt: 'desc' },
        take: 40,
        select: { id: true, agentName: true, agentType: true, taskName: true, status: true, message: true, recordsFetched: true, recordsSaved: true, recordsFailed: true, startedAt: true, completedAt: true },
      });
      return res.json({
        ok: true,
        source: 'production_agent_task_runs',
        tasks,
        summary: {
          total: tasks.length,
          completed: tasks.filter((task) => task.status === 'COMPLETED').length,
          running: tasks.filter((task) => task.status === 'RUNNING').length,
          failed: tasks.filter((task) => task.status === 'FAILED').length,
        },
      });
    } catch (error) {
      console.error('CEO workforce history failed', error);
      return res.status(500).json({ error: 'Unable to load CEO workforce history.' });
    }
  });

  return router;
}
