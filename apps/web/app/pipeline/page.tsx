'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const stages = ['NEW', 'QUALIFIED', 'CONTACTED', 'PROPOSAL', 'WON', 'LOST'];
const isWorkOpportunity = (source: string) => source === 'Remote OK' || source === 'SAM.gov';
const buyerBudgetLabel = (message: string | null) => {
  if (!message) return 'Not stated';
  const exact = message.match(/Buyer-stated exact budget:\\s*(\\$?[0-9,.]+ USD)/i);
  if (exact) return `${exact[1]} · buyer-stated, unverified`;
  const range = message.match(/Budget range:\\s*(under-25|25-49|50-99|100-249|250-plus)/i);
  const labels: Record<string, string> = { 'under-25': 'Under $25,000', '25-49': '$25,000–$49,999', '50-99': '$50,000–$99,999', '100-249': '$100,000–$249,999', '250-plus': '$250,000+' };
  return range ? `${labels[range[1]]} · buyer-stated range` : 'Not stated';
};

type RevenueSummary = {
  actualPaidOrderValueCents: number; actualPaidOrders: number;
  paidWorkOrders: number; paidWorkOrderValueCents: number; actualCollectedRevenueCents: number;
  activeSubscriptions: number; monthlyRecurringRevenueCents: number;
  qualifiedBuyerLeads: number; qualifiedWorkOrders: number;
  qualifiedPipelineValueCents: number; weightedPipelineValueCents: number;
  proposals: number; proposalLeadCount: number; proposalWorkOrderCount: number;
  closedWonLeads: number; closedLostLeads: number; closedDecisionCount: number;
  closedWonConversionRatePercent: number | null;
  orderCounts: { pending: number; paid: number; failed: number; refunded: number };
  leadStages: Record<string, number>; totalLeads: number; openLeads: number; followUpsDue: number;
  revenueDefinition: string; pipelineDefinition: string; recurringRevenueDefinition: string;
  conversionDefinition: string; updatedAt: string;
};

type SalesDraft = { subject: string; emailBody: string; rationale: string; missingInformation: string[]; suggestedNextStep: string; requiresHumanReview: boolean; sendStatus: string };
type ClosePlan = { dealReadiness: string; qualificationGaps: string[]; likelyObjections: { objection: string; evidenceBasedResponse: string }[]; closingPlan: string[]; suggestedCloseMessage: string; nextBestAction: string; confidenceNote: string; status: string };

type Lead = {
  id: string; companyName: string; source: string; sourceRecordId?: string | null;
  contactName?: string | null;
  email?: string | null; website?: string | null; description?: string | null;
  awardAmount?: string | number | null; expectedDealValueCents?: number | null;
  expectedMarginPercent?: number; closeProbabilityPercent?: number; predictedProfitCents?: number | null;
  score: number; stage: string;
  priorityReasons?: string[]; priorityBlockers?: string[];
  notes?: string | null; nextFollowUpAt?: string | null; updatedAt: string;
};

type BuyerInquiry = {
  id: string; buyerName: string | null; buyerEmail: string | null; companyName: string | null;
  interest: string | null; message: string | null; category: string | null; createdAt: string;
  contactConsentAt: string | null; contactPermitted: boolean; score: number; tier: 'A' | 'B' | 'C';
  qualificationStatus: string; factors: string[]; gaps: string[];
  linkedLead: { id: string; stage: string } | null;
};
type WeatherProspect = {
  id: string; companyName: string; city: string; address?: string; phone?: string;
  category: string; fitRationale: string; caveat: string; inPipeline: boolean;
  marketTier?: string; website?: string; sourceUrl?: string; sourceEvidence?: string;
  targetUseCase?: string; suggestedOffer?: string;
};
type BuyerSalesBoard = {
  updatedAt: string;
  salesTeam: { id: string; title: string; mandate: string; authority: string }[];
  counts: { optedInInquiries: number; externalBuyerInquiries: number; internalTestRecords: number; needsQualification: number; readyForReview: number; tierA: number; tierB: number; tierC: number; anonymousSearches: number };
  inquiries: BuyerInquiry[];
  weatherProspects: WeatherProspect[];
  process: string[];
};

export default function PipelinePage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [revenue, setRevenue] = useState<RevenueSummary | null>(null);
  const [query, setQuery] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<SalesDraft | null>(null);
  const [draftLead, setDraftLead] = useState('');
  const [draftBusy, setDraftBusy] = useState('');
  const [closePlan, setClosePlan] = useState<ClosePlan | null>(null);
  const [closePlanLead, setClosePlanLead] = useState('');
  const [closeBusy, setCloseBusy] = useState('');
  const [gmailStatus, setGmailStatus] = useState<{ connected: boolean; senderEmail: string | null }>({ connected: false, senderEmail: null });
  const [gmailBusy, setGmailBusy] = useState(false);
  const [sendApproval, setSendApproval] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [buyerBoard, setBuyerBoard] = useState<BuyerSalesBoard | null>(null);
  const [buyerBoardBusy, setBuyerBoardBusy] = useState(false);
  const [buyerConvertBusy, setBuyerConvertBusy] = useState('');
  const [buyerBoardMessage, setBuyerBoardMessage] = useState('');
  const [buyerBoardError, setBuyerBoardError] = useState('');
  const [weatherImportBusy, setWeatherImportBusy] = useState('');
  const [weatherImportMessage, setWeatherImportMessage] = useState('');

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Please sign in first.');
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    setError('');
    try {
      const h = headers();
      const [leadRes, salesRes, revenueRes] = await Promise.all([
        fetch(`${API}/pipeline/leads?q=${encodeURIComponent(query)}`, { headers: h }),
        fetch(`${API}/pipeline/sales`, { headers: h }),
        fetch(`${API}/pipeline/revenue`, { headers: h }),
      ]);
      const leadData = await leadRes.json();
      const salesData = await salesRes.json();
      const revenueData = await revenueRes.json();
      if (!leadRes.ok) throw new Error(leadData.error || 'Could not load leads.');
      if (!salesRes.ok) throw new Error(salesData.error || 'Could not load sales pipeline.');
      if (!revenueRes.ok) throw new Error(revenueData.error || 'Could not load revenue figures.');
      setLeads(leadData.leads || []);
      setCounts(salesData.stages || {});
      setRevenue(revenueData);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load pipeline.'); }
  }, [query]);

  useEffect(() => { void load(); }, [load]);

  const loadBuyerBoard = useCallback(async () => {
    setBuyerBoardBusy(true);
    setBuyerBoardError('');
    try {
      const response = await fetch(API + '/pipeline/buyer-demand', { headers: headers(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (response.status === 403) { setBuyerBoard(null); return; }
      if (!response.ok) throw new Error(data.error || 'Could not load buyer sales queue.');
      setBuyerBoard(data as BuyerSalesBoard);
    } catch (e) {
      setBuyerBoardError(e instanceof Error ? e.message : 'Could not load buyer sales queue.');
    } finally {
      setBuyerBoardBusy(false);
    }
  }, []);

  useEffect(() => { void loadBuyerBoard(); }, [loadBuyerBoard]);

  const loadGmailStatus = useCallback(async () => {
    try {
      const response = await fetch(API + '/gmail/status', { headers: headers() });
      if (!response.ok) return;
      const data = await response.json();
      setGmailStatus({ connected: Boolean(data.connected), senderEmail: data.senderEmail || null });
    } catch { /* Do not disrupt pipeline loading if Gmail status is unavailable. */ }
  }, []);

  useEffect(() => { void loadGmailStatus(); }, [loadGmailStatus]);

  const connectGmail = async () => {
    setGmailBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(API + '/gmail/oauth/start', { method: 'POST', headers: headers(), body: '{}' });
      const data = await response.json();
      if (!response.ok || typeof data.authorizationUrl !== 'string') throw new Error(data.error || 'Could not start Gmail authorization.');
      window.location.assign(data.authorizationUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start Gmail authorization.');
      setGmailBusy(false);
    }
  };

  const importSuppliers = async () => {
    setBusy(true); setMessage(''); setError('');
    try {
      const response = await fetch(`${API}/pipeline/leads/import-suppliers`, { method: 'POST', headers: headers(), body: '{}' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Supplier import failed.');
      setMessage(`Reviewed ${data.recordsReviewed} saved supplier records; ${data.leadsCreatedOrExisting} leads created or already present.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Supplier import failed.'); }
    finally { setBusy(false); }
  };

  const addLead = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try {
      const response = await fetch(`${API}/pipeline/leads`, { method: 'POST', headers: headers(), body: JSON.stringify({ companyName }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not add lead.');
      setCompanyName(''); setMessage('Lead added.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not add lead.'); }
    finally { setBusy(false); }
  };

  const importBuyerInquiry = async (inquiry: BuyerInquiry) => {
    setBuyerConvertBusy(inquiry.id); setBuyerBoardMessage(''); setBuyerBoardError('');
    try {
      const response = await fetch(`${API}/pipeline/buyer-demand/${inquiry.id}/convert`, {
        method: 'POST', headers: headers(), body: '{}',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not add buyer inquiry to the sales pipeline.');
      setBuyerBoardMessage(`${data.lead.companyName} added to the sales pipeline at NEW stage. No message was sent.`);
      await Promise.all([load(), loadBuyerBoard()]);
    } catch (e) {
      setBuyerBoardError(e instanceof Error ? e.message : 'Could not import buyer inquiry.');
    } finally {
      setBuyerConvertBusy('');
    }
  };

  const importWeatherProspect = async (prospect: WeatherProspect) => {
    setWeatherImportBusy(prospect.id); setWeatherImportMessage(''); setBuyerBoardError('');
    try {
      const response = await fetch(API + '/pipeline/weather-prospects/import', {
        method: 'POST', headers: headers(), body: JSON.stringify({ ids: [prospect.id] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not import prospect.');
      setWeatherImportMessage(prospect.companyName + ': ' + (data.newlyImported ? 'added to pipeline' : 'already in pipeline') + '. No contact was made.');
      await Promise.all([load(), loadBuyerBoard()]);
    } catch (e) {
      setBuyerBoardError(e instanceof Error ? e.message : 'Could not import weather prospect.');
    } finally {
      setWeatherImportBusy('');
    }
  };

  const createAiDraft = async (lead: Lead) => {
    setDraftBusy(lead.id); setDraft(null); setDraftLead(''); setSendApproval(false); setError(''); setMessage('');
    try {
      const response = await fetch(`${API}/pipeline/leads/${lead.id}/ai-draft`, { method: 'POST', headers: headers(), body: '{}' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create AI sales draft.');
      setDraft(data.draft); setDraftLead(lead.id);
      setMessage(`AI created a draft for ${lead.companyName}. It has not been sent.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create AI sales draft.'); }
    finally { setDraftBusy(''); }
  };


  const sendDraftEmail = async () => {
    const lead = leads.find(item => item.id === draftLead);
    if (!draft || !lead || !sendApproval || !gmailStatus.connected) return;
    setSendBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(API + '/gmail/send', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          leadId: lead.id, subject: draft.subject, body: draft.emailBody,
          approved: true, contactVerified: true, idempotencyKey: crypto.randomUUID(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Email could not be sent.');
      setDraft(prev => prev ? { ...prev, sendStatus: 'SENT' } : prev);
      setSendApproval(false);
      setMessage('Email sent to ' + data.recipient + '. The send was recorded in the lead activity.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Email could not be sent.');
    } finally { setSendBusy(false); }
  };

  const createClosePlan = async (lead: Lead) => {
    setCloseBusy(lead.id); setClosePlan(null); setClosePlanLead(''); setError(''); setMessage('');
    try {
      const response = await fetch(`${API}/pipeline/leads/${lead.id}/close-plan`, { method: 'POST', headers: headers(), body: '{}' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create deal close plan.');
      setClosePlan(data.closePlan); setClosePlanLead(lead.id);
      setMessage(`AI deal closer prepared a plan for ${lead.companyName}. Nothing was sent and the deal stage was not changed.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create deal close plan.'); }
    finally { setCloseBusy(''); }
  };

  const changeStage = async (lead: Lead, stage: string) => {
    setError('');
    try {
      const response = await fetch(`${API}/pipeline/leads/${lead.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ stage }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update lead stage.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update stage.'); }
  };

  const saveForecast = async (lead: Lead, field: 'expectedDealValueCents' | 'expectedMarginPercent', raw: string) => {
    const parsed = raw.trim() === '' ? null : Number(raw);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0 || (field === 'expectedMarginPercent' && parsed > 100))) {
      setError(field === 'expectedMarginPercent' ? 'Margin must be between 0 and 100%.' : 'Enter a valid expected deal value.');
      return;
    }
    const value = field === 'expectedDealValueCents' ? (parsed === null ? null : Math.round(parsed * 100)) : parsed;
    setError('');
    try {
      const response = await fetch(`${API}/pipeline/leads/${lead.id}`, {
        method: 'PATCH', headers: headers(), body: JSON.stringify({ [field]: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save forecast estimate.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save forecast estimate.'); }
  };

  const changeFollowUp = async (lead: Lead, date: string) => {
    setError('');
    try {
      const response = await fetch(`${API}/pipeline/leads/${lead.id}`, {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ nextFollowUpAt: date ? new Date(`${date}T12:00:00`).toISOString() : null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save follow-up date.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save follow-up date.'); }
  };

  const money = (value: Lead['awardAmount']) => {
    const amount = typeof value === 'number' ? value : Number(value);
    return value == null || value === '' || !Number.isFinite(amount)
      ? 'Not provided'
      : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
  };

  return <main style={{ minHeight: '100vh', padding: 24, background: '#0b1220', color: '#e5edf8' }}>
    <div style={{ maxWidth: 1180, margin: '0 auto' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <a href="/dashboard" style={{ color: '#93c5fd' }}>← Dashboard</a>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ color: gmailStatus.connected ? '#86efac' : '#fbbf24', fontSize: 12 }}>
            {gmailStatus.connected ? 'Gmail connected: ' + gmailStatus.senderEmail : 'Gmail not connected'}
          </span>
          {!gmailStatus.connected && <button onClick={() => void connectGmail()} disabled={gmailBusy} style={{ padding: '8px 12px', border: 0, borderRadius: 7, background: '#1d4ed8', color: 'white' }}>{gmailBusy ? 'Opening Google…' : 'Connect Gmail'}</button>}
          <a href="/" style={{ color: '#93c5fd' }}>Marketplace</a>
        </div>
      </nav>
      <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>GROWTH OPERATIONS</p>
      <h1 style={{ fontSize: 36, margin: '8px 0' }}>Sales & Opportunity Pipeline</h1>
      <p style={{ color: '#a8b6ca', lineHeight: 1.6 }}>This pipeline contains supplier research records and saved public work opportunities. A company or job listing is not a confirmed buyer, contract award to you, or earned revenue. Buyer interest is tracked separately through the consent-based buyer inquiry form.</p>
      <p style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.5 }}>AI-assisted outreach and closing content on this page is draft-only for human review. Nothing is sent automatically.</p>
      <section aria-label="Revenue node" style={{ background: '#101a2b', border: '1px solid #2563eb', borderRadius: 12, padding: 18, margin: '22px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div><p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 11, fontWeight: 700, margin: 0 }}>REVENUE NODE · LIVE DATABASE</p><h2 style={{ fontSize: 24, margin: '6px 0' }}>Revenue &amp; conversion overview</h2></div>
          <span style={{ color: '#93a4bd', fontSize: 12 }}>Updated {revenue?.updatedAt ? new Date(revenue.updatedAt).toLocaleString() : '—'}</span>
        </div>
        {revenue ? <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(175px,1fr))', gap: 10, marginTop: 14 }}>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Collected revenue</div><strong style={{ fontSize: 25 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.actualCollectedRevenueCents / 100)}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>Paid orders + paid service work</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Monthly recurring run rate</div><strong style={{ fontSize: 25 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.monthlyRecurringRevenueCents / 100)}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{revenue.activeSubscriptions} active subscriptions</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Qualified pipeline value</div><strong style={{ fontSize: 25 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.qualifiedPipelineValueCents / 100)}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{revenue.qualifiedBuyerLeads} buyer leads + {revenue.qualifiedWorkOrders} service quotes</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Weighted pipeline estimate</div><strong style={{ fontSize: 25 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.weightedPipelineValueCents / 100)}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>Stage-weighted estimate, not booked revenue</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Proposals</div><strong style={{ fontSize: 25 }}>{revenue.proposals}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{revenue.proposalLeadCount} buyer leads · {revenue.proposalWorkOrderCount} service proposals</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Closed-won conversion</div><strong style={{ fontSize: 25 }}>{revenue.closedWonConversionRatePercent === null ? '—' : `${revenue.closedWonConversionRatePercent}%`}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{revenue.closedWonLeads} won / {revenue.closedDecisionCount} won or lost decisions</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Marketplace orders paid</div><strong style={{ fontSize: 25 }}>{revenue.actualPaidOrders}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.actualPaidOrderValueCents / 100)} order value</div></div>
            <div style={{ background: '#17263a', padding: 14, borderRadius: 9 }}><div style={{ color: '#9fb0c7', fontSize: 12 }}>Service work orders paid</div><strong style={{ fontSize: 25 }}>{revenue.paidWorkOrders}</strong><div style={{ color: '#9fb0c7', fontSize: 11 }}>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(revenue.paidWorkOrderValueCents / 100)} work-order value</div></div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 14, color: '#b8c6d9', fontSize: 12 }}>
            <span>Follow-ups due: {revenue.followUpsDue}</span><span>Open lead records: {revenue.openLeads}</span><span>Records marked won: {revenue.closedWonLeads}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 14, color: '#b8c6d9', fontSize: 12 }}>
            <span>Pending orders: {revenue.orderCounts.pending}</span><span>Paid: {revenue.orderCounts.paid}</span><span>Failed: {revenue.orderCounts.failed}</span><span>Refunded: {revenue.orderCounts.refunded}</span>
          </div>
          <p style={{ color: '#93a4bd', fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>{revenue.revenueDefinition} {revenue.pipelineDefinition} {revenue.recurringRevenueDefinition} {revenue.conversionDefinition}</p>
        </> : <p style={{ color: '#93a4bd' }}>Loading live revenue and pipeline figures…</p>}
      </section>

      {buyerBoard && <section aria-label="AI buyer sales team" style={{ background: '#101a2b', border: '1px solid #0f766e', borderRadius: 12, padding: 18, margin: '22px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div><p style={{ color: '#5eead4', letterSpacing: 1.6, fontSize: 11, fontWeight: 700, margin: 0 }}>AI SALES DIVISION</p><h2 style={{ margin: '6px 0' }}>Buyer qualification &amp; deal closers</h2></div>
          <button onClick={() => void loadBuyerBoard()} disabled={buyerBoardBusy} style={{ padding: '9px 12px', background: '#0f766e', color: 'white', border: 0, borderRadius: 7 }}>{buyerBoardBusy ? 'Refreshing…' : 'Refresh buyer queue'}</button>
        </div>
        <p style={{ color: '#a8b6ca', lineHeight: 1.5 }}>This is the buyer side of the business, separate from supplier research and public job leads. Only buyer inquiries with a recorded contact-permission timestamp appear with contact details. Scores measure submitted information and fit signals—not purchase probability.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 9, margin: '14px 0' }}>
          {[
            ['Consent records', buyerBoard.counts.optedInInquiries],
            ['External buyers', buyerBoard.counts.externalBuyerInquiries],
            ['Internal/test', buyerBoard.counts.internalTestRecords],
            ['Needs qualification', buyerBoard.counts.needsQualification],
            ['Ready for review', buyerBoard.counts.readyForReview],
            ['Budget stated', buyerBoard.inquiries.filter(item => /Budget range:|Buyer-stated exact budget:/i.test(item.message || '')).length],
            ['Tier A', buyerBoard.counts.tierA],
            ['Tier B', buyerBoard.counts.tierB],
            ['Tier C', buyerBoard.counts.tierC],
            ['Anonymous searches', buyerBoard.counts.anonymousSearches],
          ].map(([label, value]) => <div key={String(label)} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
            <div style={{ color: '#93a4bd', fontSize: 11 }}>{label}</div><strong style={{ fontSize: 22 }}>{value}</strong>
          </div>)}
        </div>
        <h3 style={{ marginBottom: 8 }}>Sales team roles</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 9 }}>
          {buyerBoard.salesTeam.map(role => <article key={role.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
            <strong style={{ fontSize: 13 }}>{role.title}</strong>
            <p style={{ color: '#b8c6d9', fontSize: 12, lineHeight: 1.45 }}>{role.mandate}</p>
            <p style={{ color: '#fbbf24', fontSize: 11, lineHeight: 1.4, marginBottom: 0 }}>Authority: {role.authority}</p>
          </article>)}
        </div>
        <h3 style={{ margin: '18px 0 8px' }}>Buyer process</h3>
        <ol style={{ color: '#cbd5e1', fontSize: 13, lineHeight: 1.65, paddingLeft: 22 }}>
          {buyerBoard.process.map((step, index) => <li key={index}>{step}</li>)}
        </ol>
        <h3 style={{ margin: '18px 0 8px' }}>Weather-data buyer prospecting · national &amp; local research ({buyerBoard.weatherProspects.length})</h3>
        <p style={{ color: '#b8c6d9', fontSize: 12, lineHeight: 1.5 }}>Research targets sourced from official company pages or public business listings. National scale and service fit are evidence of possible relevance only—not buyer intent, budget, procurement authority, or permission to contact. Importing a prospect creates an internal research record only; no outreach is sent.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10 }}>
          {buyerBoard.weatherProspects.map(prospect => <article key={prospect.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}><strong>{prospect.companyName}</strong><span style={{ color: '#93a4bd', fontSize: 10, whiteSpace: 'nowrap' }}>{prospect.city}</span></div>
            <p style={{ color: '#93c5fd', fontSize: 11, margin: '6px 0' }}>{prospect.marketTier || 'Research prospect'} · {prospect.category}</p>
            <p style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.45 }}>{prospect.fitRationale}</p>
            {prospect.targetUseCase && <p style={{ color: '#a7f3d0', fontSize: 11, lineHeight: 1.4 }}>Potential use: {prospect.targetUseCase}</p>}
            {prospect.suggestedOffer && <p style={{ color: '#bfdbfe', fontSize: 11, lineHeight: 1.4 }}>Offer hypothesis: {prospect.suggestedOffer}</p>}
            {prospect.sourceEvidence && <p style={{ color: '#94a3b8', fontSize: 11, lineHeight: 1.4 }}>Evidence: {prospect.sourceEvidence}</p>}
            <p style={{ color: '#fbbf24', fontSize: 11, lineHeight: 1.4 }}>{prospect.caveat}</p>
            {prospect.phone && <div style={{ color: '#a8b6ca', fontSize: 11 }}>Public listing phone: {prospect.phone}</div>}
            {prospect.address && <div style={{ color: '#8291a7', fontSize: 10, marginTop: 3 }}>{prospect.address}</div>}
            {prospect.website && <div style={{ marginTop: 8, fontSize: 11 }}><a href={prospect.website} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Official company website</a></div>}
            {prospect.sourceUrl && <div style={{ marginTop: 4, fontSize: 11 }}><a href={prospect.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Evidence source</a></div>}
            {prospect.inPipeline ? <span style={{ display: 'inline-block', marginTop: 10, color: '#86efac', fontSize: 12 }}>Already in pipeline</span> : <button onClick={() => void importWeatherProspect(prospect)} disabled={Boolean(weatherImportBusy)} style={{ marginTop: 10, padding: '8px 10px', background: '#0f766e', color: 'white', border: 0, borderRadius: 6 }}>{weatherImportBusy === prospect.id ? 'Adding…' : 'Add researched prospect'}</button>}
          </article>)}
        </div>
        {weatherImportMessage && <p role="status" style={{ color: '#bbf7d0', fontSize: 12 }}>{weatherImportMessage}</p>}
        <h3 style={{ margin: '18px 0 8px' }}>Opted-in buyer inquiry queue ({buyerBoard.inquiries.length})</h3>
        {buyerBoard.inquiries.length === 0 ? <p style={{ color: '#94a3b8' }}>No consented buyer inquiries are currently available. Anonymous marketplace searches are counted separately and are not treated as contacts.</p> :
          <div style={{ display: 'grid', gap: 10 }}>
            {buyerBoard.inquiries.map(inquiry => <article key={inquiry.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 9, padding: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                <div><strong>{inquiry.companyName || 'Company not supplied'}</strong><div style={{ color: '#93a4bd', fontSize: 12, marginTop: 3 }}>{inquiry.buyerName || 'Buyer name not supplied'} · {inquiry.buyerEmail}</div></div>
                <div style={{ textAlign: 'right' }}><strong style={{ fontSize: 22 }}>{inquiry.score}/100</strong><div style={{ color: inquiry.tier === 'A' ? '#86efac' : inquiry.tier === 'B' ? '#fbbf24' : '#93a4bd', fontSize: 11 }}>TIER {inquiry.tier} · {inquiry.qualificationStatus.replaceAll('_', ' ')}</div></div>
              </div>
              <p style={{ color: '#cbd5e1', fontSize: 13, margin: '8px 0' }}>Interest: {inquiry.interest || 'Not supplied'} · Category: {inquiry.category || 'Not supplied'}</p>\n              <p style={{ color: '#a7f3d0', fontSize: 13, margin: '6px 0' }}>Buyer-stated budget: <strong>{buyerBudgetLabel(inquiry.message)}</strong></p>
              {inquiry.message && <p style={{ color: '#a8b6ca', fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{inquiry.message}</p>}
              {inquiry.qualificationStatus === 'INTERNAL_OR_TEST_RECORD'
                ? <div style={{ color: '#fbbf24', fontSize: 11 }}>Internal/self inquiry — excluded from buyer counts and must not be contacted.</div>
                : <div style={{ color: inquiry.contactPermitted ? '#86efac' : '#fbbf24', fontSize: 11 }}>{inquiry.contactPermitted ? 'Contact permission recorded' : 'Not eligible for contact pipeline'}: {new Date(inquiry.contactConsentAt || inquiry.createdAt).toLocaleDateString()}</div>}
              <div style={{ color: '#93a4bd', fontSize: 11, marginTop: 6 }}>Scoring evidence: {inquiry.factors.join(' · ') || 'Limited submitted information'}</div>
              {inquiry.gaps.length > 0 && <div style={{ color: '#fbbf24', fontSize: 11, marginTop: 5 }}>Qualification gaps: {inquiry.gaps.join(' · ')}</div>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                {inquiry.linkedLead ? <span style={{ color: inquiry.contactPermitted ? '#86efac' : '#fbbf24', fontSize: 12 }}>{inquiry.contactPermitted ? 'Already in pipeline' : 'Internal/test record in CRM'} · {inquiry.linkedLead.stage}</span> :
                  <button onClick={() => void importBuyerInquiry(inquiry)} disabled={Boolean(buyerConvertBusy) || !inquiry.contactPermitted} style={{ padding: '8px 11px', background: inquiry.contactPermitted ? '#0f766e' : '#475569', color: 'white', border: 0, borderRadius: 6 }}>{buyerConvertBusy === inquiry.id ? 'Adding…' : inquiry.contactPermitted ? 'Add to sales pipeline' : 'Not eligible for contact'}</button>}
                <span style={{ color: '#93a4bd', fontSize: 11 }}>Submitted {new Date(inquiry.createdAt).toLocaleDateString()}</span>
              </div>
            </article>)}
          </div>}
        {buyerBoardMessage && <p role="status" style={{ color: '#bbf7d0', background: '#123329', borderRadius: 7, padding: 10 }}>{buyerBoardMessage}</p>}
        {buyerBoardError && <p role="alert" style={{ color: '#fecaca', background: '#451a1a', borderRadius: 7, padding: 10 }}>{buyerBoardError}</p>}
        <p style={{ color: '#8291a7', fontSize: 11, marginBottom: 0 }}>Scoring rubric: explicit contact permission 25, valid email 20, company 10, buyer name 5, selected interest 15, specific message 10, category 5, stated budget range 10. Tier A 80+, B 60–79, C below 60. This is a triage score only. No automatic outreach, stage changes, discounts, offers, or payments.</p>
      </section>}
      {buyerBoardError && !buyerBoard && <p role="alert" style={{ color: '#fecaca' }}>{buyerBoardError}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 10, margin: '22px 0' }}>
        {stages.map(stage => <div key={stage} style={{ background: '#111c2e', border: '1px solid #26364d', borderRadius: 10, padding: 14 }}>
          <div style={{ color: '#93a4bd', fontSize: 11 }}>{stage}</div><strong style={{ fontSize: 24 }}>{counts[stage] ?? 0}</strong>
        </div>)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        <button onClick={importSuppliers} disabled={busy} style={{ padding: '11px 14px', border: 0, borderRadius: 8, background: '#2563eb', color: 'white' }}>Import saved USAspending suppliers</button>
        <button onClick={() => void load()} style={{ padding: '11px 14px', border: '1px solid #334155', borderRadius: 8, background: '#172033', color: 'white' }}>Refresh</button>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search company" style={{ flex: '1 1 200px', padding: 11, borderRadius: 8, background: '#111a2b', color: 'white', border: '1px solid #334155' }} />
      </div>
      <form onSubmit={addLead} style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
        <input value={companyName} onChange={e => setCompanyName(e.target.value)} placeholder="Add a company lead" required minLength={2} style={{ flex: 1, padding: 11, borderRadius: 8, background: '#111a2b', color: 'white', border: '1px solid #334155' }} />
        <button disabled={busy} style={{ padding: '11px 16px', border: 0, borderRadius: 8, background: '#0f766e', color: 'white' }}>Add lead</button>
      </form>
      {message && <p role="status" style={{ color: '#bbf7d0' }}>{message}</p>}
      {error && <p role="alert" style={{ color: '#fecaca' }}>{error}</p>}
      {draft && <section aria-label="AI sales draft" style={{ background: '#142238', border: '1px solid #2563eb', borderRadius: 10, padding: 16, margin: '14px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><strong>AI sales draft · {leads.find(l => l.id === draftLead)?.companyName || 'Lead'}</strong><span style={{ color: draft.sendStatus === 'SENT' ? '#86efac' : '#fbbf24', fontSize: 12 }}>{draft.sendStatus === 'SENT' ? 'SENT' : 'DRAFT ONLY · NOT SENT'}</span></div>
        <p style={{ marginBottom: 6, color: '#9fb0c7', fontSize: 12 }}>Subject</p><p>{draft.subject}</p>
        <p style={{ marginBottom: 6, color: '#9fb0c7', fontSize: 12 }}>Email draft</p><pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', lineHeight: 1.5 }}>{draft.emailBody}</pre>
        {draft.rationale && <p style={{ color: '#b8c6d9', fontSize: 13 }}>Why this approach: {draft.rationale}</p>}
        {draft.missingInformation.length > 0 && <p style={{ color: '#fbbf24', fontSize: 13 }}>Verify before sending: {draft.missingInformation.join('; ')}</p>}
        <p style={{ color: '#93c5fd', fontSize: 13 }}>Next step: {draft.suggestedNextStep}</p>
        <button onClick={() => { void navigator.clipboard.writeText(`Subject: ${draft.subject}\\n\\n${draft.emailBody}`); }} style={{ padding: '9px 12px', background: '#0f766e', color: 'white', border: 0, borderRadius: 6 }}>Copy draft</button>
        {draft.sendStatus !== 'SENT' && <div style={{ marginTop: 14, padding: 12, border: '1px solid #475569', borderRadius: 8 }}>
          <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.5 }}>
            <input type="checkbox" checked={sendApproval} onChange={e => setSendApproval(e.target.checked)} />
            I reviewed this exact message, independently verified the recipient&apos;s business email and relevance, and confirm this is not a public job or government solicitation contact.
          </label>
          <p style={{ color: '#94a3b8', fontSize: 12 }}>One recipient at a time; maximum 5 send attempts per day and one message per address every 30 days. The sender&apos;s physical business address and unsubscribe footer are mandatory. Opt-outs are suppressed.</p>
          <button onClick={() => void sendDraftEmail()} disabled={!gmailStatus.connected || !sendApproval || sendBusy || !leads.find(l => l.id === draftLead)?.email} style={{ marginTop: 8, padding: '9px 12px', background: '#1d4ed8', color: 'white', border: 0, borderRadius: 6, opacity: (!gmailStatus.connected || !sendApproval || sendBusy) ? 0.5 : 1 }}>{sendBusy ? 'Sending…' : 'Send approved email'}</button>
          {!gmailStatus.connected && <span style={{ marginLeft: 8, color: '#fbbf24', fontSize: 12 }}>Connect Gmail first.</span>}
        </div>}
        <button onClick={() => { setDraft(null); setSendApproval(false); }} style={{ padding: '9px 12px', marginLeft: 8, background: '#334155', color: 'white', border: 0, borderRadius: 6 }}>Close</button>
      </section>}

      {closePlan && <section aria-label="AI deal close plan" style={{ background: '#182638', border: '1px solid #0f766e', borderRadius: 10, padding: 16, margin: '14px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><strong>AI deal closer · {leads.find(l => l.id === closePlanLead)?.companyName || 'Lead'}</strong><span style={{ color: '#fbbf24', fontSize: 12 }}>PLAN ONLY · NOT SENT</span></div>
        <p><strong>Readiness:</strong> {closePlan.dealReadiness.replaceAll('_', ' ')}</p>
        <p style={{ color: '#b8c6d9' }}>{closePlan.confidenceNote}</p>
        {closePlan.qualificationGaps.length > 0 && <><strong>What we still need to learn</strong><ul>{closePlan.qualificationGaps.map((item, i) => <li key={i}>{item}</li>)}</ul></>}
        {closePlan.likelyObjections.length > 0 && <><strong>Possible objections and grounded responses</strong>{closePlan.likelyObjections.map((item, i) => <div key={i} style={{ margin: '8px 0', padding: 10, background: '#101a2b', borderRadius: 7 }}><strong>{item.objection}</strong><p style={{ marginBottom: 0, color: '#b8c6d9' }}>{item.evidenceBasedResponse}</p></div>)}</>}
        {closePlan.closingPlan.length > 0 && <><strong>Closing steps</strong><ol>{closePlan.closingPlan.map((item, i) => <li key={i}>{item}</li>)}</ol></>}
        <p><strong>Next best action:</strong> {closePlan.nextBestAction}</p>
        {closePlan.suggestedCloseMessage && <><strong>Suggested message</strong><pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', lineHeight: 1.5 }}>{closePlan.suggestedCloseMessage}</pre><button onClick={() => { void navigator.clipboard.writeText(closePlan.suggestedCloseMessage); }} style={{ padding: '9px 12px', background: '#0f766e', color: 'white', border: 0, borderRadius: 6 }}>Copy suggested message</button></>}
        <button onClick={() => setClosePlan(null)} style={{ padding: '9px 12px', marginLeft: 8, background: '#334155', color: 'white', border: 0, borderRadius: 6 }}>Close</button>
      </section>}
      <section style={{ border: '1px solid #26364d', borderRadius: 12, overflow: 'hidden', background: '#101a2b' }}>
        <div style={{ padding: 14, borderBottom: '1px solid #26364d' }}>Lead records ({leads.length})</div>
        {leads.length === 0 ? <p style={{ padding: 18, color: '#94a3b8' }}>No leads yet. Fetch federal award records in Supplier Research, then import them here.</p> :
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 1040, borderCollapse: 'collapse' }}>
            <thead><tr style={{ textAlign: 'left', color: '#93a4bd' }}>{['Company / opportunity details','Award amount (not revenue)','Expected deal value','Margin','Predicted profit','Contact details','Priority score','Stage','Next follow-up','AI sales','AI deal closer'].map(x => <th key={x} style={{ padding: 12 }}>{x}</th>)}</tr></thead>
            <tbody>{leads.map(lead => <tr key={lead.id}>
              <td style={{ padding: 12, borderTop: '1px solid #26364d', minWidth: 260 }}><strong>{lead.companyName}</strong><div style={{ fontSize: 10, letterSpacing: 1, color: '#93c5fd', marginTop: 4 }}>{lead.source === 'Remote OK' ? 'PUBLIC JOB OPPORTUNITY' : lead.source === 'SAM.gov' ? 'GOVERNMENT SOLICITATION' : 'SUPPLIER RESEARCH RECORD'}</div><div style={{ fontSize: 12, color: '#93a4bd', marginTop: 4 }}>{lead.description || 'No additional award details supplied.'}</div><div style={{ fontSize: 11, color: '#8291a7', marginTop: 4 }}>Source: {lead.source} · Record: {lead.sourceRecordId || 'not supplied'}</div></td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d', whiteSpace: 'nowrap' }}>{money(lead.awardAmount)}</td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}>
                {isWorkOpportunity(lead.source) ? <span style={{ color: '#93a4bd', fontSize: 12 }}>Not applicable to work listings</span> :
                  <input aria-label={`Expected deal value for ${lead.companyName}`} type="number" min="0" step="0.01"
                    defaultValue={lead.expectedDealValueCents == null ? '' : (lead.expectedDealValueCents / 100).toFixed(2)}
                    onBlur={e => { if (e.target.value !== (lead.expectedDealValueCents == null ? '' : (lead.expectedDealValueCents / 100).toFixed(2))) void saveForecast(lead, 'expectedDealValueCents', e.target.value); }}
                    placeholder="Enter value" style={{ width: 120, padding: 7, background: '#172033', color: 'white', border: '1px solid #334155', borderRadius: 6 }} />}
              </td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}>
                {isWorkOpportunity(lead.source) ? <span style={{ color: '#93a4bd', fontSize: 12 }}>Not applicable</span> :
                  <><input aria-label={`Marketplace margin percentage for ${lead.companyName}`} type="number" min="0" max="100" step="0.5"
                    defaultValue={String(lead.expectedMarginPercent ?? 20)}
                    onBlur={e => { if (Number(e.target.value) !== (lead.expectedMarginPercent ?? 20)) void saveForecast(lead, 'expectedMarginPercent', e.target.value); }}
                    style={{ width: 76, padding: 7, background: '#172033', color: 'white', border: '1px solid #334155', borderRadius: 6 }} />%</>}
              </td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d', whiteSpace: 'nowrap' }}>
                {isWorkOpportunity(lead.source) ? <span style={{ color: '#93a4bd', fontSize: 12 }}>Not a sales forecast</span> :
                  lead.predictedProfitCents == null ? <span style={{ color: '#fbbf24' }}>Add deal estimate</span> :
                    <><strong>{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(lead.predictedProfitCents / 100)}</strong>
                      <div style={{ fontSize: 11, color: '#93a4bd' }}>{lead.closeProbabilityPercent}% stage probability</div></>}
              </td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d', minWidth: 180 }}>{lead.source === 'Remote OK' || lead.source === 'SAM.gov' ? (() => { try { const url = new URL(lead.website || ''); const allowed = lead.source === 'Remote OK' ? ['remoteok.com', 'www.remoteok.com'] : ['sam.gov', 'www.sam.gov']; return url.protocol === 'https:' && allowed.includes(url.hostname) ? <a href={url.toString()} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>View original opportunity</a> : <span style={{ color: '#fbbf24' }}>Original listing link unavailable</span>; } catch { return <span style={{ color: '#fbbf24' }}>Original listing link unavailable</span>; } })() : lead.email ? <a href={`mailto:${lead.email}`} style={{ color: '#93c5fd' }}>{lead.email}</a> : lead.website ? <a href={lead.website} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Company website</a> : lead.contactName ? <span>{lead.contactName}</span> : <span style={{ color: '#fbbf24' }}>Not provided by source</span>}</td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d', minWidth: 180 }}><strong>{lead.score}/100</strong><div style={{ color: '#93a4bd', fontSize: 11, marginTop: 4 }}>{(lead.priorityReasons || []).slice(0, 3).join(' · ')}</div>{lead.priorityBlockers?.length ? <div style={{ color: '#fbbf24', fontSize: 11, marginTop: 4 }}>{lead.priorityBlockers.slice(0, 2).join(' · ')}</div> : null}</td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}><select value={lead.stage} onChange={e => void changeStage(lead,e.target.value)} style={{ padding: 8, background: '#172033', color: 'white', border: '1px solid #334155', borderRadius: 6 }}>{stages.map(s => <option key={s} value={s}>{s}</option>)}</select></td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}><input aria-label={`Follow-up date for ${lead.companyName}`} type="date" value={lead.nextFollowUpAt ? lead.nextFollowUpAt.slice(0,10) : ''} onChange={e => void changeFollowUp(lead,e.target.value)} style={{ padding: 7, background: '#172033', color: 'white', border: '1px solid #334155', borderRadius: 6 }} /></td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}>{isWorkOpportunity(lead.source) ? <span style={{ color: '#93a4bd', fontSize: 12 }}>Use official application process</span> : <button onClick={() => void createAiDraft(lead)} disabled={Boolean(draftBusy)} style={{ padding: '8px 10px', background: '#1d4ed8', color: 'white', border: 0, borderRadius: 6, cursor: 'pointer' }}>{draftBusy === lead.id ? 'Drafting…' : 'Create AI draft'}</button>}</td>
              <td style={{ padding: 12, borderTop: '1px solid #26364d' }}>{isWorkOpportunity(lead.source) ? <span style={{ color: '#93a4bd', fontSize: 12 }}>Not a sales prospect</span> : <button onClick={() => void createClosePlan(lead)} disabled={Boolean(closeBusy)} style={{ padding: '8px 10px', background: '#0f766e', color: 'white', border: 0, borderRadius: 6, cursor: 'pointer' }}>{closeBusy === lead.id ? 'Planning…' : 'Build close plan'}</button>}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
      <p style={{ color: '#8291a7', fontSize: 12, marginTop: 14 }}>Forecast formula: expected deal value × editable marketplace margin × stage close probability (NEW 5%, QUALIFIED 15%, CONTACTED 25%, PROPOSAL 50%, WON 100%, LOST 0%). The 20% margin is an editable planning assumption, not a verified historical margin. Lead priority reflects record completeness and contactability, not conversion probability. Forecasts are not actual revenue or profit. Government award amounts are shown separately and never used as deal values. Payment and checkout remain disabled until source rights are cleared and verified Stripe processing is tested.</p>
    </div>
  </main>;
}
