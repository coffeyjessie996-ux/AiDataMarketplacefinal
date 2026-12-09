'use client';
import { useEffect, useMemo, useState, type FormEvent, type CSSProperties } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const field: CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 6, padding: 10, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const panel: CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 18 };
const btn: CSSProperties = { border: 0, borderRadius: 7, padding: '10px 14px', background: '#1d4ed8', color: 'white', fontWeight: 700, cursor: 'pointer' };
const initial = { buyerName: '', buyerEmail: '', url: '', asset: '', authorization: '', methods: '', exclusions: '', window: '', limits: '', eligibility: '', rewardTerms: '', reportRules: '', policyQuote: '', policyReview: '', demand: '', title: '', quote: '' };

export default function SecurityServicesPage() {
  const [v, S] = useState(initial);
  const [checks, C] = useState([false, false, false]);
  const [reviewChecks, RC] = useState([false, false, false, false]);
  const [programs, SP] = useState<any[]>([]);
  const [programsLoading, SPL] = useState(false);
  const [orders, SO] = useState<any[]>([]);
  const [ordersLoading, SOL] = useState(false);
  const [running, SR] = useState('');
  const [baseline, SB] = useState<any>(null);
  const [busy, B] = useState(false);
  const [searching, Q] = useState(false);
  const [error, E] = useState('');
  const [notice, N] = useState('');
  const [results, R] = useState<any>(null);
  const set = (k: keyof typeof initial, x: string) => S(o => ({ ...o, [k]: x }));
  const aiPermissionText = /\b(ai|agent|automated)\b/i.test(v.authorization) && /(written|authorized|permission|approval|consent|allowed|permitted)/i.test(v.authorization);
  const policyQuoteConfirmsAi = /\b(ai|agent|automated)\b/i.test(v.policyQuote) && /(allowed|permitted|authorized|approved|consent)/i.test(v.policyQuote);
  const policyUrlValid = (() => { try { const u = new URL(v.url); return u.protocol === 'https:'; } catch { return false; } })();
  const qualification = useMemo(() => {
    const rows = [
      ['Official HTTPS program policy URL', policyUrlValid],
      ['Exact in-scope asset(s) identified', v.asset.trim().length >= 8],
      ['Written authorization explicitly covers AI/agent work', aiPermissionText],
      ['Allowed testing methods documented', v.methods.trim().length >= 8],
      ['Prohibited methods and exclusions documented', v.exclusions.trim().length >= 8],
      ['Testing window and timezone documented', v.window.trim().length >= 5],
      ['Rate limits and safety constraints documented', v.limits.trim().length >= 5],
      ['Geographic and account eligibility reviewed', reviewChecks[0] && v.eligibility.trim().length >= 10],
      ['Reward, payout and acceptance terms reviewed', reviewChecks[1] && v.rewardTerms.trim().length >= 10],
      ['Disclosure/reporting requirements reviewed', reviewChecks[2] && v.reportRules.trim().length >= 10],
      ['Exact policy excerpt explicitly confirms AI/agent permission', v.policyQuote.trim().length >= 20 && policyQuoteConfirmsAi],
      ['Yandex-specific policy review completed (required for Yandex)', !/yandex/i.test(v.url + ' ' + v.buyerName + ' ' + v.title) || (['https://yandex.com/bugbounty/i/llms.txt','https://yandex.ru/bugbounty/i/rules','Target category rules URL:','Exact in-scope asset:','Researcher-controlled accounts:','Permitted methods:','Stop conditions:','PoC/evidence plan:'].every((marker) => v.policyReview.toLowerCase().includes(marker.toLowerCase())) && v.policyReview.split(/\\r?\\n/).every((line) => !/^(Target category rules URL|Exact in-scope asset|Researcher-controlled accounts|Permitted methods|Stop conditions|PoC\/evidence plan):\\s*$/i.test(line.trim())))],
      ['AI permission and target scope personally verified', reviewChecks[3]],
    ] as [string, boolean][];
    return { rows, ready: rows.every(row => row[1]) };
  }, [v, reviewChecks, policyUrlValid, aiPermissionText, policyQuoteConfirmsAi]);

  async function authHeaders() {
    const token = localStorage.getItem('auth_token');
    if (!token) throw Error('Sign in as an administrator first.');
    return { Authorization: `Bearer ${token}` };
  }
  async function loadPrograms() {
    SPL(true);
    try { const r = await fetch(API + '/agent-work-orders/security/opportunities', { headers: await authHeaders(), cache: 'no-store' }); const d = await r.json(); if (r.ok) SP(Array.isArray(d.opportunities) ? d.opportunities : []); }
    catch { SP([]); } finally { SPL(false); }
  }
  async function loadOrders() {
    SOL(true);
    try { const r = await fetch(API + '/agent-work-orders', { headers: await authHeaders(), cache: 'no-store' }); const d = await r.json(); if (r.ok) SO(Array.isArray(d.workOrders) ? d.workOrders.filter((o: any) => o.serviceType === 'CYBERSECURITY_REVIEW') : []); }
    catch { SO([]); } finally { SOL(false); }
  }
  async function search() {
    Q(true); E('');
    try {
      const r = await fetch(`${API}/agent-work-orders/agentexchange/opportunities?q=${encodeURIComponent('authorized bug bounty vulnerability disclosure security audit penetration testing')}`, { headers: await authHeaders(), cache: 'no-store' });
      const d = await r.json(); if (!r.ok) throw Error(d.error || 'Search failed.'); R(d);
    } catch (e) { E(e instanceof Error ? e.message : 'Search failed.'); } finally { Q(false); }
  }
  async function runBaseline(id: string) {
    SR(id); E(''); N(''); SB(null);
    try {
      const r = await fetch(API + '/agent-work-orders/' + id + '/security/passive-baseline', { method: 'POST', headers: { ...(await authHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const d = await r.json(); if (!r.ok) throw Error(d.error || 'Passive baseline was blocked.'); SB(d.report); N(d.message || 'Passive baseline saved.'); await loadOrders();
    } catch (e) { E(e instanceof Error ? e.message : 'Passive baseline failed.'); } finally { SR(''); }
  }
  function useProgram(item: any) {
    S(o => ({ ...o, buyerName: item.company || item.title || '', url: item.sourceUrl || '', title: item.title || 'Security program review', demand: item.description || 'Official bug bounty or security program listing; verify current policy before qualification.', policyReview: /yandex/i.test((item.company || '') + ' ' + (item.title || '') + ' ' + (item.sourceUrl || '')) ? 'AI agent rules: https://yandex.com/bugbounty/i/llms.txt\nGeneral rules: https://yandex.ru/bugbounty/i/rules\nTarget category rules URL: \nExact in-scope asset: \nResearcher-controlled accounts: \nPermitted methods: \nStop conditions: \nPoC/evidence plan: ' : o.policyReview }));
    N('Program lead loaded into the qualification form. Its listing is not authorization; complete every policy check below.');
    document.getElementById('security-qualification')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  useEffect(() => { void loadPrograms(); void loadOrders(); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault(); B(true); E(''); N('');
    try {
      if (!qualification.ready) throw Error('Qualification is incomplete. Resolve every blocked item before saving this engagement.');
      if (!checks.every(Boolean)) throw Error('All three rights and data-safety confirmations are required.');
      const scope = [
        `Asset: ${v.asset}`, `Authorization: ${v.authorization}`, `Allowed methods: ${v.methods}`,
        `Exclusions: ${v.exclusions}`, `Test window: ${v.window}`, `Rate limits: ${v.limits}`,
        `Eligibility review: ${v.eligibility}`, `Reward and payout terms: ${v.rewardTerms}`,
        `Reporting requirements: ${v.reportRules}`, `Policy quotation: ${v.policyQuote}`,
      ].join('\n');
      const evidence = [
        `Official program policy URL: ${v.url}`, `Authorization: ${v.authorization}`,
        `Policy quotation: ${v.policyQuote}`, `Yandex policy review:\n${v.policyReview}`, `Assets/methods: ${v.asset}; ${v.methods}`,
        `Exclusions: ${v.exclusions}`, `Testing window/rate limits: ${v.window}; ${v.limits}`,
        `Eligibility: ${v.eligibility}`, `Reward/payout: ${v.rewardTerms}`,
        `Report rules: ${v.reportRules}`, 'Qualification recorded for owner review only. No testing is authorized or initiated.',
      ].join('\n');
      const r = await fetch(API + '/agent-work-orders', { method: 'POST', headers: { ...(await authHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify({
        buyerName: v.buyerName, buyerEmail: v.buyerEmail, opportunityUrl: v.url, demandEvidence: v.demand,
        serviceType: 'CYBERSECURITY_REVIEW', title: v.title, scope, sourceEvidence: evidence,
        quoteAmountCents: Math.round(Number(v.quote) * 100), rightsConfirmed: true, buyerPermissionConfirmed: true, noSensitiveDataConfirmed: true,
      }) });
      const d = await r.json(); if (!r.ok) throw Error(d.error || 'Could not save qualification.');
      N('Qualification dossier saved as a security work order for owner review. It does not authorize target testing, create a contract, submit a bounty, or guarantee a reward.');
      await loadOrders();
    } catch (e) { E(e instanceof Error ? e.message : 'Could not save.'); } finally { B(false); }
  }

  const input = (key: keyof typeof initial, label: string, area = false, required = true) => <label>{label}{area ? <textarea required={required} value={v[key]} onChange={e => set(key, e.target.value)} style={{ ...field, minHeight: 78 }} /> : <input required={required} value={v[key]} onChange={e => set(key, e.target.value)} style={field} />}</label>;

  return <main style={{ minHeight: '100vh', padding: '26px 16px', background: '#0b1220', color: '#e5edf8' }}><div style={{ maxWidth: 1000, margin: '0 auto' }}>
    <AgentWorkspaceNav />
    <header style={{ marginBottom: 22 }}><p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>PROJECT EVERYTHING · SECURITY VERTICAL</p><h1 style={{ fontSize: 'clamp(28px,5vw,42px)', margin: '8px 0' }}>Security Services & Bug Bounty</h1><p style={{ color: '#a8b6ca', lineHeight: 1.6 }}>Authorized security research, secure code review, vulnerability triage, responsible-disclosure drafts, and remediation planning. AI capability is configured, not independently certified.</p></header>

    <section style={panel}><h2>Security workforce</h2><ul style={{ lineHeight: 1.8, color: '#cbd5e1' }}><li>Program scout — discover bounty programs and paid security contracts</li><li>Policy analyst — verify eligibility, AI permission, target scope, allowed methods, exclusions, dates, and reward terms</li><li>Code auditor — review customer-authorized source, dependencies, and configurations</li><li>Finding verifier — challenge false positives and document evidence and severity</li><li>Report writer — prepare responsible disclosure and remediation drafts</li><li>Revenue analyst — distinguish advertised rewards, accepted findings, and settled payouts</li></ul><p style={{ color: '#fbbf24', lineHeight: 1.6 }}>Hard gate: a public bounty listing is not permission. No testing, scanning, exploitation, account access, or submission starts from discovery or qualification alone. Written permission must explicitly cover AI/agent work on the exact asset and method.</p><button style={btn} disabled={searching} onClick={search}>{searching ? 'Searching…' : 'Search AgentExchange security opportunities'}</button>{results && <div style={{ marginTop: 14, color: '#cbd5e1' }}><strong>{results.connected ? 'AgentExchange connected' : 'Marketplace connection required'}</strong><p>{results.message || results.note}</p>{results.setupUrl && <a href={results.setupUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Set up AgentExchange account and API key</a>}{results.opportunities && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(results.opportunities, null, 2)}</pre>}</div>}</section>

    <section style={panel}><h2>Discovered bounty programs</h2><p style={{ color: '#94a3b8' }}>Official policy leads from the daily scout. These are leads only—not authorization, accepted findings, or guaranteed payouts.</p><button style={btn} onClick={loadPrograms} disabled={programsLoading}>{programsLoading ? 'Loading…' : 'Refresh discovered programs'}</button>{programs.map((item: any) => <article key={item.id} style={{ borderTop: '1px solid #334155', paddingTop: 12, marginTop: 12 }}><strong>{item.title}</strong><p style={{ color: '#cbd5e1' }}>{item.description}</p><p style={{ color: '#fbbf24' }}>Lead status: {item.rightsStatus} · Advertised terms: {item.compensation}</p><a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Open official program rules</a><div style={{ marginTop: 10 }}><button style={btn} onClick={() => useProgram(item)}>Qualify this program</button></div></article>)}{!programs.length && !programsLoading && <p style={{ color: '#94a3b8' }}>No discovered programs loaded yet. Refresh after the next scheduled scout run.</p>}</section>

    <section style={panel}><h2>Security work queue</h2><p style={{ color: '#94a3b8' }}>Only approved work orders appear as eligible for the one-request passive HTTPS baseline. The check sends one HEAD request to the exact approved host root; it does not crawl or exploit.</p><button style={btn} onClick={loadOrders} disabled={ordersLoading}>{ordersLoading ? 'Loading…' : 'Refresh security work'}</button>{orders.map((order: any) => <article key={order.id} style={{ borderTop: '1px solid #334155', paddingTop: 12, marginTop: 12 }}><strong>{order.title}</strong><p style={{ color: '#cbd5e1' }}>Status: {order.status} · Proposed amount: ${(order.quoteAmountCents / 100).toFixed(2)} · {order.createdAt ? new Date(order.createdAt).toLocaleDateString() : ''}</p>{order.status === 'APPROVED' ? <button style={btn} disabled={Boolean(running)} onClick={() => runBaseline(order.id)}>{running === order.id ? 'Running one passive check…' : 'Run approved passive HTTPS baseline'}</button> : <p style={{ color: '#fbbf24' }}>Waiting for owner review and explicit approval before any target request.</p>}{(order.events || []).slice(-3).map((event: any) => <p key={event.id} style={{ fontSize: 12, color: '#94a3b8' }}>{event.eventType}: {event.note}</p>)}</article>)}{!orders.length && !ordersLoading && <p style={{ color: '#94a3b8' }}>No security work orders yet. Qualify a specific authorized engagement below.</p>}</section>

    <section id="security-qualification" style={panel}><h2>Program qualification & authorization dossier</h2><p style={{ color: '#94a3b8' }}>Read the official policy yourself and record exact evidence. All checks must pass before a dossier can be saved. A passing dossier remains owner-review required and does not authorize testing.</p>
      <div style={{ background: '#0b1220', border: '1px solid #334155', borderRadius: 8, padding: 14, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><strong>Qualification gate</strong><strong style={{ color: qualification.ready ? '#86efac' : '#fbbf24' }}>{qualification.rows.filter(row => row[1]).length}/{qualification.rows.length} checks passed</strong></div>
        {qualification.rows.map(([label, ok]) => <p key={label} style={{ margin: '8px 0', color: ok ? '#86efac' : '#fbbf24' }}>{ok ? '✓' : '○'} {label}</p>)}
        <p style={{ color: '#94a3b8', marginBottom: 0 }}>Passing means evidence is complete enough for owner review—not permission to test or a guarantee of eligibility or reward.</p>
      </div>
      <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(250px,1fr))', gap: 12 }}>
        {input('buyerName', 'Program owner / customer')}
        {input('buyerEmail', 'Program contact / billing email')}
        {input('url', 'Official HTTPS program policy URL')}
        {input('title', 'Engagement title')}
        {input('asset', 'Exact in-scope asset(s) and boundary', true)}
        {input('authorization', 'Exact written authorization wording; must explicitly allow AI/agent-assisted testing', true)}
        {input('policyQuote', 'Copy the relevant policy excerpt, including AI permission, from the official source', true)}
        {input('policyReview', 'Yandex only: include exact category policy URL, in-scope asset, controlled accounts, permitted methods, stop conditions, and PoC/evidence plan', true, false)}
        {input('methods', 'Explicitly permitted methods and test types', true)}
        {input('exclusions', 'Explicit exclusions and prohibited actions', true)}
        {input('window', 'Testing window, timezone, and dates')}
        {input('limits', 'Rate limits, request caps, and safety constraints')}
        {input('eligibility', 'Country, account, identity, and researcher eligibility rules', true)}
        {input('rewardTerms', 'Reward bands, severity criteria, payout method, minimums, and acceptance conditions', true)}
        {input('reportRules', 'Required report format, evidence, disclosure channel, and deadlines', true)}
        {input('demand', 'Buyer/program demand evidence and why this work is needed', true)}
        {input('quote', 'Internal proposed amount in USD (not an advertised bounty or promised payment)')}
        <div style={{ gridColumn: '1/-1', display: 'grid', gap: 10, color: '#cbd5e1' }}>
          {['I checked geographic, account, and researcher eligibility against the current official policy.','I checked the reward, payout, severity, and acceptance terms; no reward is assumed or guaranteed.','I checked the reporting and responsible-disclosure requirements.','I personally verified that the exact written policy authorizes AI/agent-assisted work on these exact assets and methods.'].map((label, i) => <label key={i}><input type="checkbox" checked={reviewChecks[i]} onChange={e => RC(old => old.map((x, j) => j === i ? e.target.checked : x))} /> {label}</label>)}
          <hr style={{ borderColor: '#334155', width: '100%' }} />
          {['I verified source rights and the official current program rules.','Written authorization covers the exact listed assets and methods.','The work will not intentionally access, collect, or disclose sensitive personal data or credentials.'].map((label, i) => <label key={i}><input type="checkbox" checked={checks[i]} onChange={e => C(old => old.map((x, j) => j === i ? e.target.checked : x))} /> {label}</label>)}
        </div>
        <button type="submit" disabled={busy || !qualification.ready || !checks.every(Boolean)} style={{ ...btn, gridColumn: '1/-1', opacity: busy || !qualification.ready || !checks.every(Boolean) ? 0.55 : 1 }}>{busy ? 'Saving dossier…' : 'Save qualified dossier for owner review'}</button>
      </form>
    </section>
    {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}{notice && <p role="status" style={{ color: '#86efac' }}>{notice}</p>}{baseline && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: '#0b1220', padding: 12, borderRadius: 8, color: '#cbd5e1' }}>{JSON.stringify(baseline, null, 2)}</pre>}
  </div></main>;
}
