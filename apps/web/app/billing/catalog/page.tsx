'use client';

import { useCallback, useEffect, useState, type FormEvent, type CSSProperties } from 'react';
import AgentWorkspaceNav from '../../agents/AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Plan = {
  id: string; code: string; name: string; vertical: string; billingInterval: string;
  amountCents: number | null; currency: string; status: string; approvalRequired: boolean;
};
type UsageRate = {
  id: string; code: string; displayName: string; vertical: string; unitName: string;
  unitsPerBlock: number; pricePerBlockCents: number | null; status: string;
};
const panel: CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 16 };
const field: CSSProperties = { width: '100%', padding: 10, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8', marginTop: 5 };
const muted: CSSProperties = { color: '#94a3b8', fontSize: 13, lineHeight: 1.5 };
const button: CSSProperties = { background: '#172b46', color: '#dbeafe', border: '1px solid #60a5fa', borderRadius: 8, padding: '10px 14px', fontWeight: 700, cursor: 'pointer' };

export default function BillingCatalogAdminPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [rates, setRates] = useState<UsageRate[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [vertical, setVertical] = useState('GLOBAL');
  const [interval, setInterval] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [price, setPrice] = useState('');
  const [requests, setRequests] = useState('');
  const [records, setRecords] = useState('');

  const load = useCallback(async () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account.');
    const response = await fetch(`${API}/billing-catalog`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to load the billing catalog.');
    setPlans(Array.isArray(data.plans) ? data.plans : []);
    setRates(Array.isArray(data.usageRateCards) ? data.usageRateCards : []);
  }, []);

  useEffect(() => {
    let active = true;
    load().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load catalog.'); });
    return () => { active = false; };
  }, [load]);

  async function createDraft(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in again.');
      const amount = price.trim() === '' ? null : Math.round(Number(price) * 100);
      if (amount !== null && (!Number.isSafeInteger(amount) || amount < 100)) throw new Error('Enter a valid plan price of at least $1.00, or leave it blank.');
      const response = await fetch(`${API}/billing-catalog/plans`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code, name, description, vertical: vertical.toUpperCase(), billingInterval: interval,
          amountCents: amount, currency: 'USD',
          includedRequests: requests.trim() ? Number(requests) : null,
          includedRecords: records.trim() ? Number(records) : null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.formErrors?.[0] || data.error || 'Unable to create draft plan.');
      setMessage('Draft saved. It is not published, connected to a Stripe price, or purchasable.');
      setCode(''); setName(''); setDescription(''); setPrice(''); setRequests(''); setRecords('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save draft.');
    } finally { setBusy(false); }
  }

  const money = (cents: number | null) => cents === null ? 'Custom / not priced' :
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

  return (
    <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '28px 18px', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 20 }}>
          <p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 700, letterSpacing: 1.2 }}>ADMIN · REVENUE OPERATIONS</p>
          <h1 style={{ fontSize: 30, margin: '6px 0 8px' }}>Billing catalog</h1>
          <p style={muted}>Create proposed plan and usage-rate drafts. This page cannot publish prices or create Stripe products, prices, subscriptions, invoices, or charges.</p>
        </header>
        {error && <section role="alert" style={{ ...panel, borderColor: '#b45353', color: '#fecaca' }}>{error}</section>}
        {message && <section role="status" style={{ ...panel, borderColor: '#475569' }}>{message}</section>}
        <section style={panel}>
          <h2 style={{ marginTop: 0 }}>Create a subscription plan draft</h2>
          <form onSubmit={createDraft} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label>Plan code<input required minLength={2} maxLength={64} value={code} onChange={e => setCode(e.target.value)} placeholder="GLOBAL_PRO_MONTHLY" style={field} /></label>
            <label>Plan name<input required minLength={2} maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="Professional" style={field} /></label>
            <label>Vertical<input value={vertical} onChange={e => setVertical(e.target.value)} placeholder="GLOBAL" style={field} /></label>
            <label>Billing interval<select value={interval} onChange={e => setInterval(e.target.value as 'MONTH' | 'YEAR')} style={field}><option value="MONTH">Monthly</option><option value="YEAR">Annual</option></select></label>
            <label>Proposed price (USD)<input type="number" min="1" step="0.01" value={price} onChange={e => setPrice(e.target.value)} placeholder="Leave blank for custom pricing" style={field} /></label>
            <label>Included API requests<input type="number" min="0" step="1" value={requests} onChange={e => setRequests(e.target.value)} placeholder="Optional" style={field} /></label>
            <label>Included records<input type="number" min="0" step="1" value={records} onChange={e => setRecords(e.target.value)} placeholder="Optional" style={field} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Description<textarea maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} style={{ ...field, minHeight: 82 }} /></label>
            <div style={{ gridColumn: '1 / -1' }}><button type="submit" disabled={busy} style={button}>{busy ? 'Saving draft…' : 'Save draft plan'}</button></div>
          </form>
        </section>
        <section style={panel}>
          <h2 style={{ marginTop: 0 }}>Plan drafts and published entries</h2>
          {plans.length === 0 ? <p style={muted}>No catalog plans have been created.</p> : plans.map(plan => (
            <article key={plan.id} style={{ borderTop: '1px solid #334155', padding: '12px 0' }}>
              <strong>{plan.name}</strong><p style={muted}>{plan.code} · {plan.vertical} · {plan.billingInterval} · {money(plan.amountCents)} · {plan.status} · approval required: {String(plan.approvalRequired)}</p>
            </article>
          ))}
        </section>
        <section style={panel}>
          <h2 style={{ marginTop: 0 }}>Usage rate cards</h2>
          <p style={muted}>Metered pricing remains draft-only. Existing API usage ledgers and statements are not automatically invoiced from these rate cards.</p>
          {rates.map(rate => <article key={rate.id} style={{ borderTop: '1px solid #334155', padding: '12px 0' }}>
            <strong>{rate.displayName}</strong><p style={muted}>{rate.code} · {rate.vertical} · {rate.unitsPerBlock} {rate.unitName} · {money(rate.pricePerBlockCents)} · {rate.status}</p>
          </article>)}
        </section>
      </div>
    </main>
  );
}
