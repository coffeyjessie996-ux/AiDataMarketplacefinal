import express from 'express';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };
const stages = ['NEW', 'QUALIFIED', 'CONTACTED', 'PROPOSAL', 'WON', 'LOST'] as const;
const isExternalWorkOpportunity = (source: string) => source === 'Remote OK' || source === 'SAM.gov';
const stageCloseProbability: Record<(typeof stages)[number], number> = {
  NEW: 5, QUALIFIED: 15, CONTACTED: 25, PROPOSAL: 50, WON: 100, LOST: 0,
};

type WeatherProspectResearch = {
  id: string; companyName: string; city: string; category: string; fitRationale: string; caveat: string;
  address?: string; phone?: string; website?: string; sourceUrl?: string; sourceEvidence?: string;
  marketTier?: string; targetUseCase?: string; suggestedOffer?: string;
};

const weatherProspects: WeatherProspectResearch[] = [
  { id: 'falcon-roofing-carolinas', companyName: 'Falcon Roofing of the Carolinas', city: 'Denver, NC', address: '4104 Cindy Ln, Denver, NC 28037', phone: '(704) 707-5523', category: 'Roofing & storm restoration', fitRationale: 'Public business listing describes emergency roofing and storm-related damage response, making localized severe-weather alerts a plausible operational fit.', caveat: 'No buyer intent or data budget is known. Verify the public phone and ask whether they use external weather intelligence.', marketTier: 'Local prospect', targetUseCase: 'Localized hail and damaging-wind alerts for dispatch and inspection planning', suggestedOffer: 'A sample storm-impact briefing for the contractor service area, with event evidence and alert thresholds.' },
  { id: 'secure-roofing-restoration', companyName: 'Secure Roofing & Restoration, LLC', city: 'Denver, NC', address: '4009 Spindrift Cove Dr, Denver, NC 28037', phone: '(704) 385-5477', category: 'Roofing & restoration', fitRationale: 'Public business listing describes roofing, repairs and storm-damage work in the Lake Norman area.', caveat: 'No buyer intent or data budget is known. Verify the public phone and ask whether they use external weather intelligence.', marketTier: 'Local prospect', targetUseCase: 'Storm alerts and weather-aware job scheduling', suggestedOffer: 'A sample local storm event and next-day work-window report.' },
  { id: 'empire-roofing-denver', companyName: 'Empire Roofing', city: 'Denver, NC', address: '3380 Denver Dr, Unit A, Denver, NC 28037', phone: '(704) 966-4112', category: 'Roofing & insurance-claim services', fitRationale: 'Public business listing describes roofing and insurance-claim services around Lake Norman; weather alerts may support response planning.', caveat: 'No buyer intent or data budget is known. Verify the public phone and ask whether they use external weather intelligence.', marketTier: 'Local prospect', targetUseCase: 'Historical hail and wind evidence for inspection triage', suggestedOffer: 'A sample address-radius storm history report using properly licensed and attributed source data.' },
  { id: 'bolton-roofing', companyName: 'Bolton Roofing', city: 'Denver, NC', address: '7919 Natalie Commons Dr, Denver, NC 28037', phone: '(844) 968-7766', category: 'Roofing & storm-related property work', fitRationale: 'Public business listing describes a local roofing contractor serving Lake Norman and nearby communities.', caveat: 'No buyer intent or data budget is known. Verify the public phone and ask whether they use external weather intelligence.', marketTier: 'Local prospect', targetUseCase: 'Storm alerts and safe work-window scheduling', suggestedOffer: 'A sample service-area severe-weather briefing.' },
  { id: 'blackcat-solar', companyName: 'BlackCat Solar Inc', city: 'Mooresville, NC', address: '119 N Main St, Mooresville, NC 28115', phone: '(704) 775-6514', category: 'Solar energy', fitRationale: 'Public business listing identifies a solar installation company; weather forecasts may be relevant to installation scheduling and asset-performance analysis.', caveat: 'No buyer intent or data budget is known. Solar data needs and use of external weather feeds must be confirmed.', marketTier: 'Local prospect', targetUseCase: 'Weather-aware installation scheduling', suggestedOffer: 'A sample hourly work-window outlook for installation crews.' },
  { id: 'tecta-america', companyName: 'Tecta America', city: 'Nationwide, United States', category: 'National commercial roofing operator', website: 'https://www.tectaamerica.com/', sourceUrl: 'https://www.tectaamerica.com/about/', sourceEvidence: 'Official company page describes more than 110 locations nationwide and commercial roof installation, repair, and maintenance.', fitRationale: 'A large multi-location roofing network could use consistent severe-weather monitoring, branch-level work-window forecasts, and regional storm summaries.', caveat: 'Research prospect only. No evidence of a current need, buying authority, budget, or permission to contact. Verify the correct corporate or regional buyer.', marketTier: 'National account', targetUseCase: 'Multi-branch hail/wind alerts, work scheduling, and standardized storm-event summaries', suggestedOffer: 'A no-cost sample regional storm operations briefing, followed by a scoped pilot for one operating region.' },
  { id: 'centimark', companyName: 'CentiMark', city: 'Nationwide, United States', category: 'National commercial and industrial roofing contractor', website: 'https://www.centimark.com/', sourceUrl: 'https://www.centimark.com/about-us?no_redirect=true', sourceEvidence: 'Official company page reports more than 600 commercial roofing crews and over 100 locations across North America.', fitRationale: 'A large distributed commercial roofing operation may benefit from site-level weather windows, severe-weather alerts, and regional crew scheduling signals.', caveat: 'Research prospect only. No current need, budget, buyer identity, or contact permission is established. Confirm whether weather intelligence is purchased centrally or by branches.', marketTier: 'National account', targetUseCase: 'Site-specific work-window forecasts and severe-weather disruption alerts', suggestedOffer: 'A pilot covering a small set of commercial sites with forecast accuracy and avoided-disruption measures agreed in advance.' },
  { id: 'blusky-restoration', companyName: 'BluSky Restoration Contractors', city: 'Nationwide, United States', category: 'National restoration, roofing, and catastrophe-response operator', website: 'https://www.goblusky.com/', sourceUrl: 'https://www.goblusky.com/', sourceEvidence: 'Official company site describes nationwide restoration, roofing, and catastrophe response, with work in 40+ states at any given time.', fitRationale: 'Storm timing and geographic impact summaries may help regional operations coordinate response readiness and restoration staffing.', caveat: 'Research prospect only. No buyer intent, budget, or permission to contact is known. Weather signals do not prove property damage; human inspection is required.', marketTier: 'National account', targetUseCase: 'Regional severe-weather monitoring and response-readiness summaries', suggestedOffer: 'A sample regional storm-readiness digest with event source, confidence limits, and update cadence.' },
  { id: 'belfor-property-restoration', companyName: 'BELFOR Property Restoration', city: 'United States & global', category: 'Large restoration and catastrophe-response operator', website: 'https://www.belfor.com/us/en/', sourceUrl: 'https://www.belfor.com/us/en/', sourceEvidence: 'Official company site reports 500+ offices worldwide and 307,000 restoration jobs annually.', fitRationale: 'A large restoration network may use severe-weather monitoring to support regional readiness, resource planning, and post-event situational awareness.', caveat: 'Research prospect only. No buyer intent, budget, or authorized buyer contact is established. Verify data requirements and procurement route.', marketTier: 'National / enterprise account', targetUseCase: 'Multi-region storm monitoring and operational readiness reporting', suggestedOffer: 'A tightly scoped regional proof-of-value using licensed data and agreed event thresholds.' },
  { id: 'servpro', companyName: 'SERVPRO', city: 'United States & Canada', category: 'Large restoration franchise network', website: 'https://www.servpro.com/', sourceUrl: 'https://www.servpro.com/', sourceEvidence: 'Official company site describes storm restoration services and more than 2,400 locations in North America.', fitRationale: 'A distributed franchise network may value local weather alerts, storm summaries, and consistent scheduling signals for independently operated territories.', caveat: 'Research prospect only. Franchise ownership and purchasing authority may be distributed; no corporate or franchise buyer intent is known.', marketTier: 'National / franchise account', targetUseCase: 'Territory-level storm alerts and franchise-ready weather summaries', suggestedOffer: 'A sample territory briefing and discovery call with an independently operated franchise or corporate operations contact.' },
];

const salesTeam = [
  { id: 'cro_sales_manager', title: 'Chief Revenue Officer / Sales Manager', mandate: 'Own buyer pipeline health, weekly conversion review, and evidence-based priorities.', authority: 'Can recommend priorities; cannot send messages, change deals, or offer discounts.' },
  { id: 'sdr_lead_qualifier', title: 'Sales Development & Lead Qualifier', mandate: 'Triage opted-in buyer inquiries, validate fit, identify missing qualification facts, and assign next steps.', authority: 'Read-only qualification; no unsolicited contact or enrichment.' },
  { id: 'account_executive', title: 'Account Executive / Discovery', mandate: 'Prepare discovery questions about use case, data requirements, timing, budget, and decision process.', authority: 'Draft discovery plans only; human conducts buyer conversations.' },
  { id: 'deal_closer', title: 'AI Deal Closer', mandate: 'Prepare proposal checklists, objection responses, mutual action plans, and respectful close plans from recorded evidence.', authority: 'Draft-only; cannot promise capabilities, negotiate, sign, or mark a deal won.' },
  { id: 'revenue_operations', title: 'Revenue Operations & Forecasting', mandate: 'Maintain clean stages, scoring rationale, follow-up dates, duplicate control, and pipeline reporting.', authority: 'Can report and recommend; cannot count pipeline as revenue.' },
  { id: 'customer_success', title: 'Customer Success & Retention', mandate: 'Identify onboarding needs, adoption risks, renewal signals, and customer feedback after a verified order.', authority: 'Recommendations only; no account or billing changes.' },
] as const;

function scoreBuyerInquiry(input: {
  buyerName: string | null; buyerEmail: string | null; companyName: string | null;
  interest: string | null; message: string | null; category: string | null; contactConsentAt: Date | null;
}) {
  const validEmail = Boolean(input.buyerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.buyerEmail));
  const normalizedCompanyName = (input.companyName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const internalOrTestRecord = ['aidatamarketplace', 'aidatamarketplacefinal'].includes(normalizedCompanyName);
  const budgetKnown = Boolean(input.message && /budget interest:\s*(under-25|25-49|50-99|100-249|250-plus)/i.test(input.message));
  const checks = [
    { label: 'Explicit contact permission recorded', points: 25, complete: Boolean(input.contactConsentAt) },
    { label: 'Valid buyer email supplied', points: 20, complete: validEmail },
    { label: 'Company supplied', points: 10, complete: Boolean(input.companyName?.trim()) },
    { label: 'Named buyer supplied', points: 5, complete: Boolean(input.buyerName?.trim()) },
    { label: 'Product interest selected', points: 15, complete: Boolean(input.interest?.trim()) },
    { label: 'Specific buyer message supplied', points: 10, complete: Boolean(input.message?.trim() && input.message.trim().length >= 25) },
    { label: 'Product category recorded', points: 5, complete: Boolean(input.category?.trim()) },
    { label: 'Budget range indicated', points: 10, complete: budgetKnown },
  ];
  let score = checks.reduce((total, item) => total + (item.complete ? item.points : 0), 0);
  if (!input.contactConsentAt) score = Math.min(score, 49);
  if (internalOrTestRecord) score = 0;
  const tier = score >= 80 ? 'A' : score >= 60 ? 'B' : 'C';
  return {
    score, tier,
    qualificationStatus: internalOrTestRecord ? 'INTERNAL_OR_TEST_RECORD'
      : input.contactConsentAt && validEmail && score >= 60 ? 'READY_FOR_HUMAN_REVIEW' : 'NEEDS_QUALIFICATION',
    factors: checks.filter((item) => item.complete).map((item) => item.label),
    gaps: internalOrTestRecord ? ['Internal marketplace account; not an independent buyer'] : checks.filter((item) => !item.complete).map((item) => item.label),
    contactPermitted: Boolean(!internalOrTestRecord && input.contactConsentAt && validEmail),
    scoringNote: internalOrTestRecord ? 'Internal/self-referential inquiry; excluded from buyer pipeline and sales forecasting.'
      : 'Deterministic lead-fit and record-completeness score, not a probability of purchase or revenue forecast.',
  };
}

function calculateLeadPriority(input: {
  companyName?: string | null; source?: string | null; awardAmount?: unknown;
  description?: string | null; contactName?: string | null; email?: string | null; website?: string | null; score?: number;
}) {
  const description = input.description || '';
  if (input.source === 'buyer_inquiry' && Number.isInteger(input.score)) {
    const score = Math.max(0, Math.min(100, Number(input.score)));
    return { score, priorityReasons: ['Opted-in buyer inquiry', 'Buyer-fit score based on submitted information'], priorityBlockers: [] };
  }
  const checks = [
    { label: 'Company identified', points: 10, complete: Boolean(input.companyName?.trim()) },
    { label: 'Award amount available', points: 5, complete: input.awardAmount !== null && input.awardAmount !== undefined && Number.isFinite(Number(input.awardAmount)) },
    { label: 'Awarding agency available', points: 5, complete: /Agency:\s*[^•]+/i.test(description) },
    { label: 'NAICS classification available', points: 5, complete: /NAICS:\s*[^•]+/i.test(description) },
    { label: 'UEI available', points: 10, complete: /UEI:\s*[^•]+/i.test(description) },
    { label: 'Award description available', points: 5, complete: /Award description:\s*[^•]+/i.test(description) },
    { label: 'Performance location available', points: 5, complete: /Performance state:\s*[^•]+/i.test(description) },
    { label: 'Start date available', points: 5, complete: /Start date:\s*[^•]+/i.test(description) },
    { label: 'End date available', points: 5, complete: /End date:\s*[^•]+/i.test(description) },
    { label: 'Email contact available', points: 20, complete: Boolean(input.email?.trim()) },
    { label: 'Company website available', points: 10, complete: Boolean(input.website?.trim()) },
    { label: 'Named contact available', points: 10, complete: Boolean(input.contactName?.trim()) },
    { label: 'Source identified', points: 5, complete: Boolean(input.source?.trim()) },
  ];
  let score = checks.reduce((total, check) => total + (check.complete ? check.points : 0), 0);
  const hasDirectContact = Boolean(input.email?.trim() || input.website?.trim() || input.contactName?.trim());
  if (!hasDirectContact) score = Math.min(score, 59);
  return { score: Math.min(100, score), priorityReasons: checks.filter((check) => check.complete).map((check) => check.label),
    priorityBlockers: [
      ...(!input.email?.trim() ? ['No email address on record'] : []),
      ...(!input.website?.trim() ? ['No company website on record'] : []),
      ...(!input.contactName?.trim() ? ['No named contact on record'] : []),
      ...(!hasDirectContact ? ['Score capped until a direct contact path is found'] : []),
    ] };
}
export function createPipelineRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);


  // Admin-only buyer queue. Anonymous marketplace searches are counted separately;
  // only submitted inquiries with recorded contact permission enter the contactable queue.
  router.get('/buyer-demand', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required for buyer contact records.' });
    try {
      const [events, anonymousSearches] = await Promise.all([
        prisma.buyerDemandEvent.findMany({
          where: { buyerEmail: { not: null }, contactConsentAt: { not: null } },
          orderBy: { createdAt: 'desc' }, take: 100,
          select: { id: true, query: true, category: true, buyerName: true, buyerEmail: true, companyName: true,
            interest: true, message: true, status: true, contactConsentAt: true, createdAt: true },
        }),
        prisma.buyerDemandEvent.count({ where: { buyerEmail: null } }),
      ]);
      const eventIds = events.map((event) => event.id);
      const weatherLeadIds = await prisma.lead.findMany({
        where: { source: 'weather_business_research', sourceRecordId: { in: weatherProspects.map((item) => item.id) } },
        select: { sourceRecordId: true },
      });
      const importedWeatherIds = new Set(weatherLeadIds.map((lead) => lead.sourceRecordId));

      const existingLeads = eventIds.length ? await prisma.lead.findMany({
        where: { source: 'buyer_inquiry', sourceRecordId: { in: eventIds } },
        select: { id: true, sourceRecordId: true, stage: true },
      }) : [];
      const leadByEvent = new Map(existingLeads.map((lead) => [lead.sourceRecordId, lead]));
      const inquiries = events.map((event) => ({
        ...event,
        ...scoreBuyerInquiry(event),
        linkedLead: leadByEvent.get(event.id) ?? null,
      }));
      const counts = {
        optedInInquiries: inquiries.length,
        externalBuyerInquiries: inquiries.filter((item) => item.contactPermitted).length,
        internalTestRecords: inquiries.filter((item) => item.qualificationStatus === 'INTERNAL_OR_TEST_RECORD').length,
        needsQualification: inquiries.filter((item) => item.qualificationStatus === 'NEEDS_QUALIFICATION').length,
        readyForReview: inquiries.filter((item) => item.qualificationStatus === 'READY_FOR_HUMAN_REVIEW').length,
        tierA: inquiries.filter((item) => item.contactPermitted && item.tier === 'A').length,
        tierB: inquiries.filter((item) => item.contactPermitted && item.tier === 'B').length,
        tierC: inquiries.filter((item) => item.contactPermitted && item.tier === 'C').length,
        anonymousSearches,
      };
      return res.json({
        ok: true, updatedAt: new Date().toISOString(), salesTeam, counts, inquiries,
        weatherProspects: weatherProspects.map((item) => ({ ...item, inPipeline: importedWeatherIds.has(item.id) })),
        process: ['Capture explicit buyer inquiry and contact permission', 'Score submitted evidence and identify qualification gaps',
          'Human reviews and imports an opted-in inquiry', 'Discovery confirms use case, requirements, timing, budget, and decision process',
          'Prepare a tailored proposal and mutual action plan', 'Human confirms agreement; only a verified paid order counts as a sale',
          'Customer success reviews onboarding and renewal needs'],
        governance: { automatedContact: false, automaticStageChanges: false, automaticDiscounts: false, paymentExecution: false },
      });
    } catch (error) {
      console.error('Buyer sales queue failed', error);
      return res.status(500).json({ error: 'Unable to load the buyer sales queue.' });
    }
  });

  // Convert a consented inquiry into the existing sales pipeline. The stable source key
  // makes repeated imports idempotent; no email, introduction, offer, or payment is sent.
  router.post('/buyer-demand/:id/convert', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
    try {
      const inquiry = await prisma.buyerDemandEvent.findUnique({ where: { id: req.params.id } });
      if (!inquiry) return res.status(404).json({ error: 'Buyer inquiry not found.' });
      const score = scoreBuyerInquiry(inquiry);
      if (!inquiry.contactConsentAt || !score.contactPermitted) {
        return res.status(409).json({ error: 'A recorded buyer contact permission and valid email are required before adding this inquiry to the contactable sales pipeline.' });
      }
      const companyName = inquiry.companyName?.trim() || inquiry.buyerName?.trim() || 'Marketplace buyer inquiry';
      const sourceKey = `buyer-inquiry:${inquiry.id}`;
      const description = [
        `Buyer interest: ${inquiry.interest || 'not specified'}`,
        `Category: ${inquiry.category || 'not specified'}`,
        inquiry.message ? `Buyer message: ${inquiry.message}` : '',
        `Buyer inquiry triage score: ${score.score}/100 (tier ${score.tier})`,
      ].filter(Boolean).join(' • ').slice(0, 3000);
      const lead = await prisma.lead.upsert({
        where: { sourceKey },
        create: {
          id: randomUUID(), ownerId: user.id, source: 'buyer_inquiry', sourceRecordId: inquiry.id, sourceKey,
          companyName, contactName: inquiry.buyerName, email: inquiry.buyerEmail, description, score: score.score,
          notes: 'Imported from a buyer inquiry with recorded contact permission. Human review required before outreach.',
          activities: { create: { type: 'buyer_inquiry_imported', description: `Opted-in buyer inquiry imported. Score ${score.score}/100 (tier ${score.tier}). No outreach sent.` } },
        },
        update: { companyName, contactName: inquiry.buyerName, email: inquiry.buyerEmail, description, score: score.score },
        select: { id: true, companyName: true, email: true, score: true, stage: true, source: true },
      });
      return res.status(201).json({
        ok: true, lead, score,
        note: 'Inquiry added to the sales pipeline. This is not a sale. No message was sent and no deal stage was changed.',
      });
    } catch (error) {
      console.error('Buyer inquiry conversion failed', error);
      return res.status(500).json({ error: 'Unable to add this buyer inquiry to the sales pipeline.' });
    }
  });

  // Curated local and national weather-data prospect research. These are fit hypotheses, not buyer intent.
  // Imports are admin-only, idempotent, and never trigger contact or a payment.
  router.post('/weather-prospects/import', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string') : [];
    if (ids.length < 1 || ids.length > weatherProspects.length) return res.status(400).json({ error: 'Select one or more valid prospect IDs.' });
    const selected = weatherProspects.filter((item) => ids.includes(item.id));
    if (selected.length !== new Set(ids).size) return res.status(400).json({ error: 'One or more prospect IDs are not in the curated list.' });
    try {
      let imported = 0;
      for (const prospect of selected) {
        const sourceKey = `weather-prospect:${prospect.id}`;
        const description = `${prospect.category}. Fit hypothesis: ${prospect.fitRationale} Suggested offer: ${prospect.suggestedOffer || 'Discovery required.'} Target use case: ${prospect.targetUseCase || 'Discovery required.'} Evidence: ${prospect.sourceEvidence || 'Public business listing; verify details.'} Source: ${prospect.sourceUrl || 'Local public listing; source URL not captured.'} ${prospect.caveat}`.slice(0, 3000);
        const notes = `Research prospect only; no buyer intent, budget, or contact permission recorded. Verify official contact route before any outreach. ${prospect.phone ? `Public listing phone: ${prospect.phone}. ` : ''}${prospect.address ? `Public listing address: ${prospect.address}. ` : ''}Evidence: ${prospect.sourceEvidence || 'Public business listing; verify details.'} Source: ${prospect.sourceUrl || 'Not captured.'} Reviewed 2026-12-04.`;
        const priority = calculateLeadPriority({ companyName: prospect.companyName, source: 'weather_business_research', description });
        const existing = await prisma.lead.findUnique({ where: { sourceKey }, select: { id: true } });
        await prisma.lead.upsert({
          where: { sourceKey },
          create: {
            id: randomUUID(), ownerId: user.id, source: 'weather_business_research', sourceRecordId: prospect.id,
            sourceKey, companyName: prospect.companyName, website: prospect.website || null, description, notes, score: priority.score,
            activities: { create: { type: 'prospect_researched', description: 'Added from curated public business research. Fit hypothesis only; no buyer intent or contact permission recorded.' } },
          },
          // Preserve any admin edits on repeat imports; idempotent re-imports do not overwrite lead data.
        update: {},
        });
        if (!existing) imported++;
      }
      return res.status(200).json({ ok: true, selected: selected.length, newlyImported: imported, alreadyPresent: selected.length - imported,
        note: 'Prospects added idempotently. These are research targets, not confirmed buyers. No email, call, offer, or payment was initiated.' });
    } catch (error) {
      console.error('Weather prospect import failed', error);
      return res.status(500).json({ error: 'Unable to import weather prospects.' });
    }
  });

  router.get('/leads', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const stage = typeof req.query.stage === 'string' ? req.query.stage.toUpperCase() : '';
    if (stage && !stages.includes(stage as typeof stages[number])) return res.status(400).json({ error: 'Invalid stage.' });
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const leads = await prisma.lead.findMany({
      where: { ...(user.role === 'admin' ? {} : { ownerId: user.id }), ...(stage ? { stage: stage as typeof stages[number] } : {}),
        ...(q ? { companyName: { contains: q, mode: 'insensitive' } } : {}) },
      include: { activities: { orderBy: { createdAt: 'desc' }, take: 5 } },
      orderBy: { updatedAt: 'desc' }, take: 200,
    });
    const forecastLeads = leads.map((lead) => {
      const expectedDealValueCents = lead.expectedDealValueCents;
      const expectedMarginPercent = Number(lead.expectedMarginPercent);
      const closeProbabilityPercent = stageCloseProbability[lead.stage];
      const predictedProfitCents = expectedDealValueCents == null ? null
        : Math.round(expectedDealValueCents * expectedMarginPercent / 100 * closeProbabilityPercent / 100);
      return { ...lead, ...calculateLeadPriority(lead), expectedMarginPercent, closeProbabilityPercent, predictedProfitCents };
    });
    return res.json({ count: forecastLeads.length, leads: forecastLeads });
  });

  router.post('/leads', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName.trim() : '';
    if (companyName.length < 2) return res.status(400).json({ error: 'Company name is required.' });
    const lead = await prisma.lead.create({ data: {
      id: randomUUID(), ownerId: user.id, source: 'manual', sourceKey: `manual:${user.id}:${randomUUID()}`,
      companyName: companyName.slice(0, 200),
      contactName: typeof req.body.contactName === 'string' ? req.body.contactName.slice(0, 160) : null,
      email: typeof req.body.email === 'string' ? req.body.email.slice(0, 254) : null,
      website: typeof req.body.website === 'string' ? req.body.website.slice(0, 500) : null,
      notes: typeof req.body.notes === 'string' ? req.body.notes.slice(0, 4000) : null,
      activities: { create: { type: 'created', description: 'Lead added manually.' } },
    } });
    return res.status(201).json({ lead });
  });

  router.post('/leads/import-suppliers', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const records = await prisma.supplierResearchRecord.findMany({ where: { source: 'usaspending.gov' }, orderBy: { retrievedAt: 'desc' }, take: 500 });
    let imported = 0;
    for (const record of records) {
      const name = record.supplierName?.trim();
      if (!name) continue;
      const amount = Number(record.awardAmount ?? 0);
      const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
        ? record.payload as Record<string, unknown> : {};
      const value = (...keys: string[]) => {
        for (const key of keys) {
          const candidate = payload[key];
          if (candidate !== undefined && candidate !== null && String(candidate).trim()) return String(candidate).trim();
        }
        return '';
      };
      const detailParts = [
        value('awardingAgency', 'Awarding Agency', 'awarding_agency_name') && `Agency: ${value('awardingAgency', 'Awarding Agency', 'awarding_agency_name')}`,
        value('performanceState', 'Place of Performance State Code', 'place_of_performance_state_code') && `Performance state: ${value('performanceState', 'Place of Performance State Code', 'place_of_performance_state_code')}`,
        value('naics', 'NAICS', 'naics') && `NAICS: ${value('naics', 'NAICS', 'naics')}`,
        value('supplierUei', 'Recipient UEI', 'recipient_uei') && `UEI: ${value('supplierUei', 'Recipient UEI', 'recipient_uei')}`,
        value('startDate', 'Start Date', 'start_date') && `Start date: ${value('startDate', 'Start Date', 'start_date')}`,
        value('endDate', 'End Date', 'end_date') && `End date: ${value('endDate', 'End Date', 'end_date')}`,
        value('description', 'Description', 'description') && `Award description: ${value('description', 'Description', 'description')}`,
      ].filter(Boolean);
      const description = detailParts.join(' • ').slice(0, 3000) || 'Public federal award recipient record. Contact details are not supplied by this source.';
      const contactName = value('contactName', 'contact_name', 'recipientContactName');
      const email = value('email', 'contactEmail', 'recipientEmail');
      const website = value('website', 'companyWebsite', 'recipientWebsite');
      const priority = calculateLeadPriority({ companyName: name, source: record.source, awardAmount: record.awardAmount, description, contactName, email, website });
      const score = priority.score;
      const sourceKey = `usaspending.gov:${record.sourceRecordId}:${user.id}`;
      await prisma.lead.upsert({
        where: { sourceKey },
        create: { id: randomUUID(), ownerId: user.id, source: 'usaspending.gov', sourceRecordId: record.sourceRecordId,
          sourceKey, companyName: name, awardAmount: record.awardAmount ?? undefined, score, description,
          contactName: contactName || null, email: email || null, website: website || null,
          activities: { create: { type: 'imported', description: 'Imported and enriched from saved USAspending.gov award details.' } } },
        update: { sourceRecordId: record.sourceRecordId, awardAmount: record.awardAmount ?? undefined, score, description,
          contactName: contactName || undefined, email: email || undefined, website: website || undefined },
      });
      imported++;
    }
    return res.json({ source: 'USAspending.gov', recordsReviewed: records.length, leadsCreatedOrExisting: imported,
      note: 'Priority reflects public-record completeness and contactability, not supplier verification or predicted conversion. Records without an email, website, or named contact are capped at 59.' });
  });

  // AI sales assistant: create an evidence-based outreach draft for human review.
  // It never sends email or changes a lead's stage automatically.
  router.post('/leads/:id/ai-draft', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const lead = await prisma.lead.findFirst({
      where: { id: req.params.id, ...(user.role === 'admin' ? {} : { ownerId: user.id }) },
    });
    if (!lead) return res.status(404).json({ error: 'Lead not found.' });
    if (isExternalWorkOpportunity(lead.source)) {
      return res.status(409).json({ error: 'This is a public work opportunity, not a sales prospect. Review the original listing and apply or respond directly through its official process.' });
    }
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'AI sales assistant is not configured. Add OPENAI_API_KEY to the API environment.' });

    const taskId = randomUUID();
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model: process.env.OPENAI_RESEARCH_MODEL || 'gpt-4o-mini',
          temperature: 0.3,
          max_tokens: 550,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You are an ethical B2B sales enablement assistant. Use only supplied facts. Never invent a contact, email, relationship, product capability, buyer intent, or claim. If there is no verified contact email, explicitly say the draft must not be sent until a contact is independently verified. Return JSON with subject, emailBody, rationale, missingInformation, suggestedNextStep. Write concise, relevant, non-deceptive outreach. Do not claim an existing relationship.' },
            { role: 'user', content: JSON.stringify({ companyName: lead.companyName, contactName: lead.contactName, verifiedEmail: lead.email, website: lead.website, source: lead.source, publicRecordDescription: lead.description, awardAmount: lead.awardAmount?.toString() ?? null, currentStage: lead.stage, operatorNotes: lead.notes }) },
          ],
        }),
      });
      if (!response.ok) throw new Error(`OpenAI returned HTTP ${response.status}.`);
      const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const raw = payload.choices?.[0]?.message?.content;
      if (!raw) throw new Error('AI returned an empty draft.');
      const draft = JSON.parse(raw) as Record<string, unknown>;
      const subject = typeof draft.subject === 'string' ? draft.subject.slice(0, 180) : '';
      const emailBody = typeof draft.emailBody === 'string' ? draft.emailBody.slice(0, 5000) : '';
      if (!subject || !emailBody) throw new Error('AI returned an incomplete draft.');
      const safeDraft = {
        subject, emailBody,
        rationale: typeof draft.rationale === 'string' ? draft.rationale.slice(0, 700) : '',
        missingInformation: Array.isArray(draft.missingInformation) ? draft.missingInformation.filter((v): v is string => typeof v === 'string').slice(0, 8) : [],
        suggestedNextStep: typeof draft.suggestedNextStep === 'string' ? draft.suggestedNextStep.slice(0, 400) : 'Verify a relevant contact before sending.',
        requiresHumanReview: true,
        sendStatus: 'DRAFT_ONLY',
      };
      await prisma.leadActivity.create({
        data: { leadId: lead.id, type: 'ai_outreach_draft', description: JSON.stringify(safeDraft) },
      });
      return res.json({ leadId: lead.id, draft: safeDraft });
    } catch (error) {
      console.error('AI sales draft failed', error);
      return res.status(502).json({ error: 'Unable to generate an outreach draft. No message was sent.' });
    }
  });


  // AI deal closer: prepare an evidence-based close plan for human review.
  // It does not contact prospects, create offers, or mark deals as won.
  router.post('/leads/:id/close-plan', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const lead = await prisma.lead.findFirst({
      where: { id: req.params.id, ...(user.role === 'admin' ? {} : { ownerId: user.id }) },
      include: { activities: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    if (!lead) return res.status(404).json({ error: 'Lead not found.' });
    if (isExternalWorkOpportunity(lead.source)) {
      return res.status(409).json({ error: 'This is a public work opportunity, not a sales prospect. Review the original listing and follow its official application or bid process.' });
    }
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'AI deal closer is not configured. Add OPENAI_API_KEY to the API environment.' });

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model: process.env.OPENAI_RESEARCH_MODEL || 'gpt-4o-mini',
          temperature: 0.2,
          max_tokens: 650,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You are an ethical B2B deal-closer coach. Analyze only supplied evidence. Never invent buyer intent, budget, authority, deadlines, objections, product capabilities, pricing, commitments, or relationship history. Clearly label unknowns. Do not pressure, deceive, or imply a deal is ready to close without evidence. Return JSON with dealReadiness (one of NOT_READY, NEEDS_DISCOVERY, PROPOSAL_READY, DECISION_PENDING), qualificationGaps (array of strings), likelyObjections (array of objects with objection and evidenceBasedResponse strings), closingPlan (array of strings), suggestedCloseMessage (string), nextBestAction (string), confidenceNote (string). Keep the plan practical and respectful.' },
            { role: 'user', content: JSON.stringify({
              companyName: lead.companyName, contactName: lead.contactName, verifiedEmail: lead.email,
              website: lead.website, source: lead.source, publicRecordDescription: lead.description,
              awardAmount: lead.awardAmount?.toString() ?? null, currentStage: lead.stage,
              operatorNotes: lead.notes,
              recentActivity: lead.activities.map((a) => ({ type: a.type, description: a.description.slice(0, 1000), createdAt: a.createdAt })),
            }) },
          ],
        }),
      });
      if (!response.ok) throw new Error(`OpenAI returned HTTP ${response.status}.`);
      const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const raw = payload.choices?.[0]?.message?.content;
      if (!raw) throw new Error('AI returned an empty close plan.');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const allowedReadiness = ['NOT_READY', 'NEEDS_DISCOVERY', 'PROPOSAL_READY', 'DECISION_PENDING'];
      const safePlan = {
        dealReadiness: typeof parsed.dealReadiness === 'string' && allowedReadiness.includes(parsed.dealReadiness) ? parsed.dealReadiness : 'NEEDS_DISCOVERY',
        qualificationGaps: Array.isArray(parsed.qualificationGaps) ? parsed.qualificationGaps.filter((v): v is string => typeof v === 'string').slice(0, 8) : [],
        likelyObjections: Array.isArray(parsed.likelyObjections) ? parsed.likelyObjections.slice(0, 6).map((v) => {
          const item = v && typeof v === 'object' ? v as Record<string, unknown> : {};
          return { objection: typeof item.objection === 'string' ? item.objection.slice(0, 300) : 'Unknown objection', evidenceBasedResponse: typeof item.evidenceBasedResponse === 'string' ? item.evidenceBasedResponse.slice(0, 600) : 'Ask a clarifying question before responding.' };
        }) : [],
        closingPlan: Array.isArray(parsed.closingPlan) ? parsed.closingPlan.filter((v): v is string => typeof v === 'string').slice(0, 8) : [],
        suggestedCloseMessage: typeof parsed.suggestedCloseMessage === 'string' ? parsed.suggestedCloseMessage.slice(0, 2500) : '',
        nextBestAction: typeof parsed.nextBestAction === 'string' ? parsed.nextBestAction.slice(0, 500) : 'Verify the decision process and buyer requirements.',
        confidenceNote: typeof parsed.confidenceNote === 'string' ? parsed.confidenceNote.slice(0, 500) : 'Based only on the information currently saved for this lead.',
        requiresHumanReview: true,
        status: 'PLAN_ONLY_NOT_SENT',
      };
      await prisma.leadActivity.create({
        data: { leadId: lead.id, type: 'ai_close_plan', description: JSON.stringify(safePlan) },
      });
      return res.json({ leadId: lead.id, closePlan: safePlan });
    } catch (error) {
      console.error('AI deal close plan failed', error);
      return res.status(502).json({ error: 'Unable to generate a deal close plan. No message was sent and the lead stage was not changed.' });
    }
  });

  router.patch('/leads/:id', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const lead = await prisma.lead.findFirst({ where: { id: req.params.id, ...(user.role === 'admin' ? {} : { ownerId: user.id }) } });
    if (!lead) return res.status(404).json({ error: 'Lead not found.' });
    const data: any = {};
    if (typeof req.body?.stage === 'string') {
      const stage = req.body.stage.toUpperCase();
      if (!stages.includes(stage as typeof stages[number])) return res.status(400).json({ error: 'Invalid stage.' });
      data.stage = stage;
    }
    if (typeof req.body?.notes === 'string') data.notes = req.body.notes.slice(0, 4000);
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'expectedDealValueCents')) {
      const value = req.body.expectedDealValueCents;
      if (value === null || value === '') data.expectedDealValueCents = null;
      else if (!Number.isInteger(value) || value < 0 || value > 100000000000) {
        return res.status(400).json({ error: 'Expected deal value must be a non-negative whole number of cents.' });
      } else data.expectedDealValueCents = value;
    }
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'expectedMarginPercent')) {
      const margin = Number(req.body.expectedMarginPercent);
      if (!Number.isFinite(margin) || margin < 0 || margin > 100) {
        return res.status(400).json({ error: 'Expected marketplace margin must be between 0 and 100 percent.' });
      }
      data.expectedMarginPercent = margin;
    }
    if (req.body?.nextFollowUpAt === null) data.nextFollowUpAt = null;
    else if (typeof req.body?.nextFollowUpAt === 'string') {
      const date = new Date(req.body.nextFollowUpAt);
      if (!Number.isFinite(date.getTime())) return res.status(400).json({ error: 'Invalid follow-up date.' });
      data.nextFollowUpAt = date;
    }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'No valid lead fields supplied.' });
    const updated = await prisma.lead.update({ where: { id: lead.id }, data: {
      ...data, ...(data.stage === 'CONTACTED' ? { lastContactedAt: new Date() } : {}),
      ...(data.stage && data.stage !== lead.stage ? { activities: { create: { type: 'stage_changed', description: `Stage changed to ${data.stage}.` } } } : {}),
    } });
    return res.json({ lead: updated });
  });

  router.get('/sales', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const where = user.role === 'admin' ? {} : { ownerId: user.id };
    const grouped = await prisma.lead.groupBy({ by: ['stage'], where, _count: { _all: true } });
    const counts = Object.fromEntries(stages.map((stage) => [stage, 0])) as Record<string, number>;
    grouped.forEach((item) => { counts[item.stage] = item._count._all; });
    const followUpsDue = await prisma.lead.count({ where: { ...where, nextFollowUpAt: { lte: new Date() }, stage: { notIn: ['WON', 'LOST'] } } });
    return res.json({ stages: counts, totalLeads: Object.values(counts).reduce((a, b) => a + b, 0), followUpsDue });
  });

  // Revenue dashboard separates verified cash, consented buyer pipeline, service quotes,
  // and active subscription run-rate. Supplier award values and anonymous searches are excluded.
  router.get('/revenue', async (req, res) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const orderScope = user.role === 'admin'
      ? {}
      : user.role === 'seller'
        ? { dataset: { sellerId: user.id } }
        : { buyerId: user.id };
    const nonDemoOrderFilter = {
      buyer: { isNot: { email: { endsWith: '@local.test' } } },
      dataset: { is: {
        seller: { isNot: { email: { endsWith: '@local.test' } } },
        title: { not: { contains: '(Sample)' } },
      } },
    };
    const orderWhere = { AND: [orderScope, nonDemoOrderFilter] };
    const paidOrderWhere = { AND: [orderScope, nonDemoOrderFilter, { status: 'PAID' as const }] };
    const leadScope = user.role === 'admin' ? {} : { ownerId: user.id };
    const workOrderScope = user.role === 'admin' ? {} : { createdByUserId: user.id };
    const subscriptionScope = user.role === 'admin'
      ? {}
      : user.role === 'seller'
        ? { dataset: { sellerId: user.id } }
        : { buyerId: user.id };

    try {
      const [
        paidValue, paidOrders, orderStatuses, leadStages, followUpsDue,
        buyerLeads, workOrders, paidWorkOrders, subscriptions, activeSubscriptionCount,
      ] = await Promise.all([
        prisma.order.aggregate({ where: paidOrderWhere, _sum: { totalCents: true } }),
        prisma.order.count({ where: paidOrderWhere }),
        prisma.order.groupBy({ by: ['status'], where: orderWhere, _count: { _all: true } }),
        prisma.lead.groupBy({ by: ['stage'], where: leadScope, _count: { _all: true } }),
        prisma.lead.count({ where: { ...leadScope, nextFollowUpAt: { lte: new Date() }, stage: { notIn: ['WON', 'LOST'] } } }),
        prisma.lead.findMany({
          where: { ...leadScope, source: 'buyer_inquiry' },
          select: { id: true, sourceRecordId: true, companyName: true, stage: true, expectedDealValueCents: true },
          take: 1000,
        }),
        prisma.agentWorkOrder.findMany({
          where: {
            ...workOrderScope,
            buyerEmail: { not: { endsWith: '@local.test' } },
            status: { in: ['QUALIFIED', 'APPROVAL_REQUIRED', 'APPROVED', 'IN_PROGRESS', 'QA_PASSED', 'INVOICED', 'PROPOSAL_SENT'] },
            rightsConfirmedAt: { not: null },
            buyerPermissionConfirmedAt: { not: null },
            noSensitiveDataConfirmedAt: { not: null },
          },
          select: { id: true, status: true, quoteAmountCents: true, paidAt: true },
          take: 1000,
        }),
        prisma.agentWorkOrder.findMany({
          where: { ...workOrderScope, buyerEmail: { not: { endsWith: '@local.test' } }, paidAt: { not: null } },
          select: { quoteAmountCents: true },
          take: 1000,
        }),
        prisma.marketplaceSubscription.findMany({
          where: {
            AND: [
              subscriptionScope,
              { status: 'ACTIVE', currency: 'USD' },
              { buyer: { isNot: { email: { endsWith: '@local.test' } } } },
              { dataset: { is: {
                seller: { isNot: { email: { endsWith: '@local.test' } } },
                title: { not: { contains: '(Sample)' } },
              } } },
            ],
          },
          select: { unitAmountCents: true, billingInterval: true },
          take: 1000,
        }),
        prisma.marketplaceSubscription.count({
          where: {
            AND: [
              subscriptionScope,
              { status: 'ACTIVE' },
              { buyer: { isNot: { email: { endsWith: '@local.test' } } } },
              { dataset: { is: {
                seller: { isNot: { email: { endsWith: '@local.test' } } },
                title: { not: { contains: '(Sample)' } },
              } } },
            ],
          },
        }),
      ]);

      const eventIds = buyerLeads.map((lead) => lead.sourceRecordId).filter((id): id is string => Boolean(id));
      const consentedEvents = eventIds.length
        ? await prisma.buyerDemandEvent.findMany({
            where: { id: { in: eventIds }, contactConsentAt: { not: null } },
            select: { id: true, companyName: true },
          })
        : [];
      const consentedById = new Map(consentedEvents.map((event) => [event.id, event]));
      const externalBuyerLeads = buyerLeads.filter((lead) => {
        if (!lead.sourceRecordId || !consentedById.has(lead.sourceRecordId)) return false;
        const company = (consentedById.get(lead.sourceRecordId)?.companyName || lead.companyName).toLowerCase().replace(/[^a-z0-9]/g, '');
        return !['aidatamarketplace', 'aidatamarketplacefinal'].includes(company);
      });

      const orderCounts = { pending: 0, paid: 0, failed: 0, refunded: 0 };
      for (const item of orderStatuses) {
        const key = item.status.toLowerCase() as keyof typeof orderCounts;
        if (key in orderCounts) orderCounts[key] = item._count._all;
      }
      const stageCounts = Object.fromEntries(stages.map((stage) => [stage, 0])) as Record<string, number>;
      for (const item of leadStages) stageCounts[item.stage] = item._count._all;

      const qualifiedStages = new Set(['QUALIFIED', 'CONTACTED', 'PROPOSAL']);
      const qualifiedLeads = externalBuyerLeads.filter((lead) => qualifiedStages.has(lead.stage));
      const wonLeads = externalBuyerLeads.filter((lead) => lead.stage === 'WON').length;
      const lostLeads = externalBuyerLeads.filter((lead) => lead.stage === 'LOST').length;
      const qualifiedLeadValue = qualifiedLeads.reduce((sum, lead) => sum + Math.max(0, lead.expectedDealValueCents || 0), 0);
      const weightedLeadValue = qualifiedLeads.reduce((sum, lead) => {
        const probability = lead.stage === 'PROPOSAL' ? 50 : lead.stage === 'CONTACTED' ? 25 : 15;
        return sum + Math.round(Math.max(0, lead.expectedDealValueCents || 0) * probability / 100);
      }, 0);
      const qualifiedWorkOrders = workOrders.filter((order) => order.status !== 'PROPOSAL_SENT');
      const proposalWorkOrders = workOrders.filter((order) => order.status === 'PROPOSAL_SENT');
      const qualifiedWorkOrderValue = qualifiedWorkOrders.reduce((sum, order) => sum + Math.max(0, order.quoteAmountCents), 0);
      const weightedWorkOrderValue = qualifiedWorkOrders.reduce((sum, order) => {
        const probability = order.status === 'INVOICED' ? 90 : order.status === 'QA_PASSED' ? 75
          : order.status === 'APPROVED' || order.status === 'IN_PROGRESS' ? 50 : 15;
        return sum + Math.round(Math.max(0, order.quoteAmountCents) * probability / 100);
      }, 0);
      const paidWorkOrderValueCents = paidWorkOrders.reduce((sum, order) => sum + Math.max(0, order.quoteAmountCents), 0);
      const monthlyRecurringRevenueCents = subscriptions.reduce((sum, subscription) => {
        const interval = subscription.billingInterval.toLowerCase();
        if (interval === 'month' || interval === 'monthly') return sum + subscription.unitAmountCents;
        if (interval === 'year' || interval === 'yearly' || interval === 'annual') return sum + Math.round(subscription.unitAmountCents / 12);
        return sum;
      }, 0);
      const closedDecisions = wonLeads + lostLeads;

      return res.json({
        source: 'database',
        updatedAt: new Date().toISOString(),
        currency: 'USD',
        actualPaidOrderValueCents: paidValue._sum.totalCents ?? 0,
        actualPaidOrders: paidOrders,
        paidWorkOrders: paidWorkOrders.length,
        paidWorkOrderValueCents,
        actualCollectedRevenueCents: (paidValue._sum.totalCents ?? 0) + paidWorkOrderValueCents,
        activeSubscriptions: activeSubscriptionCount,
        monthlyRecurringRevenueCents,
        qualifiedBuyerLeads: qualifiedLeads.length,
        qualifiedWorkOrders: qualifiedWorkOrders.length,
        qualifiedPipelineValueCents: qualifiedLeadValue + qualifiedWorkOrderValue,
        weightedPipelineValueCents: weightedLeadValue + weightedWorkOrderValue,
        proposals: qualifiedLeads.filter((lead) => lead.stage === 'PROPOSAL').length + proposalWorkOrders.length,
        proposalLeadCount: qualifiedLeads.filter((lead) => lead.stage === 'PROPOSAL').length,
        proposalWorkOrderCount: proposalWorkOrders.length,
        closedWonLeads: wonLeads,
        closedLostLeads: lostLeads,
        closedDecisionCount: closedDecisions,
        closedWonConversionRatePercent: closedDecisions ? Math.round(wonLeads / closedDecisions * 1000) / 10 : null,
        orderCounts,
        leadStages: stageCounts,
        totalLeads: Object.values(stageCounts).reduce((sum, count) => sum + count, 0),
        openLeads: stageCounts.NEW + stageCounts.QUALIFIED + stageCounts.CONTACTED + stageCounts.PROPOSAL,
        followUpsDue,
        revenueDefinition: 'Collected revenue is recorded PAID marketplace orders plus work orders with a paidAt timestamp. This is a database measure, not processor settlement reconciliation, refunds, fees, or net profit.',
        pipelineDefinition: 'Qualified pipeline value includes only external buyer-inquiry leads with recorded contact consent and work orders with rights, buyer-permission, and data-safety confirmations. It excludes supplier records, public award values, anonymous searches, internal/test inquiries, and unqualified NEW leads.',
        recurringRevenueDefinition: 'Monthly recurring revenue is the monthly equivalent of active, non-demo USD subscriptions. It is a run-rate estimate, not proof that the current month has been collected.',
        conversionDefinition: 'Closed-deal conversion is won divided by won plus lost among consented external buyer-inquiry leads with a recorded final stage. It is not calculated when there are no closed decisions.',
      });
    } catch (error) {
      console.error('Revenue pipeline summary failed', error);
      return res.status(500).json({ error: 'Unable to load revenue pipeline figures.' });
    }
  });

  return router;
}
