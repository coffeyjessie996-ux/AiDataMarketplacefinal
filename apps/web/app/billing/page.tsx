'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import AgentWorkspaceNav from '../agents/AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Plan = {
  id: string; code: string; name: string; description: string; vertical: string;
  billingInterval: 'MONTH' | 'YEAR'; amountCents: number | null; currency: string;
  includedRequests: number | null; includedRecords: number | null;
};
const panel: CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 16 };
const muted: CSSProperties = { color: '#94a3b8', fontSize: 13, lineHeight: 1.5 };

export default function BillingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('Loading available plans…');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const token = localStorage.getItem('auth_token');
        if (!token) throw new Error('Sign in to view available marketplace plans.');
        const response = await fetch(`${API}/billing-catalog/available`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Unable to load plans.');
        if (!active) return;
        setPlans(Array.isArray(data.plans) ? data.plans : []);
        setNote(data.note || 'Plans are displayed for information only.');
        setError('');
      } catch (e) {
        if (!active) return;
        setError(e instanceof Error ? e.message : 'Unable to load plans.');
        setNote('');
      }
    }
    void load();
    return () => { active = false; };
  }, []);
  const money = (plan: Plan) => plan.amountCents == null ? 'Pricing to be announced' :
    new Intl.NumberFormat('en-US', { style: 'currency', currency: plan.currency }).format(plan.amountCents / 100);
  return (
    <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '28px 18px', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 20 }}>
          <p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 700, letterSpacing: 1.2 }}>PROJECT EVERYTHING · BUYER BILLING</p>
          <h1 style={{ fontSize: 30, margin: '6px 0 8px' }}>Plans & pricing</h1>
          <p style={muted}>Published subscription options for eligible data products across marketplace verticals.</p>
        </header>
        {error && <section role="alert" style={{ ...panel, borderColor: '#b45353', color: '#fecaca' }}>{error}</section>}
        {!error && plans.length === 0 && <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>No published plans yet</h2>
          <p style={muted}>The subscription and usage-pricing catalog is being prepared. Draft prices are not shown to buyers and cannot be purchased.</p>
        </section>}
        {plans.map(plan => (
          <section key={plan.id} style={panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div><h2 style={{ margin: '0 0 6px', fontSize: 20 }}>{plan.name}</h2><p style={muted}>{plan.vertical} · {plan.billingInterval.toLowerCase()}</p></div>
              <strong style={{ fontSize: 22 }}>{money(plan)}{plan.amountCents != null ? <span style={muted}> / {plan.billingInterval === 'YEAR' ? 'year' : 'month'}</span> : null}</strong>
            </div>
            <p>{plan.description}</p>
            <p style={muted}>Included monthly requests: {plan.includedRequests ?? 'Not specified'} · Records: {plan.includedRecords ?? 'Not specified'}</p>
            <p style={muted}>Checkout is not enabled. Contact the marketplace team to discuss availability.</p>
          </section>
        ))}
        <section style={{ ...panel, borderColor: '#475569' }}>
          <strong>Billing status</strong>
          <p style={muted}>{note}</p>
          <p style={muted}>No checkout session, invoice, subscription, or charge can be initiated from this page.</p>
        </section>
      </div>
    </main>
  );
}
