'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Dataset = {
  id: string;
  title: string;
  category: string;
  description: string;
  priceCents: number;
  monthlyPriceCents?: number | null;
  annualPriceCents?: number | null;
  qualityScore: number;
  licenseType: string;
  sourceCount: number;
  tags: string[];
  createdAt: string;
  updatedAt?: string;
};

type Overview = {
  snapshot?: {
    publishedDatasets: number;
    paidOrders: number;
    recordedPaidOrderValueCents: number;
  };
};

function money(cents: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

function sourceNames(dataset: Dataset) {
  return dataset.tags.filter(tag => tag.startsWith('source:')).map(tag => tag.slice('source:'.length));
}

function canDeliverFiles(dataset: Dataset) {
  const sources = sourceNames(dataset);
  return dataset.tags.includes('factory:v1') &&
    dataset.licenseType !== 'restricted' &&
    sources.length === 1 &&
    sources[0] === 'nws_api_forecasts' &&
    dataset.tags.includes('license-review-status:seller_reviewed') &&
    dataset.tags.some(tag => tag.startsWith('license-review-evidence:'));
}

export default function MarketplacePage() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState('');
  const [subscriptionsEnabled, setSubscriptionsEnabled] = useState(false);

  const loadCatalog = useCallback(async (search = '') => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim().length >= 2) params.set('q', search.trim());
      const [catalogResponse, overviewResponse, subscriptionResponse] = await Promise.all([
        fetch(`${API}/datasets?${params.toString()}`, { cache: 'no-store' }),
        fetch(`${API}/marketplace/overview`, { cache: 'no-store' }),
        fetch(`${API}/subscriptions/weather-availability`, { cache: 'no-store' }),
      ]);
      const catalog = await catalogResponse.json().catch(() => ({}));
      const stats = await overviewResponse.json().catch(() => ({}));
      const recurring = await subscriptionResponse.json().catch(() => ({}));
      if (!catalogResponse.ok) throw new Error(catalog.error || 'The marketplace catalog could not be loaded.');
      setDatasets(Array.isArray(catalog.datasets) ? catalog.datasets : []);
      setOverview(overviewResponse.ok ? stats : null);
      setSubscriptionsEnabled(subscriptionResponse.ok && recurring.enabled === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The marketplace catalog could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void loadCatalog(query);
  };

  const startPurchase = async (dataset: Dataset) => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      setNotice('Sign in or create a buyer account before purchasing.');
      return;
    }
    setAction(dataset.id);
    setNotice('');
    try {
      const response = await fetch(`${API}/orders`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ datasetId: dataset.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Checkout could not be started.');
      if (typeof data.checkoutUrl !== 'string') throw new Error('The payment provider did not return a checkout link.');
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Checkout could not be started.');
    } finally {
      setAction('');
    }
  };

  const startSubscription = async (dataset: Dataset, interval: 'month' | 'year') => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      setNotice('Sign in or create a buyer account before starting a subscription.');
      return;
    }
    setAction(`${dataset.id}:${interval}`);
    setNotice('');
    try {
      const response = await fetch(`${API}/subscriptions/checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ datasetId: dataset.id, interval }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Subscription checkout is not available.');
      if (typeof data.checkoutUrl !== 'string') throw new Error('The payment provider did not return a checkout link.');
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Subscription checkout is not available.');
    } finally {
      setAction('');
    }
  };

  const snapshot = overview?.snapshot;

  return (
    <main style={{ minHeight: '100vh', background: '#08111f', color: '#e5edf8', padding: '28px 18px 60px' }}>
      <div style={{ maxWidth: 1160, margin: '0 auto' }}>
        <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 30 }}>
          <a href="/" style={{ color: '#e5edf8', textDecoration: 'none', fontWeight: 800, letterSpacing: 1.5 }}>PROJECT EVERYTHING</a>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14 }}>
            <a href="/companion-factory" style={{ color: '#9fb2ca' }}>Companion Factory</a>
            <a href="/api-access" style={{ color: '#9fb2ca' }}>API access</a>
            <a href="/login" style={{ color: '#9fb2ca' }}>Sign in</a>
            <a href="/register" style={{ color: '#9fb2ca' }}>Create account</a>
          </div>
        </nav>

        <section style={{ padding: 'clamp(24px, 5vw, 52px)', border: '1px solid #263951', borderRadius: 22, background: 'linear-gradient(135deg,#10233b,#101a2b 58%,#132c32)', marginBottom: 22 }}>
          <p style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>GLOBAL DATA & INTELLIGENCE EXCHANGE</p>
          <h1 style={{ fontSize: 'clamp(34px, 6vw, 58px)', lineHeight: 1.04, margin: '12px 0 16px', maxWidth: 800 }}>Find the data. Choose how to receive it.</h1>
          <p style={{ maxWidth: 780, color: '#b7c7d9', lineHeight: 1.7, fontSize: 16, margin: 0 }}>
            A cross-industry marketplace for verified, rights-reviewed data products and business intelligence. Buy a file, subscribe to recurring updates, or integrate eligible products through an API.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, marginTop: 24 }}>
            {['One-time file purchases', 'Recurring subscriptions', 'API delivery', 'Enterprise licensing'].map(item => (
              <span key={item} style={{ border: '1px solid #36516b', color: '#c5d6e7', padding: '8px 11px', borderRadius: 999, fontSize: 12 }}>{item}</span>
            ))}
          </div>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginBottom: 24 }}>
          {[
            ['Published listings', snapshot ? snapshot.publishedDatasets.toLocaleString() : '—'],
            ['Paid orders recorded', snapshot ? snapshot.paidOrders.toLocaleString() : '—'],
            ['Recorded order value', snapshot ? money(snapshot.recordedPaidOrderValueCents) : '—'],
          ].map(([label, value]) => (
            <div key={label} style={{ background: '#101a2b', border: '1px solid #263951', borderRadius: 12, padding: 16 }}>
              <span style={{ display: 'block', color: '#93a8bf', fontSize: 12 }}>{label}</span>
              <strong style={{ display: 'block', fontSize: 25, marginTop: 7 }}>{value}</strong>
            </div>
          ))}
        </section>
        <p style={{ color: '#8297ae', fontSize: 11, lineHeight: 1.5, marginTop: -14, marginBottom: 22 }}>
          Counts come from stored marketplace records. Paid-order totals are database statuses, not independent processor settlement or cleared-cash verification.
        </p>

        <section style={{ background: '#101a2b', border: '1px solid #263951', borderRadius: 16, padding: 18, marginBottom: 22 }}>
          <form onSubmit={search} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search datasets, categories, or descriptions" aria-label="Search marketplace" style={{ flex: '1 1 260px', minWidth: 0, padding: 13, borderRadius: 8, border: '1px solid #40536b', background: '#091423', color: '#f1f5f9' }} />
            <button type="submit" disabled={loading} style={{ padding: '12px 20px', borderRadius: 8, border: 0, background: '#0e8b83', color: 'white', fontWeight: 700 }}>{loading ? 'Searching…' : 'Search marketplace'}</button>
            <button type="button" onClick={() => { setQuery(''); void loadCatalog(); }} style={{ padding: '12px 16px', borderRadius: 8, border: '1px solid #40536b', background: 'transparent', color: '#c5d6e7' }}>Clear</button>
          </form>
        </section>

        {notice && <p role="status" style={{ padding: 13, background: '#26321f', color: '#d9f99d', borderRadius: 9, lineHeight: 1.5 }}>{notice} <a href="/login" style={{ color: '#bef264' }}>Sign in</a></p>}
        {error && <p role="alert" style={{ padding: 13, background: '#3b1d26', color: '#fecdd3', borderRadius: 9 }}>{error}</p>}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, margin: '26px 0 12px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>Available data products</h2>
          <span style={{ color: '#91a4bb', fontSize: 13 }}>{loading ? 'Loading live catalog…' : `${datasets.length} listing(s) returned`}</span>
        </div>

        {loading ? <p style={{ color: '#9fb2ca' }}>Loading published products from the marketplace database…</p> :
          datasets.length === 0 ? (
            <section style={{ padding: 26, border: '1px dashed #40536b', borderRadius: 14, textAlign: 'center', color: '#9fb2ca' }}>
              <h3 style={{ color: '#e5edf8', marginTop: 0 }}>No matching published products yet</h3>
              <p style={{ lineHeight: 1.6 }}>We only display real published listings. Research records and draft products are not presented as items for sale.</p>
              <button type="button" onClick={() => void loadCatalog()} style={{ padding: '10px 15px', borderRadius: 8, border: '1px solid #40536b', background: '#17263a', color: '#e5edf8' }}>Refresh catalog</button>
            </section>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,310px),1fr))', gap: 14 }}>
              {datasets.map(dataset => {
                const deliverable = canDeliverFiles(dataset);
                const sources = sourceNames(dataset);
                const canRecurring = deliverable && subscriptionsEnabled && ((dataset.monthlyPriceCents ?? 0) >= 100 || (dataset.annualPriceCents ?? 0) >= 100);
                return (
                  <article key={dataset.id} style={{ background: '#101a2b', border: '1px solid #2a3c52', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <span style={{ color: '#67d6cb', fontSize: 11, fontWeight: 800, letterSpacing: 1.2 }}>{dataset.category}</span>
                      <span style={{ color: '#9fb2ca', fontSize: 11 }}>Quality score {dataset.qualityScore}/100</span>
                    </div>
                    <h3 style={{ margin: 0, fontSize: 20 }}>{dataset.title}</h3>
                    <p style={{ color: '#b4c3d5', lineHeight: 1.6, fontSize: 13, margin: 0, flex: 1 }}>{dataset.description}</p>
                    <div style={{ color: '#8fa4bd', fontSize: 11 }}>Sources: {dataset.sourceCount} · License: {dataset.licenseType} · Updated: {new Date(dataset.updatedAt || dataset.createdAt).toLocaleDateString()}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {deliverable ? ['CSV', 'JSON', 'NDJSON', 'TSV'].map(format => <span key={format} style={{ background: '#153a3b', color: '#9de6df', borderRadius: 5, padding: '5px 7px', fontSize: 10 }}>{format}</span>) :
                        <span style={{ background: '#3a3020', color: '#f5d28c', borderRadius: 5, padding: '5px 7px', fontSize: 10 }}>Delivery review required</span>}
                      {sources.includes('nws_api_forecasts') && <span style={{ background: '#1b304b', color: '#a8c8ed', borderRadius: 5, padding: '5px 7px', fontSize: 10 }}>API adapter supported</span>}
                    </div>
                    <div style={{ borderTop: '1px solid #2b3c51', paddingTop: 12 }}>
                      <div style={{ fontSize: 22, fontWeight: 800 }}>{dataset.priceCents > 0 ? money(dataset.priceCents) : 'Price on request'}</div>
                      {deliverable && dataset.priceCents > 0 ? (
                        <button type="button" onClick={() => void startPurchase(dataset)} disabled={Boolean(action)} style={{ width: '100%', padding: 11, marginTop: 10, border: 0, borderRadius: 8, background: '#0e8b83', color: 'white', fontWeight: 800 }}>
                          {action === dataset.id ? 'Preparing checkout…' : 'Buy dataset'}
                        </button>
                      ) : <p style={{ color: '#a5b4c7', fontSize: 12, marginBottom: 0 }}>This listing is visible for discovery; automated checkout is not currently enabled for this source.</p>}
                      {canRecurring && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, marginTop: 8 }}>
                          {dataset.monthlyPriceCents && <button type="button" onClick={() => void startSubscription(dataset, 'month')} disabled={Boolean(action)} style={{ padding: 9, borderRadius: 7, border: '1px solid #42647d', background: '#17263a', color: '#d8e8f7', fontSize: 12 }}>{money(dataset.monthlyPriceCents)}/mo</button>}
                          {dataset.annualPriceCents && <button type="button" onClick={() => void startSubscription(dataset, 'year')} disabled={Boolean(action)} style={{ padding: 9, borderRadius: 7, border: '1px solid #42647d', background: '#17263a', color: '#d8e8f7', fontSize: 12 }}>{money(dataset.annualPriceCents)}/yr</button>}
                        </div>
                      )}
                      {deliverable && <a href="/api-access" style={{ display: 'inline-block', marginTop: 10, color: '#85c8f4', fontSize: 12 }}>Use API after purchase →</a>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

        <section style={{ marginTop: 34, background: '#101a2b', border: '1px solid #263951', borderRadius: 16, padding: 20 }}>
          <h2 style={{ marginTop: 0, fontSize: 22 }}>Ways to work with the marketplace</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14 }}>
            <div><strong>Downloadable products</strong><p style={{ color: '#9fb2ca', fontSize: 13, lineHeight: 1.5 }}>One-time purchases can be delivered as CSV, JSON, NDJSON, or spreadsheet-friendly TSV where the source adapter supports it.</p></div>
            <div><strong>Recurring intelligence</strong><p style={{ color: '#9fb2ca', fontSize: 13, lineHeight: 1.5 }}>Monthly and annual subscriptions are available only on products with configured recurring prices and an enabled, approved subscription flow.</p></div>
            <div><strong>API access</strong><p style={{ color: '#9fb2ca', fontSize: 13, lineHeight: 1.5 }}>Eligible buyers can create API credentials, receive entitlements after purchase, and view usage. Usage is currently recorded but not billed as overage.</p></div>
            <div><strong>Enterprise & custom research</strong><p style={{ color: '#9fb2ca', fontSize: 13, lineHeight: 1.5 }}>Custom data work and enterprise licensing are handled as scoped proposals; they are not represented as automated checkout products.</p></div>
          </div>
          <p style={{ color: '#8297ae', fontSize: 11, lineHeight: 1.5, marginBottom: 0 }}>Marketplace commission and payout automation are not active until fee terms, payment-provider support, and settlement controls are verified. Product publication and delivery remain subject to source rights, quality, privacy, and governance checks.</p>
        </section>
      </div>
    </main>
  );
}
