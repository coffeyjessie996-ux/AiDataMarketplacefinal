import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PrismaClient } from '@prisma/client';
import { PostgresRateLimitStore } from '../lib/postgres-rate-limit-store';
import { finishAgentTask, startAgentTask } from '../services/agent-activity';
import { upsertResearchRecordPreservingAnalysis } from '../services/research-records';
import { persistOpportunityScoutScan, type ScoutInput } from '../services/opportunity-scout';
import { processQueuedAgentWorkOrder, verifyWorkerCredential } from '../services/agent-work-order-worker';
import { scoreBuyerIntent } from '../services/buyer-intent';
import { normalizeWorldBankNotices } from '../services/global-opportunity-intelligence';
import { evidenceDigest, verifyBitcoin, verifyEthereum, verifySolana } from './blockchain-verifier';

const SOURCE_URL = 'https://api.usaspending.gov/api/v2/search/spending_by_award/';

function authorized(requestHeader: string | undefined, secret: string): boolean {
  if (!requestHeader?.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(requestHeader.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function safeSamResponseMessage(body: string, apiKey: string): string {
  return body
    .replaceAll(apiKey, '[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/(api[_-]?key[\"'\s:=]+)[^\s,\"']+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

async function fetchTavilyOpportunityDiscoveries(apiKey: string): Promise<{ inputs: ScoutInput[]; creditsUsed: number | null }> {
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      query: 'Current open procurement opportunities and businesses seeking external vendors for data cleansing, spreadsheet cleanup, document extraction, data labeling, catalog enrichment, public-record research, supplier intelligence, and business intelligence services worldwide. Find original buyer or official procurement sources, deadlines, budgets, and vendor eligibility where published.',
      search_depth: 'basic',
      topic: 'general',
      max_results: 8,
      include_answer: false,
      include_raw_content: false,
      include_usage: true,
    }),
  });
  if (!response.ok) throw new Error(`Tavily Search API returned HTTP ${response.status}`);
  const payload = await response.json() as {
    results?: Array<{ title?: unknown; url?: unknown; content?: unknown; published_date?: unknown }>;
    usage?: { credits?: unknown };
  };
  const inputs: ScoutInput[] = [];
  for (const result of Array.isArray(payload.results) ? payload.results.slice(0, 8) : []) {
    if (typeof result.url !== 'string' || typeof result.title !== 'string') continue;
    let parsed: URL;
    try { parsed = new URL(result.url); } catch { continue; }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname.includes('.')) continue;
    const title = result.title.trim().slice(0, 220);
    if (!title) continue;
    const content = typeof result.content === 'string' ? result.content.trim() : '';
    const id = createHash('sha256').update(parsed.toString()).digest('hex').slice(0, 40);
    const publishedAt = typeof result.published_date === 'string' && !Number.isNaN(Date.parse(result.published_date))
      ? new Date(result.published_date).toISOString() : null;
    inputs.push({
      id,
      source: 'Tavily web discovery (unverified)',
      title,
      company: parsed.hostname,
      description: (content || 'Search result discovered by Tavily. Original buyer, current demand, eligibility, deadline, budget, AI-agent permissions, data rights and payment terms remain unverified.').slice(0, 1200),
      url: parsed.toString(),
      postedAt: publishedAt,
      compensation: 'Not disclosed',
      type: 'web-discovery-unverified',
    });
  }
  const rawCredits = payload.usage?.credits;
  const creditsUsed = typeof rawCredits === 'number' && Number.isFinite(rawCredits) ? rawCredits : null;
  return { inputs, creditsUsed };
}

function createCronRateLimiter(prisma: PrismaClient, scope: string, message: string) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: 'draft-6',
    legacyHeaders: false,
    store: new PostgresRateLimitStore(prisma, scope),
    handler: (_req, res) => res.status(429).json({ error: message }),
  });
}

export function createCronRouter(prisma: PrismaClient) {
  const router = Router();
  const samOpportunityRateLimit = createCronRateLimiter(
    prisma,
    'sam-opportunities',
    'Too many SAM.gov research requests. Try again later.',
  );
  const opportunityScoutRateLimit = createCronRateLimiter(
    prisma,
    'opportunity-scout',
    'Too many Opportunity Scout requests. Try again later.',
  );

  // Vercel Cron calls this daily. It stores public award research only; it does
  // not create leads, publish products, send email, or count awards as revenue.
  router.get('/research/federal-awards', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    }
    if (!authorized(req.headers.authorization, secret)) {
      return res.status(401).json({ error: 'Unauthorized scheduled research request.' });
    }

    const end = new Date();
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 90);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    const retrievedAt = new Date();
    const taskId = await startAgentTask(prisma, 'USAspending collector', 'Collect recent federal award records');

    try {
      const rows: Array<Record<string, unknown>> = [];
      let pagesFetched = 0;
      for (const page of [1, 2, 3]) {
        const response = await fetch(SOURCE_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            filters: {
              time_period: [{ start_date: startDate, end_date: endDate }],
              award_type_codes: ['A', 'B', 'C', 'D'],
            },
            fields: [
              'Award ID', 'Recipient Name', 'Award Amount', 'Start Date', 'End Date',
              'Awarding Agency', 'Description', 'Place of Performance State Code', 'NAICS', 'Recipient UEI', 'generated_internal_id',
            ],
            page,
            limit: 100,
            sort: 'Award Amount',
            order: 'desc',
          }),
        });

        if (!response.ok) {
          await finishAgentTask(prisma, taskId, 'FAILED', {
            message: `USAspending.gov returned HTTP ${response.status} while fetching page ${page}.`,
            recordsFetched: rows.length,
            recordsFailed: 1,
          });
          return res.status(502).json({
            error: 'USAspending.gov returned an error.',
            sourceStatus: response.status,
            pagesFetched,
            fetchedBeforeError: rows.length,
          });
        }

        const payload = await response.json() as { results?: Array<Record<string, unknown>> };
        const pageRows = Array.isArray(payload.results) ? payload.results : [];
        pagesFetched += 1;
        rows.push(...pageRows);
        if (pageRows.length < 100) break;
      }
      let saved = 0;
      let skipped = 0;

      // Preserve analysis written by the AI research task when refreshing source fields.
      // A plain payload replacement here would silently erase that analysis on every
      // subsequent USAspending collection run.
      for (const row of rows) {
        const awardId = String(row['Award ID'] ?? row.award_id ?? '').trim();
        if (!awardId) {
          skipped += 1;
          continue;
        }

        const supplierName = row['Recipient Name'] ?? row.recipient_name;
        const rawAmount = row['Award Amount'] ?? row.award_amount;
        const amount = Number(rawAmount);
        const generatedAwardId = String(row.generated_internal_id ?? '').trim();
        const awardUrl = generatedAwardId
          ? `https://www.usaspending.gov/award/${encodeURIComponent(generatedAwardId)}`
          : 'https://www.usaspending.gov/search';

        const record = {
          awardId,
          generatedAwardId: generatedAwardId || null,
          supplierName: supplierName ?? null,
          awardAmount: rawAmount ?? null,
          startDate: row['Start Date'] ?? row.start_date ?? null,
          endDate: row['End Date'] ?? row.end_date ?? null,
          awardingAgency: row['Awarding Agency'] ?? row.awarding_agency_name ?? null,
          description: row.Description ?? row.description ?? null,
          performanceState: row['Place of Performance State Code'] ?? row.place_of_performance_state_code ?? null,
          naics: row.NAICS ?? row.naics ?? null,
          supplierUei: row['Recipient UEI'] ?? row.recipient_uei ?? null,
          sourceUrl: awardUrl,
          retrievedAt: retrievedAt.toISOString(),
        };

        await upsertResearchRecordPreservingAnalysis(prisma, {
          source: 'usaspending.gov',
          sourceRecordId: awardId,
          supplierName: typeof supplierName === 'string' ? supplierName : null,
          awardAmount: Number.isFinite(amount) && amount >= 0 ? amount : null,
          sourceUrl: record.sourceUrl,
          payload: record,
          retrievedAt,
        });
        saved += 1;
      }

      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: `USAspending collection completed: ${saved} records saved, ${skipped} skipped across ${pagesFetched} pages.`,
        recordsFetched: rows.length, recordsSaved: saved, recordsFailed: skipped,
      });
      return res.json({
        ok: true,
        source: 'USAspending.gov',
        retrievedAt: retrievedAt.toISOString(),
        dateRange: { startDate, endDate },
        fetched: rows.length,
        saved,
        skipped,
        pagesFetched,
        note: 'Daily refresh of up to 300 high-value public award records from the last 90 days. These are supplier-research records, not verified contacts, sales, or marketplace revenue.',
      });
    } catch (error) {
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'USAspending collection failed before completion.' });
      console.error('Scheduled USAspending refresh failed', error);
      return res.status(502).json({ error: 'Scheduled supplier research refresh failed.' });
    }
  });

  // Daily SAM.gov opportunity refresh. This captures public solicitation research
  // separately from supplier award records; agency POC details are not marketing leads.
  router.get('/research/sam-opportunities', samOpportunityRateLimit, async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const apiKey = process.env.SAM_API_KEY;
    if (!secret) return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled research request.' });
    if (process.env.SAM_OPPORTUNITY_RESEARCH_ENABLED !== 'true') {
      return res.status(200).json({
        ok: true,
        skipped: true,
        reason: 'SAM.gov opportunity collection is paused until API authorization and source-specific redistribution terms are reviewed.',
      });
    }
    if (!apiKey) return res.status(503).json({ error: 'SAM.gov research is not configured: SAM_API_KEY is missing.' });
    const taskId = await startAgentTask(prisma, 'SAM.gov collector', 'Collect public federal opportunity notices');

    const end = new Date();
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 30);
    const samDate = (date: Date) => {
      const [year, month, day] = date.toISOString().slice(0, 10).split('-');
      return `${month}/${day}/${year}`;
    };
    const retrievedAt = new Date();
    const params = new URLSearchParams({
      api_key: apiKey,
      postedFrom: samDate(start),
      postedTo: samDate(end),
      limit: '100',
      offset: '0',
    });
    params.append('ptype', 'o');
    params.append('ptype', 'k');
    params.append('ptype', 'r');

    try {
      const response = await fetch(`https://api.sam.gov/prod/opportunities/v2/search?${params.toString()}`, {
        headers: { accept: 'application/json', 'user-agent': 'AI-Data-Marketplace/1.0 (public federal opportunity research)' },
        signal: AbortSignal.timeout(20000),
      });
      const responseBody = await response.text();
      const diagnostic = safeSamResponseMessage(responseBody, apiKey);
      const looksLikeCredentialFailure = /invalid.{0,20}(api[ -]?key|credential)|missing.{0,20}(api[ -]?key|credential)|unauthori[sz]ed|forbidden|api[ -]?key.{0,20}(invalid|missing|expired)/i.test(diagnostic);

      if (response.status === 404 && !looksLikeCredentialFailure) {
        // GSA documents HTTP 404 as "No Data found". Preserve empty-result handling,
        // but retain a short sanitized response diagnostic for source verification.
        await finishAgentTask(prisma, taskId, 'COMPLETED', {
          message: diagnostic
            ? `SAM.gov returned HTTP 404 (documented no-data response): ${diagnostic}`
            : 'SAM.gov returned HTTP 404 (documented no-data response; response body was empty).',
          recordsFetched: 0,
          recordsSaved: 0,
          recordsFailed: 0,
        });
        return res.json({
          ok: true,
          source: 'SAM.gov Get Opportunities Public API',
          retrievedAt: retrievedAt.toISOString(),
          dateRange: { startDate: samDate(start), endDate: samDate(end) },
          totalMatchingOpportunities: 0,
          fetched: 0,
          saved: 0,
          skipped: 0,
          sourceDiagnostic: diagnostic || 'No response detail supplied.',
          note: 'SAM.gov returned its documented HTTP 404 no-data response for this search. Review the sanitized diagnostic if the result is unexpected.',
        });
      }

      if (!response.ok) {
        const detail = diagnostic ? ` Detail: ${diagnostic}` : '';
        await finishAgentTask(prisma, taskId, 'FAILED', {
          message: `SAM.gov returned HTTP ${response.status}.${detail}`,
          recordsFetched: 0,
          recordsSaved: 0,
          recordsFailed: 1,
        });
        return res.status(502).json({
          error: looksLikeCredentialFailure
            ? 'SAM.gov rejected the API credentials or authorization.'
            : 'SAM.gov returned an error.',
          sourceStatus: response.status,
          sourceDiagnostic: diagnostic || 'No response detail supplied.',
        });
      }

      const result = JSON.parse(responseBody) as {
        totalRecords?: number;
        opportunitiesData?: Array<Record<string, unknown>>;
      };
      const rows = Array.isArray(result.opportunitiesData) ? result.opportunitiesData : [];
      let saved = 0;
      let skipped = 0;

      const getObject = (value: unknown): Record<string, unknown> =>
        value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
      const asText = (value: unknown): string | null =>
        typeof value === 'string' && value.trim() ? value.trim() : null;

      for (let index = 0; index < rows.length; index += 20) {
        const batch = rows.slice(index, index + 20);
        const outcomes = await Promise.all(batch.map(async (row) => {
          const noticeId = asText(row.noticeId);
          if (!noticeId) return false;
          const award = getObject(row.award);
          const awardee = getObject(award.awardee);
          const rawAwardAmount = typeof award.amount === 'number'
            ? award.amount
            : typeof award.amount === 'string' && award.amount.trim() !== ''
              ? Number(award.amount)
              : Number.NaN;
          const normalizedAwardAmount = Number.isFinite(rawAwardAmount) && rawAwardAmount >= 0
            ? rawAwardAmount
            : null;
          const opportunityUrl = asText(row.uiLink);
          const sourceUrl = opportunityUrl && /^https:\/\//i.test(opportunityUrl)
            ? opportunityUrl
            : 'https://sam.gov/';
          const payload = JSON.parse(JSON.stringify({
            recordType: 'federal_contract_opportunity',
            noticeId,
            title: asText(row.title),
            solicitationNumber: asText(row.solicitationNumber),
            department: asText(row.department),
            subTier: asText(row.subTier),
            postedDate: asText(row.postedDate),
            type: asText(row.type),
            responseDeadline: asText(row.responseDeadLine ?? row.responseDeadline),
            naicsCode: asText(row.naicsCode),
            classificationCode: asText(row.classificationCode),
            setAside: asText(row.typeOfSetAsideDescription),
            award: Object.keys(award).length ? award : null,
            placeOfPerformance: row.placeOfPerformance ?? null,
            sourceUrl,
            retrievedAt: retrievedAt.toISOString(),
          }));
          await upsertResearchRecordPreservingAnalysis(prisma, {
            source: 'sam.gov_opportunities',
            sourceRecordId: noticeId,
            supplierName: asText(awardee.name),
            awardAmount: normalizedAwardAmount,
            sourceUrl,
            payload,
            retrievedAt,
          });
          return true;
        }));
        saved += outcomes.filter(Boolean).length;
        skipped += outcomes.length - outcomes.filter(Boolean).length;
      }

      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: `SAM.gov collection completed: ${saved} opportunity records saved, ${skipped} skipped.`,
        recordsFetched: rows.length, recordsSaved: saved, recordsFailed: skipped,
      });
      return res.json({
        ok: true,
        source: 'SAM.gov Get Opportunities Public API',
        retrievedAt: retrievedAt.toISOString(),
        dateRange: { startDate: samDate(start), endDate: samDate(end) },
        totalMatchingOpportunities: Number(result.totalRecords ?? rows.length),
        fetched: rows.length,
        saved,
        skipped,
        note: 'Public solicitation research only. Government points of contact are not sales leads; these records are not supplier verification or marketplace revenue.',
      });
    } catch (error) {
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'SAM.gov collection failed before completion.' });
      console.error('Scheduled SAM.gov opportunity refresh failed', error);
      return res.status(502).json({ error: 'Scheduled SAM.gov opportunity refresh failed.' });
    }
  });


  // Daily Grants.gov opportunity refresh. Search2 is a public endpoint and
  // does not require an API key. Only public opportunity metadata is stored;
  // grant contacts are intentionally excluded from sales-lead generation.
  router.get('/research/grants-opportunities', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled research request.' });

    const taskId = await startAgentTask(prisma, 'Grants.gov collector', 'Collect public federal grant opportunities');
    const retrievedAt = new Date();
    const allRows: Array<Record<string, unknown>> = [];
    let hitCount = 0;

    try {
      for (const startRecordNum of [0, 100]) {
        const response = await fetch('https://api.grants.gov/v1/api/search2', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            rows: 100,
            startRecordNum,
            keyword: '',
            oppStatuses: 'forecasted|posted',
          }),
        });
        if (!response.ok) {
          await finishAgentTask(prisma, taskId, 'FAILED', { message: `Grants.gov returned HTTP ${response.status}.`, recordsFailed: 1 });
          return res.status(502).json({ error: 'Grants.gov returned an error.', sourceStatus: response.status });
        }
        const body = await response.json() as {
          errorcode?: number | string;
          msg?: string;
          data?: { hitCount?: number; oppHits?: Array<Record<string, unknown>> };
        };
        if (Number(body.errorcode) !== 0 || !body.data || !Array.isArray(body.data.oppHits)) {
          await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Grants.gov search response did not contain a successful opportunity result.' });
          return res.status(502).json({ error: 'Grants.gov returned an invalid or unsuccessful search response.' });
        }
        hitCount = Number(body.data.hitCount ?? 0);
        allRows.push(...body.data.oppHits);
        if (startRecordNum === 0 && (hitCount <= 100 || body.data.oppHits.length < 100)) break;
      }

      let saved = 0;
      let skipped = 0;
      for (const row of allRows) {
        const id = typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id).trim() : '';
        if (!id) { skipped += 1; continue; }
        const asText = (value: unknown): string | null =>
          typeof value === 'string' && value.trim() ? value.trim() : null;
        const title = asText(row.title);
        const opportunityNumber = asText(row.number);
        const sourceUrl = `https://www.grants.gov/search-results-detail/${encodeURIComponent(id)}`;
        const payload = JSON.parse(JSON.stringify({
          recordType: 'federal_grant_opportunity',
          opportunityId: id,
          opportunityNumber,
          title,
          agencyCode: asText(row.agencyCode),
          agencyName: asText(row.agencyName ?? row.agency),
          openDate: asText(row.openDate),
          closeDate: asText(row.closeDate),
          status: asText(row.oppStatus),
          documentType: asText(row.docType),
          assistanceListingNumbers: Array.isArray(row.alnist) ? row.alnist.filter((value): value is string => typeof value === 'string') : [],
          sourceUrl,
          retrievedAt: retrievedAt.toISOString(),
        }));
        await upsertResearchRecordPreservingAnalysis(prisma, {
          source: 'grants.gov_opportunities',
          sourceRecordId: id,
          supplierName: null,
          awardAmount: null,
          sourceUrl,
          payload,
          retrievedAt,
        });
        saved += 1;
      }

      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: `Grants.gov collection completed: ${saved} opportunity records saved, ${skipped} skipped.`,
        recordsFetched: allRows.length, recordsSaved: saved, recordsFailed: skipped,
      });
      return res.json({
        ok: true,
        source: 'Grants.gov Search2 API',
        retrievedAt: retrievedAt.toISOString(),
        totalMatchingOpportunities: hitCount,
        fetched: allRows.length,
        saved,
        skipped,
        note: 'Public forecasted and posted grant opportunity metadata. Search results do not establish eligibility, award probability, grant approval, or marketplace revenue. Buyers should verify each notice and its application requirements on Grants.gov.',
      });
    } catch (error) {
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Grants.gov collection failed before completion.' });
      console.error('Scheduled Grants.gov refresh failed', error);
      return res.status(502).json({ error: 'Scheduled Grants.gov opportunity refresh failed.' });
    }
  });


  // Global procurement intake from the World Bank's public Search API.
  // The feed covers World Bank-financed projects across borrower countries; records
  // remain research leads until the official notice, eligibility, and terms are checked.
  router.get('/research/world-bank-opportunities', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled research request.' });
    const taskId = await startAgentTask(prisma, 'Global Procurement Scout', 'Collect World Bank-financed procurement notices worldwide');
    const retrievedAt = new Date();
    try {
      const params = new URLSearchParams({
        format: 'json', rows: '100', os: '0', srt: 'publication_date', order: 'desc', srce: 'both',
        fl: 'id,url,notice_type,notice_status,noticedate,submission_deadline_date,submission_deadline_time,project_ctry_name,project_id,project_name,bid_reference_no,bid_description,procurement_category,procurement_group,procurement_method_name,procurement_method_code,notice_lang_name',
      });
      const response = await fetch('https://search.worldbank.org/api/v2/procnotices?' + params.toString(), {
        headers: { accept: 'application/json', 'user-agent': 'Project-EVERYTHING/1.0 (public procurement research)' },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error('World Bank Search API returned HTTP ' + response.status);
      const payload = await response.json() as unknown;
      const notices = normalizeWorldBankNotices(payload);
      if (!notices.length) throw new Error('World Bank Search API response contained no recognizable notice records; manual schema review required.');
      let saved = 0;
      for (const notice of notices) {
        const sourcePayload = {
          recordType: 'global_public_procurement_notice',
          ...notice,
          attribution: 'The World Bank: Procurement Notices (World Bank Group public dataset; CC BY 4.0). Verify source terms and notice details before reuse or bidding.',
          sourceUrl: notice.url,
          retrievedAt: retrievedAt.toISOString(),
        };
        await upsertResearchRecordPreservingAnalysis(prisma, {
          source: 'worldbank_procurement',
          sourceRecordId: notice.id,
          supplierName: notice.buyer === 'Implementing agency not supplied' ? null : notice.buyer,
          awardAmount: null,
          sourceUrl: notice.url,
          payload: sourcePayload,
          retrievedAt,
        });
        saved += 1;
      }
      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: 'Global procurement intake saved ' + saved + ' World Bank-financed notices. Country, buyer, notice type and deadline remain subject to official verification.',
        recordsFetched: notices.length, recordsSaved: saved, recordsFailed: 0,
      });
      return res.json({
        ok: true, source: 'World Bank Procurement Notices Search API', coverage: 'World Bank-financed projects across borrower countries and regions',
        retrievedAt: retrievedAt.toISOString(), fetched: notices.length, saved,
        note: 'Public procurement research only. The World Bank dataset is listed as CC BY 4.0; attribution is retained. Verify each notice, current deadline, procurement rules, local eligibility and source terms on the official record. No bids, applications, emails or payments are sent.',
      });
    } catch (error) {
      console.error('Global World Bank procurement intake failed', error);
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'World Bank procurement intake failed or returned an unrecognized response; no success is recorded.', recordsFailed: 1 });
      return res.status(502).json({ error: 'Global procurement intake failed. Existing opportunity history remains available.' });
    }
  });

  // Daily opportunity history snapshot. Public source metadata is retained only for internal
  // lead triage; this job never contacts employers, bids, applies, publishes or processes money.
  router.get('/opportunities/scout', opportunityScoutRateLimit, async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled research request.' });
    const taskId = await startAgentTask(prisma, 'Opportunity Scout', 'Capture dated public opportunity observations');
    const startedAt = new Date();
    try {
      const researchRecords = await prisma.supplierResearchRecord.findMany({
        where: { source: { in: ['sam.gov_opportunities', 'grants.gov_opportunities', 'worldbank_procurement'] } },
        orderBy: { retrievedAt: 'desc' }, take: 400,
        select: { source: true, sourceRecordId: true, sourceUrl: true, payload: true, retrievedAt: true },
      });
      const sourceWarnings: string[] = [];
      const inputs: ScoutInput[] = [];
      let tavilyCreditsUsed: number | null = null;
      const tavilyApiKey = process.env.TAVILY_API_KEY;
      if (tavilyApiKey) {
        try {
          const tavily = await fetchTavilyOpportunityDiscoveries(tavilyApiKey);
          inputs.push(...tavily.inputs);
          tavilyCreditsUsed = tavily.creditsUsed;
        } catch (error) {
          console.warn('Tavily opportunity discovery unavailable; continuing with official procurement sources only.', error);
          sourceWarnings.push('Tavily discovery failed; existing official-source research continued without it.');
        }
      } else {
        sourceWarnings.push('Tavily API key is not configured for this runtime; existing official-source research continued.');
      }
      for (const record of researchRecords) {
        const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
          ? record.payload as Record<string, unknown> : {};
        let parsed: URL;
        try { parsed = new URL(record.sourceUrl); } catch { continue; }
        const isSam = record.source === 'sam.gov_opportunities';
        const isWorldBank = record.source === 'worldbank_procurement';
        const allowedHosts = isSam ? ['sam.gov', 'www.sam.gov']
          : isWorldBank ? ['projects.worldbank.org', 'www.projects.worldbank.org']
            : ['grants.gov', 'www.grants.gov'];
        if (parsed.protocol !== 'https:' || !allowedHosts.includes(parsed.hostname)) continue;
        const title = String(payload.title ?? payload.noticeTitle ?? 'Public opportunity').slice(0, 220);
        const company = String(payload.department ?? payload.agencyName ?? payload.buyer ?? (isWorldBank ? 'World Bank-financed implementing agency' : 'U.S. public agency')).slice(0, 160);
        const description = isSam
          ? `Solicitation ${String(payload.solicitationNumber ?? record.sourceRecordId)}. NAICS: ${String(payload.naicsCode ?? 'not stated')}. Set-aside: ${String(payload.setAside ?? 'not stated')}. Response deadline: ${String(payload.responseDeadline ?? 'check official notice')}.`
          : isWorldBank
            ? String(payload.description ?? 'World Bank-financed procurement notice. Country, buyer, sector and deadline must be verified on the official notice.')
            : `Grant opportunity ${String(payload.opportunityNumber ?? record.sourceRecordId)}. Status: ${String(payload.status ?? 'check official notice')}. Closing date: ${String(payload.closeDate ?? 'check official notice')}.`;
        const observedPostedAt = isWorldBank && typeof payload.publishedAt === 'string' && !Number.isNaN(Date.parse(payload.publishedAt))
          ? new Date(payload.publishedAt).toISOString() : record.retrievedAt.toISOString();
        inputs.push({
          id: record.sourceRecordId, source: isSam ? 'SAM.gov' : isWorldBank ? 'World Bank Procurement' : 'Grants.gov', title, company,
          description, url: record.sourceUrl, postedAt: observedPostedAt,
          compensation: isSam ? 'Contract value varies; see solicitation' : isWorldBank ? 'Contract value varies; see official notice' : 'Grant amount varies; see notice',
          type: isSam || isWorldBank ? 'government-solicitation' : 'grant-opportunity',
        });
      }

      const result = await persistOpportunityScoutScan(prisma, inputs, tavilyApiKey ? 4 : 3);
      if (result.alreadyCompleted) {
        await finishAgentTask(prisma, taskId, 'COMPLETED', {
          message: 'Opportunity Scout already completed its snapshot for this UTC day; duplicate run skipped.',
          recordsFetched: 0, recordsSaved: 0, recordsFailed: 0,
        });
        return res.json({ ok: true, skipped: true, ...result, note: 'A completed snapshot already exists for this UTC day. No duplicate observations were added.' });
      }
      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: `Opportunity Scout saved ${result.saved} dated observations from SAM.gov, Grants.gov, World Bank Procurement and optional Tavily web discovery. Tavily credits used: ${tavilyCreditsUsed ?? 'not reported'}. ${sourceWarnings.join(' ')}`,
        recordsFetched: result.fetched, recordsSaved: result.saved, recordsFailed: Math.max(0, result.fetched - result.saved),
      });
      return res.json({
        ok: true, ...result, startedAt: startedAt.toISOString(), completedAt: new Date().toISOString(),
        sourceWarnings,
        tavilyCreditsUsed,
        note: 'This is a dated observation snapshot. Tavily results are unverified web discoveries, not confirmed buyer requests; verify the original buyer, current demand, deliverable, eligibility, budget/payment terms, deadline, credentials, data rights, privacy/platform terms and AI-agent permissions at the original source. Repeated appearances indicate source-listing persistence, not confirmed recurring buyer demand, contract wins, or revenue. Source content is for internal research only. No applications, bids, messages, or payments are sent.',
      });
    } catch (error) {
      console.error('Scheduled Opportunity Scout scan failed', error);
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Opportunity Scout scan failed; no success is recorded.' });
      return res.status(502).json({ error: 'Opportunity Scout scan failed. The previous completed scan remains available.' });
    }
  });


  // Daily security-program scout. This discovers official bounty policies only;
  // it never scans targets, submits reports, or treats a public program as authorization.
  router.get('/security/programs/scout', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled security discovery is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized security-program discovery request.' });

    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const priorRun = await prisma.agentTaskRun.findFirst({
      where: { agentName: 'Security Program Scout', taskName: 'Daily official bug-bounty and AI-policy discovery', startedAt: { gte: dayStart }, status: { in: ['RUNNING', 'COMPLETED'] } },
      select: { id: true },
    });
    if (priorRun) return res.json({ ok: true, skipped: true, reason: 'The daily security-program discovery allowance has already been used.' });

    const taskId = await startAgentTask(prisma, 'Security Program Scout', 'Daily official bug-bounty and AI-policy discovery', 'ai_agent');
    const sources = [
      {
        id: 'yandex-bugbounty',
        source: 'Yandex Bug Bounty',
        title: 'Yandex Bug Bounty — AI-agent research rules',
        url: 'https://yandex.com/bugbounty/i/llms.txt',
        policyUrls: ['https://yandex.com/bugbounty/i/rules', 'https://yandex.com/bugbounty/i/main-scope', 'https://yandex.com/bugbounty/i/ai-security'],
        compensation: 'Severity-based bounty schedule; amounts vary by asset and confirmed impact; payment not guaranteed.',
        required: ['AI agents', 'independently reproduce', 'in scope'],
        summary: 'Official machine-readable rules specifically address AI agents. The AI/ML category covers Yandex generative-AI services including YandexGPT and YandexART; listed reward bands range from $500 to $11,000 depending on vulnerability class and confirmed impact. Requires exact scope review, independent reproduction and concise evidence-backed reports. Human approval is required at defined stop points. No testing is authorized by discovery alone; rewards are not guaranteed.',
      },
      {
        id: 'liip-security-bugbounty',
        source: 'Liip Security Bug Bounty',
        title: 'Liip Security Bug Bounty — written AI-agent approval required',
        url: 'https://www.liip.ch/en/security-bug-bounty',
        policyUrls: ['https://www.liip.ch/en/security-bug-bounty'],
        compensation: 'Discretionary bounty; no contractual entitlement and no guaranteed payment.',
        required: ['AI agents', 'written confirmation', 'automated testing'],
        summary: 'Official rules require advance registration and written confirmation naming the AI agents, targets and testing IPs before any active testing. Automated tools require explicit approval. Queue only for permission follow-up; no testing until written approval.',
      },
      {
        id: 'google-cloud-vrp',
        source: 'Google Cloud Vulnerability Reward Program',
        title: 'Google Cloud VRP — AI-agent rules and strict customer-resource boundaries',
        url: 'https://bughunters.google.com/about/rules/google-friends/cloud-vulnerability-reward-program-rules',
        policyUrls: ['https://bughunters.google.com/about/rules/google-friends/cloud-vulnerability-reward-program-rules'],
        compensation: 'Discretionary, severity- and product-tier-based rewards; no payment is guaranteed.',
        required: ['AI agents', 'customer projects', 'strict target boundaries'],
        summary: 'Google Cloud VRP rules explicitly discuss AI agents and automated tools, making the researcher responsible for all agent actions and network traffic and requiring strict target boundaries and rate limits. Scope is limited to Google-owned infrastructure/services; customer projects, customer domains, customer IP ranges, and customer data are prohibited. Stop immediately if access to Borg or Google internal production systems is reached; no lateral movement or internal discovery. Google Workspace belongs to a different program. Agent use is addressed by the rules, but this scout record is not target authorization: review the exact Google-owned asset, permitted method, eligibility, and report requirements before any testing. Participation is restricted to adults; rewards are discretionary.',
      },
    ];

    try {
      let saved = 0;
      let failed = 0;
      const findings: Array<{ source: string; status: string; url: string }> = [];
      for (const program of sources) {
        try {
          const response = await fetch(program.url, { headers: { accept: 'text/plain,text/html;q=0.9' }, signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw new Error('Official program page returned HTTP ' + response.status);
          const body = (await response.text()).slice(0, 30000);
          const normalized = body.toLowerCase();
          const requiredFound = program.required.every(term => normalized.includes(term.toLowerCase()));
          if (!requiredFound) throw new Error('Official source no longer contains the expected AI-policy markers; manual review required.');
          if (program.id === 'yandex-bugbounty') {
            const aiScopeResponse = await fetch('https://yandex.com/bugbounty/i/ai-security', { headers: { accept: 'text/html,text/plain;q=0.9' }, signal: AbortSignal.timeout(15000) });
            if (!aiScopeResponse.ok) throw new Error('Official Yandex AI/ML scope page could not be verified.');
            const aiScope = (await aiScopeResponse.text()).toLowerCase();
            if (!aiScope.includes('yandexgpt') || !aiScope.includes('yandexart') || !aiScope.includes('$11')) {
              throw new Error('Official Yandex AI/ML reward and scope markers changed; manual review required.');
            }
          }
          const isYandex = program.id === 'yandex-bugbounty';
          const postedAt = now;
          const description = [
            program.summary,
            'Official policy source: ' + program.url,
            'Related rules: ' + program.policyUrls.join(' | '),
            'Qualification status: ' + (isYandex ? 'POLICY_REVIEWED_SCOPE_AND_ELIGIBILITY_REVIEW_REQUIRED' : 'WRITTEN_AI_PERMISSION_REQUIRED'),
            'Restrictions: no automated scanning or exploitation based solely on discovery; no third-party data access, DoS, persistence, or out-of-scope activity.',
          ].join(' ').slice(0, 1200);
          await prisma.opportunityScoutItem.upsert({
            where: { sourceKey: 'security-program:' + program.id },
            create: {
              sourceKey: 'security-program:' + program.id,
              source: program.source,
              title: program.title,
              company: program.source,
              description,
              sourceUrl: program.url,
              postedAt,
              compensation: program.compensation,
              category: 'Security Services & Bug Bounty',
              monetizationRoute: isYandex ? 'Review exact target scope, AI-specific rules, eligibility, payout route and legal restrictions; then request owner approval for any permitted research.' : 'Register the organization and AI tools; wait for explicit written target/method approval before any testing.',
              acquisitionEffort: 'high',
              signalScore: isYandex ? 85 : 65,
              rightsStatus: isYandex ? 'PROGRAM_POLICY_FOUND_SCOPE_REVIEW_REQUIRED' : 'WRITTEN_AI_PERMISSION_REQUIRED',
              firstSeenAt: now,
              lastSeenAt: now,
              observationCount: 1,
            },
            update: {
              title: program.title,
              description,
              sourceUrl: program.url,
              postedAt,
              compensation: program.compensation,
              category: 'Security Services & Bug Bounty',
              monetizationRoute: isYandex ? 'Review exact target scope, AI-specific rules, eligibility, payout route and legal restrictions; then request owner approval for any permitted research.' : 'Register the organization and AI tools; wait for explicit written target/method approval before any testing.',
              acquisitionEffort: 'high',
              signalScore: isYandex ? 85 : 65,
              rightsStatus: isYandex ? 'PROGRAM_POLICY_FOUND_SCOPE_REVIEW_REQUIRED' : 'WRITTEN_AI_PERMISSION_REQUIRED',
              lastSeenAt: now,
              observationCount: { increment: 1 },
            },
            select: { id: true },
          });
          saved++;
          findings.push({ source: program.source, status: isYandex ? 'scope_and_payout_review_required' : 'written_ai_permission_required', url: program.url });
        } catch (error) {
          failed++;
          console.warn('Security program source could not be safely qualified', { source: program.source, reason: error instanceof Error ? error.message : 'unknown' });
        }
      }
      await finishAgentTask(prisma, taskId, failed ? 'FAILED' : 'COMPLETED', {
        message: 'Security scout checked ' + sources.length + ' official program sources; saved or refreshed ' + saved + ' policy records; ' + failed + ' sources need manual review. No target testing, application, report submission or external contact occurred.',
        recordsFetched: sources.length, recordsSaved: saved, recordsFailed: failed,
      });
      return res.json({ ok: true, agent: 'Security Program Scout', recordsFetched: sources.length, recordsSaved: saved, recordsFailed: failed, opportunities: findings, testingStarted: false, applicationsSubmitted: false, externalContactMade: false });
    } catch (error) {
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Security-program discovery failed; no testing or applications were initiated.', recordsFailed: 1 });
      return res.status(502).json({ error: 'Security-program discovery failed; the failure was recorded.' });
    }
  });

  // Consent-gated buyer inquiry intake: internal CRM only, never outbound contact.
  router.get('/sales/qualify-consented-inquiries', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled buyer qualification is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled buyer qualification.' });

    const taskId = await startAgentTask(prisma, 'SDR / Buyer Inquiry Intake', 'Import opted-in buyer inquiries into the sales pipeline');
    try {
      const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (!admin) throw new Error('No active administrator is available to own buyer inquiry leads.');
      const inquiries = await prisma.buyerDemandEvent.findMany({
        where: { contactConsentAt: { not: null }, buyerEmail: { not: null } },
        orderBy: { createdAt: 'asc' }, take: 100,
      });
      let imported = 0;
      let skipped = 0;
      let skippedInternal = 0;
      let failed = 0;
      for (const inquiry of inquiries) {
        const email = inquiry.buyerEmail?.trim() || '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { skipped++; continue; }
        const normalizedCompanyName = (inquiry.companyName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (['aidatamarketplace', 'aidatamarketplacefinal'].includes(normalizedCompanyName)) { skippedInternal++; continue; }
        try {
          const budgetRange = inquiry.message?.match(/budget range:\s*(under-25|25-49|50-99|100-249|250-plus)/i)?.[1] || null;
          const intent = scoreBuyerIntent({ interest: inquiry.interest, message: inquiry.message, budgetRange });
          const score = intent.score;
          const companyName = inquiry.companyName?.trim() || inquiry.buyerName?.trim() || 'Marketplace buyer inquiry';
          const sourceKey = `buyer-inquiry:${inquiry.id}`;
          const intentNotes = {
            buyerIntentStatus: intent.status,
            buyerIntentScore: intent.score,
            buyerIntentTier: intent.tier,
            buyerIntentSignals: intent.signals,
            buyerIntentScoredAt: intent.scoredAt,
            consentStatus: inquiry.contactConsentAt ? 'EXPLICITLY_GRANTED' : 'NOT_GRANTED',
            contactAllowed: Boolean(inquiry.contactConsentAt && email),
            autoQualified: false,
            reviewRequired: true,
          };
          const description = [
            `Buyer interest: ${inquiry.interest || 'not specified'}`,
            `Category: ${inquiry.category || 'not specified'}`,
            inquiry.message ? `Buyer message: ${inquiry.message}` : '',
            `Automated buyer intent assessment: ${score}/100 (${intent.tier}); human review required.`,
            `Intent signals: ${(intent.signals || []).join('; ')}`,
          ].filter(Boolean).join(' • ').slice(0, 3000);
          const existing = await prisma.lead.findUnique({ where: { sourceKey }, select: { id: true } });
          await prisma.lead.upsert({
            where: { sourceKey },
            create: {
              id: randomUUID(), ownerId: admin.id, source: 'buyer_inquiry', sourceRecordId: inquiry.id, sourceKey,
              companyName, contactName: inquiry.buyerName, email, description, score,
              notes: JSON.stringify(intentNotes),
              activities: { create: { type: 'buyer_inquiry_imported', description: `Opted-in inquiry imported by scheduled SDR intake. Buyer intent ${score}/100 (${intent.tier}); review required. No outreach sent.` } },
            },
            update: { score, description, notes: JSON.stringify(intentNotes) },
          });
          if (!existing) imported++;
        } catch (error) {
          failed++;
          console.error('Scheduled buyer inquiry import failed', { inquiryId: inquiry.id, error });
        }
      }
      await finishAgentTask(prisma, taskId, failed ? 'FAILED' : 'COMPLETED', {
        message: `Read ${inquiries.length} opted-in inquiries; created ${imported} external sales leads; skipped ${skipped} invalid emails and ${skippedInternal} internal/test records; failures ${failed}. Buyer intent is scored separately from contact permission; no outreach or external contact was made.`,
        recordsFetched: inquiries.length, recordsSaved: imported, recordsFailed: failed,
      });
      return res.json({ ok: true, agent: 'SDR / Buyer Inquiry Intake', executionMode: 'consent_gated_internal_crm_import',
        recordsFetched: inquiries.length, leadsCreated: imported, skippedInvalidEmail: skipped, skippedInternalTestRecords: skippedInternal, failed, externalContactMade: false });
    } catch (error) {
      console.error('Scheduled buyer inquiry intake failed', error);
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Scheduled opted-in buyer inquiry intake failed.', recordsFailed: 1 });
      return res.status(500).json({ error: 'Scheduled buyer inquiry intake failed; the failure was recorded.' });
    }
  });

  // Daily executive operating cycle: measures real production records and records
  // one auditable CEO/Chief-of-Staff run. It assigns priorities, but does not
  // pretend that specialist agents or external actions ran autonomously.
  router.get('/executive/daily', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled executive review is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled executive review.' });

    // Capture pre-existing work before this review creates its own audit tasks.
    const runningJobs = await prisma.agentTaskRun.count({ where: { status: 'RUNNING' } });
    const taskId = await startAgentTask(prisma, 'AI CEO / Chief of Staff', 'Daily production, buyer pipeline, revenue and risk operating review', 'ai_agent');
    const salesTaskId = await startAgentTask(prisma, 'CRO / Revenue Operations', 'Daily buyer-demand and sales-pipeline evidence audit');
    const productTaskId = await startAgentTask(prisma, 'Product & Rights Operations', 'Daily published-product, listing and rights-record audit');
    const financeTaskId = await startAgentTask(prisma, 'Finance / Revenue Control', 'Daily paid-order and subscription-record reconciliation audit');
    const reliabilityTaskId = await startAgentTask(prisma, 'COO / Production Reliability', 'Daily failed-job and stuck-run audit');
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    try {
      const [publishedProducts, listings, paidOrders, qualifiedBuyers, openLeads, failedJobs, rightsReviews, contactableBuyerInquiries, qualifiedBuyerLeads, overdueBuyerFollowUps, activeSubscriptions] = await Promise.all([
        prisma.dataset.count({ where: { status: 'PUBLISHED' } }),
        prisma.listing.count(),
        prisma.order.count({ where: { status: 'PAID' } }),
        prisma.lead.count({ where: { source: 'buyer_inquiry', stage: 'QUALIFIED',
          NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
        prisma.lead.count({ where: { stage: { in: ['NEW', 'CONTACTED', 'QUALIFIED'] } } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: since } } }),
        prisma.datasetRightsReview.count(),
        prisma.buyerDemandEvent.count({ where: { contactConsentAt: { not: null }, buyerEmail: { not: null },
          OR: [{ companyName: null }, { NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } }] } }),
        prisma.lead.count({ where: { source: 'buyer_inquiry', stage: 'QUALIFIED', NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
        prisma.lead.count({ where: { source: 'buyer_inquiry', nextFollowUpAt: { lte: new Date() }, stage: { notIn: ['WON', 'LOST'] },
          NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
        prisma.marketplaceSubscription.count({ where: { status: 'ACTIVE' } }),
      ]);

      const priorities: Array<{ owner: string; priority: string; task: string }> = [];
      if (paidOrders === 0) priorities.push({ owner: 'CRO / Sales', priority: 'CRITICAL', task: 'Identify the strongest buyer-intent leads, verify fit and budget, and prepare approval-ready offers. Do not send outreach without authorization.' });
      if (qualifiedBuyers === 0) priorities.push({ owner: 'Buyer Research', priority: 'HIGH', task: 'Separate genuine buyer prospects from suppliers and enrich buyer use case, budget, authority and timing.' });
      if (publishedProducts > listings) priorities.push({ owner: 'Product / Merchandising', priority: 'HIGH', task: 'Review published products missing marketplace listings; confirm rights, pricing and fulfillment before publishing.' });
      if (failedJobs > 0 || runningJobs > 0) priorities.push({ owner: 'COO / CTO', priority: 'HIGH', task: 'Investigate failed or stale running jobs and verify recovery from production logs.' });
      if (publishedProducts > 0 && rightsReviews === 0) priorities.push({ owner: 'Risk / Rights Review', priority: 'HIGH', task: 'Review provenance and commercial reuse evidence before any further distribution.' });
      if (priorities.length === 0) priorities.push({ owner: 'CEO / Chief of Staff', priority: 'NORMAL', task: 'Continue daily monitoring and prioritize the largest verified conversion bottleneck.' });

      const snapshot = { publishedProducts, listings, paidOrders, qualifiedBuyers, openLeads, failedJobsLast24Hours: failedJobs, currentlyRunningJobs: runningJobs, rightsReviews, contactableBuyerInquiries, qualifiedBuyerLeads, overdueBuyerFollowUps, activeSubscriptions };
      let executiveAnalysis: { executiveSummary: string; prioritizedActions: Array<{ owner: string; priority: string; action: string; evidence: string; successMetric: string }>; keyRisks: string[]; assumptions: string[] } | null = null;
      let executiveAnalysisMethod: 'gemini' | 'rules_fallback' = 'rules_fallback';
      const geminiKey = process.env.GEMINI_API_KEY;
      if (geminiKey) {
        try {
          const model = process.env.GEMINI_EXECUTIVE_MODEL || process.env.GEMINI_RESEARCH_MODEL || 'gemini-3.5-flash-lite';
          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: 'POST',
            headers: { 'x-goog-api-key': geminiKey, 'content-type': 'application/json' },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: [
                'You are a board-level CEO, CFO, COO, CRO, and risk officer for a lean data marketplace.',
                'Analyze only the supplied production metrics. Never invent customers, revenue, buyer intent, rights clearance, or task execution.',
                'Keep supplier research, public job opportunities, and genuine buyer demand separate.',
                'Prioritize the first verified paid order, recurring revenue, lawful data rights, and production reliability.',
                'Do not recommend unsolicited outreach, external contact, bids, discounts, listings, payments, or commitments without owner approval.',
                'Return only JSON with executiveSummary (string), prioritizedActions (array of up to 5 objects with owner, priority, action, evidence, successMetric), keyRisks (string array), and assumptions (string array).',
              ].join(' ') }] },
              contents: [{ role: 'user', parts: [{ text: JSON.stringify({ snapshot, currentRuleBasedPriorities: priorities }) }] }],
              generationConfig: { temperature: 0.2, maxOutputTokens: 1200, responseMimeType: 'application/json' },
            }),
          });
          if (response.ok) {
            const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
            const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim() || '';
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const actions = Array.isArray(parsed.prioritizedActions) ? parsed.prioritizedActions
              .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
              .slice(0, 5)
              .map((item) => ({
                owner: typeof item.owner === 'string' ? item.owner.slice(0, 100) : 'Executive Council',
                priority: typeof item.priority === 'string' ? item.priority.slice(0, 20) : 'HIGH',
                action: typeof item.action === 'string' ? item.action.slice(0, 500) : 'Review the verified production bottleneck.',
                evidence: typeof item.evidence === 'string' ? item.evidence.slice(0, 500) : 'Production snapshot supplied to the executive review.',
                successMetric: typeof item.successMetric === 'string' ? item.successMetric.slice(0, 200) : 'A measurable, verified production outcome.',
              })) : [];
            if (typeof parsed.executiveSummary === 'string' && actions.length > 0) {
              executiveAnalysis = {
                executiveSummary: parsed.executiveSummary.slice(0, 1200),
                prioritizedActions: actions,
                keyRisks: Array.isArray(parsed.keyRisks) ? parsed.keyRisks.filter((item): item is string => typeof item === 'string').slice(0, 8).map((item) => item.slice(0, 300)) : [],
                assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.filter((item): item is string => typeof item === 'string').slice(0, 8).map((item) => item.slice(0, 300)) : [],
              };
              executiveAnalysisMethod = 'gemini';
            }
          } else {
            console.warn('Gemini executive review unavailable; rules-based priorities retained.', { status: response.status });
          }
        } catch (error) {
          console.warn('Gemini executive review failed; rules-based priorities retained.', error instanceof Error ? error.name : 'Unknown error');
        }
      }
      const message = JSON.stringify({ snapshot, priorities, executiveAnalysis, executiveAnalysisMethod, governance: 'READ_ONLY; no emails, bids, listings, payments or external commitments executed.' });
      const teamRuns = [
        { agent: 'CRO / Revenue Operations', taskId: salesTaskId, recordsFetched: contactableBuyerInquiries + qualifiedBuyerLeads + overdueBuyerFollowUps, message: `External contactable opted-in buyer inquiries: ${contactableBuyerInquiries}; qualified external buyer-inquiry leads: ${qualifiedBuyerLeads}; overdue external buyer follow-ups: ${overdueBuyerFollowUps}. Internal marketplace inquiries are excluded. No outreach or stage changes were made.` },
        { agent: 'Product & Rights Operations', taskId: productTaskId, recordsFetched: publishedProducts + listings + rightsReviews, message: `Published products: ${publishedProducts}; marketplace listings: ${listings}; rights-review records: ${rightsReviews}. Listing publication and rights clearance were not changed or assumed.` },
        { agent: 'Finance / Revenue Control', taskId: financeTaskId, recordsFetched: paidOrders + activeSubscriptions, message: `Recorded PAID orders: ${paidOrders}; active subscriptions: ${activeSubscriptions}. These database records are not processor settlement reconciliation or net cash confirmation.` },
        { agent: 'COO / Production Reliability', taskId: reliabilityTaskId, recordsFetched: failedJobs + runningJobs, message: `Failed task runs in the last 24 hours: ${failedJobs}; currently running task records: ${runningJobs}. Runtime uptime and external monitoring are not measured by this audit.` },
      ];
      await Promise.all(teamRuns.map((run) => finishAgentTask(prisma, run.taskId, 'COMPLETED', {
        message: run.message, recordsFetched: run.recordsFetched, recordsSaved: 0, recordsFailed: 0,
      })));
      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: message.slice(0, 500),
        recordsFetched: 12,
        recordsSaved: 0,
        recordsFailed: 0,
      });
      return res.json({ ok: true, generatedAt: new Date().toISOString(), agent: 'AI CEO / Chief of Staff', executionMode: executiveAnalysisMethod === 'gemini' ? 'gemini_ai_assisted_operating_review' : 'rules_based_fallback_operating_review', executiveAnalysisMethod, executiveAnalysis, snapshot, teamRuns: teamRuns.map(({ agent, recordsFetched }) => ({ agent, status: 'COMPLETED', recordsFetched })), priorities, note: 'CEO review uses Gemini when configured and otherwise falls back to deterministic rules. Four specialist functions completed read-only evidence audits; no external outreach, listing changes, payments, or professional certifications are executed.' });
    } catch (error) {
      console.error('Daily executive operating review failed', error);
      await Promise.all([
        finishAgentTask(prisma, taskId, 'FAILED', { message: 'Daily executive review failed while reading production records.', recordsFailed: 1 }),
        finishAgentTask(prisma, salesTaskId, 'FAILED', { message: 'Sales evidence audit failed during production data read.', recordsFailed: 1 }),
        finishAgentTask(prisma, productTaskId, 'FAILED', { message: 'Product and rights audit failed during production data read.', recordsFailed: 1 }),
        finishAgentTask(prisma, financeTaskId, 'FAILED', { message: 'Finance evidence audit failed during production data read.', recordsFailed: 1 }),
        finishAgentTask(prisma, reliabilityTaskId, 'FAILED', { message: 'Production reliability audit failed during production data read.', recordsFailed: 1 }),
      ]);
      return res.status(500).json({ error: 'Daily executive and specialist operating reviews failed; failures were recorded when task logging was available.' });
    }
  });


  // Cheap read-only readiness check lets the Netlify scheduler avoid launching an
  // expensive background invocation when the queue is empty or the daily cap is reached.
  router.get('/agents/work-orders/ready', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ ready: false, error: 'CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ ready: false, error: 'Unauthorized.' });
    if (process.env.AGENT_WORK_QUEUE_ENABLED !== 'true') {
      return res.json({ ready: false, skipped: true, reason: 'Agent work queue is paused.' });
    }
    const now = new Date();
    const staleBefore = new Date(now.getTime() - 4 * 60 * 1000);
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    try {
      const [staleClaim, dailyAttempts, queuedTask] = await Promise.all([
        prisma.agentTaskRun.findFirst({
          where: { agentType: 'work_order_queue', status: 'RUNNING', startedAt: { lt: staleBefore } },
          select: { id: true },
        }),
        prisma.agentTaskRun.count({
          where: { agentType: 'work_order_queue', status: { in: ['RUNNING', 'COMPLETED'] }, startedAt: { gte: dayStart } },
        }),
        prisma.agentTaskRun.findFirst({
          where: { agentType: 'work_order_queue', status: 'QUEUED', taskName: { startsWith: 'work_order:' } },
          select: { id: true },
        }),
      ]);
      if (staleClaim) return res.json({ ready: true, recoveryRequired: true });
      if (dailyAttempts >= 1) return res.json({ ready: false, capped: true, dailyLimit: 1 });
      return res.json({ ready: Boolean(queuedTask), queued: Boolean(queuedTask) });
    } catch (error) {
      console.error('Agent work-order readiness check failed', error);
      return res.status(500).json({ ready: false, error: 'Unable to check the agent work queue.' });
    }
  });

  // Durable production worker: one atomically claimed, human-approved work order per cron tick.
  // Model inputs are bounded by the approved work order's supplied evidence. No outbound actions.
  router.get('/agents/work-orders/process', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled agent production is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled agent production request.' });
    if (process.env.AGENT_WORK_QUEUE_ENABLED !== 'true') {
      return res.json({ ok: true, skipped: true, reason: 'Agent work queue is paused. Enable it only after verifying a production OpenAI or Gemini key and worker budget.' });
    }
    const now = new Date();
    const staleBefore = new Date(now.getTime() - 4 * 60 * 1000);
    try {
      const stale = await prisma.agentTaskRun.findMany({
        where: { agentType: 'work_order_queue', status: 'RUNNING', startedAt: { lt: staleBefore } },
        orderBy: { startedAt: 'asc' }, take: 5,
        select: { id: true, taskName: true, startedAt: true },
      });
      for (const task of stale) {
        const staleMatch = /^work_order:([^:]+):attempt:([0-9]+)$/.exec(task.taskName);
        if (!staleMatch) continue;
        const staleOrderId = staleMatch[1];
        const staleAttempt = Number(staleMatch[2]);
        const marked = await prisma.agentTaskRun.updateMany({
          where: { id: task.id, status: 'RUNNING', startedAt: task.startedAt },
          data: { status: 'FAILED', message: 'Recovered an abandoned worker claim after its execution window expired.', recordsFailed: 1, completedAt: now },
        });
        if (marked.count !== 1) continue;
        if (staleAttempt < 3) {
          const reopened = await prisma.agentWorkOrder.updateMany({ where: { id: staleOrderId, status: 'IN_PROGRESS' }, data: { status: 'QUEUED' } });
          if (reopened.count === 1) await prisma.agentTaskRun.create({
            data: { agentName: 'AI Service Delivery Team', agentType: 'work_order_queue', taskName: `work_order:${staleOrderId}:attempt:${staleAttempt + 1}`, status: 'QUEUED', message: `Automatic recovery queued retry ${staleAttempt + 1} of 3 after an interrupted worker run.` },
          });
        } else {
          await prisma.agentWorkOrder.updateMany({ where: { id: staleOrderId, status: 'IN_PROGRESS' }, data: { status: 'QA_FAILED' } });
        }
      }

      // Recovery above is always allowed; queued records do not count as started attempts.
      const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const dailyAttempts = await prisma.agentTaskRun.count({
        where: { agentType: 'work_order_queue', status: { in: ['RUNNING', 'COMPLETED'] }, startedAt: { gte: dayStart } },
      });
      if (dailyAttempts >= 1) return res.json({ ok: true, capped: true, dailyLimit: 1, message: 'Daily production worker limit reached; remaining work waits until the next UTC day.' });

      const candidate = await prisma.agentTaskRun.findFirst({
        where: { agentType: 'work_order_queue', status: 'QUEUED', taskName: { startsWith: 'work_order:' } },
        orderBy: { createdAt: 'asc' }, select: { id: true, taskName: true },
      });
      if (!candidate) return res.json({ ok: true, idle: true, recoveredStaleClaims: stale.length, message: 'No approved work is waiting in the queue.' });
      // Check provider access only when an approved job is actually waiting; this preflight does not spend model tokens.
      await verifyWorkerCredential();
      const match = /^work_order:([^:]+):attempt:([0-9]+)$/.exec(candidate.taskName);
      if (!match) {
        await prisma.agentTaskRun.updateMany({ where: { id: candidate.id, status: 'QUEUED' }, data: { status: 'FAILED', message: 'Queue task identifier was invalid.', recordsFailed: 1, completedAt: now } });
        return res.status(422).json({ error: 'Invalid queue task identifier; task marked failed.' });
      }
      const workOrderId = match[1];
      const claim = await prisma.agentTaskRun.updateMany({
        where: { id: candidate.id, status: 'QUEUED' },
        data: { status: 'RUNNING', startedAt: now, message: 'Worker claimed approved work; production and independent QA are running.' },
      });
      if (claim.count !== 1) return res.json({ ok: true, claimed: false, message: 'Another worker claimed this task first.' });
      const orderClaim = await prisma.agentWorkOrder.updateMany({ where: { id: workOrderId, status: 'QUEUED' }, data: { status: 'IN_PROGRESS' } });
      if (orderClaim.count !== 1) {
        await prisma.agentTaskRun.updateMany({ where: { id: candidate.id, status: 'RUNNING' }, data: { status: 'FAILED', message: 'Work order was no longer queued when claimed.', recordsFailed: 1, completedAt: new Date() } });
        return res.status(409).json({ error: 'Work order was not in QUEUED state; task marked failed.' });
      }

      try {
        const result = await processQueuedAgentWorkOrder(prisma, workOrderId, candidate.id);
        return res.json({ ok: true, processed: true, result, note: 'Draft production and independent AI QA completed. Human review is still required before external delivery, invoicing, or buyer contact.' });
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 350) : 'Worker execution failed.';
        await prisma.agentTaskRun.updateMany({ where: { id: candidate.id, status: 'RUNNING' }, data: { status: 'FAILED', message: reason, recordsFailed: 1, completedAt: new Date() } });
        const attempt = Number(match[2]);
        if (attempt < 3) {
          const reopened = await prisma.agentWorkOrder.updateMany({ where: { id: workOrderId, status: 'IN_PROGRESS' }, data: { status: 'QUEUED' } });
          if (reopened.count === 1) await prisma.agentTaskRun.create({
            data: { agentName: 'AI Service Delivery Team', agentType: 'work_order_queue', taskName: `work_order:${workOrderId}:attempt:${attempt + 1}`, status: 'QUEUED', message: `Automatic retry ${attempt + 1} of 3 queued after worker failure: ${reason}` },
          });
        } else {
          await prisma.agentWorkOrder.updateMany({ where: { id: workOrderId, status: 'IN_PROGRESS' }, data: { status: 'QA_FAILED' } });
          const order = await prisma.agentWorkOrder.findUnique({ where: { id: workOrderId }, select: { approvedByUserId: true, createdByUserId: true } });
          if (order) await prisma.agentWorkOrderEvent.create({
            data: { workOrderId, actorUserId: order.approvedByUserId || order.createdByUserId, eventType: 'WORKER_RETRIES_EXHAUSTED', note: `Three production attempts failed. Human review required before retry: ${reason}` },
          });
        }
        return res.status(502).json({ error: 'Agent worker failed. The failure was recorded and a retry queued or the order moved to QA_FAILED.', attempt, reason });
      }
    } catch (error) {
      console.error('Scheduled agent work queue runner failed', error);
      return res.status(500).json({ error: 'Unable to run the agent work queue.' });
    }
  });


  // Daily public buyer-intent evidence scan. It researches existing prospect records,
  // saves only URLs grounded in Gemini Search citations, and never verifies intent or consent.
  router.get('/buyer-intent/research-prospects', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const geminiKey = process.env.GEMINI_API_KEY;
    const searchGroundingEnabled = process.env.GEMINI_BUYER_EVIDENCE_SEARCH_ENABLED === 'true';
    if (!secret) return res.status(503).json({ error: 'Scheduled buyer-intent research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled buyer-intent research.' });
    if (!searchGroundingEnabled) return res.json({ ok: true, skipped: true, reason: 'Buyer-intent web research is paused until paid-tier Google Search grounding and its budget are explicitly approved.' });
    if (!geminiKey) return res.status(503).json({ error: 'Gemini buyer-intent research is not configured. No prospects were changed.' });

    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const priorRun = await prisma.agentTaskRun.findFirst({
      where: { agentName: 'Buyer Intent Research', taskName: 'Automated public buyer-demand evidence scan', startedAt: { gte: dayStart }, status: { in: ['RUNNING', 'COMPLETED'] } },
      select: { id: true },
    });
    if (priorRun) return res.json({ ok: true, skipped: true, reason: 'The daily buyer-intent research allowance has already been used.' });

    const taskId = await startAgentTask(prisma, 'Buyer Intent Research', 'Automated public buyer-demand evidence scan', 'ai_agent');
    const parseNotes = (value: string | null): Record<string, any> => {
      try {
        const parsed = JSON.parse(value || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch { return {}; }
    };
    try {
      const leads = await prisma.lead.findMany({
        where: { source: 'buyer_prospect_research' },
        orderBy: { updatedAt: 'asc' },
        take: 100,
      });
      const due = leads.filter(lead => {
        const notes = parseNotes(lead.notes);
        if (['VERIFIED', 'REJECTED'].includes(String(notes.buyerIntentStatus || ''))) return false;
        const lastResearch = notes.buyerIntentResearchAt ? new Date(notes.buyerIntentResearchAt) : null;
        return !lastResearch || Number.isNaN(lastResearch.getTime()) || now.getTime() - lastResearch.getTime() >= 7 * 24 * 60 * 60 * 1000;
      }).slice(0, 5);

      let researched = 0;
      let evidenceFound = 0;
      let noEvidence = 0;
      let failed = 0;
      for (const lead of due) {
        const notes = parseNotes(lead.notes);
        const prompt = [
          'Research public buyer-demand evidence for this organization. Find only direct evidence that the named organization is currently seeking to buy or procure data products, research, analytics, AI data services, or operational datasets.',
          'Search official procurement pages, open RFP/RFQ notices, supplier sourcing notices, public project requests, and official company statements explicitly seeking the relevant service.',
          'Do not infer intent from company size, hiring, expansion, industry fit, general capabilities, supplier registration pages, or a homepage. Do not treat government award recipients as buyers merely because they received awards.',
          'Return JSON only: { "candidates": [{ "url": "...", "title": "...", "evidence": "...", "sourceType": "RFP|procurement_notice|explicit_request|company_statement", "publishedDate": "YYYY-MM-DD or null" }], "finding": "..." }.',
          'Only return URLs actually present in Google Search grounding metadata. If no direct evidence exists, return an empty candidates array. Never invent URLs, budgets, deadlines, purchase intent, or consent.',
        ].join(' ');
        const response = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(process.env.GEMINI_BUYER_EVIDENCE_MODEL || 'gemini-3.5-flash-lite') + ':generateContent',
          {
            method: 'POST',
            headers: { 'x-goog-api-key': geminiKey, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(45000),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: prompt }] },
              contents: [{ role: 'user', parts: [{ text: JSON.stringify({
                company: lead.companyName,
                officialWebsite: lead.website,
                existingPublicEvidence: lead.description || '',
                productContext: 'cross-industry data products, research, analytics, AI data services, weather and operational intelligence',
              }) }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 0.1, maxOutputTokens: 1400 },
            }),
          },
        );
        if (!response.ok) {
          failed++;
          console.warn('Automated buyer-intent provider unavailable', { status: response.status });
          continue;
        }
        try {
          const result = await response.json() as any;
          const candidate = result?.candidates?.[0];
          const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
          const raw = parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('').trim();
          if (!raw) throw new Error('No model text returned');
          const cleaned = raw.replace(/^\x60\x60\x60(?:json)?\s*/i, '').replace(/\s*\x60\x60\x60$/, '');
          const firstBrace = cleaned.indexOf('{');
          const lastBrace = cleaned.lastIndexOf('}');
          if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error('No JSON object returned');
          const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
          const chunks = candidate?.groundingMetadata?.groundingChunks || result?.groundingMetadata?.groundingChunks || [];
          const citedUrls = new Set(chunks.flatMap((chunk: any) => typeof chunk?.web?.uri === 'string' ? [chunk.web.uri] : []));
          const candidates = (Array.isArray(parsed?.candidates) ? parsed.candidates : []).filter((item: any) => {
            try {
              return new URL(item.url).protocol === 'https:' && citedUrls.has(item.url)
                && typeof item.title === 'string' && item.title.trim().length > 0
                && typeof item.evidence === 'string' && item.evidence.trim().length >= 12;
            } catch { return false; }
          }).slice(0, 3);
          const nextNotes = {
            ...notes,
            buyerIntentStatus: candidates.length ? 'EVIDENCE_REVIEW_REQUIRED' : (notes.buyerIntentCandidates?.length ? 'EVIDENCE_REVIEW_REQUIRED' : 'NOT_VERIFIED'),
            buyerIntentCandidates: candidates.length ? candidates : (notes.buyerIntentCandidates || []),
            buyerIntentResearchFinding: typeof parsed?.finding === 'string' ? parsed.finding.slice(0, 1000) : '',
            buyerIntentResearchProvider: 'gemini',
            buyerIntentResearchAt: now.toISOString(),
            buyerIntentAutoVerified: false,
            consentChanged: false,
          };
          await prisma.lead.update({ where: { id: lead.id }, data: { notes: JSON.stringify(nextNotes) } });
          researched++;
          if (candidates.length) {
            evidenceFound++;
            await prisma.leadActivity.create({
              data: { leadId: lead.id, type: 'buyer_intent_evidence_discovered', description: 'Automated public research found grounded buyer-demand evidence candidates. Human review is required; buyer intent and consent were not verified.' },
            });
          } else noEvidence++;
        } catch (error) {
          failed++;
          console.warn('Automated buyer-intent result could not be safely saved', error instanceof Error ? error.message : 'unknown error');
        }
      }

      const message = `Automated public buyer-intent scan researched ${researched} prospects; ${evidenceFound} had cited evidence candidates; ${noEvidence} had no new direct evidence; ${failed} failed. No intent or consent was verified and no outreach was sent.`;
      await finishAgentTask(prisma, taskId, failed ? 'FAILED' : 'COMPLETED', {
        message, recordsFetched: due.length, recordsSaved: evidenceFound, recordsFailed: failed,
      });
      return res.json({ ok: true, researched, evidenceFound, noEvidence, failed, dailyLimit: 5, humanReviewRequired: true, autoVerified: false, consentChanged: false, externalContactMade: false, message });
    } catch (error) {
      console.error('Automated buyer-intent research failed', error instanceof Error ? error.message : 'unknown error');
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Automated buyer-intent research failed.', recordsFailed: 1 });
      return res.status(500).json({ error: 'Automated buyer-intent research failed; no outreach was performed.' });
    }
  });


  // Scheduled opt-in transaction monitor. CRON_SECRET protects this worker.
  // It performs read-only public-provider checks and only records observations.
  router.get('/blockchain/monitor', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled blockchain monitoring is not configured.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized blockchain monitor request.' });

    const now = new Date();
    const watches = await prisma.blockchainWatch.findMany({
      where: { active: true, nextCheckAt: { lte: now } },
      orderBy: { nextCheckAt: 'asc' },
      take: 30,
    });
    let checked = 0; let failed = 0; let pending = 0; let confirmed = 0;
    for (const watch of watches) {
      try {
        const observation = watch.chain === 'bitcoin'
          ? await verifyBitcoin(watch.transactionHash)
          : watch.chain === 'ethereum'
            ? await verifyEthereum(watch.transactionHash)
            : watch.chain === 'solana'
              ? await verifySolana(watch.transactionHash)
              : null;
        if (!observation) {
          failed++;
          await prisma.blockchainWatch.update({ where: { id: watch.id }, data: { lastCheckedAt: now, nextCheckAt: new Date(now.getTime() + 15 * 60 * 1000) } });
          continue;
        }
        const evidence = { ...observation, observedAt: now.toISOString(), monitoringWatchId: watch.id };
        const digest = evidenceDigest(evidence);
        const record = await prisma.blockchainVerification.create({
          data: {
            actorUserId: watch.ownerUserId,
            chain: evidence.chain,
            transactionHash: evidence.transactionHash,
            state: evidence.state,
            confirmationCount: evidence.confirmationCount,
            blockHeight: evidence.blockHeight,
            blockHash: evidence.blockHash,
            provider: evidence.provider,
            providerCount: evidence.providerCount,
            verificationLevel: evidence.verificationLevel,
            evidenceDigest: digest,
            evidencePayload: evidence as any,
            observedAt: now,
          },
          select: { id: true },
        });
        const isSettled = ['included', 'included_success', 'finalized'].includes(evidence.state) &&
          evidence.verificationLevel === 'two_provider_agreement';
        await prisma.blockchainWatch.update({
          where: { id: watch.id },
          data: {
            lastState: evidence.state,
            lastVerificationId: record.id,
            lastCheckedAt: now,
            nextCheckAt: new Date(now.getTime() + (isSettled ? 60 * 60 * 1000 : 2 * 60 * 1000)),
          },
        });
        checked++;
        if (isSettled) confirmed++; else pending++;
      } catch (error) {
        failed++;
        console.warn('Scheduled blockchain watch check failed', watch.id, error instanceof Error ? error.message : 'unknown error');
        await prisma.blockchainWatch.update({
          where: { id: watch.id },
          data: { lastCheckedAt: now, nextCheckAt: new Date(now.getTime() + 5 * 60 * 1000) },
        }).catch(() => undefined);
      }
    }
    return res.json({
      ok: true, watchesFetched: watches.length, checked, confirmed, pending, failed,
      limitPerRun: 30, mode: 'read_only',
      billing: 'No invoices, charges, transfers, or automatic fee collection are initiated by this monitor.',
    });
  });

  return router;
}
