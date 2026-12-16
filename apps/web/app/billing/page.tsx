'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import AgentWorkspaceNav from '../agents/AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Plan = {
  id: string; code: string; name: string; description: string; vertical: string;
  billingInterval: 'MONTH' | 'YEAR'; amountCents: number; currency: string;
  includedRequests: number | null; includedRecords: number | null;
};
type Subscription = {
  id: string; planName: string; vertical: string; status: string; interval: string;
  amountCents: number; currency: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean;
};
const panel: CSSProperties = { background: '#ffffff', border: '1px solid #e3eaf3', borderRadius: 18, padding: 22, marginBottom: 18, boxShadow: '0 12px 34px rgba(28,55,90,.07)' };
const muted: CSSProperties = { color: '#64748b', fontSize: 13, lineHeight: 1.6 };
const action: CSSProperties = { border: '1px solid #2563eb', background: 'linear-gradient(120deg,#2563eb,#0891b2)', color: '#ffffff', borderRadius: 11, padding: '11px 16px', cursor: 'pointer', fontWeight: 700 };

export default function BillingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [note, setNote] = useState('Loading billing information…');

  const load = useCallback(async () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in to view marketplace billing.');
    const headers = { Authorization: `Bearer ${token}` };
    const [planResponse, subscriptionResponse] = await Promise.all([
      fetch(`${API}/billing-subscriptions/available`, { headers, cache: 'no-store' }),
      fetch(`${API}/billing-subscriptions/mine`, { headers, cache: 'no-store' }),
    ]);
    const [planData, subscriptionData] = await Promise.all([
      planResponse.json().catch(() => ({})),
      subscriptionResponse.json().catch(() => ({})),
    ]);
    if (!planResponse.ok) throw new Error(planData.error || 'Unable to load published plans.');
    if (!subscriptionResponse.ok) throw new Error(subscriptionData.error || 'Unable to load your subscriptions.');
    setPlans(Array.isArray(planData.plans) ? planData.plans : []);
    setSubscriptions(Array.isArray(subscriptionData.subscriptions) ? subscriptionData.subscriptions : []);
    setCheckoutEnabled(planData.checkoutEnabled === true);
    setNote(planData.checkoutEnabled === true
      ? 'Checkout is available only for plans explicitly published and approved by the marketplace.'
      : 'Plans are shown only after approval. Checkout remains inactive until separately authorized.');
  }, []);

  useEffect(() => {
    let active = true;
    load().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load billing.'); });
    return () => { active = false; };
  }, [load]);

  const money = (cents: number, currency: string) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);

  async function startCheckout(plan: Plan) {
    setBusyId(plan.id);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in again.');
      const response = await fetch(`${API}/billing-subscriptions/${encodeURIComponent(plan.id)}/checkout`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `plan-${plan.id}-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to start checkout.');
      if (typeof data.checkoutUrl !== 'string' || !data.checkoutUrl.startsWith('https://checkout.stripe.com/')) {
        throw new Error('Stripe did not return a valid hosted checkout link.');
      }
      window.location.assign(data.checkoutUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to start checkout.');
      setBusyId('');
    }
  }

  async function openPortal(subscription: Subscription) {
    setBusyId(subscription.id);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in again.');
      const response = await fetch(`${API}/billing-subscriptions/${encodeURIComponent(subscription.id)}/portal`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to open subscription management.');
      if (typeof data.url !== 'string' || !data.url.startsWith('https://billing.stripe.com/')) {
        throw new Error('Stripe did not return a valid billing portal link.');
      }
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to open billing portal.');
      setBusyId('');
    }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#f4f8fd', color: '#14243b', padding: '28px 18px', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 20 }}>
          <p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 700, letterSpacing: 1.2 }}>PROJECT EVERYTHING · B2B BILLING</p>
          <h1 style={{ fontSize: 30, margin: '6px 0 8px' }}>Plans, subscriptions & billing</h1>
          <p style={muted}>Recurring access to approved data products, APIs and business intelligence services. One-time purchases remain separate from subscription access.</p>
        </header>
        {error && <section role="alert" style={{ ...panel, borderColor: '#f2b8b5', color: '#9f2822' }}>{error}</section>}

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Your subscriptions</h2>
          {subscriptions.length === 0 ? <p style={muted}>No recurring subscriptions are recorded for this account.</p> : subscriptions.map(item => (
            <article key={item.id} style={{ borderTop: '1px solid #e3eaf3', padding: '14px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{item.planName}</strong>
                  <p style={muted}>{item.vertical} · {item.interval} · {item.status.toUpperCase()}</p>
                  <p style={muted}>{money(item.amountCents, item.currency)} / {item.interval} {item.currentPeriodEnd ? `· Current period ends ${new Date(item.currentPeriodEnd).toLocaleDateString()}` : ''}</p>
                  {item.cancelAtPeriodEnd && <p style={{ ...muted, color: '#fbbf24' }}>Cancellation is scheduled at the end of the current period.</p>}
                </div>
                <button type="button" style={action} disabled={busyId === item.id} onClick={() => void openPortal(item)}>
                  {busyId === item.id ? 'Opening…' : 'Manage billing'}
                </button>
              </div>
            </article>
          ))}
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Available business plans</h2>
          {plans.length === 0 && <p style={muted}>No plans have been approved and published yet. Draft prices are not displayed to buyers.</p>}
          {plans.map(plan => (
            <article key={plan.id} style={{ borderTop: '1px solid #334155', padding: '16px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h3 style={{ margin: '0 0 6px', fontSize: 19 }}>{plan.name}</h3>
                  <p style={muted}>{plan.vertical} · billed {plan.billingInterval.toLowerCase()}</p>
                </div>
                <strong style={{ fontSize: 22 }}>{money(plan.amountCents, plan.currency)}<span style={muted}> / {plan.billingInterval === 'YEAR' ? 'year' : 'month'}</span></strong>
              </div>
              <p>{plan.description}</p>
              <p style={muted}>Included API requests: {plan.includedRequests ?? 'Not specified'} · Records: {plan.includedRecords ?? 'Not specified'}</p>
              <button type="button" style={{ ...action, opacity: checkoutEnabled ? 1 : 0.55 }} disabled={!checkoutEnabled || busyId === plan.id} onClick={() => void startCheckout(plan)}>
                {busyId === plan.id ? 'Preparing secure checkout…' : checkoutEnabled ? 'Subscribe securely' : 'Checkout not activated'}
              </button>
            </article>
          ))}
        </section>

        <section style={{ ...panel, borderColor: '#cbd8e8' }}>
          <strong>Billing safeguards</strong>
          <p style={muted}>{note}</p>
          <p style={muted}>Subscription status and access are updated from verified Stripe webhooks, not browser redirects. Failed payments do not erase one-time purchases. Usage-rate cards remain separate and cannot create charges while draft-only.</p>
        </section>
      </div>
    </main>
  );
}
