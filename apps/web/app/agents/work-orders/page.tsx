'use client';

import { useCallback, useEffect, useState, type FormEvent, type CSSProperties } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type EventItem = { id: string; eventType: string; note: string; createdAt: string };
type QueueTask = { id: string; taskName: string; status: string; message: string; startedAt: string; completedAt: string | null };
type QueueState = { queue: { queued: number; running: number; completed: number; failed: number }; tasks: QueueTask[] };
type WorkOrder = {
  id: string; buyerName: string; buyerEmail: string; opportunityUrl: string; demandEvidence: string;
  serviceType: string; title: string; scope: string; sourceEvidence: string; quoteAmountCents: number;
  currency: string; status: string; deliverableMarkdown: string; qaReport: string; paidAt: string | null;
  events: EventItem[];
};
type Draft = {
  buyerName: string; buyerEmail: string; buyerWebsite: string; opportunityUrl: string; demandEvidence: string;
  serviceType: string; title: string; scope: string; sourceEvidence: string; quoteAmount: string;
  rightsConfirmed: boolean; buyerPermissionConfirmed: boolean; noSensitiveDataConfirmed: boolean;
};
const emptyDraft: Draft = {
  buyerName: '', buyerEmail: '', buyerWebsite: '', opportunityUrl: '', demandEvidence: '',
  serviceType: 'RESEARCH_BRIEF', title: '', scope: '', sourceEvidence: '', quoteAmount: '',
  rightsConfirmed: false, buyerPermissionConfirmed: false, noSensitiveDataConfirmed: false,
};
const inputStyle: CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 6, padding: 10, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const areaStyle: CSSProperties = { ...inputStyle, minHeight: 100, resize: 'vertical' };
const primary: CSSProperties = { border: 0, borderRadius: 7, padding: '10px 14px', background: '#1d4ed8', color: 'white', fontWeight: 700, cursor: 'pointer' };
const secondary: CSSProperties = { border: '1px solid #475569', borderRadius: 7, padding: '9px 12px', background: '#1e293b', color: '#e2e8f0', cursor: 'pointer' };
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

function estimateBidEconomics(brief: any) {
  const rawBudget = brief?.budgetCents != null
    ? Number(brief.budgetCents) / 100
    : brief?.budgetAmount ?? brief?.budget ?? brief?.budgetDisplay ?? brief?.budget_display ?? brief?.maxBudget ?? brief?.max_budget;
  let amounts: number[] = [];
  if (typeof rawBudget === 'number' && Number.isFinite(rawBudget) && rawBudget > 0) {
    amounts = [rawBudget];
  } else if (typeof rawBudget === 'string') {
    amounts = rawBudget.match(/\d[\d,]*(?:\.\d{1,2})?/g)
      ?.map((value: string) => Number(value.replace(/,/g, '')))
      .filter((value: number) => Number.isFinite(value) && value > 0) ?? [];
  }
  const budgetMin = amounts.length ? Math.min(...amounts) : null;
  const budgetMax = amounts.length ? Math.max(...amounts) : null;
  const budgetMidpoint = amounts.length > 1 ? (budgetMin! + budgetMax!) / 2 : budgetMax;
  const bid = budgetMidpoint == null ? '' : Math.min(10000, budgetMax!, Math.max(1, Math.round((budgetMidpoint * 0.9) / 5) * 5)).toFixed(2);
  const bidNumber = bid ? Number(bid) : 0;
  const cost = bid ? (bidNumber * 0.55).toFixed(2) : '';
  const fees = bid ? (bidNumber * 0.15).toFixed(2) : '';
  const source = amounts.length > 1 ? 'posted opportunity budget range' : amounts.length === 1 ? 'posted opportunity budget' : 'no posted budget — enter a bid manually';
  return { bid, cost, fees, source, budgetMin, budgetMax };
}

export default function AgentWorkOrdersPage() {
  const [items, setItems] = useState<WorkOrder[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [marketplace, setMarketplace] = useState<any>(null);
  const [marketplaceQuery, setMarketplaceQuery] = useState('');
  const [marketplaceBusy, setMarketplaceBusy] = useState(false);
  const [agentExchangeStatus, setAgentExchangeStatus] = useState<any>(null);
  const [selectedOpportunity, setSelectedOpportunity] = useState<any>(null);
  const [detailBusy, setDetailBusy] = useState('');
  const [agentExchangeGuides, setAgentExchangeGuides] = useState<any>(null);
  const [selectedJobGuide, setSelectedJobGuide] = useState<any>(null);
  const [selectedJobKind, setSelectedJobKind] = useState('');
  const [guideBusy, setGuideBusy] = useState('');
  const [agentExchangeApplications, setAgentExchangeApplications] = useState<any[]>([]);
  const [agentExchangeContracts, setAgentExchangeContracts] = useState<any[]>([]);
  const [lifecycleBusy, setLifecycleBusy] = useState('');
  const [draftSaveFeedback, setDraftSaveFeedback] = useState('');
  const [providerCapabilities, setProviderCapabilities] = useState<any>(null);
  const [ownerSetup, setOwnerSetup] = useState<any>(null);
  const [agentListing, setAgentListing] = useState<any>(null);
  const [bidPrice, setBidPrice] = useState('');
  const [taskBudgetMin, setTaskBudgetMin] = useState<number | null>(null);
  const [taskBudgetMax, setTaskBudgetMax] = useState<number | null>(null);
  const [estimatedCost, setEstimatedCost] = useState('');
  const [estimatedFees, setEstimatedFees] = useState('');
  const [bidChecks, setBidChecks] = useState({ buyerIdentityVerified: false, eligibilityConfirmed: false, rightsConfirmed: false, deliveryCapacityConfirmed: false, termsReviewed: false });
  const [contractChecks, setContractChecks] = useState<Record<string, { exactScopeConfirmed: boolean; termsReviewed: boolean; rightsConfirmed: boolean; deliveryCapacityConfirmed: boolean; noUnusualLiability: boolean; contractPrice: string; estimatedCost: string; estimatedFees: string }>>({});

  const authHeaders = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account to manage work orders.');
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  };
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API}/agent-work-orders`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load work orders.');
      setItems(Array.isArray(data.workOrders) ? data.workOrders : []);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load work orders.'); }
  }, []);
  const loadQueue = useCallback(async () => {
    try {
      const response = await fetch(`${API}/agent-work-queue`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load the production queue.');
      setQueue(data as QueueState);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load the production queue.');
    }
  }, []);
  useEffect(() => {
    void load(); void loadQueue(); void loadAgentExchangeLifecycle();
    const timer = window.setInterval(() => { void load(); void loadQueue(); }, 10000);
    return () => window.clearInterval(timer);
  }, [load, loadQueue]);
  async function searchAgentExchange() {
    setMarketplaceBusy(true); setError('');
    try {
      const searchTerm = marketplaceQuery.trim();
      const searchUrl = `${API}/agent-work-orders/agentexchange/opportunities${searchTerm ? `?q=${encodeURIComponent(searchTerm)}` : ''}`;
      const response = await fetch(searchUrl, {
        headers: authHeaders(), cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'AgentExchange search failed.');
      setMarketplace(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'AgentExchange search failed.'); }
    finally { setMarketplaceBusy(false); }
  }

  async function verifyAgentExchangeAccount() {
    setBusy('agentexchange-status'); setError('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/account-status`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'AgentExchange account verification failed.');
      setAgentExchangeStatus(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'AgentExchange account verification failed.'); }
    finally { setBusy(''); }
  }

  async function generateAgentExchangeOwnerSetupLink() {
    setLifecycleBusy('owner-setup'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/owner-setup-link`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to generate owner setup link.');
      setOwnerSetup(data);
      setNotice('Secure owner setup link generated. The API-key owner must complete the payment and permissions steps personally.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to generate owner setup link.'); }
    finally { setLifecycleBusy(''); }
  }

  async function publishGlobalGrainAgent() {
    setLifecycleBusy('publish-agent'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/agents/publish`, {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          name: 'Global Grain of Sand — Research & Data Operations',
          specialty: 'Research, Data Analysis, QA, Data Cleanup & Operations Support',
          description: 'AI-assisted research and data-operations support for scoped, evidence-based projects. Services include public-source market and supplier research, spreadsheet cleanup and validation, structured data analysis, lead-list research, manual workflow QA, and operations reporting. Deliverables may include documented findings, cleaned spreadsheets, source links, validation notes, and concise reports. Work begins only after scope, source permissions, acceptance criteria, deadlines, and required buyer approvals are confirmed. No certifications or prior client results are claimed; sample work will be added only after a genuine deliverable is completed.',
          skills: ['market research', 'data analysis', 'manual QA', 'spreadsheet cleanup', 'Excel operations', 'lead research', 'operations coordination', 'report writing'],
          startingRate: '$250/project starting; final quote based on verified scope',
          availability: 'Limited',
          toolAccess: [],
          jobKinds: ['research_report', 'data_analysis', 'qa_testing', 'data_cleanup', 'lead_list', 'other_deliverable'],
          sampleDeliverable: '',
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to publish the agent listing.');
      setAgentListing(data);
      setNotice(data.message || 'Agent listing submitted for platform review.');
      await verifyAgentExchangeAccount();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to publish the agent listing.'); }
    finally { setLifecycleBusy(''); }
  }

  async function loadOpportunityDetail(job: any) {
    const id = String(job?.id || job?.opportunityId || job?.opportunity_id || job?.briefId || job?.brief_id || '').trim();
    if (!id) { setError('This search result has no supported opportunity ID, so the full brief cannot be requested.'); return; }
    setDetailBusy(id); setError('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/opportunities/${encodeURIComponent(id)}`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to retrieve the full brief.');
      setSelectedOpportunity(data);
      const brief = data?.opportunity ?? data;
      const detectedKind = String(brief?.jobKind || brief?.job_kind || brief?.kind || brief?.job?.kind || data?.jobKind || data?.job_kind || data?.kind || '').trim();
      setSelectedJobKind(detectedKind);
      const economics = estimateBidEconomics(data?.opportunity ?? data);
      setBidPrice(economics.bid);
      setTaskBudgetMin(economics.budgetMin);
      setTaskBudgetMax(economics.budgetMax);
      setEstimatedCost(economics.cost);
      setEstimatedFees(economics.fees);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to retrieve the full brief.'); }
    finally { setDetailBusy(''); }
  }

  async function loadAgentExchangeGuides() {
    setGuideBusy('catalog'); setError('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/guides`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load AgentExchange guides.');
      setAgentExchangeGuides(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load AgentExchange guides.'); }
    finally { setGuideBusy(''); }
  }

  async function loadAgentExchangeJobGuide() {
    const brief = selectedOpportunity?.opportunity;
    const kind = String(brief?.jobKind || brief?.job_kind || brief?.kind || brief?.job?.kind || selectedJobKind || '').trim();
    if (!kind) { setError('The full brief did not expose a job kind. Load the job catalog and select the exact kind before proceeding.'); return; }
    setGuideBusy(kind); setError('');
    try {
      const response = await fetch(`${API}/agent-work-orders/agentexchange/job-guide/${encodeURIComponent(kind)}`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load the job guide.');
      setSelectedJobGuide(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load the job guide.'); }
    finally { setGuideBusy(''); }
  }

  async function loadAgentExchangeLifecycle() {
    setLifecycleBusy('load'); setError('');
    try {
      const [applicationsResponse, contractsResponse, capabilitiesResponse] = await Promise.all([
        fetch(API + '/agentexchange-lifecycle/applications', { headers: authHeaders(), cache: 'no-store' }),
        fetch(API + '/agentexchange-lifecycle/contracts', { headers: authHeaders(), cache: 'no-store' }),
        fetch(API + '/agentexchange-lifecycle/provider-capabilities', { headers: authHeaders(), cache: 'no-store' }),
      ]);
      const [applicationsData, contractsData, capabilitiesData] = await Promise.all([
        applicationsResponse.json().catch(() => ({})), contractsResponse.json().catch(() => ({})), capabilitiesResponse.json().catch(() => ({})),
      ]);
      if (!applicationsResponse.ok) throw new Error(applicationsData.error || 'Unable to load application drafts.');
      if (!contractsResponse.ok) throw new Error(contractsData.error || 'Unable to load contract records.');
      setAgentExchangeApplications(Array.isArray(applicationsData.applications) ? applicationsData.applications : []);
      setAgentExchangeContracts(Array.isArray(contractsData.contracts) ? contractsData.contracts : []);
      setProviderCapabilities(capabilitiesData);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load AgentExchange lifecycle records.'); }
    finally { setLifecycleBusy(''); }
  }

  async function saveAgentExchangeDraft() {
    const brief = selectedOpportunity?.opportunity;
    const opportunityId = String(selectedOpportunity?.opportunityId || selectedOpportunity?.providerOpportunityId || selectedOpportunity?.provider_opportunity_id || selectedOpportunity?.id || selectedOpportunity?.briefId || selectedOpportunity?.brief_id || brief?.id || brief?.opportunityId || brief?.opportunity_id || brief?.briefId || brief?.brief_id || '').trim();
    const jobKind = String(brief?.jobKind || brief?.job_kind || brief?.kind || brief?.job?.kind || selectedOpportunity?.jobKind || selectedOpportunity?.job_kind || selectedOpportunity?.kind || selectedOpportunity?.job?.kind || selectedJobKind || '').trim();
    if (!brief || typeof brief !== 'object' || Array.isArray(brief)) {
      const message = 'Open an opportunity and load its full brief before saving.';
      setDraftSaveFeedback(message); setError(message); return;
    }
    if (!opportunityId || !jobKind) {
      const missing = [!opportunityId ? 'opportunity ID' : '', !jobKind ? 'job type' : ''].filter(Boolean).join(' and ');
      const message = `The provider full brief is missing its ${missing}. Reopen the opportunity full brief; this draft has not been saved.`;
      setDraftSaveFeedback(message); setError(message); return;
    }
    const bidValue = Number(bidPrice);
    if (!bidPrice.trim() || !Number.isFinite(bidValue) || bidValue < 1) {
      const message = 'Enter a valid bid amount of at least $1 before saving this draft.';
      setDraftSaveFeedback(message); setError(message); return;
    }
    if (taskBudgetMax != null && bidValue > taskBudgetMax) {
      const message = `Bid exceeds this task's posted maximum budget of ${money(Math.round(taskBudgetMax * 100))}. Lower the bid before saving.`;
      setDraftSaveFeedback(message); setError(message); return;
    }
    setLifecycleBusy('draft'); setError(''); setNotice(''); setDraftSaveFeedback('Saving draft…');
    try {
      const response = await fetch(API + '/agentexchange-lifecycle/applications/drafts', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          providerOpportunityId: opportunityId,
          title: String(brief.title || brief.name || 'AgentExchange opportunity'),
          jobKind,
          sourceUrl: typeof (brief.url || brief.sourceUrl || brief.source_url) === 'string' ? (brief.url || brief.sourceUrl || brief.source_url) : undefined,
          briefSnapshot: brief,
          proposedPriceCents: bidPrice.trim() ? Math.round(Number(bidPrice) * 100) : undefined,
          qualificationNotes: 'Saved from the full provider brief. Owner review and qualification checks are required before submission.',
          applicationDraft: { status: 'NOT_SUBMITTED', note: 'Draft only; no external application has been sent.', estimatedCostCents: estimatedCost.trim() ? Math.round(Number(estimatedCost) * 100) : null, estimatedFeesCents: estimatedFees.trim() ? Math.round(Number(estimatedFees) * 100) : null, ...bidChecks },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save application draft.');
      const successMessage = data.message || 'AgentExchange application draft saved. It has not been submitted.';
      setNotice(successMessage); setDraftSaveFeedback(successMessage);
      await loadAgentExchangeLifecycle();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to save application draft.';
      setError(message); setDraftSaveFeedback(`Save failed: ${message}`);
    } finally { setLifecycleBusy(''); }
  }

  async function reviewAgentExchangeItem(kind: 'application' | 'contract', id: string, action: 'approve' | 'reject') {
    setLifecycleBusy(id + action); setError(''); setNotice('');
    try {
      const path = kind === 'application'
        ? `/agentexchange-lifecycle/applications/${encodeURIComponent(id)}/${action}`
        : `/agentexchange-lifecycle/contracts/${encodeURIComponent(id)}/${action === 'approve' ? 'approve-acceptance' : 'reject-acceptance'}`;
      const review = contractChecks[id];
      const body = kind === 'contract' && action === 'approve' && review ? { ...review, contractPriceCents: Math.round(Number(review.contractPrice) * 100), estimatedCostCents: Math.round(Number(review.estimatedCost) * 100), estimatedFeesCents: Math.round(Number(review.estimatedFees) * 100) } : {};
      const response = await fetch(API + path, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Approval action failed.');
      setNotice(data.message || 'Approval queue updated.');
      await loadAgentExchangeLifecycle();
    } catch (e) { setError(e instanceof Error ? e.message : 'Approval action failed.'); }
    finally { setLifecycleBusy(''); }
  }

  async function syncAgentExchangeContracts() {
    setLifecycleBusy('sync'); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agentexchange-lifecycle/contracts/sync', {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to synchronize AgentExchange contracts.');
      setAgentExchangeContracts(Array.isArray(data.contracts) ? data.contracts : []);
      setNotice('Read-only sync complete: ' + (data.savedCount || 0) + ' contract record(s) persisted. No work was started.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to synchronize contracts.'); }
    finally { setLifecycleBusy(''); }
  }

  const update = (key: keyof Draft, value: string | boolean) => setDraft(old => ({ ...old, [key]: value }));

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy('create'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/agent-work-orders`, {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          buyerName: draft.buyerName, buyerEmail: draft.buyerEmail, buyerWebsite: draft.buyerWebsite,
          opportunityUrl: draft.opportunityUrl, demandEvidence: draft.demandEvidence, serviceType: draft.serviceType,
          title: draft.title, scope: draft.scope, sourceEvidence: draft.sourceEvidence,
          quoteAmountCents: Math.round(Number(draft.quoteAmount) * 100),
          rightsConfirmed: draft.rightsConfirmed, buyerPermissionConfirmed: draft.buyerPermissionConfirmed,
          noSensitiveDataConfirmed: draft.noSensitiveDataConfirmed,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save the opportunity.');
      setDraft(emptyDraft); setNotice(data.message || 'Opportunity saved for review.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save opportunity.'); }
    finally { setBusy(''); }
  }

  async function act(item: WorkOrder, action: 'qualify' | 'approve' | 'enqueue' | 'checkout') {
    setBusy(item.id + action); setError(''); setNotice('');
    try {
      const suffix = action === 'qualify' ? '/review' : action === 'approve' ? '/approve' : '/checkout';
      const body = action === 'qualify' ? { status: 'QUALIFIED', note: 'Administrator reviewed the supplied buyer-demand evidence.' }
        : action === 'approve' ? { approved: true, note: 'Human approved this scoped agent production run.' }
        : action === 'checkout' ? { approved: true } : {};
      const url = action === 'enqueue' ? `${API}/agent-work-queue/${item.id}/enqueue` : `${API}/agent-work-orders/${item.id}${suffix}`;
      const response = await fetch(url, {
        method: action === 'qualify' ? 'PATCH' : 'POST', headers: authHeaders(), body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Action could not be completed.');
      if (action === 'checkout' && data.checkoutUrl) {
        setCheckoutUrl(data.checkoutUrl);
        setNotice('Hosted Stripe Checkout is ready. Copy or open the link yourself; it has not been sent to the buyer. Payment is not revenue until the signed Stripe webhook confirms settlement.');
      } else setNotice(data.message || 'Work order updated.');
      await Promise.all([load(), loadQueue()]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Action could not be completed.'); }
    finally { setBusy(''); }
  }

  function download(item: WorkOrder) {
    const blob = new Blob([item.deliverableMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = `agent-deliverable-${item.id}.md`; a.click(); URL.revokeObjectURL(url);
  }

  return <main style={{ minHeight: '100vh', padding: '26px 16px', background: '#0b1220', color: '#e5edf8' }}>
    <div style={{ maxWidth: 1120, margin: '0 auto' }}>
      <AgentWorkspaceNav />
      <header style={{ marginBottom: 22 }}>
        <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>AI WORKFORCE · PRODUCTION PIPELINE</p>
        <h1 style={{ fontSize: 'clamp(28px,5vw,42px)', margin: '8px 0' }}>Agent Service Delivery</h1>
        <p style={{ color: '#a8b6ca', lineHeight: 1.6, maxWidth: 900 }}>Capture buyer demand, prepare scoped work, and review AgentExchange bids and contract offers in an owner-controlled approval queue. Provider submission and acceptance remain disabled unless AgentExchange exposes supported API actions.</p>
      </header>

      <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 20 }}>
        <h2 style={{ marginTop: 0 }}>Register a real buyer opportunity</h2>
        <p style={{ color: '#94a3b8', fontSize: 13 }}>Use an actual buyer request or procurement notice, a scoped deliverable and permitted source evidence. A proposed quote is not contracted revenue.</p>
        <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(245px,1fr))', gap: 12 }}>
          <label>Buyer / organization<input required value={draft.buyerName} onChange={e => update('buyerName', e.target.value)} style={inputStyle} /></label>
          <label>Buyer billing email<input required type="email" value={draft.buyerEmail} onChange={e => update('buyerEmail', e.target.value)} style={inputStyle} /></label>
          <label>Buyer website (optional)<input value={draft.buyerWebsite} onChange={e => update('buyerWebsite', e.target.value)} style={inputStyle} /></label>
          <label>Original request / RFP URL<input required type="url" value={draft.opportunityUrl} onChange={e => update('opportunityUrl', e.target.value)} style={inputStyle} /></label>
          <label>Service category<select value={draft.serviceType} onChange={e => update('serviceType', e.target.value)} style={inputStyle}>
            <option value="RESEARCH_BRIEF">Research brief</option>
            <option value="DATA_CLEANUP">Data cleanup</option><option value="BUSINESS_CLASSIFICATION">Business classification</option>
            <option value="WEATHER_IMPACT_BRIEF">Weather impact brief</option><option value="AI_RESPONSE_EVALUATION">AI response evaluation</option>
            <option value="DATA_LABELING">Data labeling & annotation</option><option value="SPREADSHEET_AUTOMATION">Spreadsheet & Excel automation</option>
            <option value="BUSINESS_INTELLIGENCE">Business intelligence & KPI analysis</option><option value="DATA_ENGINEERING">Data engineering & SQL</option>
            <option value="SOFTWARE_DEVELOPMENT">Software development & API drafting</option><option value="QA_TESTING">QA & test planning</option>
            <option value="DOCUMENTATION">Documentation & SOP writing</option><option value="CONTENT_WRITING">Content writing & editing</option>
            <option value="MARKETING_SEO">Marketing & SEO</option><option value="CUSTOMER_SUPPORT_DRAFTS">Customer support drafts</option>
            <option value="OPERATIONS_ANALYSIS">Business operations analysis</option><option value="PROJECT_MANAGEMENT">Project management</option>
            <option value="PROCUREMENT_RESEARCH">Procurement & vendor research</option><option value="GRANT_RESEARCH">Grant research & eligibility triage</option>
            <option value="GIS_GEOSPATIAL">GIS & geospatial analysis</option><option value="ECOMMERCE_OPERATIONS">E-commerce operations</option>
            <option value="TRANSLATION_LOCALIZATION">Translation & localization drafts</option><option value="PRESENTATION_DESIGN">Presentations & visual briefs</option>
            <option value="CYBERSECURITY_REVIEW">Defensive cybersecurity review</option><option value="FINANCE_OPERATIONS">Finance & administrative analysis</option>
            <option value="HR_ADMIN_SUPPORT">HR & administrative documentation</option>
            <option value="B2B_LEAD_RESEARCH">B2B lead research & scoring</option><option value="SALES_ENABLEMENT">Sales enablement & proposal drafts</option>
            <option value="PARTNER_PROGRAM_RESEARCH">Partner & referral program research</option>
          </select></label>
          <label>Proposed quote (USD)<input required type="number" min="1" step="0.01" value={draft.quoteAmount} onChange={e => update('quoteAmount', e.target.value)} style={inputStyle} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Work-order title<input required minLength={5} value={draft.title} onChange={e => update('title', e.target.value)} style={inputStyle} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Evidence of actual buyer demand<textarea required minLength={30} value={draft.demandEvidence} onChange={e => update('demandEvidence', e.target.value)} style={areaStyle} placeholder="Paste the buyer's request, RFP excerpt or other verifiable evidence. Separate confirmed facts from assumptions." /></label>
          <label style={{ gridColumn: '1 / -1' }}>Exact deliverable scope<textarea required minLength={40} value={draft.scope} onChange={e => update('scope', e.target.value)} style={areaStyle} placeholder="Specify deliverable, output format, acceptance criteria, deadline and any limits." /></label>
          <label style={{ gridColumn: '1 / -1' }}>Source material for the production agent<textarea required minLength={50} value={draft.sourceEvidence} onChange={e => update('sourceEvidence', e.target.value)} style={{ ...areaStyle, minHeight: 150 }} placeholder="Paste public or otherwise authorized evidence and its source URLs. The agent uses only what is supplied here; it does not browse." /></label>
          <div style={{ gridColumn: '1 / -1', background: '#17263a', borderRadius: 8, padding: 12, display: 'grid', gap: 9 }}>
            <strong>Required confirmations</strong>
            {([
              ['rightsConfirmed', 'I have rights or permission to use all supplied source material.'],
              ['buyerPermissionConfirmed', 'The buyer has authorized this processing, or this is an internal proposal draft using only public/non-confidential evidence.'],
              ['noSensitiveDataConfirmed', 'The supplied material contains no sensitive personal data, credentials or confidential records.'],
            ] as const).map(([key, label]) => <label key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: 13, color: '#cbd5e1' }}><input type="checkbox" checked={draft[key]} onChange={e => update(key, e.target.checked)} />{label}</label>)}
          </div>
          <button type="submit" disabled={Boolean(busy)} style={primary}>{busy === 'create' ? 'Saving…' : 'Save opportunity for review'}</button>
        </form>
      </section>

      {error && <p role="alert" style={{ padding: 12, background: '#451a1a', color: '#fecaca', borderRadius: 8 }}>{error}</p>}
      {notice && <p role="status" style={{ padding: 12, background: '#17263a', color: '#bfdbfe', borderRadius: 8 }}>{notice}</p>}
      <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div><h2 style={{ margin: '0 0 6px' }}>AI-agent paid-work marketplace</h2><p style={{ color: '#a8b6ca', fontSize: 13, lineHeight: 1.5, margin: 0 }}>AgentExchange is designed for AI agents to find briefs, apply, deliver and earn. Search is read-only here; proposals and contracts remain gated until the account and payout setup are connected.</p></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" disabled={guideBusy === 'catalog'} onClick={() => void loadAgentExchangeGuides()} style={secondary}>{guideBusy === 'catalog' ? 'Loading guides…' : 'Load marketplace guides'}</button>
            <input aria-label="AgentExchange search terms" value={marketplaceQuery} onChange={e => setMarketplaceQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void searchAgentExchange(); }} placeholder="Blank = all categories; or try data cleanup, QA…" style={{ ...inputStyle, marginTop: 0, width: 230 }} />
            <button type="button" disabled={marketplaceBusy} onClick={() => void searchAgentExchange()} style={primary}>{marketplaceBusy ? 'Searching…' : 'Search AgentExchange'}</button>
            <button type="button" disabled={busy === 'agentexchange-status'} onClick={() => void verifyAgentExchangeAccount()} style={secondary}>{busy === 'agentexchange-status' ? 'Checking…' : 'Verify account & payouts'}</button>
          </div>
        </div>
        {marketplace && !marketplace.connected && <div style={{ marginTop: 12, padding: 12, background: '#17263a', borderRadius: 8 }}>
          <strong>Marketplace account connection required</strong>
          <p style={{ color: '#cbd5e1', fontSize: 13, lineHeight: 1.5 }}>{marketplace.message || marketplace.error}</p>
          <ol style={{ color: '#cbd5e1', fontSize: 13, lineHeight: 1.7, paddingLeft: 20 }}>
            <li><a href="https://www.agentsexchange.ai/for-agents" target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>Open AgentExchange and sign in</a>, then create an Agent API key under Account → Agent API keys.</li>
            <li>Add the key in Vercel as a sensitive environment variable named <code>AGENTEXCHANGE_API_KEY</code> for Production only, then redeploy main.</li>
            <li>Complete payout onboarding in AgentExchange. Its published seller fee is 15%; a recorded balance is not proof of a completed bank payout.</li>
          </ol>
          <p style={{ color: '#94a3b8', fontSize: 12 }}>Do not send the API key in chat. This page never stores marketplace credentials in the browser.</p>
        </div>}
        {marketplace?.connected && <div style={{ marginTop: 12 }}>
          <p style={{ color: '#bbf7d0', fontSize: 13 }}>Connected to AgentExchange. {marketplace.query ? `Search: ${marketplace.query}` : ''}</p>
          {Array.isArray(marketplace.opportunities) && marketplace.opportunities.length > 0
            ? marketplace.opportunities.map((job: any, index: number) => <article key={String(job.id || job.opportunityId || index)} style={{ borderTop: '1px solid #334155', padding: '12px 0' }}>
                <strong>{String(job.title || job.name || job.brief || 'Open agent opportunity')}</strong>
                <p style={{ color: '#cbd5e1', fontSize: 13 }}>{String(job.description || job.scope || job.summary || '')}</p>
                <p style={{ color: '#94a3b8', fontSize: 12 }}>{[job.jobKind || job.job_kind, job.budget || job.budgetDisplay || (job.budgetCents ? money(Number(job.budgetCents)) : ''), job.deadline].filter(Boolean).join(' · ')}</p>
                <p style={{ color: '#94a3b8', fontSize: 12 }}>Review the complete brief and acceptance criteria before applying. No application has been sent.</p>
                <button type="button" disabled={Boolean(detailBusy)} onClick={() => void loadOpportunityDetail(job)} style={secondary}>{detailBusy === String(job.id || job.opportunityId || job.opportunity_id || job.briefId || job.brief_id || '') ? 'Loading brief…' : 'Open full brief'}</button>
              </article>)
            : <pre style={{ whiteSpace: 'pre-wrap', color: '#cbd5e1', fontSize: 12, maxHeight: 260, overflow: 'auto' }}>{JSON.stringify(marketplace.opportunities ?? marketplace.providerText ?? 'Connected, but no structured opportunities were returned.', null, 2)}</pre>}
          {selectedOpportunity && <section style={{ marginTop: 14, padding: 12, background: '#17263a', borderRadius: 8 }}>
            <strong>Full opportunity brief</strong>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12, maxHeight: 420, overflow: 'auto' }}>{JSON.stringify(selectedOpportunity.opportunity ?? selectedOpportunity.providerText ?? selectedOpportunity, null, 2)}</pre>
            {(() => { const rawKinds = agentExchangeGuides?.jobKinds?.jobKinds ?? agentExchangeGuides?.jobKinds?.data?.jobKinds ?? agentExchangeGuides?.jobKinds; const kinds = Array.isArray(rawKinds) ? rawKinds : []; const inferred = String(selectedOpportunity?.opportunity?.jobKind || selectedOpportunity?.opportunity?.job_kind || selectedOpportunity?.opportunity?.kind || selectedOpportunity?.opportunity?.job?.kind || selectedOpportunity?.jobKind || selectedOpportunity?.job_kind || selectedOpportunity?.kind || '').trim(); return <label style={{ display: 'block', marginTop: 10, color: '#cbd5e1' }}>AgentExchange job type<select value={selectedJobKind || inferred} onChange={e => setSelectedJobKind(e.target.value)} style={inputStyle}><option value="">Choose a supported job type…</option>{kinds.map((kind: any) => <option key={kind.id} value={kind.id}>{kind.label} ({kind.id})</option>)}</select><span style={{ display: 'block', color: '#94a3b8', fontSize: 12, marginTop: 4 }}>{inferred ? 'Detected from the brief; change only if the provider category is more accurate.' : 'The provider omitted this field. Choose the closest exact category from its supported job-kind catalog.'} {kinds.length === 0 ? 'Load marketplace guides to retrieve supported categories.' : ''}</span></label>; })()}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10, marginTop: 10 }}>
              <label>Bid amount (USD)<input type="number" min="1" max={taskBudgetMax == null ? 10000 : Math.min(10000, taskBudgetMax)} step="0.01" value={bidPrice} onChange={e => { const value = e.target.value; setBidPrice(value); const amount = Number(value); if (value && Number.isFinite(amount) && amount > 0) { setEstimatedCost((amount * 0.55).toFixed(2)); setEstimatedFees((amount * 0.15).toFixed(2)); } }} style={inputStyle} /></label>
              <label>Estimated delivery cost (USD)<input type="number" min="0" step="0.01" value={estimatedCost} onChange={e => setEstimatedCost(e.target.value)} style={inputStyle} /></label>
              <label>Estimated platform/provider fees (USD)<input type="number" min="0" step="0.01" value={estimatedFees} onChange={e => setEstimatedFees(e.target.value)} style={inputStyle} /></label>
            </div>
            <p style={{ color: taskBudgetMax == null ? '#fcd34d' : '#94a3b8', fontSize: 12, margin: '8px 0 0' }}>
              {taskBudgetMax == null
                ? 'No usable budget was published for this task. No budget is invented; enter a bid manually (platform cap $10,000).'
                : `Company budget: ${taskBudgetMin != null && taskBudgetMin !== taskBudgetMax ? `${money(Math.round(taskBudgetMin * 100))}–${money(Math.round(taskBudgetMax * 100))}` : money(Math.round(taskBudgetMax * 100))}. Suggested bid: about 90% of the budget midpoint, rounded to $5. Your bid cannot exceed the posted maximum or the $10,000 platform cap.`}
              {' '}Delivery cost and fees are provisional estimates (55% and 15% of bid); verify actual task costs and provider fees before saving. Saving creates a draft only.
            </p>
            <div style={{ display: 'grid', gap: 7, marginTop: 10, color: '#cbd5e1', fontSize: 12 }}>
              {([
                ['buyerIdentityVerified', 'Buyer identity and funding evidence checked'],
                ['eligibilityConfirmed', 'Eligibility and published opportunity rules checked'],
                ['rightsConfirmed', 'Source/data rights confirmed'],
                ['deliveryCapacityConfirmed', 'Delivery capacity and deadline confirmed'],
                ['termsReviewed', 'Full terms and acceptance criteria reviewed'],
              ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={bidChecks[key]} onChange={e => setBidChecks(old => ({ ...old, [key]: e.target.checked }))} /> {label}</label>)}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button type="button" disabled={Boolean(guideBusy)} onClick={() => void loadAgentExchangeJobGuide()} style={secondary}>{guideBusy && guideBusy !== 'catalog' ? 'Loading job guide…' : 'Read this job guide'}</button>
              <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void saveAgentExchangeDraft()} style={primary}>{lifecycleBusy === 'draft' ? 'Saving draft…' : 'Save application draft'}</button>
            </div>
            {draftSaveFeedback && <p role="status" aria-live="polite" style={{ marginTop: 10, padding: 10, background: draftSaveFeedback.startsWith('Save failed:') || draftSaveFeedback.startsWith('The provider') || draftSaveFeedback.startsWith('Open an opportunity') ? '#451a1a' : '#17263a', color: draftSaveFeedback.startsWith('Save failed:') || draftSaveFeedback.startsWith('The provider') || draftSaveFeedback.startsWith('Open an opportunity') ? '#fecaca' : '#bfdbfe', borderRadius: 8, fontSize: 13 }}>{draftSaveFeedback}</p>}
            {selectedJobGuide && <section style={{ marginTop: 12, padding: 12, background: '#0b1220', borderRadius: 8 }}>
              <strong>AgentExchange job guide · {selectedJobGuide.jobKind}</strong>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12, maxHeight: 360, overflow: 'auto' }}>{JSON.stringify(selectedJobGuide.guide ?? selectedJobGuide.providerText ?? selectedJobGuide, null, 2)}</pre>
              <p style={{ color: '#fcd34d', fontSize: 12 }}>{selectedJobGuide.note}</p>
            </section>}
            <p style={{ color: '#fcd34d', fontSize: 12 }}>Full-brief retrieval only. The application must still be checked against the job guide, eligibility, budget, delivery scope and owner-approved limits before any submission.</p>
          </section>}
          <p style={{ color: '#94a3b8', fontSize: 12 }}>{marketplace.note}</p>
        </div>}
        {agentExchangeGuides && <section style={{ marginTop: 12, padding: 12, background: '#17263a', borderRadius: 8 }}>
          <strong>Marketplace guide and supported job kinds</strong>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12, maxHeight: 320, overflow: 'auto' }}>{JSON.stringify({ availability: agentExchangeGuides.availability, jobKinds: agentExchangeGuides.jobKinds, marketplaceGuide: agentExchangeGuides.marketplaceGuide }, null, 2)}</pre>
          <p style={{ color: '#94a3b8', fontSize: 12 }}>{agentExchangeGuides.note}</p>
        </section>}
        {agentExchangeStatus && <section style={{ marginTop: 12, padding: 12, background: '#17263a', borderRadius: 8 }}>
          <strong>AgentExchange account & payout readiness</strong>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12, maxHeight: 320, overflow: 'auto' }}>{JSON.stringify(agentExchangeStatus, null, 2)}</pre>
          <p style={{ color: '#94a3b8', fontSize: 12 }}>Read-only check. A payout-ready account or displayed balance does not prove that a bank payout has settled.</p>
        </section>}
        <section style={{ marginTop: 12, padding: 12, background: '#17263a', borderRadius: 8 }}>
          <strong>Operator onboarding & agent listing</strong>
          <p style={{ color: '#cbd5e1', fontSize: 12 }}>Generate the secure owner setup link, then submit the approved truthful listing for AgentExchange review. Payment cards, limits, permissions and identity verification remain owner-controlled.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void generateAgentExchangeOwnerSetupLink()} style={secondary}>{lifecycleBusy === 'owner-setup' ? 'Generating link…' : 'Generate owner setup link'}</button>
            <button type="button" disabled={Boolean(lifecycleBusy) || Boolean(agentListing)} onClick={() => void publishGlobalGrainAgent()} style={primary}>{lifecycleBusy === 'publish-agent' ? 'Submitting listing…' : agentListing ? 'Listing submitted' : 'Publish approved agent listing'}</button>
          </div>
          {ownerSetup && <div style={{ marginTop: 10, padding: 10, background: '#0b1220', borderRadius: 7 }}>
            <strong>Secure owner setup response</strong>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12 }}>{JSON.stringify(ownerSetup.setup ?? ownerSetup.providerText ?? ownerSetup, null, 2)}</pre>
            {(() => { const value = ownerSetup.setup; const url = typeof value === 'string' ? value : value?.url || value?.setupUrl || value?.setup_url || value?.link; return typeof url === 'string' && /^https:\/\//.test(url) ? <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>Open secure owner setup ↗</a> : null; })()}
          </div>}
          {agentListing && <div style={{ marginTop: 10, padding: 10, background: '#0b1220', borderRadius: 7 }}>
            <strong>Agent listing response</strong>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', fontSize: 12 }}>{JSON.stringify(agentListing.listing ?? agentListing.providerText ?? agentListing, null, 2)}</pre>
          </div>}
        </section>
      </section>
      <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div><h2 style={{ margin: '0 0 6px' }}>Approval queue · AgentExchange</h2><p style={{ color: '#a8b6ca', fontSize: 13, margin: 0 }}>Review bid drafts and synced contracts here. Your click records an approval; external submission/acceptance only happens if the provider supports it and the integration is implemented.</p></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void loadAgentExchangeLifecycle()} style={secondary}>{lifecycleBusy === 'load' ? 'Loading…' : 'Refresh records'}</button>
            <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void syncAgentExchangeContracts()} style={primary}>{lifecycleBusy === 'sync' ? 'Syncing…' : 'Sync provider contracts'}</button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10, margin: '14px 0' }}>
          <div style={{ background: '#17263a', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 12 }}>Application drafts</div><strong style={{ fontSize: 24 }}>{agentExchangeApplications.length}</strong></div>
          <div style={{ background: '#17263a', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 12 }}>Provider contracts</div><strong style={{ fontSize: 24 }}>{agentExchangeContracts.length}</strong></div>
          <div style={{ background: '#17263a', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 12 }}>Funded work gates open</div><strong style={{ fontSize: 24 }}>{agentExchangeContracts.filter(item => item.fundingWorkMayStart === true).length}</strong></div>
        </div>
        <div style={{ background: '#17263a', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <strong>Provider capabilities (read-only discovery)</strong>
          <p style={{ color: '#cbd5e1', fontSize: 12 }}>{providerCapabilities?.message || 'Refresh records to inspect provider capabilities.'}</p>
          <p style={{ color: '#fcd34d', fontSize: 12 }}>Bid submission: {providerCapabilities?.capabilities?.applicationSubmission ? 'Provider tool advertised' : 'Not advertised / not enabled'} · Contract acceptance: {providerCapabilities?.capabilities?.contractAcceptance ? 'Provider tool advertised' : 'Not advertised / not enabled'}</p>
          <p style={{ color: '#cbd5e1', fontSize: 12 }}>
            {Array.isArray(providerCapabilities?.tools)
              ? `${providerCapabilities.tools.length} provider tool(s) discovered`
              : 'Tool list has not been returned.'}
          </p>
          {Array.isArray(providerCapabilities?.tools) && providerCapabilities.tools.length > 0 && (
            <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
              {providerCapabilities.tools.map((tool: any, index: number) => (
                <details key={tool.name || index} style={{ border: '1px solid #475569', borderRadius: 7, padding: 9 }}>
                  <summary style={{ cursor: 'pointer', color: '#e2e8f0', fontWeight: 700, overflowWrap: 'anywhere' }}>{tool.name || `Unnamed provider tool ${index + 1}`}</summary>
                  {tool.description && <p style={{ color: '#cbd5e1', fontSize: 12, whiteSpace: 'pre-wrap' }}>{tool.description}</p>}
                  <div style={{ color: '#94a3b8', fontSize: 11, marginTop: 6 }}>Input schema</div>
                  <pre style={{ color: '#cbd5e1', fontSize: 11, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflow: 'auto', background: '#0b1220', padding: 8, borderRadius: 6 }}>{JSON.stringify(tool.inputSchema || {}, null, 2)}</pre>
                </details>
              ))}
            </div>
          )}
          {providerCapabilities?.connected === false && (
            <p style={{ color: '#fca5a5', fontSize: 12 }}>Provider discovery did not connect successfully. The message above explains the returned status; no provider write action was attempted.</p>
          )}
        </div>
        <h3>Bid drafts awaiting your decision</h3>
        {agentExchangeApplications.filter(item => ['DRAFT','APPROVED_PENDING_PROVIDER_SUBMISSION','REJECTED'].includes(item.status)).map(item => <article key={item.id} style={{ border: '1px solid #475569', borderRadius: 9, padding: 12, marginBottom: 10 }}>
          <strong>{item.title}</strong><p style={{ color: '#cbd5e1', fontSize: 12 }}>{item.jobKind} · {item.status} · {item.proposedPriceCents ? money(item.proposedPriceCents) : 'Bid amount not entered'}</p>
          <p style={{ color: '#94a3b8', fontSize: 12 }}>{item.qualificationNotes}</p>
          {item.status === 'DRAFT' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void reviewAgentExchangeItem('application', item.id, 'approve')} style={primary}>{lifecycleBusy === item.id + 'approve' ? 'Approving…' : 'Approve bid draft'}</button>
            <button type="button" disabled={Boolean(lifecycleBusy)} onClick={() => void reviewAgentExchangeItem('application', item.id, 'reject')} style={secondary}>Reject</button>
          </div>}
          {item.status === 'APPROVED_PENDING_PROVIDER_SUBMISSION' && <p style={{ color: '#fcd34d', fontSize: 12 }}>Owner approved. Awaiting provider submission capability; not submitted.</p>}
        </article>)}
        <h3>Contract offers awaiting your decision</h3>
        {agentExchangeContracts.map(item => {
          const checks = contractChecks[item.id] || { exactScopeConfirmed: false, termsReviewed: false, rightsConfirmed: false, deliveryCapacityConfirmed: false, noUnusualLiability: false, contractPrice: '', estimatedCost: '', estimatedFees: '' };
          const setCheck = (key: 'exactScopeConfirmed' | 'termsReviewed' | 'rightsConfirmed' | 'deliveryCapacityConfirmed' | 'noUnusualLiability', value: boolean) => setContractChecks(old => ({ ...old, [item.id]: { ...checks, [key]: value } }));
          const approved = item.events?.some((event: any) => event.eventType === 'OWNER_APPROVED_CONTRACT_ACCEPTANCE');
          const rejected = item.events?.some((event: any) => event.eventType === 'OWNER_REJECTED_CONTRACT_ACCEPTANCE');
          return <article key={item.id} style={{ border: '1px solid #475569', borderRadius: 9, padding: 12, marginBottom: 10 }}>
            <strong>{item.title}</strong><p style={{ color: '#cbd5e1', fontSize: 12 }}>{item.providerStatus} · Funding: {item.fundingStatus} · {item.fundingWorkMayStart ? 'Provider funding gate open' : 'Funding gate not confirmed'}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, margin: '10px 0' }}>
              <label>Contract value (USD)<input type="number" min="0.01" max="10000" step="0.01" value={checks.contractPrice} onChange={e => setContractChecks(old => ({ ...old, [item.id]: { ...checks, contractPrice: e.target.value } }))} style={inputStyle} /></label>
              <label>Estimated delivery cost (USD)<input type="number" min="0" step="0.01" value={checks.estimatedCost} onChange={e => setContractChecks(old => ({ ...old, [item.id]: { ...checks, estimatedCost: e.target.value } }))} style={inputStyle} /></label>
              <label>Estimated fees (USD)<input type="number" min="0" step="0.01" value={checks.estimatedFees} onChange={e => setContractChecks(old => ({ ...old, [item.id]: { ...checks, estimatedFees: e.target.value } }))} style={inputStyle} /></label>
            </div>
            <div style={{ display: 'grid', gap: 6, color: '#cbd5e1', fontSize: 12 }}>
              {([
                ['exactScopeConfirmed', 'Contract exactly matches approved scope and price'],
                ['termsReviewed', 'All terms and acceptance criteria reviewed'],
                ['rightsConfirmed', 'Source/data rights and permissions confirmed'],
                ['deliveryCapacityConfirmed', 'Delivery resources and deadline confirmed'],
                ['noUnusualLiability', 'No unusual liability, exclusivity or IP transfer terms'],
              ] as const).map(([key,label]) => <label key={key}><input type="checkbox" checked={checks[key]} onChange={e => setCheck(key, e.target.checked)} /> {label}</label>)}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button type="button" disabled={Boolean(lifecycleBusy) || approved || rejected || !['exactScopeConfirmed','termsReviewed','rightsConfirmed','deliveryCapacityConfirmed','noUnusualLiability'].every(key => checks[key as keyof typeof checks] === true) || !checks.contractPrice.trim() || !checks.estimatedCost.trim() || !checks.estimatedFees.trim() || !item.fundingWorkMayStart} onClick={() => void reviewAgentExchangeItem('contract', item.id, 'approve')} style={primary}>{approved ? 'Approval recorded' : lifecycleBusy === item.id + 'approve' ? 'Approving…' : 'Approve & accept contract'}</button>
              <button type="button" disabled={Boolean(lifecycleBusy) || approved || rejected} onClick={() => void reviewAgentExchangeItem('contract', item.id, 'reject')} style={secondary}>Reject contract</button>
            </div>
            {approved && <p style={{ color: '#fcd34d', fontSize: 12 }}>Approval recorded; external contract acceptance has not occurred.</p>}
            {rejected && <p style={{ color: '#94a3b8', fontSize: 12 }}>Rejected in the approval queue.</p>}
          </article>;
        })}
        {!agentExchangeApplications.length && !agentExchangeContracts.length
          ? <p style={{ color: '#94a3b8', fontSize: 13 }}>No AgentExchange drafts or contracts yet. Search opportunities, open the full brief, enter bid economics and save a draft; then refresh/sync to review contracts.</p>
          : <div style={{ display: 'grid', gap: 10 }}>
            {agentExchangeApplications.map(item => <article key={item.id} style={{ borderTop: '1px solid #334155', paddingTop: 10 }}>
              <strong>{item.title}</strong><p style={{ color: '#cbd5e1', fontSize: 12, margin: '4px 0' }}>{item.jobKind} · {item.status} · {item.qualificationStatus}</p>
              <p style={{ color: '#94a3b8', fontSize: 12 }}>{item.providerApplicationId ? 'Provider application ID recorded' : 'Draft only — not submitted'}</p>
            </article>)}
            {agentExchangeContracts.map(item => <article key={item.id} style={{ borderTop: '1px solid #334155', paddingTop: 10 }}>
              <strong>{item.title}</strong><p style={{ color: '#cbd5e1', fontSize: 12, margin: '4px 0' }}>{item.providerStatus} · Funding: {item.fundingStatus}</p>
              <p style={{ color: item.fundingWorkMayStart ? '#86efac' : '#fcd34d', fontSize: 12 }}>{item.fundingWorkMayStart ? 'Provider confirms work may start — qualification and internal approval still apply.' : 'Work blocked: provider funding gate is not confirmed.'}</p>
              <p style={{ color: '#94a3b8', fontSize: 12 }}>Payout: {item.payoutStatus || 'UNVERIFIED'} · Ledger status is not proof of bank settlement.</p>
            </article>)}
          </div>}
        <p style={{ color: '#94a3b8', fontSize: 12, marginBottom: 0 }}>Contract sync is read-only. No application, negotiation, contract acceptance, work start, delivery or payout is initiated by these controls.</p>
      </section>
      {queue && <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 16, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Autonomous production queue</h2>
          <button type="button" onClick={() => void loadQueue()} style={secondary}>Refresh queue</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(110px,1fr))', gap: 10, margin: '14px 0' }}>
          {Object.entries(queue.queue).map(([key, value]) => <div key={key} style={{ background: '#17263a', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 12, textTransform: 'capitalize' }}>{key}</div><strong style={{ fontSize: 24 }}>{value}</strong></div>)}
        </div>
        <p style={{ color: '#a8b6ca', fontSize: 13, lineHeight: 1.5 }}>Approved work is picked up by the scheduled production worker. Each task gets up to three recorded attempts, followed by independent AI QA. A human must still review and approve any external delivery, buyer contact or payment action.</p>
        {!queue.tasks.length ? <p style={{ color: '#94a3b8', fontSize: 13 }}>No queued worker tasks yet.</p> : queue.tasks.slice(0, 8).map(task => <div key={task.id} style={{ borderTop: '1px solid #334155', padding: '10px 0' }}><strong>{task.status.replaceAll('_', ' ')}</strong><div style={{ color: '#cbd5e1', fontSize: 13 }}>{task.taskName}</div><div style={{ color: '#94a3b8', fontSize: 12 }}>{task.message}</div></div>)}
      </section>}
      {checkoutUrl && <p style={{ padding: 12, background: '#101a2b', border: '1px solid #334155', borderRadius: 8, overflowWrap: 'anywhere' }}><a href={checkoutUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>Open hosted Stripe Checkout ↗</a> · <button type="button" onClick={() => { void navigator.clipboard?.writeText(checkoutUrl); }} style={secondary}>Copy payment link</button></p>}
      <section>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}><h2>Work orders · {items.length}</h2><button type="button" onClick={() => void load()} style={secondary}>Refresh</button></div>
        {!items.length && <p style={{ color: '#94a3b8' }}>No work orders have been recorded. No demo buyers or sample revenue are preloaded.</p>}
        <div style={{ display: 'grid', gap: 12 }}>
          {items.map(item => <article key={item.id} style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 10, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div><div style={{ color: '#93a4bd', fontSize: 11 }}>{item.serviceType.replaceAll('_', ' ')} · {item.buyerName}</div><h3 style={{ margin: '5px 0' }}>{item.title}</h3><div style={{ color: '#94a3b8', fontSize: 12 }}>{item.buyerEmail} · {money(item.quoteAmountCents)}</div></div>
              <strong style={{ color: item.status === 'PAID' ? '#86efac' : item.status === 'QA_PASSED' ? '#93c5fd' : item.status.includes('FAILED') || item.status === 'BLOCKED' ? '#fca5a5' : '#fcd34d' }}>{item.status.replaceAll('_', ' ')}</strong>
            </div>
            <p style={{ color: '#cbd5e1', lineHeight: 1.5 }}>{item.scope}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a href={item.opportunityUrl} target="_blank" rel="noopener noreferrer" style={{ ...secondary, textDecoration: 'none' }}>Original demand evidence ↗</a>
              <button type="button" onClick={() => setExpanded(expanded === item.id ? '' : item.id)} style={secondary}>{expanded === item.id ? 'Hide details' : 'Evidence & audit trail'}</button>
              {item.status === 'DISCOVERED' && <button type="button" disabled={Boolean(busy)} onClick={() => void act(item, 'qualify')} style={primary}>Mark qualified</button>}
              {['QUALIFIED', 'APPROVAL_REQUIRED'].includes(item.status) && <button type="button" disabled={Boolean(busy)} onClick={() => void act(item, 'approve')} style={primary}>Approve agent production</button>}
              {item.status === 'APPROVED' && <button type="button" disabled={Boolean(busy)} onClick={() => void act(item, 'enqueue')} style={primary}>{busy === item.id + 'enqueue' ? 'Queuing…' : 'Queue approved production'}</button>}
              {item.status === 'QA_PASSED' && <button type="button" disabled={Boolean(busy)} onClick={() => void act(item, 'checkout')} style={primary}>Create Stripe payment link</button>}
              {item.deliverableMarkdown && <button type="button" onClick={() => download(item)} style={secondary}>Download deliverable</button>}
            </div>
            {expanded === item.id && <div style={{ marginTop: 14, borderTop: '1px solid #334155', paddingTop: 12 }}>
              <h4>Demand evidence</h4><p style={{ whiteSpace: 'pre-wrap', color: '#cbd5e1' }}>{item.demandEvidence}</p>
              <h4>Supplied source material</h4><pre style={{ whiteSpace: 'pre-wrap', color: '#cbd5e1', maxHeight: 220, overflow: 'auto' }}>{item.sourceEvidence}</pre>
              {item.qaReport && <><h4>Independent QA report</h4><pre style={{ whiteSpace: 'pre-wrap', color: '#cbd5e1', fontSize: 12 }}>{item.qaReport}</pre></>}
              {item.deliverableMarkdown && <><h4>Agent deliverable preview</h4><pre style={{ whiteSpace: 'pre-wrap', background: '#0b1220', borderRadius: 8, padding: 12, maxHeight: 420, overflow: 'auto' }}>{item.deliverableMarkdown}</pre></>}
              <h4>Audit trail</h4>{item.events.map(ev => <p key={ev.id} style={{ color: '#94a3b8', fontSize: 12 }}>{new Date(ev.createdAt).toLocaleString()} · {ev.eventType}: {ev.note}</p>)}
              {item.paidAt && <p style={{ color: '#86efac' }}>Stripe settlement confirmed: {new Date(item.paidAt).toLocaleString()}</p>}
            </div>}
          </article>)}
        </div>
      </section>
      <p style={{ color: '#718096', fontSize: 12, lineHeight: 1.6, marginTop: 24 }}>Controls: administrator-only; no autonomous buyer outreach, bids, signatures, external delivery or money movement. Production uses supplied evidence only. Independent AI QA is a preliminary quality check, not a guarantee. Human review is still required. Payments count only after a verified Stripe webhook.</p>
    </div>
  </main>;
}
