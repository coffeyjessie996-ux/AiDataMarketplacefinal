import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PrismaClient } from '@prisma/client';
import { PostgresRateLimitStore } from '../lib/postgres-rate-limit-store';
import { finishAgentTask, startAgentTask } from '../services/agent-activity';
import { upsertResearchRecordPreservingAnalysis } from '../services/research-records';
import { persistOpportunityScoutScan, type ScoutInput } from '../services/opportunity-scout';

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


  // Daily opportunity history snapshot. Public source metadata is retained only for internal
  // lead triage; this job never contacts employers, bids, applies, publishes or processes money.
  router.get('/opportunities/scout', opportunityScoutRateLimit, async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'Scheduled research is not configured: CRON_SECRET is missing.' });
    if (!authorized(req.headers.authorization, secret)) return res.status(401).json({ error: 'Unauthorized scheduled research request.' });
    const taskId = await startAgentTask(prisma, 'Opportunity Scout', 'Capture dated public opportunity observations');
    const startedAt = new Date();
    try {
      const [remoteResult, researchRecords] = await Promise.all([
        fetch('https://remoteok.com/api', {
          headers: { accept: 'application/json', 'user-agent': 'AI-Data-Marketplace/1.0 opportunity-discovery' },
          signal: AbortSignal.timeout(15000),
        }).then(async (response) => {
          if (!response.ok) throw new Error(`Remote OK returned HTTP ${response.status}`);
          return response.json() as Promise<Array<Record<string, unknown>>>;
        }).catch((error) => ({ scoutSourceError: error instanceof Error ? error.message : 'Remote OK unavailable' })),
        prisma.supplierResearchRecord.findMany({
          where: { source: { in: ['sam.gov_opportunities', 'grants.gov_opportunities'] } },
          orderBy: { retrievedAt: 'desc' }, take: 400,
          select: { source: true, sourceRecordId: true, sourceUrl: true, payload: true, retrievedAt: true },
        }),
      ]);

      const remoteAvailable = Array.isArray(remoteResult);
      const sourceWarnings = remoteAvailable ? [] : ['Remote OK was unavailable; this scan continues with saved SAM.gov and Grants.gov notices.'];
      const inputs: ScoutInput[] = [];
      for (const row of (remoteAvailable ? remoteResult.slice(1, 251) : [])) {
        const title = typeof row.position === 'string' ? row.position.trim() : '';
        if (!title) continue;
        const url = typeof row.url === 'string' ? row.url : '';
        let parsed: URL;
        try { parsed = new URL(url); } catch { continue; }
        if (parsed.protocol !== 'https:' || !['remoteok.com', 'www.remoteok.com'].includes(parsed.hostname)) continue;
        const rawDescription = typeof row.description === 'string' ? row.description : '';
        const description = rawDescription.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
          .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
          .replace(/\s+/g, ' ').trim().slice(0, 1200);
        const salary = [row.salary_min, row.salary_max].filter((value) => typeof value === 'number' && value > 0);
        inputs.push({
          id: String(row.id ?? url), source: 'Remote OK', title: title.slice(0, 220),
          company: typeof row.company === 'string' ? row.company.slice(0, 160) : 'Company not listed',
          description, url, postedAt: typeof row.date === 'string' ? row.date : null,
          compensation: salary.length ? salary.map((value) => String(Number(value))).join('–') : 'Not disclosed',
          type: 'remote-role',
        });
      }

      for (const record of researchRecords) {
        const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
          ? record.payload as Record<string, unknown> : {};
        let parsed: URL;
        try { parsed = new URL(record.sourceUrl); } catch { continue; }
        const isSam = record.source === 'sam.gov_opportunities';
        const allowedHosts = isSam ? ['sam.gov', 'www.sam.gov'] : ['grants.gov', 'www.grants.gov'];
        if (parsed.protocol !== 'https:' || !allowedHosts.includes(parsed.hostname)) continue;
        const title = String(payload.title ?? payload.noticeTitle ?? 'Public opportunity').slice(0, 220);
        const company = String(payload.department ?? payload.agencyName ?? 'U.S. public agency').slice(0, 160);
        const description = isSam
          ? `Solicitation ${String(payload.solicitationNumber ?? record.sourceRecordId)}. NAICS: ${String(payload.naicsCode ?? 'not stated')}. Set-aside: ${String(payload.setAside ?? 'not stated')}. Response deadline: ${String(payload.responseDeadline ?? 'check official notice')}.`
          : `Grant opportunity ${String(payload.opportunityNumber ?? record.sourceRecordId)}. Status: ${String(payload.status ?? 'check official notice')}. Closing date: ${String(payload.closeDate ?? 'check official notice')}.`;
        inputs.push({
          id: record.sourceRecordId, source: isSam ? 'SAM.gov' : 'Grants.gov', title, company,
          description, url: record.sourceUrl, postedAt: record.retrievedAt.toISOString(),
          compensation: isSam ? 'Contract value varies; see solicitation' : 'Grant amount varies; see notice',
          type: isSam ? 'government-solicitation' : 'grant-opportunity',
        });
      }

      const result = await persistOpportunityScoutScan(prisma, inputs, remoteAvailable ? 3 : 2);
      if (result.alreadyCompleted) {
        await finishAgentTask(prisma, taskId, 'COMPLETED', {
          message: 'Opportunity Scout already completed its snapshot for this UTC day; duplicate run skipped.',
          recordsFetched: 0, recordsSaved: 0, recordsFailed: 0,
        });
        return res.json({ ok: true, skipped: true, ...result, note: 'A completed snapshot already exists for this UTC day. No duplicate observations were added.' });
      }
      await finishAgentTask(prisma, taskId, 'COMPLETED', {
        message: `Opportunity Scout saved ${result.saved} dated observations from ${result.sourceCount} available source families. ${sourceWarnings.join(' ')}`,
        recordsFetched: result.fetched, recordsSaved: result.saved, recordsFailed: Math.max(0, result.fetched - result.saved),
      });
      return res.json({
        ok: true, ...result, startedAt: startedAt.toISOString(), completedAt: new Date().toISOString(),
        sourceWarnings,
        note: 'This is a dated observation snapshot. Repeated appearances indicate source-listing persistence, not confirmed recurring buyer demand, contract wins, or revenue. Source content is for internal research only; verify current source terms and each official notice before acting. No applications, bids, messages, or payments are sent.',
      });
    } catch (error) {
      console.error('Scheduled Opportunity Scout scan failed', error);
      await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Opportunity Scout scan failed; no success is recorded.' });
      return res.status(502).json({ error: 'Opportunity Scout scan failed. The previous completed scan remains available.' });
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
          const budgetKnown = Boolean(inquiry.message && /budget interest:\s*(under-25|25-49|50-99|100-249|250-plus)/i.test(inquiry.message));
          const score = (inquiry.contactConsentAt ? 25 : 0) + (email ? 20 : 0)
            + (inquiry.companyName?.trim() ? 10 : 0) + (inquiry.buyerName?.trim() ? 5 : 0)
            + (inquiry.interest?.trim() ? 15 : 0)
            + (inquiry.message?.trim() && inquiry.message.trim().length >= 25 ? 10 : 0)
            + (inquiry.category?.trim() ? 5 : 0) + (budgetKnown ? 10 : 0);
          const companyName = inquiry.companyName?.trim() || inquiry.buyerName?.trim() || 'Marketplace buyer inquiry';
          const sourceKey = `buyer-inquiry:${inquiry.id}`;
          const description = [
            `Buyer interest: ${inquiry.interest || 'not specified'}`,
            `Category: ${inquiry.category || 'not specified'}`,
            inquiry.message ? `Buyer message: ${inquiry.message}` : '',
            `Buyer inquiry triage score: ${score}/100 (tier ${score >= 80 ? 'A' : score >= 60 ? 'B' : 'C'})`,
          ].filter(Boolean).join(' • ').slice(0, 3000);
          const existing = await prisma.lead.findUnique({ where: { sourceKey }, select: { id: true } });
          await prisma.lead.upsert({
            where: { sourceKey },
            create: {
              id: randomUUID(), ownerId: admin.id, source: 'buyer_inquiry', sourceRecordId: inquiry.id, sourceKey,
              companyName, contactName: inquiry.buyerName, email, description, score,
              notes: 'Imported automatically from an inquiry with recorded contact permission and a valid email. Human review required before outreach.',
              activities: { create: { type: 'buyer_inquiry_imported', description: `Opted-in inquiry imported by scheduled SDR intake. Score ${score}/100. No outreach sent.` } },
            },
            update: {},
          });
          if (!existing) imported++;
        } catch (error) {
          failed++;
          console.error('Scheduled buyer inquiry import failed', { inquiryId: inquiry.id, error });
        }
      }
      await finishAgentTask(prisma, taskId, failed ? 'FAILED' : 'COMPLETED', {
        message: `Read ${inquiries.length} opted-in inquiries; created ${imported} external sales leads; skipped ${skipped} invalid emails and ${skippedInternal} internal/test records; failures ${failed}. No outreach or external contact was made.`,
        recordsFetched: inquiries.length, recordsSaved: imported, recordsFailed: failed + skippedInternal,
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

    const taskId = await startAgentTask(prisma, 'AI CEO / Chief of Staff', 'Daily production, buyer pipeline, revenue and risk operating review', 'ai_agent');
    const salesTaskId = await startAgentTask(prisma, 'CRO / Revenue Operations', 'Daily buyer-demand and sales-pipeline evidence audit');
    const productTaskId = await startAgentTask(prisma, 'Product & Rights Operations', 'Daily published-product, listing and rights-record audit');
    const financeTaskId = await startAgentTask(prisma, 'Finance / Revenue Control', 'Daily paid-order and subscription-record reconciliation audit');
    const reliabilityTaskId = await startAgentTask(prisma, 'COO / Production Reliability', 'Daily failed-job and stuck-run audit');
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    try {
      const [publishedProducts, listings, paidOrders, qualifiedBuyers, openLeads, failedJobs, runningJobs, rightsReviews, contactableBuyerInquiries, qualifiedBuyerLeads, overdueBuyerFollowUps, activeSubscriptions] = await Promise.all([
        prisma.dataset.count({ where: { status: 'PUBLISHED' } }),
        prisma.listing.count(),
        prisma.order.count({ where: { status: 'PAID' } }),
        prisma.lead.count({ where: { source: 'buyer_inquiry', stage: 'QUALIFIED',
          NOT: { companyName: { contains: 'aidatamarketplace', mode: 'insensitive' } } } }),
        prisma.lead.count({ where: { stage: { in: ['NEW', 'CONTACTED', 'QUALIFIED'] } } }),
        prisma.agentTaskRun.count({ where: { status: 'FAILED', startedAt: { gte: since } } }),
        prisma.agentTaskRun.count({ where: { status: 'RUNNING' } }),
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
          const model = process.env.GEMINI_EXECUTIVE_MODEL || process.env.GEMINI_RESEARCH_MODEL || 'gemini-2.5-flash-lite';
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

  return router;
}
