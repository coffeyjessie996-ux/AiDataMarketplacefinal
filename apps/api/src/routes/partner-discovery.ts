import express from 'express';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { capabilityEvidenceText, inferPartnerCapabilities, isProcurementOpportunity, normalizeCompanyName, scorePartnerOpportunityFit } from '../services/partner-discovery';

type AuthReq = express.Request & { user?: User };
const companyInput = z.object({
  name: z.string().trim().min(2).max(180),
  website: z.string().url().max(2048).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  capabilities: z.array(z.string().trim().min(2).max(100)).max(30).default([]),
  sectors: z.array(z.string().trim().min(2).max(100)).max(20).default([]),
  description: z.string().max(5000).default(''),
  sourceUrl: z.string().url().max(2048).nullable().optional(),
  source: z.string().trim().max(80).default('MANUAL'),
});
const patchInput = z.object({
  relationshipStatus: z.enum(['DISCOVERED','RESEARCHING','OUTREACH_DRAFT','CONTACTED','INTERESTED','QUALIFIED','ACTIVE','DECLINED']).optional(),
  verificationStatus: z.enum(['UNVERIFIED','SCREENED','VERIFIED','DECLINED']).optional(),
  contactName: z.string().trim().max(160).nullable().optional(),
  contactEmail: z.string().email().max(254).nullable().optional(),
  contactSourceUrl: z.string().url().max(2048).nullable().optional(),
  description: z.string().max(5000).optional(),
});
function textValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export async function runPartnerDiscoveryScan(prisma: PrismaClient) {
  const [records, opportunityRows] = await Promise.all([
    prisma.supplierResearchRecord.findMany({ where: { supplierName: { not: null } }, orderBy: { retrievedAt: 'desc' }, take: 1200 }),
    prisma.opportunityScoutItem.findMany({ orderBy: { lastSeenAt: 'desc' }, take: 500 }),
  ]);
  const opportunities = opportunityRows.filter(item => isProcurementOpportunity({ ...item, sourceUrl: item.sourceUrl })).slice(0, 100);
  const grouped = new Map<string, { name: string; evidence: Array<Record<string, unknown>>; text: string; sourceUrl: string; website: string | null; country: string | null }>();
  for (const record of records) {
    const name = textValue(record.supplierName);
    const normalizedName = normalizeCompanyName(name);
    if (normalizedName.length < 3 || /^(unknown|not available|various|multiple vendors|individual consultant)$/.test(normalizedName)) continue;
    const payloadText = capabilityEvidenceText(record.payload);
    const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload) ? record.payload as Record<string, unknown> : {};
    const websiteCandidate = textValue(payload.website ?? payload.companyWebsite ?? payload.supplierWebsite ?? payload.vendorWebsite);
    const safeWebsite = /^https?:\/\//i.test(websiteCandidate) ? websiteCandidate.slice(0, 2048) : null;
    const countryCandidate = textValue(payload.country ?? payload.countryName ?? payload.supplierCountry);
    const entry = grouped.get(normalizedName) ?? { name, evidence: [], text: '', sourceUrl: record.sourceUrl, website: safeWebsite, country: countryCandidate || null };
    entry.text = (entry.text + ' ' + payloadText).slice(0, 30000);
    if (entry.evidence.length < 8) entry.evidence.push({
      recordId: record.id, source: record.source, sourceRecordId: record.sourceRecordId,
      sourceUrl: record.sourceUrl, retrievedAt: record.retrievedAt.toISOString(),
      awardAmount: record.awardAmount == null ? null : String(record.awardAmount),
    });
    if (!entry.sourceUrl && record.sourceUrl) entry.sourceUrl = record.sourceUrl;
    if (!entry.website && safeWebsite) entry.website = safeWebsite;
    if (!entry.country && countryCandidate) entry.country = countryCandidate;
    grouped.set(normalizedName, entry);
  }

  let companiesCreated = 0, companiesUpdated = 0;
  const matchRows: Array<{
    companyId: string; opportunitySourceKey: string; opportunityTitle: string; opportunityUrl: string;
    buyer: string; matchScore: number; matchReason: string; status: string;
  }> = [];
  for (const [normalizedName, candidate] of grouped) {
    const capabilities = inferPartnerCapabilities(candidate.name + ' ' + candidate.text);
    const candidateMatches = opportunities.flatMap(opportunity => {
      const match = scorePartnerOpportunityFit(capabilities, [opportunity.title, opportunity.description, opportunity.category, opportunity.monetizationRoute].join(' '));
      if (match.score < 22) return [];
      return [{ opportunity, match }];
    });
    const topScore = candidateMatches.reduce((max, item) => Math.max(max, item.match.score), 0);
    const existing = await prisma.partnerCompany.findUnique({ where: { normalizedName }, select: { id: true } });
    const company = await prisma.partnerCompany.upsert({
      where: { normalizedName },
      create: {
        name: candidate.name, normalizedName, capabilities, source: 'SUPPLIER_AWARD_RESEARCH',
        website: candidate.website, country: candidate.country, sourceUrl: candidate.sourceUrl || null,
        description: 'Potential delivery partner surfaced from public supplier/award research. Capabilities are inferred from source text and are not independently verified.',
        evidence: { records: candidate.evidence, evidenceCount: candidate.evidence.length } as Prisma.InputJsonValue,
        fitScore: topScore, verificationStatus: 'UNVERIFIED', relationshipStatus: 'DISCOVERED',
      },
      update: {
        capabilities, website: candidate.website || undefined, country: candidate.country || undefined, sourceUrl: candidate.sourceUrl || undefined,
        evidence: { records: candidate.evidence, evidenceCount: candidate.evidence.length } as Prisma.InputJsonValue,
        fitScore: topScore,
        description: 'Potential delivery partner surfaced from public supplier/award research. Capabilities are inferred from source text and are not independently verified.',
      },
    });
    if (existing) companiesUpdated++; else companiesCreated++;
    for (const { opportunity, match } of candidateMatches) {
      matchRows.push({
        companyId: company.id, opportunitySourceKey: opportunity.sourceKey,
        opportunityTitle: opportunity.title, opportunityUrl: opportunity.sourceUrl,
        buyer: opportunity.company, matchScore: match.score, matchReason: match.reason, status: 'SUGGESTED',
      });
    }
  }
  let matchesCreated = 0;
  for (let offset = 0; offset < matchRows.length; offset += 250) {
    const batch = await prisma.partnerCompanyMatch.createMany({ data: matchRows.slice(offset, offset + 250), skipDuplicates: true });
    matchesCreated += batch.count;
  }
  return {
    sourceRecordsReviewed: records.length, procurementOpportunitiesReviewed: opportunities.length,
    uniqueCompaniesFound: grouped.size, companiesCreated, companiesUpdated,
    matchesCreated, matchesEvaluated: matchRows.length,
  };
}

export function createPartnerDiscoveryRouter(prisma: PrismaClient, auth: express.RequestHandler) {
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
      const [companies, total, interested, qualified, active, matchCount, latestTask] = await Promise.all([
        prisma.partnerCompany.findMany({ orderBy: [{ fitScore: 'desc' }, { updatedAt: 'desc' }], take: 100, include: { matches: { orderBy: { matchScore: 'desc' }, take: 5 } } }),
        prisma.partnerCompany.count(),
        prisma.partnerCompany.count({ where: { relationshipStatus: { in: ['INTERESTED','QUALIFIED'] } } }),
        prisma.partnerCompany.count({ where: { relationshipStatus: 'QUALIFIED' } }),
        prisma.partnerCompany.count({ where: { relationshipStatus: 'ACTIVE', verificationStatus: 'VERIFIED' } }),
        prisma.partnerCompanyMatch.count(),
        prisma.agentTaskRun.findFirst({ where: { agentName: 'Global Partner Discovery Node' }, orderBy: { startedAt: 'desc' } }),
      ]);
      return res.json({ source: 'live_database', companies, summary: { total, interested, qualified, active, matchCount }, latestScan: latestTask ? { status: latestTask.status, startedAt: latestTask.startedAt, completedAt: latestTask.completedAt, resultSummary: latestTask.resultSummary } : null, policy: 'Discovery creates unverified prospects and suggested matches only. It does not contact firms, claim capability, submit bids, or accept terms.' });
    } catch (error) {
      console.error('Partner discovery load failed', error);
      return res.status(500).json({ error: 'Unable to load partner discovery records.' });
    }
  });

  router.post('/scan', async (_req, res) => {
    const task = await prisma.agentTaskRun.create({ data: {
      agentName: 'Global Partner Discovery Node', agentType: 'research', taskName: 'Scan supplier evidence and match procurement opportunities',
      status: 'RUNNING', message: 'Reviewing public supplier research records and current procurement opportunities.',
      assignedRoleName: 'Partner Discovery Lead', approvalStatus: 'NOT_REQUIRED', maxAttempts: 1,
      input: { sources: ['SupplierResearchRecord','OpportunityScoutItem'], externalContact: false },
    }});
    try {
      const result = await runPartnerDiscoveryScan(prisma);
      await prisma.agentTaskRun.update({ where: { id: task.id }, data: {
        status: 'COMPLETED', completedAt: new Date(), recordsFetched: result.sourceRecordsReviewed,
        recordsSaved: result.companiesCreated + result.matchesCreated, recordsFailed: 0,
        resultSummary: 'Partner prospects and opportunity matches refreshed. No external outreach was sent.',
        output: result,
      }});
      return res.json({ taskId: task.id, result, note: 'All discovered companies remain UNVERIFIED until a human reviews evidence.' });
    } catch (error) {
      await prisma.agentTaskRun.update({ where: { id: task.id }, data: {
        status: 'FAILED', completedAt: new Date(), recordsFailed: 1,
        blockedReason: error instanceof Error ? error.message.slice(0, 500) : 'Unknown scan failure',
      }}).catch(() => undefined);
      console.error('Partner discovery scan failed', error);
      return res.status(500).json({ error: 'Partner discovery scan failed.' });
    }
  });

  router.post('/companies', async (req, res) => {
    const parsed = companyInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid company details.', details: parsed.error.flatten() });
    const normalizedName = normalizeCompanyName(parsed.data.name);
    try {
      const company = await prisma.partnerCompany.create({ data: { ...parsed.data, normalizedName, verificationStatus: 'UNVERIFIED', relationshipStatus: 'DISCOVERED' } });
      return res.status(201).json({ company });
    } catch (error) {
      console.error('Partner candidate create failed', error);
      return res.status(409).json({ error: 'Company already exists or could not be saved.' });
    }
  });

  router.patch('/companies/:id', async (req, res) => {
    const parsed = patchInput.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) return res.status(400).json({ error: 'Provide valid company fields.' });
    try {
      const company = await prisma.partnerCompany.update({ where: { id: req.params.id }, data: { ...parsed.data, ...(parsed.data.verificationStatus === 'VERIFIED' ? { lastReviewedAt: new Date() } : {}), ...(parsed.data.relationshipStatus === 'CONTACTED' ? { lastContactedAt: new Date() } : {}) } });
      await prisma.partnerCompanyEvent.create({ data: { companyId: company.id, eventType: 'STATUS_UPDATED', note: 'Partner prospect status updated by an administrator.', payload: parsed.data } });
      return res.json({ company });
    } catch (error) {
      console.error('Partner candidate update failed', error);
      return res.status(404).json({ error: 'Company not found or could not be updated.' });
    }
  });

  router.post('/companies/:id/outreach-draft', async (req, res) => {
    try {
      const company = await prisma.partnerCompany.findUnique({ where: { id: req.params.id }, include: { matches: { orderBy: { matchScore: 'desc' }, take: 1 } } });
      if (!company) return res.status(404).json({ error: 'Company not found.' });
      const match = company.matches[0];
      const subject = match ? `Potential delivery partnership — ${match.opportunityTitle.slice(0, 100)}` : 'Potential delivery partnership with Project EVERYTHING';
      const body = [
        `Hello ${company.contactName || 'Partnerships Team'},`,
        '',
        'I am reaching out on behalf of Project EVERYTHING / Subtle Solutions to explore whether there may be a suitable, non-exclusive delivery partnership.',
        company.description,
        match ? `We identified a possible fit with this publicly listed opportunity: ${match.opportunityTitle} — ${match.opportunityUrl}. This is an initial research match, not a representation that either party is qualified or that a bid will be submitted.` : 'We would first like to understand your service capabilities, geographic coverage, relevant references, and current delivery capacity.',
        '',
        'Could you share your relevant capabilities, comparable project references, geographic coverage, eligibility constraints, availability, and preferred commercial/teaming terms?',
        '',
        'No exclusivity, fee, contract, work award, or commitment is proposed at this stage. Any future work would be subject to verified buyer requirements, mutual written agreement, and the necessary approvals.',
        '',
        'Regards,',
        'Project EVERYTHING / Subtle Solutions',
      ].join('\n');
      const updated = await prisma.partnerCompany.update({ where: { id: company.id }, data: { outreachSubject: subject, outreachBody: body, outreachStatus: 'DRAFT', relationshipStatus: company.relationshipStatus === 'DISCOVERED' ? 'OUTREACH_DRAFT' : company.relationshipStatus } });
      await prisma.partnerCompanyEvent.create({ data: { companyId: company.id, eventType: 'OUTREACH_DRAFT_CREATED', note: 'Draft created; not sent.' } });
      return res.json({ company: updated, draft: { subject, body }, sent: false });
    } catch (error) {
      console.error('Partner outreach draft failed', error);
      return res.status(500).json({ error: 'Unable to create outreach draft.' });
    }
  });

  return router;
}

export function createPartnerDiscoveryCronRouter(prisma: PrismaClient) {
  const router = express.Router();
  router.get('/', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const authorization = req.headers.authorization;
    if (!secret || authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorized cron request.' });
    const task = await prisma.agentTaskRun.create({ data: {
      agentName: 'Global Partner Discovery Node', agentType: 'research', taskName: 'Scheduled partner discovery scan',
      status: 'RUNNING', message: 'Scheduled refresh of supplier prospects and procurement matches.',
      assignedRoleName: 'Partner Discovery Lead', approvalStatus: 'NOT_REQUIRED', maxAttempts: 1,
      input: { sources: ['SupplierResearchRecord','OpportunityScoutItem'], externalContact: false },
    }});
    try {
      const result = await runPartnerDiscoveryScan(prisma);
      await prisma.agentTaskRun.update({ where: { id: task.id }, data: { status: 'COMPLETED', completedAt: new Date(), recordsFetched: result.sourceRecordsReviewed, recordsSaved: result.companiesCreated + result.matchesCreated, resultSummary: 'Scheduled partner discovery refresh completed; no outreach sent.', output: result } });
      return res.json({ ok: true, taskId: task.id, result });
    } catch (error) {
      await prisma.agentTaskRun.update({ where: { id: task.id }, data: { status: 'FAILED', completedAt: new Date(), recordsFailed: 1, blockedReason: error instanceof Error ? error.message.slice(0, 500) : 'Unknown scan failure' } }).catch(() => undefined);
      console.error('Scheduled partner discovery scan failed', error);
      return res.status(500).json({ error: 'Scheduled partner discovery scan failed.' });
    }
  });
  return router;
}
