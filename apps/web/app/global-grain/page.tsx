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

type Activity = {
  updatedAt: string;
  tasks: Task[];
  summary: { running: number; completedToday: number; failedToday: number };
  researchAutomation?: {
    enabled: boolean;
    providerConfigured: boolean;
    providerStatus: string;
    autonomousAgentsConnected: boolean;
    note: string;
  };
};

const workforce = [
  { name: 'Global Command & Strategy', lane: 'Orchestration', state: 'PLANNED', detail: 'Prioritizes markets, budgets, and the highest-value work.' },
  { name: 'Worldwide Opportunity Scout', lane: 'Discovery', state: 'CONNECTED', detail: 'Reviews stored public research and identifies evidence gaps.' },
  { name: 'Buyer Demand Intelligence', lane: 'Demand', state: 'PLANNED', detail: 'Separates search interest from verified purchasing intent.' },
  { name: 'Supplier & Seller Finder', lane: 'Supply', state: 'PLANNED', detail: 'Finds suppliers and checks authority, availability, and capability.' },
  { name: 'Source & Data Rights Auditor', lane: 'Trust', state: 'CONNECTED', detail: 'Audits recorded source-rights and publication restrictions.' },
  { name: 'Verification & Fraud Screen', lane: 'Trust', state: 'PLANNED', detail: 'Checks identities, claims, freshness, duplicates, and red flags.' },
  { name: 'Buyer–Seller Matchmaker', lane: 'Matching', state: 'PLANNED', detail: 'Ranks compatible demand and supply without exposing private contacts.' },
  { name: 'Pricing & Margin Analyst', lane: 'Economics', state: 'PLANNED', detail: 'Models fees, fulfillment, logistics, costs, and downside scenarios.' },
  { name: 'Legal & Compliance Gate', lane: 'Trust', state: 'PLANNED', detail: 'Flags restricted goods, licensing, jurisdiction, privacy, and consent.' },
  { name: 'Deal Desk & Negotiation Prep', lane: 'Execution', state: 'PLANNED', detail: 'Prepares quotes, term comparisons, and non-binding deal briefs.' },
  { name: 'Customer Acquisition', lane: 'Growth', state: 'CONNECTED', detail: 'Audits lead stages and prepares owner-reviewed follow-up.' },
  { name: 'Fulfillment Coordinator', lane: 'Delivery', state: 'PLANNED', detail: 'Tracks delivery evidence, milestones, and buyer acceptance.' },
  { name: 'Cash & Revenue Auditor', lane: 'Finance', state: 'PLANNED', detail: 'Reconciles cleared receipts; estimates never count as revenue.' },
];

const panel: React.CSSProperties = { background: '#111d30', border: '1px solid #2b3d57', borderRadius: 14, padding: 16 };
const moneyOrCount = (value: number | undefined) => Number.isFinite(value) ? String(value) : '—';
const when = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

export default function GlobalGrainCommandCenter() {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in to view the Global Grain of Sand command center.');
      const response = await fetch(`${API}/agents/activity?limit=50`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not load recorded agent activity.');
      setActivity(body as Activity);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load agent activity.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function runConnectedTeamAudits() {
    setRunning(true);
    setNotice('');
    setError('');
    const jobs = [
      { agentId: 'research_opportunity_scan', label: 'Opportunity research' },
      { agentId: 'data_rights_audit', label: 'Source rights audit' },
      { agentId: 'buyer_pipeline_audit', label: 'Buyer pipeline audit' },
    ];
    const results: string[] = [];
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in before starting the team audits.');
      for (const job of jobs) {
        const response = await fetch(API + '/agents/run', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentId: job.agentId }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(job.label + ' failed: ' + (body.error || 'request rejected'));
        results.push(job.label + ': completed');
      }
      setNotice('Connected team audit finished. ' + results.join(' · ') + '. These were read-only checks; no outreach or payments occurred.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The connected team audit did not complete.');
      await load();
    } finally {
      setRunning(false);
    }
  }
  async function runResearch() {
    setRunning(true);
    setNotice('');
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in before starting a research run.');
      const response = await fetch(`${API}/agents/research-enrichment/run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Research enrichment did not complete.');
      setNotice(body.message || `Research run finished. Analyzed: ${body.analyzed ?? 'not reported'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research run failed.');
    } finally {
      setRunning(false);
    }
  }

  const tasks = activity?.tasks ?? [];
  const connected = workforce.filter(agent => agent.state === 'CONNECTED').length;

  return (
    <main style={{ minHeight: '100vh', background: '#09111e', color: '#edf4ff', padding: '24px 14px 56px' }}>
      <div style={{ maxWidth: 1160, margin: '0 auto' }}>
        <nav style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 24, fontSize: 14 }}>
          <a href="/dashboard" style={{ color: '#91baff' }}>← Dashboard</a>
          <a href="/agents" style={{ color: '#91baff' }}>Agent activity</a>
          <a href="/broker" style={{ color: '#91baff' }}>Opportunity Exchange</a>
          <a href="/pipeline" style={{ color: '#91baff' }}>Sales pipeline</a>
          <a href="/operations" style={{ color: '#91baff' }}>Operations health</a>
          <a href="/deal-radar" style={{ color: '#91baff' }}>Deal Radar · admin</a>
          <a href="/commission-ledger" style={{ color: '#91baff' }}>Commission Ledger · admin</a>
        </nav>

        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#72b4ff', letterSpacing: 2, fontSize: 11, fontWeight: 800 }}>PROJECT EVERYTHING · GLOBAL GRAIN OF SAND</p>
          <h1 style={{ fontSize: 'clamp(32px, 6vw, 48px)', lineHeight: 1.05, margin: '8px 0 12px' }}>The opportunity command center</h1>
          <p style={{ maxWidth: 820, color: '#a9bad0', lineHeight: 1.65, margin: 0 }}>A coordinated worldwide buyer–seller operation. The team discovers opportunities, verifies evidence and rights, matches demand to supply, models deal economics, and tracks fulfillment through cleared payment. It extends the existing marketplace; it does not create a second CRM or payment ledger.</p>
        </header>

        <section style={{ ...panel, borderColor: '#315b76', marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <div style={{ color: '#91a5c0', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 }}>Live control</div>
              <h2 style={{ margin: '5px 0', fontSize: 20 }}>Run public-record research enrichment</h2>
              <p style={{ margin: 0, color: '#a9bad0', fontSize: 13, lineHeight: 1.5 }}>Analyzes up to 10 stored research records using configured AI providers or the deterministic fallback. No external contact, listing publication, purchase, or payment is performed.</p>
            </div>
            <button onClick={() => void runResearch()} disabled={running} style={{ border: 0, borderRadius: 9, padding: '12px 16px', background: running ? '#475569' : '#0f766e', color: 'white', fontWeight: 750, cursor: running ? 'wait' : 'pointer' }}>{running ? 'Research running…' : 'Run research now'}</button>
            <button onClick={() => void runConnectedTeamAudits()} disabled={running} style={{ border: '1px solid #3b82f6', borderRadius: 9, padding: '12px 16px', background: 'transparent', color: '#bfdbfe', fontWeight: 750, cursor: running ? 'wait' : 'pointer' }}>{running ? 'Team working…' : 'Run connected team audits'}</button>
          </div>
          {notice && <p role="status" style={{ color: '#86efac', marginBottom: 0 }}>{notice}</p>}
          {error && <p role="alert" style={{ color: '#fca5a5', marginBottom: 0 }}>{error}</p>}
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 10, marginBottom: 18 }}>
          <div style={panel}><div style={{ color: '#91a5c0', fontSize: 12 }}>Specialist roles mapped</div><strong style={{ fontSize: 30 }}>{workforce.length}</strong></div>
          <div style={panel}><div style={{ color: '#91a5c0', fontSize: 12 }}>Connected existing roles</div><strong style={{ fontSize: 30 }}>{connected}</strong></div>
          <div style={panel}><div style={{ color: '#91a5c0', fontSize: 12 }}>Tasks running now</div><strong style={{ fontSize: 30 }}>{moneyOrCount(activity?.summary.running)}</strong></div>
          <div style={panel}><div style={{ color: '#91a5c0', fontSize: 12 }}>Completed today</div><strong style={{ fontSize: 30 }}>{moneyOrCount(activity?.summary.completedToday)}</strong></div>
          <div style={panel}><div style={{ color: '#91a5c0', fontSize: 12 }}>Failed today</div><strong style={{ fontSize: 30, color: (activity?.summary.failedToday ?? 0) > 0 ? '#fca5a5' : '#edf4ff' }}>{moneyOrCount(activity?.summary.failedToday)}</strong></div>
        </section>

        <section style={{ ...panel, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>The 13 specialist roles</h2>
            <span style={{ color: '#91a5c0', fontSize: 12 }}>Status reflects implemented connections, not planned capabilities</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 10, marginTop: 14 }}>
            {workforce.map((agent, index) => (
              <article key={agent.name} style={{ background: '#0b1423', border: '1px solid #2b3d57', borderRadius: 11, padding: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <span style={{ color: '#72b4ff', fontSize: 11, fontWeight: 800 }}>{String(index + 1).padStart(2, '0')} · {agent.lane}</span>
                  <span style={{ color: agent.state === 'CONNECTED' ? '#86efac' : '#fcd34d', fontSize: 10, fontWeight: 800, letterSpacing: .5 }}>{agent.state}</span>
                </div>
                <h3 style={{ fontSize: 15, margin: '9px 0 6px' }}>{agent.name}</h3>
                <p style={{ color: '#a9bad0', fontSize: 12, lineHeight: 1.5, margin: 0 }}>{agent.detail}</p>
              </article>
            ))}
          </div>
          <p style={{ color: '#91a5c0', fontSize: 12, lineHeight: 1.5, marginBottom: 0 }}>Connected means the role maps to existing production API functionality. The other specialist roles are the implementation roadmap; they are not falsely represented as deployed autonomous agents.</p>
        </section>

        <section style={{ ...panel, marginBottom: 18 }}>
          <h2 style={{ marginTop: 0 }}>The deal-making rules</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12 }}>
            {[
              ['01 · Evidence', 'Every opportunity keeps its source, date, and verification status.'],
              ['02 · Rights', 'No resale or brokerage without documented permission and legal review where needed.'],
              ['03 · Consent', 'Buyer and seller opt in before an introduction or contact details are shared.'],
              ['04 · Economics', 'Show costs, fees, margin, uncertainty, and time-to-payment separately.'],
              ['05 · Approval', 'No unapproved outreach, applications, purchases, contracts, or money movement.'],
              ['06 · Cash received', 'Only reconciled, cleared receipts count as revenue. Leads and forecasts do not.'],
            ].map(([title, detail]) => <div key={title} style={{ borderLeft: '3px solid #3b82f6', paddingLeft: 11 }}><strong>{title}</strong><p style={{ color: '#a9bad0', fontSize: 12, lineHeight: 1.5, margin: '5px 0 0' }}>{detail}</p></div>)}
          </div>
        </section>

        <section style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>Recorded agent activity</h2>
            <button onClick={() => { setLoading(true); void load(); }} style={{ border: '1px solid #3b82f6', background: 'transparent', color: '#bfdbfe', borderRadius: 8, padding: '8px 12px' }}>Refresh</button>
          </div>
          <p style={{ color: '#91a5c0', fontSize: 12 }}>Auto-refreshes every 15 seconds. Last server update: {when(activity?.updatedAt)}{loading ? ' · Loading…' : ''}</p>
          {tasks.length === 0 ? <p style={{ color: '#a9bad0' }}>No agent task records were returned. This is not evidence of successful runs.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 620 }}>
                <thead><tr style={{ color: '#91a5c0', textAlign: 'left' }}>{['Agent', 'Task', 'Status', 'Fetched', 'Saved', 'Failed', 'Started'].map(label => <th key={label} style={{ padding: '9px 7px', borderBottom: '1px solid #334155' }}>{label}</th>)}</tr></thead>
                <tbody>{tasks.slice(0, 20).map(task => <tr key={task.id}>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.agentName}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.taskName}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.status}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.recordsFetched}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.recordsSaved}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{task.recordsFailed}</td>
                  <td style={{ padding: '10px 7px', borderBottom: '1px solid #1e2d42' }}>{when(task.startedAt)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
