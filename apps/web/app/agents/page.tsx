'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Task = {
  id: string;
  agentName: string;
  agentType: string;
  taskName: string;
  status: string;
  message: string;
  recordsFetched: number;
  recordsSaved: number;
  recordsFailed: number;
  startedAt: string;
  completedAt: string | null;
};


type ExecutiveScorecard = {
  updatedAt: string;
  executiveSummary: { headline: string; priorities: Array<{ priority: string; owner: string; action: string; evidence: string }> };
  finance: { paidOrders: number; paidOrderGrossCents: number; recordedOrderNetCents: number; activeSubscriptions: number; activeSubscriptionMonthlyEquivalentCents: number };
  revenuePipeline: { leadsByStage: Record<string, number>; buyerDemandEventsByStatus: Record<string, number> };
  productOperations: { publishedDatasets: number; listings: number; rightsReviewRecords: number };
  production: { failedAgentTasksLast24Hours: number; currentlyRunningAgentTasks: number; applicationHealth: string; checkoutWebhookHealth: string };
  independentAudit: { flags: string[]; conclusion: string };
};
type ExecutiveRole = { id: string; title: string; mandate: string; frameworks: string[]; authority: string };
type SpecialistTeam = { id: string; name: string; mission: string; skills: string[] };

const defaultExecutiveCouncil: ExecutiveRole[] = [
  { id: 'ceo_chief_of_staff', title: 'AI CEO / Chief of Staff', mandate: 'Set evidence-based priorities, coordinate executive reviews, and resolve conflicting recommendations.', frameworks: ['balanced scorecard', 'OKRs', 'scenario planning'], authority: 'Read-only synthesis; cannot override approval gates.' },
  { id: 'cfo', title: 'Chief Financial Officer', mandate: 'Reconcile paid orders, refunds, fees, costs, and contribution margin; separate actuals from forecasts.', frameworks: ['cash-flow analysis', 'unit economics', 'contribution margin'], authority: 'Read-only financial reporting; cannot move money or alter prices.' },
  { id: 'coo', title: 'Chief Operating Officer', mandate: 'Monitor production reliability, job execution, incidents, release readiness, and operational bottlenecks.', frameworks: ['SOPs', 'service-level objectives', 'root-cause analysis'], authority: 'Read-only operations review; cannot deploy or change production.' },
  { id: 'cro', title: 'Chief Revenue Officer', mandate: 'Prioritize qualified buyer demand, pipeline conversion, sales-cycle health, and buyer feedback.', frameworks: ['customer discovery', 'pipeline management', 'MEDDIC qualification'], authority: 'Draft recommendations only; cannot contact prospects or change deal stages.' },
  { id: 'cmo', title: 'Chief Marketing Officer', mandate: 'Evaluate positioning, acquisition channels, product messaging, and measurable acquisition efficiency.', frameworks: ['STP', 'positioning', 'funnel analysis', 'CAC/LTV'], authority: 'Draft recommendations only; no public posting or ad spend.' },
  { id: 'chief_product_data', title: 'Chief Product & Data Officer', mandate: 'Evaluate buyer value, data quality, freshness, geographic coverage, provenance, and product-market fit.', frameworks: ['jobs-to-be-done', 'RICE prioritization', 'data quality'], authority: 'Read-only product review; cannot publish listings.' },
  { id: 'chief_risk_compliance', title: 'Chief Risk, Rights & Compliance Officer', mandate: 'Identify source-rights, privacy, terms, marketing-consent, and product-claims risks.', frameworks: ['risk register', 'control testing', 'data provenance'], authority: 'May flag a hold; only a human can clear legal or rights holds.' },
  { id: 'chief_technology_security', title: 'Chief Technology & Security Officer', mandate: 'Review application security, access controls, secrets hygiene, dependency risk, backups, and deployment integrity.', frameworks: ['threat modeling', 'least privilege', 'secure SDLC'], authority: 'Read-only technical review; cannot alter secrets or deploy.' },
  { id: 'independent_auditor', title: 'Independent Audit / Red Team', mandate: 'Challenge executive conclusions, identify missing evidence, double counting, contradictions, and unsafe assumptions.', frameworks: ['three lines of defense', 'evidence sampling', 'adversarial review'], authority: 'Can mark a recommendation BLOCKED for human review; cannot execute actions.' },
];


type ActivityResponse = {
  updatedAt: string;
  tasks: Task[];
  summary: { running: number; completedToday: number; failedToday: number };
  researchAutomation: { enabled: boolean; providerConfigured: boolean; configuredProviders?: string[]; providerStatus: string; autonomousAgentsConnected: boolean; note: string; scheduledOperatingCycle?: { agentName: string; cadence: string; scope: string }[] };
  pollingIntervalMs: number;
};

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString();
}

function duration(task: Task) {
  const start = new Date(task.startedAt).getTime();
  const end = task.completedAt ? new Date(task.completedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—';
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export default function AgentActivityPage() {
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [runningAgent, setRunningAgent] = useState('');
  const [runFeedback, setRunFeedback] = useState('');
  const [executive, setExecutive] = useState<ExecutiveScorecard | null>(null);
  const [executiveCouncil, setExecutiveCouncil] = useState<ExecutiveRole[]>(defaultExecutiveCouncil);
  const [specialistTeams, setSpecialistTeams] = useState<SpecialistTeam[]>([]);
  const [capabilityDisclosure, setCapabilityDisclosure] = useState<{ configuredProfiles: number; status: string; note: string } | null>(null);
  const [operatingAuthority, setOperatingAuthority] = useState<{ status: string; standingPermissions: Array<{ id: string; scope: string }>; approvalRequired: string[]; safeguards: string[] } | null>(null);
  const [executiveBusy, setExecutiveBusy] = useState(false);
  const [executiveFeedback, setExecutiveFeedback] = useState('');
  const [workforceTasks, setWorkforceTasks] = useState<Task[]>([]);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchFeedback, setDispatchFeedback] = useState('');

  const load = useCallback(async () => {
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in to view agent activity.');
      const response = await fetch(`${API}/agents/activity?limit=50`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load activity feed.');
      setData(result as ActivityResponse);
      setLastUpdated(new Date().toLocaleTimeString());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load activity feed.');
    } finally {
      setLoading(false);
    }
  }, []);


  const loadExecutive = useCallback(async () => {
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) return;
      const [scorecardResult, councilResult] = await Promise.allSettled([
        fetch(`${API}/agents/executive/scorecard`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }),
        fetch(`${API}/agents/executive/council`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }),
      ]);
      if (scorecardResult.status === 'fulfilled' && scorecardResult.value.ok) {
        setExecutive(await scorecardResult.value.json() as ExecutiveScorecard);
      }
      if (councilResult.status === 'fulfilled' && councilResult.value.ok) {
        const councilData = await councilResult.value.json();
        setExecutiveCouncil(Array.isArray(councilData.executiveCouncil) ? councilData.executiveCouncil : Array.isArray(councilData.council) ? councilData.council : []);
      }
      const catalogResult = await fetch(`${API}/agents/catalog`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
      if (catalogResult?.ok) {
        const catalogData = await catalogResult.json();
        setSpecialistTeams(Array.isArray(catalogData.specialistTeams) ? catalogData.specialistTeams : []);
        setCapabilityDisclosure(catalogData.capabilityDisclosure || null);
        setOperatingAuthority(catalogData.operatingAuthority || null);
      }
      const workforceResult = await fetch(`${API}/agents/ceo/workforce`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
      if (workforceResult?.ok) {
        const workforceData = await workforceResult.json();
        setWorkforceTasks(Array.isArray(workforceData.tasks) ? workforceData.tasks : []);
      }
    } catch {
      // Keep the last successfully loaded executive snapshot visible during transient failures.
    }
  }, []);

  const runAgent = async (agentId: string) => {
    setRunningAgent(agentId); setRunFeedback('Button press received. Sending the agent request…'); setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(`${API}/agents/run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Agent task failed.');
      setRunFeedback(result.message || 'Agent task completed successfully.');
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent task failed.';
      setRunFeedback(`The request did not complete: ${message}`);
      setError(message);
    } finally {
      setRunningAgent('');
    }
  };



  const dispatchWorkforce = async () => {
    setDispatchBusy(true);
    setDispatchFeedback('CEO assigning three specialist work orders…');
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(`${API}/agents/ceo/dispatch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Dispatch finished with ${result.completed ?? 0} completed and ${result.failed ?? 0} failed.`);
      setDispatchFeedback(`CEO dispatch complete: ${result.completed}/${result.assigned} specialist work orders completed.`);
      await Promise.all([load(), loadExecutive()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'CEO dispatch failed.';
      setDispatchFeedback(`Dispatch did not complete: ${message}`);
    } finally {
      setDispatchBusy(false);
    }
  };

  const runExecutiveReview = async () => {
    setExecutiveBusy(true);
    setExecutiveFeedback('Running the CEO and independent-auditor review…');
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(`${API}/agents/executive/review`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Executive review failed.');
      const actions = Array.isArray(result.recommendations) ? result.recommendations.map((item: { priority: string; owner: string; action: string }) => `${item.priority} — ${item.owner}: ${item.action}`).join(' | ') : 'Review completed.';
      setExecutiveFeedback(actions);
      await Promise.all([load(), loadExecutive()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Executive review failed.';
      setExecutiveFeedback(`Review did not complete: ${message}`);
      setError(message);
    } finally {
      setExecutiveBusy(false);
    }
  };

  const runResearchEnrichment = async () => {
    setRunningAgent('research_enrichment');
    setRunFeedback('Starting authenticated research enrichment…');
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(`${API}/agents/research-enrichment/run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Research run failed.');
      setRunFeedback(result.message || `Research run finished: ${result.analyzed ?? 0} records analyzed.`);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Research run failed.';
      setRunFeedback(`The request did not complete: ${message}`);
      setError(message);
    } finally {
      setRunningAgent('');
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    void loadExecutive();
    const timer = window.setInterval(() => { void loadExecutive(); }, 60000);
    return () => window.clearInterval(timer);
  }, [loadExecutive]);

  return (
    <main style={{ minHeight: '100vh', padding: '28px 18px', background: '#0b1220', color: '#e5edf8' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <nav style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 28, flexWrap: 'wrap' }}>
          <a href="/dashboard" style={{ color: '#93c5fd', textDecoration: 'none' }}>← Dashboard</a>
          <div style={{ display: 'flex', gap: 16 }}>
            <a href="/global-grain" style={{ color: '#93c5fd', textDecoration: 'none' }}>Global Grain of Sand</a>
            <a href="/data-bank" style={{ color: '#93c5fd', textDecoration: 'none' }}>AI Data Bank</a>
            <a href="/pipeline" style={{ color: '#93c5fd', textDecoration: 'none' }}>Sales pipeline</a>
            <a href="/broker" style={{ color: '#93c5fd', textDecoration: 'none' }}>Opportunity Exchange</a>
            <a href="/agents/opportunities" style={{ color: '#93c5fd', textDecoration: 'none' }}>Paid work opportunities</a>
            <a href="/agents/work-orders" style={{ color: '#93c5fd', textDecoration: 'none' }}>Agent service delivery</a>
            <a href="/agents/security" style={{ color: '#93c5fd', textDecoration: 'none' }}>Security services & bug bounty</a>
          </div>
        </nav>

        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>OPERATIONS MONITOR</p>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 42px)', margin: '8px 0' }}>AI Workforce Operations</h1>
          <p style={{ color: '#a8b6ca', lineHeight: 1.6, maxWidth: 820 }}>
            Monitor scheduled research, AI-assisted executive review, specialist evidence audits, and consent-gated buyer intake. Every activity must be backed by a recorded production run; this dashboard does not claim autonomous external sales or money movement.
          </p>
        </header>


        <section style={{ background: '#101a2b', border: '1px solid #2563eb', borderRadius: 12, padding: 18, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <p style={{ color: '#60a5fa', letterSpacing: 1.5, fontSize: 11, fontWeight: 700, margin: '0 0 5px' }}>EXECUTIVE OVERSIGHT</p>
              <h2 style={{ margin: 0 }}>AI Executive Council</h2>
            </div>
            <button disabled={executiveBusy || Boolean(runningAgent)} onClick={() => void runExecutiveReview()} style={{ padding: '10px 14px', border: 0, borderRadius: 7, background: executiveBusy ? '#475569' : '#1d4ed8', color: 'white', cursor: executiveBusy ? 'wait' : 'pointer' }}>{executiveBusy ? 'Reviewing production…' : 'Run rules-based CEO + Independent Audit'}</button>
          </div>
          <p style={{ color: '#a8b6ca', lineHeight: 1.55 }}>Nine executive roles apply established business frameworks to verified production records. The scheduled daily CEO review uses Gemini when the provider responds, with a rules-based fallback. This manual button runs a separate rules-based scorecard. These are AI decision-support roles, not licensed professionals; reviews are read-only.</p>
          {executive && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 9, margin: '14px 0' }}>
            {[
              ['Paid orders', executive.finance.paidOrders],
              ['Recorded gross', `${(executive.finance.paidOrderGrossCents / 100).toFixed(2)}`],
              ['Active subscriptions', executive.finance.activeSubscriptions],
              ['Published products', executive.productOperations.publishedDatasets],
              ['Qualified buyer leads', executive.revenuePipeline.leadsByStage.QUALIFIED || 0],
              ['Failed jobs · 24h', executive.production.failedAgentTasksLast24Hours],
            ].map(([label, value]) => <div key={String(label)} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
              <div style={{ color: '#93a4bd', fontSize: 11 }}>{label}</div><strong style={{ fontSize: 21 }}>{value}</strong>
            </div>)}
          </div>}
          {executive && <div style={{ background: '#17263a', borderRadius: 8, padding: 13, marginBottom: 12 }}>
            <strong>CEO's current assessment</strong>
            <p style={{ color: '#dbeafe', lineHeight: 1.5, marginBottom: 8 }}>{executive.executiveSummary.headline}</p>
            {executive.executiveSummary.priorities.map((item, index) => <p key={index} style={{ color: '#cbd5e1', lineHeight: 1.45, fontSize: 13, margin: '7px 0' }}><strong>{item.priority} · {item.owner}:</strong> {item.action}<br /><span style={{ color: '#93a4bd' }}>Evidence: {item.evidence}</span></p>)}
          </div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 9 }}>
            {executiveCouncil.map(role => <article key={role.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
              <strong style={{ fontSize: 13 }}>{role.title}</strong>
              <p style={{ color: '#a8b6ca', fontSize: 12, lineHeight: 1.45, margin: '6px 0' }}>{role.mandate}</p>
              <div style={{ color: '#93c5fd', fontSize: 10 }}>FRAMEWORKS: {role.frameworks.join(' · ')}</div>
            </article>)}
          </div>
          {executive?.independentAudit.flags?.length ? <div style={{ marginTop: 12, padding: 12, border: '1px solid #854d0e', borderRadius: 8, background: '#29200f' }}>
            <strong style={{ color: '#fbbf24', fontSize: 12 }}>INDEPENDENT AUDIT — LIMITATIONS</strong>
            {executive.independentAudit.flags.map((flag, index) => <p key={index} style={{ color: '#e5d5b2', fontSize: 12, lineHeight: 1.45, margin: '5px 0' }}>• {flag}</p>)}
          </div> : null}
          {executiveFeedback && <p role="status" aria-live="polite" style={{ color: '#bfdbfe', background: '#17263a', padding: 11, borderRadius: 8, lineHeight: 1.45 }}>{executiveFeedback}</p>}
          <p style={{ color: '#8291a7', fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>Production uptime and Stripe settlement are not certified by database counts. No messages, publishing, purchases, deployments, or money movement are enabled.</p>
        </section>

        <section style={{ background: '#101a2b', border: '1px solid #0f766e', borderRadius: 12, padding: 18, marginBottom: 18 }}>
          <p style={{ color: '#5eead4', letterSpacing: 1.5, fontSize: 11, fontWeight: 700, margin: '0 0 5px' }}>CROSS-INDUSTRY SPECIALIST NETWORK</p>
          <h2 style={{ margin: '0 0 8px' }}>13 specialist teams · broad skill coverage</h2>
          <p style={{ color: '#a8b6ca', lineHeight: 1.5 }}>The work-order router matches approved jobs to research, data, engineering, software, marketing, customer success, operations, geospatial, creative, risk, finance administration, e-commerce, sales and partnerships skill profiles. Each profile has a task workflow and quality checklist.</p>
          {operatingAuthority && <section className="rounded-xl border border-cyan-900 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">AI workforce operating authority</h2>
          <span className="rounded-full border border-emerald-800 px-3 py-1 text-xs text-emerald-300">Owner-authorized bounded outreach & bidding</span>
        </div>
        <p className="mt-2 text-sm text-slate-400">Owner-authorized scope includes buyer research, lawful prospect outreach, preliminary non-binding negotiation, and bids that pass all preapproved limits. Actual sending and submission remain disabled until the required integrations and safeguards are implemented and verified.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><h3 className="text-sm font-semibold text-emerald-300">Agents may do independently</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">{operatingAuthority.standingPermissions.map(item => <li key={item.id}>{item.scope}</li>)}</ul></div>
          <div><h3 className="text-sm font-semibold text-amber-300">Your approval is still required</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">{operatingAuthority.approvalRequired.map(item => <li key={item}>{item}</li>)}</ul></div>
        </div>
        <p className="mt-3 text-xs text-slate-500">{operatingAuthority.safeguards.join(' ')}</p>
      </section>}
      {capabilityDisclosure && <p style={{ color: '#fbbf24', fontSize: 12, lineHeight: 1.5 }}>Capability status: {capabilityDisclosure.status.replaceAll('_',' ')} · {capabilityDisclosure.configuredProfiles} task profiles. These are configured instructions—not independent certifications or proof of connected tools. Current worker mode drafts from supplied evidence; unavailable actions must be flagged, not simulated.</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(235px,1fr))', gap: 9 }}>
            {specialistTeams.map(team => <article key={team.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 12 }}>
              <strong style={{ fontSize: 13 }}>{team.name}</strong>
              <p style={{ color: '#a8b6ca', fontSize: 11, lineHeight: 1.45, margin: '6px 0' }}>{team.mission}</p>
              <p style={{ color: '#93c5fd', fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>{team.skills.join(' · ')}</p>
            </article>)}
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <a href="/agents/work-orders" style={{ color: '#99f6e4', fontWeight: 700 }}>Create a specialist work order →</a>
          </div>
        </section>

        <section style={{ background: '#101a2b', border: '1px solid #2563eb', borderRadius: 12, padding: 16, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <p style={{ color: '#60a5fa', letterSpacing: 1.5, fontSize: 11, fontWeight: 700, margin: '0 0 5px' }}>CEO WORKFORCE CONTROL</p>
              <h2 style={{ margin: 0 }}>Specialist work orders</h2>
            </div>
            <button disabled={dispatchBusy || executiveBusy || Boolean(runningAgent)} onClick={() => void dispatchWorkforce()} style={{ padding: '10px 14px', border: 0, borderRadius: 7, background: dispatchBusy ? '#475569' : '#0f766e', color: 'white', cursor: dispatchBusy ? 'wait' : 'pointer' }}>{dispatchBusy ? 'Dispatching agents…' : 'CEO: Dispatch specialist team'}</button>
          </div>
          <p style={{ color: '#a8b6ca', lineHeight: 1.5 }}>The CEO assigns Research, Rights & Compliance, and CRO/Sales audit work. Each specialist writes an individual production task record; the CEO records the combined result. This first dispatch cycle is database-backed and read-only—no emails, public web actions, publishing, bids, payments, or CRM changes.</p>
          {dispatchFeedback && <p role="status" aria-live="polite" style={{ color: '#bfdbfe', background: '#17263a', padding: 11, borderRadius: 8, lineHeight: 1.45 }}>{dispatchFeedback}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 9, marginTop: 12 }}>
            {workforceTasks.slice(0, 9).map(task => <article key={task.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12 }}>{task.agentName}</strong>
                <span style={{ color: task.status === 'FAILED' ? '#fca5a5' : task.status === 'RUNNING' ? '#fbbf24' : '#86efac', fontSize: 10 }}>{task.status}</span>
              </div>
              <p style={{ color: '#cbd5e1', fontSize: 12, margin: '7px 0' }}>{task.taskName}</p>
              <p style={{ color: '#a8b6ca', fontSize: 11, lineHeight: 1.45, margin: 0 }}>{task.message}</p>
              <div style={{ color: '#93a4bd', fontSize: 10, marginTop: 7 }}>Fetched {task.recordsFetched} · Saved {task.recordsSaved} · Failed {task.recordsFailed}</div>
            </article>)}
          </div>
          {!workforceTasks.length && <p style={{ color: '#93a4bd', fontSize: 12 }}>No CEO specialist dispatches have been recorded yet. Use the button to start the first work cycle.</p>}
        </section>

        <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 16, marginBottom: 18 }}>
          <h2 style={{ marginTop: 0 }}>Run AI research enrichment</h2>
          <p style={{ color: '#a8b6ca', lineHeight: 1.55 }}>Manually analyze up to 10 unanalyzed Data Bank records using the configured OpenAI or Gemini provider, or the no-cost rules fallback. This is authenticated and does not send emails, publish listings, or make payments.</p>
          <button disabled={Boolean(runningAgent)} onClick={() => void runResearchEnrichment()} style={{ padding: '10px 15px', border: 0, borderRadius: 7, background: runningAgent === 'research_enrichment' ? '#475569' : '#0f766e', color: 'white', cursor: runningAgent ? 'wait' : 'pointer' }}>{runningAgent === 'research_enrichment' ? 'Analyzing up to 10 records…' : 'Run AI Research Now'}</button>
        </section>

        <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 16, marginBottom: 18 }}>
          <h2 style={{ marginTop: 0 }}>Marketplace AI workforce</h2>
          <p style={{ color: '#a8b6ca', lineHeight: 1.55 }}>Run three on-demand audits against saved marketplace records. Alongside them, production schedules a daily CEO review, four specialist evidence audits, and consent-gated buyer intake. These functions do not send emails, publish datasets, spend money, or claim sales.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
            {[
              { id: 'research_opportunity_scan', title: '1. Research & opportunity finder', detail: 'Review saved research records and source coverage.' },
              { id: 'data_rights_audit', title: '2. Data production & rights audit', detail: 'Check datasets, listings, auctions, and source approval.' },
              { id: 'buyer_pipeline_audit', title: '3. Buyer & sales support', detail: 'Summarize buyer inquiries and lead stages.' },
            ].map(agent => <article key={agent.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 9, padding: 14 }}>
              <strong>{agent.title}</strong><p style={{ color: '#a8b6ca', minHeight: 42, fontSize: 13 }}>{agent.detail}</p>
              <button disabled={Boolean(runningAgent)} onClick={() => void runAgent(agent.id)} style={{ padding: '9px 12px', border: 0, borderRadius: 7, background: runningAgent === agent.id ? '#475569' : '#2563eb', color: 'white', cursor: runningAgent ? 'wait' : 'pointer' }}>{runningAgent === agent.id ? 'Running…' : 'Run agent'}</button>
            </article>)}
          </div>
          {runFeedback && <p role="status" aria-live="polite" style={{ marginTop: 14, padding: 12, background: runFeedback.startsWith('The request did not complete:') ? '#451a1a' : '#123329', borderRadius: 8, color: runFeedback.startsWith('The request did not complete:') ? '#fecaca' : '#bbf7d0', lineHeight: 1.5 }}>{runFeedback}</p>}
        </section>

        {data && <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, marginBottom: 18 }}>
          <div style={{ background: '#101a2b', border: '1px solid #26364d', borderRadius: 10, padding: 16 }}>
            <div style={{ color: '#93a4bd', fontSize: 12 }}>Tasks running now</div>
            <strong style={{ fontSize: 28 }}>{data.summary.running}</strong>
          </div>
          <div style={{ background: '#101a2b', border: '1px solid #26364d', borderRadius: 10, padding: 16 }}>
            <div style={{ color: '#93a4bd', fontSize: 12 }}>Completed today</div>
            <strong style={{ fontSize: 28 }}>{data.summary.completedToday}</strong>
          </div>
          <div style={{ background: '#101a2b', border: '1px solid #26364d', borderRadius: 10, padding: 16 }}>
            <div style={{ color: '#93a4bd', fontSize: 12 }}>Failed today</div>
            <strong style={{ fontSize: 28 }}>{data.summary.failedToday}</strong>
          </div>
        </section>}

        <section style={{ background: '#101a2b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <strong>Scheduled AI operating cycle: {data?.researchAutomation.enabled ? 'Configured' : 'Not configured'}</strong>
            <span style={{ color: '#93a4bd', fontSize: 12 }}>{data?.researchAutomation.configuredProviders?.length ? data.researchAutomation.configuredProviders.map(provider => provider.toUpperCase()).join(' + ') + ' configured · connectivity unverified' : 'Rules-based fallback only'}</span>
          </div>
          <p style={{ color: '#b8c6d9', margin: '8px 0 0', lineHeight: 1.5 }}>
            {data?.researchAutomation.note || 'The activity feed records scheduled collectors and research triage jobs.'}
          </p>
          {data?.researchAutomation.scheduledOperatingCycle?.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 9, marginTop: 12 }}>
            {data.researchAutomation.scheduledOperatingCycle.map(item => <article key={item.agentName} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 11 }}>
              <strong style={{ fontSize: 12 }}>{item.agentName}</strong>
              <div style={{ color: '#93c5fd', fontSize: 11, margin: '5px 0' }}>{item.cadence}</div>
              <div style={{ color: '#a8b6ca', fontSize: 11, lineHeight: 1.45 }}>{item.scope}</div>
            </article>)}
          </div> : null}
        </section>

        <section style={{ border: '1px solid #26364d', borderRadius: 12, overflow: 'hidden', background: '#101a2b' }}>
          <div style={{ padding: 15, borderBottom: '1px solid #26364d', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <strong>Recent task activity</strong>
            <span style={{ color: '#93a4bd', fontSize: 12 }}>Auto-refresh · last checked {lastUpdated || '—'}</span>
          </div>
          {error && <p role="alert" style={{ margin: 16, padding: 12, borderRadius: 8, background: '#451a1a', color: '#fecaca' }}>{error}</p>}
          {loading ? <p style={{ padding: 18, color: '#94a3b8' }}>Connecting to activity log…</p> :
            data?.tasks.length ? <div>
              {data.tasks.map(task => {
                const running = task.status === 'RUNNING';
                const failed = task.status === 'FAILED';
                const color = running ? '#fbbf24' : failed ? '#fca5a5' : '#86efac';
                return <article key={task.id} style={{ padding: 16, borderBottom: '1px solid #26364d' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                        <strong>{task.agentName}</strong>
                        <span style={{ fontSize: 10, letterSpacing: 1, color: task.agentType === 'automation' ? '#93a4bd' : '#fbbf24', border: '1px solid #334155', borderRadius: 20, padding: '3px 7px' }}>{task.taskName.toLowerCase().includes('public web scraper') ? 'MANUAL WEB SNAPSHOT' : task.agentType === 'automation' ? 'SCHEDULED AUTOMATION' : 'RESEARCH TRIAGE'}</span>
                      </div>
                      <div style={{ color: '#cbd5e1', marginTop: 5 }}>{task.taskName}</div>
                    </div>
                    <span style={{ color, fontSize: 12, fontWeight: 700 }}>{running ? '● RUNNING' : failed ? '● FAILED' : '● COMPLETED'}</span>
                  </div>
                  <p style={{ color: '#a8b6ca', margin: '10px 0', lineHeight: 1.5 }}>{task.message}</p>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', color: '#93a4bd', fontSize: 12 }}>
                    <span>Fetched: {task.recordsFetched}</span>
                    <span>Saved: {task.recordsSaved}</span>
                    <span>Skipped / failed: {task.recordsFailed}</span>
                    <span>Duration: {duration(task)}</span>
                  </div>
                  <div style={{ color: '#8291a7', fontSize: 11, marginTop: 8 }}>Started {formatTime(task.startedAt)}{task.completedAt ? ` · Finished ${formatTime(task.completedAt)}` : ' · Still running'}</div>
                </article>;
              })}
            </div> : <p style={{ padding: 18, color: '#94a3b8' }}>No task runs have been recorded yet. When a scheduled collector or scraper starts, its real activity will appear here.</p>}
        </section>
        <p style={{ color: '#8291a7', fontSize: 12, lineHeight: 1.6, marginTop: 16 }}>
          Activity is written by the actual job handlers. A task appears as running while its job is executing and is updated when it succeeds or fails. Collection counts are not sales or revenue.
        </p>
      </div>
    </main>
  );
}
