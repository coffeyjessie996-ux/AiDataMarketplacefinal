'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type AdminUser = { id: string; name: string; email?: string; status?: string; role?: string };
type Product = {
  id: string; title: string; category: string; status: string;
  owner: { id: string; name: string } | null;
  targets: { freshnessSlaHours: number; completenessTargetPct: number; qualityTargetScore: number } | null;
  checks: { ownerAssigned: boolean; completenessMet: boolean | null; qualityMet: boolean | null; freshnessMet: boolean | null; reviewRecorded: boolean; rightsReviewCount: number; governanceDecision: string };
  publishOrDeliveryEligible: boolean; blockers: string[];
};
type ProductResponse = { source: string; totals: { datasets: number; eligible: number; blocked: number; missingOwner: number; missingReview: number }; datasets: Product[] };
type RevOps = {
  source: string;
  leads: { total: number; byStage: Array<{ stage: string; count: number }> };
  orders: { total: number; byStatus: Array<{ status: string; count: number }>; paidOrderGrossCents: number; note: string };
  subscriptions: { total: number; byStatusAndInterval: Array<{ status: string; interval: string; count: number }> };
  productReadiness: { total: number; eligible: number; blocked: number; blockedProducts: Array<{ id: string; title: string; blockers: string[] }> };
  unavailableMetrics: string[];
};

const panel: React.CSSProperties = { background: '#111c2d', border: '1px solid #26364c', borderRadius: 14, padding: 18 };
const field: React.CSSProperties = { width: '100%', background: '#0b1422', color: '#e5edf8', border: '1px solid #34465f', borderRadius: 8, padding: '10px 12px' };
const button: React.CSSProperties = { background: '#2563eb', color: 'white', border: 0, borderRadius: 8, padding: '10px 14px', fontWeight: 700, cursor: 'pointer' };
const muted: React.CSSProperties = { color: '#a8b6ca', fontSize: 13, lineHeight: 1.55 };

export default function ManagementPage() {
  const [tab, setTab] = useState<'products' | 'revenue'>('products');
  const [products, setProducts] = useState<ProductResponse | null>(null);
  const [revops, setRevops] = useState<RevOps | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [freshness, setFreshness] = useState('168');
  const [completeness, setCompleteness] = useState('98');
  const [quality, setQuality] = useState('80');
  const [reviewCompleteness, setReviewCompleteness] = useState('');
  const [reviewQuality, setReviewQuality] = useState('');
  const [freshnessDate, setFreshnessDate] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewEvidence, setReviewEvidence] = useState('');
  const [decision, setDecision] = useState<'APPROVED' | 'BLOCKED'>('BLOCKED');
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionEvidence, setDecisionEvidence] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Please sign in with an administrator account.');
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const auth = headers();
      const meResponse = await fetch(`${API}/auth/me`, { headers: auth, cache: 'no-store' });
      const me = await meResponse.json().catch(() => ({}));
      if (!meResponse.ok) throw new Error(me.error || 'Please sign in.');
      if (String(me.user?.role || '').toLowerCase() !== 'admin') throw new Error('Administrator access is required for Product & Revenue Management.');
      const [productResponse, revopsResponse, usersResponse] = await Promise.all([
        fetch(`${API}/dataset-products/dashboard`, { headers: auth, cache: 'no-store' }),
        fetch(`${API}/dataset-products/revops`, { headers: auth, cache: 'no-store' }),
        fetch(`${API}/users`, { headers: auth, cache: 'no-store' }),
      ]);
      const [productData, revopsData, usersData] = await Promise.all([
        productResponse.json().catch(() => ({})), revopsResponse.json().catch(() => ({})), usersResponse.json().catch(() => ({})),
      ]);
      if (!productResponse.ok) throw new Error(productData.error || 'Could not load product portfolio.');
      if (!revopsResponse.ok) throw new Error(revopsData.error || 'Could not load revenue operations.');
      if (!usersResponse.ok) throw new Error(usersData.error || 'Could not load owner directory.');
      setProducts(productData as ProductResponse);
      setRevops(revopsData as RevOps);
      setUsers(Array.isArray(usersData.users) ? usersData.users : []);
      if (!selectedId && productData.datasets?.length) setSelectedId(productData.datasets[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Management data could not be loaded.');
    } finally { setLoading(false); }
  }, [selectedId]);

  useEffect(() => { void load(); }, [load]);

  const selected = products?.datasets.find(item => item.id === selectedId) ?? null;
  useEffect(() => {
    if (!selected) return;
    setOwnerId(selected.owner?.id ?? '');
    setFreshness(String(selected.targets?.freshnessSlaHours ?? 168));
    setCompleteness(String(selected.targets?.completenessTargetPct ?? 98));
    setQuality(String(selected.targets?.qualityTargetScore ?? 80));
  }, [selectedId, products]);

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected) return;
    setBusy('profile'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/dataset-products/${encodeURIComponent(selected.id)}/profile`, {
        method: 'PUT', headers: headers(),
        body: JSON.stringify({ ownerUserId: ownerId || null, freshnessSlaHours: Number(freshness), completenessTargetPct: Number(completeness), qualityTargetScore: Number(quality), note: 'Product owner and service-level targets reviewed in management console.' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save product profile.');
      setNotice('Product owner and SLA targets saved. Any previous governance approval may now need renewal.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save profile.'); }
    finally { setBusy(''); }
  };

  const saveReview = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected) return;
    setBusy('review'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/dataset-products/${encodeURIComponent(selected.id)}/reviews`, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ completenessPct: Number(reviewCompleteness), qualityScore: Number(reviewQuality), ...(freshnessDate ? { freshnessCheckedAt: new Date(freshnessDate).toISOString() } : {}), note: reviewNote, evidenceRefs: [reviewEvidence] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not record quality review.');
      setNotice('Quality review recorded. The readiness gate has been recalculated; governance approval may need renewal.');
      setReviewNote(''); setReviewEvidence(''); setReviewCompleteness(''); setReviewQuality(''); setFreshnessDate('');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record review.'); }
    finally { setBusy(''); }
  };

  const saveDecision = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected) return;
    setBusy('governance'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/dataset-products/${encodeURIComponent(selected.id)}/governance-decision`, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ decision, scope: 'PUBLISH_AND_DELIVERY', note: decisionNote, evidenceRefs: [decisionEvidence] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not record governance decision.');
      setNotice(`Governance decision ${decision} recorded. This is an internal workflow record, not legal clearance.`);
      setDecisionNote(''); setDecisionEvidence('');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record governance decision.'); }
    finally { setBusy(''); }
  };

  const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const activeUsers = users.filter(user => String(user.status || '').toUpperCase() === 'ACTIVE');

  return (
    <main style={{ minHeight: '100vh', padding: '28px 18px', background: '#0b1220', color: '#e5edf8' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        <nav style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 24 }}>
          <a href="/dashboard" style={{ color: '#93c5fd' }}>← Dashboard</a>
          <a href="/product-factory" style={{ color: '#93c5fd' }}>Data Product Factory</a>
          <a href="/pipeline" style={{ color: '#93c5fd' }}>Sales pipeline</a>
        </nav>
        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>PROJECT EVERYTHING · ADMIN WORKSPACE</p>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 44px)', margin: '8px 0' }}>Product &amp; Revenue Management</h1>
          <p style={{ ...muted, maxWidth: 850 }}>One control room for dataset owners, quality SLAs, governance evidence, buyer pipeline, orders and recurring subscriptions. Live database records only; no sample metrics are substituted.</p>
        </header>

        {error && <div role="alert" style={{ ...panel, borderColor: '#b45309', color: '#fbbf24', marginBottom: 14 }}>{error}</div>}
        {notice && <div role="status" style={{ ...panel, borderColor: '#15803d', color: '#86efac', marginBottom: 14 }}>{notice}</div>}
        {loading && <p style={muted}>Loading live management records…</p>}

        <div style={{ display: 'flex', gap: 8, margin: '18px 0' }}>
          <button type="button" style={{ ...button, background: tab === 'products' ? '#2563eb' : '#334155' }} onClick={() => setTab('products')}>Product portfolio</button>
          <button type="button" style={{ ...button, background: tab === 'revenue' ? '#2563eb' : '#334155' }} onClick={() => setTab('revenue')}>Revenue operations</button>
          <button type="button" style={{ ...button, marginLeft: 'auto', background: '#334155' }} onClick={() => void load()} disabled={loading}>Refresh</button>
        </div>

        {tab === 'products' && (
          <>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginBottom: 18 }}>
              {[
                ['Dataset products', products?.totals.datasets ?? 0],
                ['Ready for publish/delivery', products?.totals.eligible ?? 0],
                ['Blocked by controls', products?.totals.blocked ?? 0],
                ['Missing owner', products?.totals.missingOwner ?? 0],
                ['Missing quality review', products?.totals.missingReview ?? 0],
              ].map(([label, value]) => <article key={label} style={panel}><div style={muted}>{label}</div><strong style={{ fontSize: 28 }}>{loading ? '—' : value}</strong></article>)}
            </section>

            <section style={{ ...panel, marginBottom: 18 }}>
              <h2 style={{ marginTop: 0 }}>Product portfolio</h2>
              <p style={muted}>Select a dataset to manage its named owner, freshness/completeness/quality targets, measured review and governance record. This console does not publish or change prices.</p>
              {!products?.datasets.length && <p style={muted}>No dataset product records are currently returned by the live database.</p>}
              <div style={{ display: 'grid', gap: 10 }}>
                {products?.datasets.map(item => (
                  <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} style={{ textAlign: 'left', padding: 14, borderRadius: 10, border: selectedId === item.id ? '1px solid #60a5fa' : '1px solid #34465f', background: selectedId === item.id ? '#172a42' : '#0b1422', color: '#e5edf8', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <strong>{item.title}</strong>
                      <span style={{ color: item.publishOrDeliveryEligible ? '#86efac' : '#fbbf24' }}>{item.publishOrDeliveryEligible ? 'Ready gate passed' : `${item.blockers.length} blocker(s)`}</span>
                    </div>
                    <div style={muted}>{item.category} · {item.status} · Owner: {item.owner?.name ?? 'Unassigned'} · Rights review records: {item.checks.rightsReviewCount}</div>
                  </button>
                ))}
              </div>
            </section>

            {selected && (
              <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(290px,1fr))', gap: 14 }}>
                <form onSubmit={saveProfile} style={panel}>
                  <h2 style={{ marginTop: 0 }}>Owner &amp; service levels</h2>
                  <label style={muted}>Product owner (active account)</label>
                  <select value={ownerId} onChange={e => setOwnerId(e.target.value)} style={{ ...field, margin: '6px 0 12px' }}>
                    <option value="">Unassigned</option>
                    {activeUsers.map(user => <option key={user.id} value={user.id}>{user.name}{user.email ? ` · ${user.email}` : ''}</option>)}
                  </select>
                  <label style={muted}>Freshness SLA (hours)</label><input style={{ ...field, margin: '6px 0 12px' }} type="number" min="1" max="8760" value={freshness} onChange={e => setFreshness(e.target.value)} required />
                  <label style={muted}>Completeness target (%)</label><input style={{ ...field, margin: '6px 0 12px' }} type="number" min="0" max="100" step="0.1" value={completeness} onChange={e => setCompleteness(e.target.value)} required />
                  <label style={muted}>Quality target (0–100)</label><input style={{ ...field, margin: '6px 0 12px' }} type="number" min="0" max="100" value={quality} onChange={e => setQuality(e.target.value)} required />
                  <button style={button} disabled={busy !== '' || !activeUsers.length}> {busy === 'profile' ? 'Saving…' : 'Save owner & targets'}</button>
                </form>

                <form onSubmit={saveReview} style={panel}>
                  <h2 style={{ marginTop: 0 }}>Record quality &amp; freshness review</h2>
                  <p style={muted}>Enter measurements from an actual inspection. Do not estimate or use placeholder evidence.</p>
                  <label style={muted}>Measured completeness (%)</label><input style={{ ...field, margin: '6px 0 12px' }} type="number" min="0" max="100" step="0.1" value={reviewCompleteness} onChange={e => setReviewCompleteness(e.target.value)} required />
                  <label style={muted}>Measured quality score (0–100)</label><input style={{ ...field, margin: '6px 0 12px' }} type="number" min="0" max="100" value={reviewQuality} onChange={e => setReviewQuality(e.target.value)} required />
                  <label style={muted}>Freshness checked at (optional)</label><input style={{ ...field, margin: '6px 0 12px' }} type="datetime-local" value={freshnessDate} onChange={e => setFreshnessDate(e.target.value)} />
                  <label style={muted}>Review note</label><textarea style={{ ...field, margin: '6px 0 12px', minHeight: 76 }} value={reviewNote} onChange={e => setReviewNote(e.target.value)} minLength={3} maxLength={1000} required />
                  <label style={muted}>HTTPS evidence URL</label><input style={{ ...field, margin: '6px 0 12px' }} type="url" placeholder="https://…" value={reviewEvidence} onChange={e => setReviewEvidence(e.target.value)} required />
                  <button style={button} disabled={busy !== ''}>{busy === 'review' ? 'Recording…' : 'Record measured review'}</button>
                </form>

                <form onSubmit={saveDecision} style={panel}>
                  <h2 style={{ marginTop: 0 }}>Governance decision</h2>
                  <p style={muted}>Human administrator action. Approval is not legal advice and does not prove independent counsel/privacy review. The product gate also checks the latest review and profile timestamps.</p>
                  <label style={muted}>Decision</label><select style={{ ...field, margin: '6px 0 12px' }} value={decision} onChange={e => setDecision(e.target.value as 'APPROVED' | 'BLOCKED')}><option value="BLOCKED">BLOCKED</option><option value="APPROVED">APPROVED (only with evidence)</option></select>
                  <label style={muted}>Rationale (minimum 10 characters)</label><textarea style={{ ...field, margin: '6px 0 12px', minHeight: 76 }} value={decisionNote} onChange={e => setDecisionNote(e.target.value)} minLength={10} maxLength={2000} required />
                  <label style={muted}>HTTPS evidence URL</label><input style={{ ...field, margin: '6px 0 12px' }} type="url" placeholder="https://…" value={decisionEvidence} onChange={e => setDecisionEvidence(e.target.value)} required />
                  <button style={button} disabled={busy !== ''}>{busy === 'governance' ? 'Recording…' : 'Record governance decision'}</button>
                </form>

                <section style={{ ...panel, gridColumn: '1 / -1' }}>
                  <h2 style={{ marginTop: 0 }}>Current release blockers</h2>
                  {selected.publishOrDeliveryEligible ? <p style={{ color: '#86efac' }}>All recorded product gate checks currently pass. Source-specific rights and seller attestations remain separate controls.</p> : <ul style={{ marginBottom: 0 }}>{selected.blockers.map((reason, index) => <li key={index} style={{ margin: '7px 0', color: '#fbbf24' }}>{reason}</li>)}</ul>}
                  <p style={muted}>Governance: {selected.checks.governanceDecision} · Quality review recorded: {selected.checks.reviewRecorded ? 'Yes' : 'No'} · Rights review records: {selected.checks.rightsReviewCount}</p>
                </section>
              </section>
            )}
          </>
        )}

        {tab === 'revenue' && revops && (
          <>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, marginBottom: 18 }}>
              <article style={panel}><div style={muted}>Total leads (pipeline records)</div><strong style={{ fontSize: 28 }}>{revops.leads.total}</strong></article>
              <article style={panel}><div style={muted}>Orders recorded</div><strong style={{ fontSize: 28 }}>{revops.orders.total}</strong></article>
              <article style={panel}><div style={muted}>Database PAID order gross</div><strong style={{ fontSize: 28 }}>{money(revops.orders.paidOrderGrossCents)}</strong><p style={muted}>Not settlement-confirmed or cleared revenue.</p></article>
              <article style={panel}><div style={muted}>Subscriptions recorded</div><strong style={{ fontSize: 28 }}>{revops.subscriptions.total}</strong></article>
              <article style={panel}><div style={muted}>Products passing readiness gate</div><strong style={{ fontSize: 28 }}>{revops.productReadiness.eligible} / {revops.productReadiness.total}</strong></article>
            </section>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 14 }}>
              <article style={panel}>
                <h2 style={{ marginTop: 0 }}>Lead pipeline</h2>
                {revops.leads.byStage.length ? revops.leads.byStage.map(item => <div key={item.stage} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #26364c', padding: '9px 0' }}><span>{item.stage}</span><strong>{item.count}</strong></div>) : <p style={muted}>No lead-stage records returned.</p>}
                <p><a href="/pipeline" style={{ color: '#93c5fd' }}>Open lead and sales workspace →</a></p>
              </article>
              <article style={panel}>
                <h2 style={{ marginTop: 0 }}>Order status</h2>
                {revops.orders.byStatus.length ? revops.orders.byStatus.map(item => <div key={item.status} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #26364c', padding: '9px 0' }}><span>{item.status}</span><strong>{item.count}</strong></div>) : <p style={muted}>No order records returned.</p>}
                <p style={muted}>{revops.orders.note}</p>
              </article>
              <article style={panel}>
                <h2 style={{ marginTop: 0 }}>Recurring subscriptions</h2>
                {revops.subscriptions.byStatusAndInterval.length ? revops.subscriptions.byStatusAndInterval.map(item => <div key={item.status + item.interval} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #26364c', padding: '9px 0' }}><span>{item.status} · {item.interval}</span><strong>{item.count}</strong></div>) : <p style={muted}>No subscription records returned.</p>}
                <p style={muted}>Subscription records are not proof of successful renewal or collected funds.</p>
              </article>
              <article style={panel}>
                <h2 style={{ marginTop: 0 }}>Metrics not yet available</h2>
                <ul>{revops.unavailableMetrics.map(metric => <li key={metric} style={{ margin: '7px 0', ...muted }}>{metric}</li>)}</ul>
              </article>
            </section>
          </>
        )}
        {tab === 'revenue' && !revops && !loading && <section style={panel}><p style={muted}>Revenue operations data is unavailable.</p></section>}
        <footer style={{ ...muted, marginTop: 22 }}>Management data is read from existing production records. This console does not create prices, activate billing, publish listings, contact buyers, issue payouts or move funds. Only independently verified cleared payments may be reported as revenue.</footer>
      </div>
    </main>
  );
}
