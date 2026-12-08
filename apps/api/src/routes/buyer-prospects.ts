import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const prospectInput = z.object({
  organizationName: z.string().trim().min(2).max(160),
  email: z.string().email().max(254).nullable().optional(),
  website: z.string().url().max(500),
  channel: z.enum(['DIRECT_BUYER', 'MICRO1_REFERRAL', 'HANDSHAKE_REFERRAL']),
  sourceUrl: z.string().url().max(1000),
  evidenceSummary: z.string().trim().min(40).max(5000),
  employeeCount: z.number().int().min(0).max(10000000).nullable().optional(),
  yearsOperating: z.number().int().min(0).max(500).nullable().optional(),
  hasRelevantData: z.boolean().default(false),
  buyerIntentEvidenceUrl: z.string().url().max(1000).nullable().optional(),
});
const reviewInput = z.object({
  reviewType: z.enum(['BUYER_INTENT', 'CONSENT']),
  decision: z.enum(['VERIFIED', 'REJECTED']),
  evidenceUrl: z.string().url().max(1000),
  note: z.string().trim().max(2000).default(''),
});

function parseNotes(notes: string | null | undefined): Record<string, any> {
  try {
    const value = JSON.parse(notes || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function calculateFit(input: z.infer<typeof prospectInput>) {
  let score = 0;
  const reasons: string[] = [];
  if (input.channel === 'MICRO1_REFERRAL') {
    if ((input.employeeCount ?? -1) >= 30) { score += 35; reasons.push('Public evidence indicates 30+ employees'); }
    if (input.hasRelevantData) { score += 35; reasons.push('Relevant operational data assets indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 15; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 15; reasons.push('Source URL supplied'); }
  } else if (input.channel === 'HANDSHAKE_REFERRAL') {
    if ((input.employeeCount ?? -1) >= 20) { score += 30; reasons.push('Public evidence indicates 20+ employees'); }
    if ((input.yearsOperating ?? -1) >= 3) { score += 20; reasons.push('Public evidence indicates 3+ years operating'); }
    if (input.hasRelevantData) { score += 30; reasons.push('Relevant operational data assets indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 10; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 10; reasons.push('Source URL supplied'); }
  } else {
    if (input.buyerIntentEvidenceUrl) { score += 50; reasons.push('Buyer-demand evidence URL supplied; human verification still required'); }
    if (input.hasRelevantData) { score += 20; reasons.push('Potential data/service fit indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 15; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 15; reasons.push('Source URL supplied'); }
  }
  const qualificationStatus = score >= 75 ? 'STRONG_RESEARCH_MATCH' : score >= 45 ? 'POSSIBLE_MATCH' : 'INSUFFICIENT_EVIDENCE';
  return { score: Math.min(100, score), qualificationStatus, reasons };
}

export function createBuyerProspectsRouter(prisma: PrismaClient, auth: express.RequestHandler) {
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
      const leads = await prisma.lead.findMany({
        where: { source: 'buyer_prospect_research' },
        orderBy: [{ score: 'desc' }, { updatedAt: 'desc' }],
        take: 250,
      });
      const prospects: Array<Record<string, any>> = leads.map(lead => ({
        id: lead.id,
        organizationName: lead.companyName,
        website: lead.website,
        email: lead.email,
        sourceUrl: parseNotes(lead.notes).sourceUrl || lead.website,
        evidenceSummary: lead.description || '',
        score: lead.score,
        stage: lead.stage,
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
        ...parseNotes(lead.notes),
      }));
      return res.json({
        source: 'live_database',
        prospects,
        counts: {
          total: prospects.length,
          strongResearchMatches: prospects.filter(item => item.qualificationStatus === 'STRONG_RESEARCH_MATCH').length,
          buyerIntentVerified: prospects.filter(item => item.buyerIntentStatus === 'VERIFIED').length,
          consentVerified: prospects.filter(item => item.consentStatus === 'VERIFIED').length,
          contactable: prospects.filter(item => item.buyerIntentStatus === 'VERIFIED' && item.consentStatus === 'VERIFIED').length,
        },
        policy: 'Research match is not buyer intent. Buyer intent is not consent. No contact, outreach, work order, proposal submission, or revenue is created by this queue.',
      });
    } catch (error) {
      console.error('Buyer prospect list failed', error);
      return res.status(500).json({ error: 'Unable to load buyer prospects.' });
    }
  });

  router.post('/', async (req, res) => {
    const parsed = prospectInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid prospect evidence.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    const input = parsed.data;
    const fit = calculateFit(input);
    const sourceKey = 'buyer-prospect:' + createHash('sha256').update(input.sourceUrl.trim().toLowerCase()).digest('hex');
    const notes = {
      channel: input.channel,
      sourceUrl: input.sourceUrl,
      employeeCount: input.employeeCount ?? null,
      yearsOperating: input.yearsOperating ?? null,
      hasRelevantData: input.hasRelevantData,
      qualificationStatus: fit.qualificationStatus,
      qualificationReasons: fit.reasons,
      buyerIntentStatus: input.buyerIntentEvidenceUrl ? 'EVIDENCE_REVIEW_REQUIRED' : 'NOT_VERIFIED',
      buyerIntentEvidenceUrl: input.buyerIntentEvidenceUrl || null,
      consentStatus: 'NOT_GRANTED',
      consentEvidenceUrl: null,
      lastEvidenceReviewAt: new Date().toISOString(),
      externalContactAllowed: false,
    };
    try {
      const lead = await prisma.lead.upsert({
        where: { sourceKey },
        create: {
          ownerId: user.id, source: 'buyer_prospect_research', sourceRecordId: sourceKey, sourceKey,
          companyName: input.organizationName, website: input.website, email: input.email || null, description: input.evidenceSummary,
          score: fit.score, stage: 'NEW', notes: JSON.stringify(notes),
        },
        update: {
          companyName: input.organizationName, website: input.website, email: input.email || null, description: input.evidenceSummary,
          score: fit.score, notes: JSON.stringify(notes),
        },
      });
      return res.status(201).json({ prospect: { id: lead.id, organizationName: lead.companyName, score: lead.score, ...notes }, fit });
    } catch (error) {
      console.error('Buyer prospect save failed', error);
      return res.status(500).json({ error: 'Unable to save buyer prospect.' });
    }
  });


  router.post('/:id/evidence-search', async (req, res) => {
    const openAiKey = process.env.OPENAI_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!openAiKey && !geminiKey) {
      return res.status(503).json({ error: 'Evidence research is not configured. Add an OpenAI or Gemini API key to the production API environment.' });
    }

    try {
      const lead = await prisma.lead.findFirst({ where: { id: req.params.id, source: 'buyer_prospect_research' } });
      if (!lead) return res.status(404).json({ error: 'Buyer prospect not found.' });
      const notes = parseNotes(lead.notes);
      const researchPrompt = [
        'Research public evidence for the named company. Find actual, specific public buyer-demand evidence: an open RFP/procurement notice, explicit public request for data/services, supplier sourcing notice, or company statement explicitly seeking the relevant service.',
        'Search official company procurement/newsroom pages and official procurement portals. Do not treat company size, expansion, hiring, industry fit, general services, supplier registration pages, or a homepage as proof of buyer intent. Do not infer consent.',
        'Return JSON with keys candidates and finding. Each candidate must include url, title, evidence, sourceType (RFP|procurement_notice|explicit_request|company_statement), and publishedDate (YYYY-MM-DD or null).',
        'Only return URLs actually found in grounded web search results. If no direct evidence exists, return an empty candidates array. Never invent a URL, buyer, budget, deadline, or purchase intent.',
      ].join(' ');
      const researchInput = JSON.stringify({
        company: lead.companyName,
        officialWebsite: lead.website,
        productContext: 'data products, data research, analytics, AI data services and operational datasets',
        existingEvidence: lead.description || '',
        channel: notes.channel || '',
      });

      let provider = '';
      let parsed: any = null;
      let citedUrls = new Set<string>();
      let openAiFailure: { status: number; quotaExceeded: boolean } | null = null;

      if (openAiKey) {
        try {
          const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + openAiKey, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(45000),
            body: JSON.stringify({
              model: 'gpt-5-search-api',
              web_search_options: { search_context_size: 'medium' },
              max_completion_tokens: 1200,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: researchPrompt },
                { role: 'user', content: researchInput },
              ],
            }),
          });
          if (response.ok) {
            const completion = await response.json() as any;
            const message = completion?.choices?.[0]?.message;
            if (typeof message?.content !== 'string') throw new Error('OpenAI returned no usable result.');
            parsed = JSON.parse(message.content);
            const annotations = Array.isArray(message.annotations) ? message.annotations : [];
            citedUrls = new Set(annotations.flatMap((item: any) =>
              item?.type === 'url_citation' && typeof item?.url_citation?.url === 'string' ? [item.url_citation.url] : []
            ));
            provider = 'openai';
          } else {
            const providerError = await response.json().catch(() => null) as any;
            const providerCode = typeof providerError?.error?.code === 'string' ? providerError.error.code : '';
            const providerType = typeof providerError?.error?.type === 'string' ? providerError.error.type : '';
            const quotaExceeded = ['insufficient_quota', 'billing_hard_limit_reached'].includes(providerCode) || providerType === 'insufficient_quota';
            openAiFailure = { status: response.status, quotaExceeded };
            console.warn('Buyer prospect evidence OpenAI provider unavailable; trying Gemini fallback', {
              status: response.status, code: providerCode || providerType || null,
            });
            if (!geminiKey && response.status !== 429) {
              return res.status(502).json({ error: 'OpenAI evidence research failed. Configure Gemini as a backup provider to keep this feature available.' });
            }
          }
        } catch (error) {
          console.warn('Buyer prospect evidence OpenAI request failed; trying Gemini fallback', error instanceof Error ? error.message : 'unknown error');
          if (!geminiKey) {
            return res.status(502).json({ error: 'OpenAI evidence research failed and no Gemini fallback is configured.' });
          }
        }
      }

      if (!provider && geminiKey) {
        if (process.env.GEMINI_BUYER_EVIDENCE_SEARCH_ENABLED !== 'true') {
          return res.status(503).json({ error: 'Gemini Search grounding fallback is paused until paid-tier search access and its budget are explicitly approved.' });
        }
        const model = process.env.GEMINI_BUYER_EVIDENCE_MODEL || 'gemini-3.5-flash-lite';
        const response = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
          {
            method: 'POST',
            headers: { 'x-goog-api-key': geminiKey, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(45000),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: researchPrompt }] },
              contents: [{ role: 'user', parts: [{ text: researchInput }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 0.1, maxOutputTokens: 1600 },
            }),
          },
        );
        if (!response.ok) {
          const providerBody = await response.text().catch(() => '');
          const diagnostic = providerBody.replaceAll(geminiKey, '[redacted]').replace(/\s+/g, ' ').slice(0, 180);
          console.error('Buyer prospect Gemini evidence provider rejected request', { status: response.status, diagnostic });
          return res.status(502).json({
            error: openAiFailure?.quotaExceeded
              ? 'OpenAI quota is exhausted and the configured Gemini fallback is unavailable. Check Gemini API access, billing, and model availability.'
              : 'Both evidence research providers are currently unavailable. Try again later.',
            fallbackProvider: 'gemini',
            providerStatus: response.status,
          });
        }
        const result = await response.json() as any;
        const candidate = result?.candidates?.[0];
        const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        const rawText = parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('').trim();
        if (!rawText) return res.status(502).json({ error: 'Gemini returned no usable evidence research result.' });
        const cleaned = rawText.replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/, '');
        try { parsed = JSON.parse(cleaned); } catch {
          console.error('Gemini evidence response was not valid JSON');
          return res.status(502).json({ error: 'Gemini returned an unreadable evidence result. No URL was added.' });
        }
        const groundingChunks = candidate?.groundingMetadata?.groundingChunks || result?.groundingMetadata?.groundingChunks || [];
        citedUrls = new Set(groundingChunks.flatMap((chunk: any) =>
          typeof chunk?.web?.uri === 'string' ? [chunk.web.uri] : []
        ));
        provider = 'gemini';
      }

      const candidates = (Array.isArray(parsed?.candidates) ? parsed.candidates : []).filter((item: any) => {
        try {
          const url = new URL(item.url);
          return url.protocol === 'https:' && citedUrls.has(item.url) &&
            typeof item.title === 'string' && item.title.trim().length > 0 &&
            typeof item.evidence === 'string' && item.evidence.trim().length >= 12;
        } catch { return false; }
      }).slice(0, 5);

      return res.json({
        candidates,
        finding: typeof parsed?.finding === 'string'
          ? parsed.finding
          : (candidates.length ? 'Potential buyer-demand evidence found. Review the source before use.' : 'No direct public buyer-demand evidence found. No URL was added.'),
        provider,
        fallbackUsed: provider === 'gemini' && Boolean(openAiKey),
        autoVerified: false,
        consentChanged: false,
      });
    } catch (error) {
      console.error('Buyer prospect evidence search failed', error instanceof Error ? error.message : 'unknown error');
      return res.status(502).json({ error: 'Unable to research supporting evidence right now. No buyer intent or consent status was changed.' });
    }
  });

  router.post('/:id/review', async (req, res) => {
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid review evidence.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const lead = await prisma.lead.findFirst({ where: { id: req.params.id, source: 'buyer_prospect_research' } });
      if (!lead) return res.status(404).json({ error: 'Buyer prospect not found.' });
      const notes = parseNotes(lead.notes);
      if (parsed.data.reviewType === 'BUYER_INTENT') {
        notes.buyerIntentStatus = parsed.data.decision;
        notes.buyerIntentEvidenceUrl = parsed.data.evidenceUrl;
        notes.buyerIntentReviewedBy = user.id;
        notes.buyerIntentReviewedAt = new Date().toISOString();
      } else {
        notes.consentStatus = parsed.data.decision;
        notes.consentEvidenceUrl = parsed.data.evidenceUrl;
        notes.consentReviewedBy = user.id;
        notes.consentReviewedAt = new Date().toISOString();
        notes.externalContactAllowed = parsed.data.decision === 'VERIFIED' && notes.buyerIntentStatus === 'VERIFIED';
      }
      notes.externalContactAllowed = notes.buyerIntentStatus === 'VERIFIED' && notes.consentStatus === 'VERIFIED';
      notes.lastReviewNote = parsed.data.note;
      const updated = await prisma.lead.update({ where: { id: lead.id }, data: { notes: JSON.stringify(notes) } });
      return res.json({ prospect: { id: updated.id, organizationName: updated.companyName, ...notes } });
    } catch (error) {
      console.error('Buyer prospect review failed', error);
      return res.status(500).json({ error: 'Unable to save prospect review.' });
    }
  });



  const outreachDraftInput = z.object({
    subject: z.string().trim().min(3).max(180),
    body: z.string().trim().min(30).max(5000),
  });
  const bidReadinessInput = z.object({
    solicitationUrl: z.string().url().max(1000).refine(value => value.startsWith('https://'), 'HTTPS source required'),
    solicitationTitle: z.string().trim().min(5).max(240),
    category: z.string().trim().min(2).max(100),
    deadline: z.string().datetime(),
    bidAmountCents: z.number().int().positive().max(100000000000),
    estimatedCostCents: z.number().int().positive().max(100000000000),
    eligibilityConfirmed: z.literal(true),
    scopeConfirmed: z.literal(true),
    deliveryCapabilityConfirmed: z.literal(true),
    dataRightsConfirmed: z.literal(true),
    termsReviewed: z.literal(true),
    deliveryPlan: z.string().trim().min(100).max(5000),
    evidenceUrls: z.array(z.string().url().refine(value => value.startsWith('https://'))).min(1).max(10),
  });

  // Prepare a compliant, single-recipient outreach draft. Sending is performed
  // only through the Gmail route, which enforces suppression and rate limits.
  router.post('/:id/outreach-draft', async (req, res) => {
    const parsed = outreachDraftInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid outreach draft.', details: parsed.error.flatten() });
    try {
      const lead = await prisma.lead.findFirst({ where: { id: req.params.id, source: 'buyer_prospect_research' } });
      if (!lead) return res.status(404).json({ error: 'Buyer prospect not found.' });
      const notes = parseNotes(lead.notes);
      if (!lead.email || notes.buyerIntentStatus !== 'VERIFIED' || notes.consentStatus !== 'VERIFIED' || notes.externalContactAllowed !== true) {
        return res.status(409).json({ error: 'Outreach is blocked until a business email, verified buyer intent, and separately verified contact permission are recorded.' });
      }
      const recipient = lead.email.trim().toLowerCase();
      if (await prisma.emailSuppression.findUnique({ where: { email: recipient } })) {
        return res.status(409).json({ error: 'Recipient is suppressed and cannot be contacted.' });
      }
      notes.outreachDraft = { ...parsed.data, recipient, status: 'DRAFT_READY', createdAt: new Date().toISOString() };
      await prisma.lead.update({ where: { id: lead.id }, data: { notes: JSON.stringify(notes) } });
      await prisma.leadActivity.create({ data: { leadId: lead.id, type: 'outreach_draft_created', description: 'A single-recipient outreach draft was prepared; no email was sent.' } });
      return res.status(201).json({ draft: notes.outreachDraft, sent: false });
    } catch (error) {
      console.error('Buyer outreach draft failed', error);
      return res.status(500).json({ error: 'Unable to prepare outreach draft.' });
    }
  });

  // Bid readiness is evaluated against owner-configured hard limits. This creates
  // a reviewable submission package, not a claim that a procurement portal accepted it.
  router.post('/:id/bid-readiness', async (req, res) => {
    const parsed = bidReadinessInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Bid package is incomplete or invalid.', details: parsed.error.flatten() });
    const maxBidCents = Number(process.env.AI_BID_MAX_VALUE_CENTS || 0);
    const minMarginPercent = Number(process.env.AI_BID_MIN_MARGIN_PERCENT || 0);
    const allowedCategories = (process.env.AI_BID_ALLOWED_CATEGORIES || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (!Number.isSafeInteger(maxBidCents) || maxBidCents <= 0 || !Number.isFinite(minMarginPercent) || minMarginPercent < 0 || minMarginPercent > 95 || allowedCategories.length === 0) {
      return res.status(503).json({ error: 'Owner bid limits are not configured. Set AI_BID_MAX_VALUE_CENTS, AI_BID_MIN_MARGIN_PERCENT, and AI_BID_ALLOWED_CATEGORIES before any autonomous bid can qualify.' });
    }
    const input = parsed.data;
    const deadline = new Date(input.deadline);
    if (deadline.getTime() <= Date.now()) return res.status(409).json({ error: 'The solicitation deadline has passed.' });
    if (input.bidAmountCents > maxBidCents) return res.status(409).json({ error: 'Bid exceeds the owner-approved maximum value.' });
    if (!allowedCategories.includes(input.category.toLowerCase())) return res.status(409).json({ error: 'This category is outside the owner-approved bid scope.' });
    const marginPercent = ((input.bidAmountCents - input.estimatedCostCents) / input.bidAmountCents) * 100;
    if (marginPercent < minMarginPercent) return res.status(409).json({ error: 'Bid margin is below the owner-approved minimum.' });
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, source: { in: ['buyer_prospect_research', 'SAM.gov'] } },
      });
      if (!lead) return res.status(404).json({ error: 'Saved procurement opportunity not found.' });
      if (lead.source === 'SAM.gov') {
        let officialUrl: URL;
        try { officialUrl = new URL(input.solicitationUrl); } catch { return res.status(400).json({ error: 'Invalid solicitation URL.' }); }
        if (!['sam.gov', 'www.sam.gov'].includes(officialUrl.hostname) ||
            lead.website !== input.solicitationUrl ||
            !String(lead.description || '').includes('[' + input.solicitationTitle + ']')) {
          return res.status(409).json({ error: 'The bid package must match the exact saved SAM.gov solicitation URL and title.' });
        }
      }
      if (!input.evidenceUrls.includes(input.solicitationUrl)) {
        return res.status(400).json({ error: 'Include the official solicitation URL in the supporting evidence list.' });
      }
      const notes = parseNotes(lead.notes);
      const packageRecord = {
        ...input,
        marginPercent: Math.round(marginPercent * 100) / 100,
        ownerLimitsApplied: { maxBidCents, minMarginPercent, allowedCategories },
        status: 'READY_FOR_PORTAL_ADAPTER',
        portalSubmissionStatus: 'NOT_SUBMITTED',
        preparedAt: new Date().toISOString(),
      };
      notes.bidPackages = [...(Array.isArray(notes.bidPackages) ? notes.bidPackages : []), packageRecord].slice(-20);
      await prisma.lead.update({ where: { id: lead.id }, data: { notes: JSON.stringify(notes) } });
      await prisma.leadActivity.create({ data: { leadId: lead.id, type: 'bid_package_prepared', description: 'Bid package passed configured owner limits and readiness checks; it has not been submitted.' } });
      return res.status(201).json({ bidPackage: packageRecord, submitted: false, nextRequirement: 'A supported procurement portal submission adapter and credentials are required for external submission.' });
    } catch (error) {
      console.error('Bid readiness evaluation failed', error);
      return res.status(500).json({ error: 'Unable to evaluate bid readiness.' });
    }
  });

  router.post('/scout/run', async (_req, res) => {
    const user = (_req as AuthReq).user!;
    const openAiKey = process.env.OPENAI_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!openAiKey && !geminiKey) {
      return res.status(503).json({ error: 'Research is not configured. Add an OpenAI or Gemini API key to the production API environment.' });
    }

    const now = new Date();
    const utcDayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    try {
      const reservation = await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe('DO $$ BEGIN PERFORM pg_advisory_xact_lock(5512307); END $$');
        const priorRun = await tx.agentTaskRun.findFirst({
          where: {
            agentName: 'Buyer Prospect Scout',
            taskName: 'Evidence-based supplier research',
            status: { in: ['RUNNING', 'COMPLETED', 'FAILED'] },
            startedAt: { gte: utcDayStart },
          },
          orderBy: { startedAt: 'desc' },
        });
        if (priorRun) return { blocked: true as const };
        const task = await tx.agentTaskRun.create({
          data: {
            agentName: 'Buyer Prospect Scout',
            agentType: 'ai_agent',
            taskName: 'Evidence-based supplier research',
            status: 'RUNNING',
            message: 'Screening public USAspending supplier records for evidence-backed company data-partnership matches.',
          },
        });
        return { blocked: false as const, task };
      });
      if (reservation.blocked) return res.status(429).json({ error: 'The buyer prospect scout has already used its daily research allowance. Try again after 00:00 UTC.' });
      const task = reservation.task;

      try {
        const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const candidates = await prisma.$queryRawUnsafe<Array<{
          supplierName: string;
          awardCount: number;
          awardValue: number;
          supplierRecordUrl: string;
          awardDescription: string;
          naicsCode: string;
          naicsDescription: string;
          awardingAgency: string;
          awardId: string;
        }>>(
          "SELECT \"supplierName\", COUNT(*)::int AS \"awardCount\", COALESCE(SUM(\"awardAmount\"), 0)::float8 AS \"awardValue\", MAX(\"sourceUrl\") AS \"supplierRecordUrl\", MAX(\"payload\"->>'description') AS \"awardDescription\", MAX(\"payload\"->'naics'->>'code') AS \"naicsCode\", MAX(\"payload\"->'naics'->>'description') AS \"naicsDescription\", MAX(\"payload\"->>'awardingAgency') AS \"awardingAgency\", MAX(\"payload\"->>'awardId') AS \"awardId\" FROM \"SupplierResearchRecord\" WHERE \"source\" = 'usaspending.gov' AND \"supplierName\" IS NOT NULL AND BTRIM(\"supplierName\") <> '' AND \"payload\"->'naics'->>'code' IN ('541512', '236220', '541330', '541519', '541990', '511210') AND COALESCE(\"payload\"->>'description', '') !~* '(nuclear|missile|weapon|defense|intelligence|classified|CUI|ITAR|hazardous|radioactive|biomedical|clinical|patient|law enforcement|security)' AND COALESCE(\"payload\"->>'awardingAgency', '') !~* '(Department of Defense|Department of Energy|Department of Homeland Security|Department of Justice|Department of Health and Human Services|National Security)' AND (NULLIF(\"payload\"->>'buyerProspectScoutAttemptAt', '') IS NULL OR (\"payload\"->>'buyerProspectScoutAttemptAt')::timestamptz < $1::timestamptz) GROUP BY \"supplierName\" ORDER BY SUM(\"awardAmount\") DESC NULLS LAST LIMIT 3",
          cutoff.toISOString(),
        );

        let saved = 0;
        let skipped = 0;
        let failed = 0;
        const savedNames: string[] = [];
        const httpsUrl = z.string().url().max(1000).refine(value => {
          try { return new URL(value).protocol === 'https:'; } catch { return false; }
        }, 'HTTPS source required.');
        const researchSchema = z.object({
          organizationName: z.string().trim().min(2).max(160),
          website: z.string().url().max(500).refine(value => {
            try { return new URL(value).protocol === 'https:'; } catch { return false; }
          }),
          employeeCount: z.number().int().min(0).max(10000000).nullable(),
          employeeEvidenceUrl: httpsUrl.nullable(),
          yearsOperating: z.number().int().min(0).max(500).nullable(),
          operatingEvidenceUrl: httpsUrl.nullable(),
          hasRelevantData: z.boolean(),
          sensitiveOrRegulatedWork: z.boolean(),
          dataEvidenceUrl: httpsUrl.nullable(),
          summary: z.string().trim().min(40).max(5000),
          sources: z.array(z.object({ url: httpsUrl, claim: z.string().trim().min(5).max(500) })).min(1).max(8),
        });

        const sameOfficialDomain = (website: string, citedUrl: string) => {
          try {
            const websiteHost = new URL(website).hostname.toLowerCase().replace(/^www\./, '');
            const citedHost = new URL(citedUrl).hostname.toLowerCase().replace(/^www\./, '');
            return citedHost === websiteHost || citedHost.endsWith('.' + websiteHost);
          } catch { return false; }
        };

        for (const candidate of candidates) {
          try {
            const prompt = {
              supplierName: candidate.supplierName,
              publicFederalAwardRecordCount: candidate.awardCount,
              aggregateAwardValueUsd: candidate.awardValue,
              sourceRecordUrl: candidate.supplierRecordUrl,
              awardContext: { awardId: candidate.awardId, naicsCode: candidate.naicsCode, naicsDescription: candidate.naicsDescription, awardDescription: candidate.awardDescription, awardingAgency: candidate.awardingAgency },
            };
            const researchSystemPrompt = 'You are an evidence-only company research agent. Use public web search. Research the named organization only. Identify its official website, a documented full-time employee count, years operating, and whether public sources explicitly establish relevant operational data assets such as SOPs, project histories, support records, logistics/operations records, or structured datasets. Only return an employeeCount when a source explicitly documents full-time headcount; do not infer it from LinkedIn ranges, total staff estimates, or industry size. Do not infer a data asset from industry alone. If award context or public research indicates defense, intelligence, nuclear, classified, CUI, ITAR/export-controlled, hazardous/radioactive materials, biomedical/clinical/health, financial-account, law-enforcement, critical-infrastructure, or other regulated/sensitive work, set sensitiveOrRegulatedWork=true and hasRelevantData=false; do not qualify those organizations. Do not infer buyer intent, willingness to share data, consent, contract eligibility, or referral acceptance. Do not return personal names, emails, phone numbers, or personal contact details. Use null for any unsupported employee count, years operating, or evidence URL; use false when relevant data assets are not directly documented. Return JSON only with organizationName, website, employeeCount, employeeEvidenceUrl, yearsOperating, operatingEvidenceUrl, hasRelevantData, sensitiveOrRegulatedWork, dataEvidenceUrl, summary, and sources (array of {url, claim}). Every source URL must be a public HTTPS URL you actually opened through web search and cited in the answer. Never fabricate URLs or figures. If the supplier is a government agency, individual, nonprofit, or cannot be matched to a private operating company, return null website, null evidence fields, false, and a short explanation in summary.';
            let rawResearchText = '';
            let citedUrls: string[] = [];
            let researchModel = '';

            if (openAiKey) {
              try {
                const response = await fetch('https://api.openai.com/v1/chat/completions', {
                  method: 'POST',
                  headers: { Authorization: 'Bearer ' + openAiKey, 'Content-Type': 'application/json' },
                  signal: AbortSignal.timeout(45000),
                  body: JSON.stringify({
                    model: 'gpt-5-search-api',
                    web_search_options: { search_context_size: 'medium' },
                    max_completion_tokens: 1500,
                    response_format: { type: 'json_object' },
                    messages: [
                      { role: 'system', content: researchSystemPrompt },
                      { role: 'user', content: JSON.stringify(prompt) },
                    ],
                  }),
                });
                if (!response.ok) throw new Error('OpenAI web research request failed: ' + response.status);
                const completion = await response.json() as any;
                const message = completion?.choices?.[0]?.message;
                if (typeof message?.content !== 'string') throw new Error('OpenAI returned no usable research result.');
                rawResearchText = message.content;
                citedUrls = (Array.isArray(message.annotations) ? message.annotations : [])
                  .flatMap((item: any) => item?.type === 'url_citation' && typeof item?.url_citation?.url === 'string' ? [item.url_citation.url] : []);
                researchModel = 'gpt-5-search-api';
              } catch (error) {
                if (!geminiKey) throw error;
                console.warn('Buyer prospect scout OpenAI unavailable; using Gemini fallback', error instanceof Error ? error.message : 'unknown error');
              }
            }

            if (!rawResearchText && geminiKey) {
              const model = process.env.GEMINI_BUYER_EVIDENCE_MODEL || 'gemini-3.5-flash-lite';
              const response = await fetch(
                'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
                {
                  method: 'POST',
                  headers: { 'x-goog-api-key': geminiKey, 'Content-Type': 'application/json' },
                  signal: AbortSignal.timeout(45000),
                  body: JSON.stringify({
                    systemInstruction: { parts: [{ text: researchSystemPrompt }] },
                    contents: [{ role: 'user', parts: [{ text: JSON.stringify(prompt) }] }],
                    tools: [{ google_search: {} }],
                    generationConfig: { temperature: 0.1, maxOutputTokens: 1800 },
                  }),
                },
              );
              if (!response.ok) {
                const providerBody = await response.text().catch(() => '');
                const diagnostic = providerBody.replaceAll(geminiKey, '[redacted]').replace(/\s+/g, ' ').slice(0, 180);
                throw new Error('Gemini web research request failed: ' + response.status + ' ' + diagnostic);
              }
              const result = await response.json() as any;
              const candidateResult = result?.candidates?.[0];
              const parts = Array.isArray(candidateResult?.content?.parts) ? candidateResult.content.parts : [];
              rawResearchText = parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('').trim();
              const groundingChunks = candidateResult?.groundingMetadata?.groundingChunks || result?.groundingMetadata?.groundingChunks || [];
              citedUrls = groundingChunks.flatMap((chunk: any) => typeof chunk?.web?.uri === 'string' ? [chunk.web.uri] : []);
              researchModel = model;
            }

            if (!rawResearchText) { skipped++; continue; }
            await prisma.$executeRawUnsafe(
              "UPDATE \"SupplierResearchRecord\" SET \"payload\" = jsonb_set(CASE WHEN jsonb_typeof(\"payload\") = 'object' THEN \"payload\" ELSE '{}'::jsonb END, '{buyerProspectScoutAttemptAt}', to_jsonb($1::text), true), \"updatedAt\" = NOW() WHERE \"source\" = 'usaspending.gov' AND LOWER(BTRIM(\"supplierName\")) = LOWER(BTRIM($2))",
              now.toISOString(),
              candidate.supplierName,
            );

            const cleanedResearchText = rawResearchText.replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/, '');
            let parsedResearch: any;
            try { parsedResearch = JSON.parse(cleanedResearchText); } catch {
              skipped++;
              console.warn('Buyer prospect scout returned unreadable JSON from ' + researchModel);
              continue;
            }
            const research = researchSchema.safeParse(parsedResearch);
            if (!research.success) { skipped++; continue; }
            const data = research.data;
            const cited = new Set(citedUrls);
            if (!data.website || !data.sources.every(source => cited.has(source.url))) { skipped++; continue; }
            if (!data.sources.some(source => cited.has(source.url) && sameOfficialDomain(data.website, source.url))) { skipped++; continue; }
            if (data.employeeCount !== null && (!data.employeeEvidenceUrl || !cited.has(data.employeeEvidenceUrl))) { skipped++; continue; }
            if (data.yearsOperating !== null && (!data.operatingEvidenceUrl || !cited.has(data.operatingEvidenceUrl))) { skipped++; continue; }
            if (data.hasRelevantData && (!data.dataEvidenceUrl || !cited.has(data.dataEvidenceUrl))) { skipped++; continue; }
            if (data.sensitiveOrRegulatedWork || !data.hasRelevantData) { skipped++; continue; }

            const channel: 'MICRO1_REFERRAL' | 'HANDSHAKE_REFERRAL' | null = (data.employeeCount ?? 0) >= 30
              ? 'MICRO1_REFERRAL'
              : (data.employeeCount ?? 0) >= 20 && (data.yearsOperating ?? 0) >= 3
                ? 'HANDSHAKE_REFERRAL'
                : null;
            if (!channel) { skipped++; continue; }

            const sourceUrl = data.sources.find(source => sameOfficialDomain(data.website, source.url))?.url;
            if (!sourceUrl) { skipped++; continue; }
            const fitInput = {
              organizationName: data.organizationName,
              website: data.website,
              channel,
              sourceUrl,
              evidenceSummary: data.summary,
              employeeCount: data.employeeCount,
              yearsOperating: data.yearsOperating,
              hasRelevantData: data.hasRelevantData,
              sensitiveOrRegulatedWork: data.sensitiveOrRegulatedWork,
              buyerIntentEvidenceUrl: null,
            };
            const fit = calculateFit(fitInput);
            const sourceKey = 'buyer-prospect-scout:' + createHash('sha256')
              .update(data.website.toLowerCase() + '|' + channel)
              .digest('hex');
            const existing = await prisma.lead.findUnique({ where: { sourceKey } });
            if (existing) { skipped++; continue; }

            const notes = {
              channel,
              sourceUrl,
              supplierRecordUrl: candidate.supplierRecordUrl,
              supplierAwardRecordCount: candidate.awardCount,
              supplierAggregateAwardValueUsd: candidate.awardValue,
              researchSource: 'USAspending supplier record + cited public web research',
              researchModel,
              researchedAt: now.toISOString(),
              employeeCount: data.employeeCount,
              employeeEvidenceUrl: data.employeeEvidenceUrl,
              yearsOperating: data.yearsOperating,
              operatingEvidenceUrl: data.operatingEvidenceUrl,
              hasRelevantData: data.hasRelevantData,
              dataEvidenceUrl: data.dataEvidenceUrl,
              sources: data.sources,
              qualificationStatus: fit.qualificationStatus,
              qualificationReasons: fit.reasons,
              buyerIntentStatus: 'NOT_VERIFIED',
              buyerIntentEvidenceUrl: null,
              consentStatus: 'NOT_GRANTED',
              consentEvidenceUrl: null,
              externalContactAllowed: false,
            };
            await prisma.lead.create({
              data: {
                ownerId: user.id,
                source: 'buyer_prospect_research',
                sourceRecordId: candidate.supplierRecordUrl,
                sourceKey,
                companyName: data.organizationName,
                website: data.website,
                description: data.summary,
                score: fit.score,
                stage: 'NEW',
                notes: JSON.stringify(notes),
              },
            });
            saved++;
            savedNames.push(data.organizationName);
          } catch (error) {
            failed++;
            console.error('Buyer prospect scout candidate failed', error instanceof Error ? error.message : 'unknown error');
          }
        }

        const message = 'Completed: ' + candidates.length + ' supplier records screened; ' + saved + ' prospects saved; ' + skipped + ' skipped for insufficient/duplicate evidence; ' + failed + ' errors. Buyer intent and consent remain unverified.';
        await prisma.agentTaskRun.update({
          where: { id: task.id },
          data: { status: 'COMPLETED', completedAt: new Date(), recordsFetched: candidates.length, recordsSaved: saved, recordsFailed: failed, message },
        });
        return res.json({ taskRunId: task.id, recordsFetched: candidates.length, recordsSaved: saved, recordsSkipped: skipped, recordsFailed: failed, prospects: savedNames, message });
      } catch (error) {
        await prisma.agentTaskRun.update({
          where: { id: task.id },
          data: { status: 'FAILED', completedAt: new Date(), recordsFailed: 1, message: 'Buyer prospect research failed. See server logs for details.' },
        });
        throw error;
      }
    } catch (error) {
      console.error('Buyer prospect scout failed', error instanceof Error ? error.message : 'unknown error');
      return res.status(500).json({ error: 'Buyer prospect research failed. No outreach or external action was performed.' });
    }
  });

  return router;
}
