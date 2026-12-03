'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Candidate = {
  offer: { id: string; title: string; category: string; company: string; description: string; location: string; askingPriceCents: number | null; website: string | null; authority: string };
  score: number; categoryMatch: boolean; locationMatch: boolean; priceFit: boolean; spreadSignalCents: number | null;
};
type Opportunity = { id: string; title: string; category: string; buyerCompany: string; description: string; budgetCents: number | null; createdAt: string; candidateCount: number; candidates: Candidate[] };
type Radar = { summary: { openBuyerRequests: number; authorizedOffers: number; buyerRequestsWithCandidates: number; candidatePairs: number; positiveBudgetSpreadSignals: number }; opportunities: Opportunity[]; note: string; updatedAt: string };
const money = (cents: number | null) => cents == null ? 'Not provided' : (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const panel: React.CSSProperties = { background: '#111d2e', border: '1px solid #293d57', borderRadius: 13, padding: 18 };
const muted: React.CSSProperties = { color: '#91a5c0', fontSize: 12, lineHeight: 1.55 };
const date = (value: string) => new Date(value).toLocaleDateString();

export default function DealRadarPage() {
  const [radar, setRadar] = useState<Radar | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setRefreshing(true); setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in with an administrator account.');
      const response = await fetch(API + '/agents/broker/admin/radar', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load the deal radar.');
      setRadar(data);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load the deal radar.'); }
    finally { setRefreshing(false); setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return <main style={{ minHeight: '100vh', padding: 24, background: '#0b1220', color: '#e5edf8' }}>
    <div style={{ maxWidth: 1180, margin: '0 auto' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <a href="/opportunity-scout" style={{ color: "#93c5fd" }}>Opportunity Scout</a>
          <a href="/deal-control" style={{ color: '#93c5fd' }}>Deal Control</a>
          <a href="/broker" style={{ color: '#93c5fd' }}>Opportunity Exchange</a>
          <a href="/commission-ledger" style={{ color: '#93c5fd' }}>Commission Ledger</a>
        </div>
        <button onClick={() => void load()} disabled={refreshing} style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid #36506e', background: '#172a42', color: '#e5edf8' }}>{refreshing ? 'Refreshing…' : 'Refresh radar'}</button>
      </nav>
      <p style={{ color: '#4dd6cf', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>Project EVERYTHING · Demand intelligence</p>
      <h1 style={{ fontSize: 32, fontWeight: 800, margin: '5px 0' }}>Deal Radar</h1>
      <p style={{ ...muted, maxWidth: 820 }}>Find where opted-in buyer demand overlaps with supplier offers. The radar ranks candidate matches using category, description, location and budget fit. It does not expose contact details or assume that an offer is independently verified.</p>
      {error && <div role="alert" style={{ margin: '16px 0', padding: 12, borderRadius: 9, background: '#421f2a', color: '#ffd5dc' }}>{error}</div>}
      {radar && <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(175px,1fr))', gap: 12, margin: '22px 0' }}>
        <Metric label="Open buyer requests" value={radar.summary.openBuyerRequests}/>
        <Metric label="Supplier offers (attested)" value={radar.summary.authorizedOffers}/>
        <Metric label="Requests with candidates" value={radar.summary.buyerRequestsWithCandidates}/>
        <Metric label="Candidate pairs" value={radar.summary.candidatePairs}/>
        <Metric label="Positive budget/price signals" value={radar.summary.positiveBudgetSpreadSignals}/>
      </section>}
      <section style={{ display: 'grid', gap: 14 }}>
        <h2 style={{ fontSize: 21, fontWeight: 750 }}>Highest-fit buyer opportunities</h2>
        {loading && <p style={muted}>Reading current buyer and supplier records…</p>}
        {!loading && radar?.opportunities.length === 0 && <div style={panel}>No opted-in buyer requests are currently available. New opportunities will appear when buyers post a request and permit matching.</div>}
        {radar?.opportunities.map(item => <article key={item.id} style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div><p style={{ color: '#4dd6cf', fontSize: 11, fontWeight: 750, letterSpacing: 1.2 }}>{item.category.toUpperCase()} · {date(item.createdAt)}</p>
              <h3 style={{ fontSize: 19, fontWeight: 750 }}>{item.title}</h3>
              <p style={muted}>Buyer: {item.buyerCompany} · Budget: {money(item.budgetCents)}</p></div>
            <strong style={{ color: '#bfdbfe' }}>{item.candidateCount} candidates</strong>
          </div>
          <p style={{ ...muted, marginTop: 8 }}>{item.description}</p>
          {item.candidates.length > 0 && <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            {item.candidates.map(candidate => <div key={candidate.offer.id} style={{ background: '#0a1424', border: '1px solid #30445e', borderRadius: 10, padding: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div><strong>{candidate.offer.title}</strong><p style={muted}>{candidate.offer.company} · {candidate.offer.category} · {candidate.offer.location || 'Location not listed'}</p></div>
                <strong style={{ color: candidate.score >= 70 ? '#86efac' : '#fcd34d' }}>{candidate.score}/100 fit</strong>
              </div>
              <p style={{ ...muted, marginTop: 7 }}>Asking price: {money(candidate.offer.askingPriceCents)} · Budget fit: {candidate.priceFit ? 'Within stated budget' : 'Not established'} · Supplier status: Self-attested</p>
              <p style={{ ...muted, marginTop: 4 }}>Budget less asking price: {money(candidate.spreadSignalCents)} <em>(not profit or verified margin)</em></p>
              <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 8 }}>
                {candidate.categoryMatch && <Tag>Category match</Tag>}
                {candidate.locationMatch && <Tag>Location match</Tag>}
                {candidate.priceFit && <Tag>Budget fit</Tag>}
                {candidate.offer.website && <a href={candidate.offer.website} target="_blank" rel="noreferrer" style={{ color: '#93c5fd', fontSize: 12 }}>Supplier website ↗</a>}
              </div>
            </div>)}
          </div>}
        </article>)}
      </section>
      {radar && <p style={{ ...muted, marginTop: 20 }}>{radar.note} Last refreshed {new Date(radar.updatedAt).toLocaleString()}.</p>}
    </div>
  </main>;
}
function Metric({ label, value }: { label: string; value: number }) {
  return <article style={panel}><p style={muted}>{label}</p><strong style={{ display: 'block', fontSize: 27, marginTop: 6 }}>{value}</strong></article>;
}
function Tag({ children }: { children: React.ReactNode }) {
  return <span style={{ fontSize: 11, color: '#b6e6db', background: '#123a31', padding: '4px 8px', borderRadius: 20 }}>{children}</span>;
}
