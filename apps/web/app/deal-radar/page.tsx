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
              <DealEconomics budgetCents={item.budgetCents} supplierAskCents={candidate.offer.askingPriceCents} />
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


type CostField = 'salePrice' | 'supplierCost' | 'fulfillment' | 'shipping' | 'marketing' | 'fixedPaymentFee' | 'platformFeePct' | 'paymentFeePct' | 'refundReservePct' | 'taxReservePct' | 'brokerCommissionPct';
const economicsFields: { key: CostField; label: string; unit: string; step: string }[] = [
  { key: 'salePrice', label: 'Proposed buyer price', unit: '$', step: '0.01' },
  { key: 'supplierCost', label: 'Supplier cost / ask', unit: '$', step: '0.01' },
  { key: 'fulfillment', label: 'Fulfillment / labor', unit: '$', step: '0.01' },
  { key: 'shipping', label: 'Shipping / logistics', unit: '$', step: '0.01' },
  { key: 'marketing', label: 'Acquisition / marketing', unit: '$', step: '0.01' },
  { key: 'fixedPaymentFee', label: 'Fixed payment fee', unit: '$', step: '0.01' },
  { key: 'platformFeePct', label: 'Platform fee', unit: '%', step: '0.01' },
  { key: 'paymentFeePct', label: 'Payment fee', unit: '%', step: '0.01' },
  { key: 'refundReservePct', label: 'Refund / dispute reserve', unit: '%', step: '0.01' },
  { key: 'taxReservePct', label: 'Tax reserve', unit: '%', step: '0.01' },
  { key: 'brokerCommissionPct', label: 'Broker commission', unit: '%', step: '0.01' },
];
function DealEconomics({ budgetCents, supplierAskCents }: { budgetCents: number | null; supplierAskCents: number | null }) {
  const [values, setValues] = useState<Partial<Record<CostField, string>>>({
    supplierCost: supplierAskCents == null ? '' : (supplierAskCents / 100).toFixed(2),
  });
  const [open, setOpen] = useState(false);
  const update = (key: CostField, value: string) => setValues(previous => ({ ...previous, [key]: value }));
  const parsed = economicsFields.map(field => {
    const raw = values[field.key];
    return raw !== undefined && raw.trim() !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null;
  });
  const complete = parsed.every(value => value !== null);
  const [sale, supplier, fulfillment, shipping, marketing, fixedFee, platformPct, paymentPct, refundPct, taxPct, commissionPct] = parsed;
  const validRates = [platformPct, paymentPct, refundPct, taxPct, commissionPct].every(value => value !== null && value <= 100);
  const result = complete && validRates
    ? (() => {
        const gross = sale! - supplier! - fulfillment! - shipping! - marketing!;
        const platformFee = sale! * platformPct! / 100;
        const paymentFee = sale! * paymentPct! / 100 + fixedFee!;
        const reserves = sale! * (refundPct! + taxPct!) / 100;
        const commission = Math.max(0, gross - platformFee - paymentFee - reserves) * commissionPct! / 100;
        const net = gross - platformFee - paymentFee - reserves - commission;
        return { gross, platformFee, paymentFee, reserves, commission, net, margin: sale! > 0 ? net / sale! * 100 : null };
      })()
    : null;
  const fmt = (amount: number) => amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const fieldStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 5, padding: '9px 10px', borderRadius: 8, border: '1px solid #34445d', background: '#0b1423', color: '#edf4ff' };
  return <section style={{ marginTop: 13, border: '1px solid #36506e', borderRadius: 10, padding: 12 }}>
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, background: 'transparent', border: 0, color: '#bfdbfe', padding: 0, textAlign: 'left', fontWeight: 750 }}>
      <span>Deal economics calculator · scenario only</span><span>{open ? '−' : '+'}</span>
    </button>
    {open && <>
      <p style={{ ...muted, margin: '9px 0 12px' }}>Enter a proposed transaction price and every cost/rate. Blank means unknown—not zero. Supplier ask is prefilled only when recorded. This calculator does not save, quote, contact anyone, or create a deal.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 9 }}>
        {economicsFields.map(field => <label key={field.key} style={{ color: '#d7e3f4', fontSize: 11 }}>
          {field.label} ({field.unit})
          <input type="number" min="0" max={field.unit === '%' ? 100 : undefined} step={field.step} value={values[field.key] ?? ''} onChange={event => update(field.key, event.target.value)} placeholder="Enter known amount" style={fieldStyle} />
        </label>)}
      </div>
      {budgetCents !== null && values.salePrice !== undefined && values.salePrice.trim() !== '' && Number(values.salePrice) * 100 > budgetCents && <p role="alert" style={{ color: '#fbbf24', fontSize: 12 }}>Warning: proposed buyer price exceeds the recorded buyer budget.</p>}
      {!complete && <p style={{ ...muted, marginBottom: 0 }}>Complete all 11 fields to calculate. Enter 0 when a cost or rate is confirmed to be zero.</p>}
      {complete && !validRates && <p role="alert" style={{ color: '#fca5a5', fontSize: 12 }}>Percentage rates must be between 0 and 100.</p>}
      {result && <div style={{ marginTop: 12, background: '#0b1423', borderRadius: 9, padding: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 10 }}>
          <div><span style={muted}>Gross spread before fees</span><strong style={{ display: 'block' }}>{fmt(result.gross)}</strong></div>
          <div><span style={muted}>Platform + payment fees</span><strong style={{ display: 'block' }}>{fmt(result.platformFee + result.paymentFee)}</strong></div>
          <div><span style={muted}>Reserves</span><strong style={{ display: 'block' }}>{fmt(result.reserves)}</strong></div>
          <div><span style={muted}>Broker commission</span><strong style={{ display: 'block' }}>{fmt(result.commission)}</strong></div>
          <div><span style={muted}>Estimated net contribution</span><strong style={{ display: 'block', color: result.net >= 0 ? '#86efac' : '#fca5a5' }}>{fmt(result.net)}</strong></div>
          <div><span style={muted}>Estimated net margin</span><strong style={{ display: 'block' }}>{result.margin === null ? '—' : result.margin.toFixed(2) + '%'}</strong></div>
        </div>
        <p style={{ ...muted, marginBottom: 0 }}>Formula: proposed sale price less supplier cost, fulfillment, shipping, marketing, platform/payment fees, refund/tax reserves, and broker commission. Commission is modeled as a share of positive contribution after fees and reserves. Values are user-entered estimates, not verified costs or earnings.</p>
      </div>}
    </>}
  </section>;
}
