'use client';

import { useEffect, useState } from 'react';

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
  status: string;
  tags: string[];
};

type Overview = {
  paymentProcessingEnabled: boolean;
  recordedPaidOrderValueCents: number;
  paidOrders: number;
  publishedDatasets: number;
  totalDatasets: number;
  supplierResearchRecords: number;
  latestSupplierRetrievedAt: string | null;
};

export default function HomePage() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [checkoutLoadingId, setCheckoutLoadingId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [subscriptionLoading, setSubscriptionLoading] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [datasetsRes, overviewRes] = await Promise.all([
          fetch(`${API}/datasets`, { cache: 'no-store' }),
          fetch(`${API}/marketplace/overview`, { cache: 'no-store' }),
        ]);

        const datasetsJson = await datasetsRes.json().catch(() => ({}));
        const overviewJson = await overviewRes.json().catch(() => ({}));
        if (!datasetsRes.ok || !overviewRes.ok) {
          throw new Error(
            overviewJson.error ||
            datasetsJson.error ||
            'Live marketplace data is currently unavailable.',
          );
        }
        setDatasets(datasetsJson.datasets || []);
        setOverview(overviewJson.snapshot ? { ...overviewJson.snapshot, paymentProcessingEnabled: overviewJson.paymentProcessingEnabled === true } : null);
        setDataError(null);
      } catch (error) {
        console.error('Failed to load marketplace data', error);
        setDataError(error instanceof Error ? error.message : 'Live marketplace data is currently unavailable.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const formatMoney = (cents: number) => `${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

  const startCheckout = async (datasetId: string) => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      window.location.href = '/login?next=/';
      return;
    }
    setCheckoutLoadingId(datasetId);
    setCheckoutError('');
    try {
      const response = await fetch(`${API}/orders`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ datasetId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.checkoutUrl !== 'string') {
        throw new Error(data.error || 'Secure checkout is not available for this listing yet.');
      }
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Unable to start checkout.');
      setCheckoutLoadingId(null);
    }
  };


  const startSubscription = async (datasetId: string, interval: 'month' | 'year') => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      window.location.href = '/login?next=/';
      return;
    }
    const key = `${datasetId}:${interval}`;
    setSubscriptionLoading(key);
    setCheckoutError('');
    try {
      const response = await fetch(`${API}/subscriptions/checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ datasetId, interval }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.checkoutUrl !== 'string') {
        throw new Error(data.error || 'Recurring checkout is not available for this listing.');
      }
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Unable to start subscription checkout.');
      setSubscriptionLoading(null);
    }
  };

  return (
    <main className="page-shell">
      <section className="hero-panel">
        <nav className="topbar">
          <div className="brand">AIDATA</div>
          <div className="nav-links">
            <a href="#catalog">Catalog</a>
            <a href="/auctions">Data auctions</a>
            <a href="#automation">Automation</a>
            <a href="#money">Revenue</a>
            <a href="/suppliers">Supplier research</a>
            <a href="/for-businesses">For business buyers</a>
            <a href="/weather-pilot">Weather planning pilot</a>
          </div>
          <div className="auth-nav">
            <a href="/login" className="secondary-button">Sign in</a>
            <a href="/register" className="primary-button">Create account</a>
          </div>
        </nav>

        <div className="hero-grid">
          <div>
            <span className="eyebrow">AI DATA MARKETPLACE</span>
            <h1>Search the web, clean the data, and sell it at scale.</h1>
            <p>
              Discover market signals, organize real supplier and business intelligence, and prepare datasets for marketplace sales. {overview?.paymentProcessingEnabled ? 'Eligible published listings can use secure Stripe checkout, and delivery unlocks only after payment is confirmed.' : overview ? 'General dataset checkout is currently disabled. Browse available research, request a data preview, or explore the separate Weather Planning Pilot subscription.' : 'Live checkout availability is being checked.'}
            </p>
            <div className="cta-row">
              <a href="#catalog" className="primary-button">Browse datasets</a>
              <a href="/for-businesses#buyer-inquiry" className="secondary-button">Request a data preview</a>
              <a href="/dashboard" className="secondary-button">View analytics</a>
            </div>
            <p style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.5, marginTop: 14 }}>This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.</p>
          </div>

          <div className="stat-card">
            <div className="stat-row">
              <span>Recorded paid order value</span>
              <strong>{overview ? formatMoney(overview.recordedPaidOrderValueCents) : '—'}</strong>
            </div>
            <div className="stat-row">
              <span>Published datasets</span>
              <strong>{overview?.publishedDatasets ?? '—'}</strong>
            </div>
            <div className="stat-row">
              <span>Paid orders recorded</span>
              <strong>{overview?.paidOrders ?? '—'}</strong>
            </div>
            <div className="stat-row highlight">
              <span>Supplier research records</span>
              <strong>{overview?.supplierResearchRecords ?? '—'}</strong>
            </div>
            {dataError && (
              <p className="marketplace-data-note" role="status" style={{ color: '#fbbf24' }}>
                Live figures unavailable: {dataError}
              </p>
            )}
            <p className="marketplace-data-note">Figures come from the connected database. Only Stripe-confirmed paid orders count as completed purchases; seller payouts remain disabled until a separate payout integration is verified.</p>
          </div>
        </div>
      </section>

      <section id="automation" className="feature-grid">
        <article className="feature-card">
          <span className="feature-number">01</span>
          <h3>Scheduled public-data collection</h3>
          <p>Scheduled collectors retrieve public records from configured sources. Separate research triage summarizes selected records; it does not verify suppliers or create sales automatically.</p>
        </article>
        <article className="feature-card">
          <span className="feature-number">02</span>
          <h3>Research quality review</h3>
          <p>Normalize and deduplicate saved records, preserve source links, and review completeness before a seller prepares a product.</p>
        </article>
        <article className="feature-card">
          <span className="feature-number">03</span>
          <h3>Marketplace product preparation</h3>
          <p>Prepare source-reviewed listings and track paid orders. Checkout and payout transfers remain disabled until separately enabled and verified.</p>
        </article>
      </section>

      <section id="catalog" className="catalog-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">MARKETPLACE</span>
            <h2>Curated datasets</h2>
          </div>
          <a href="/dashboard" className="secondary-button">Seller dashboard</a>
        </div>

        {checkoutError && <p role="alert" style={{ color: '#fca5a5', marginBottom: 14 }}>{checkoutError}</p>}
        {loading ? (
          <p className="empty-state">Loading marketplace...</p>
        ) : datasets.length === 0 ? (
          <div className="empty-state">
            <p>No general marketplace datasets are currently available for public purchase. The published weather service is presented separately in the Weather Planning Pilot.</p>
            <div className="cta-row">
              <a href="/weather-pilot" className="primary-button">View Weather Planning Pilot</a>
              <a href="/for-businesses#buyer-inquiry" className="secondary-button">Request custom research</a>
            </div>
          </div>
        ) : (
          <div className="dataset-grid">
            {datasets.map((dataset) => (
              <article key={dataset.id} className="dataset-card">
                <div className="card-topline">
                  <span className="pill">{dataset.category}</span>
                  <span className="score">{dataset.qualityScore}/100</span>
                </div>
                <h3>{dataset.title}</h3>
                <p>{dataset.description}</p>
                <div className="tag-row">
                  {dataset.tags.map((tag) => (
                    <span key={tag} className="tag">#{tag}</span>
                  ))}
                </div>
                <div className="card-footer">
                  <div>
                    <small>Sources</small>
                    <strong>{dataset.sourceCount}</strong>
                  </div>
                  <div className="price-box">
                    <small>Price</small>
                    <strong>{formatMoney(dataset.priceCents)}</strong>
                  </div>
                </div>
                {dataset.tags.includes('factory:v1') && dataset.status === 'published' && dataset.priceCents > 0 && dataset.licenseType !== 'restricted' && (
                  <button className="primary-button" type="button" onClick={() => void startCheckout(dataset.id)} disabled={!overview?.paymentProcessingEnabled || checkoutLoadingId === dataset.id}>
                    {!overview?.paymentProcessingEnabled ? 'Checkout disabled' : checkoutLoadingId === dataset.id ? 'Opening secure checkout…' : 'Buy securely'}
                  </button>
                )}
                {dataset.tags.includes('factory:v1') && dataset.status === 'published' && dataset.licenseType !== 'restricted' &&
                  (dataset.monthlyPriceCents || dataset.annualPriceCents) && (
                    <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                      <small style={{ color: '#94a3b8' }}>Recurring access</small>
                      {dataset.monthlyPriceCents && (
                        <button className="secondary-button" type="button" onClick={() => void startSubscription(dataset.id, 'month')} disabled={!overview?.paymentProcessingEnabled || subscriptionLoading === `${dataset.id}:month`}>
                          {subscriptionLoading === `${dataset.id}:month` ? 'Opening…' : `Subscribe monthly · ${formatMoney(dataset.monthlyPriceCents)}/mo`}
                        </button>
                      )}
                      {dataset.annualPriceCents && (
                        <button className="secondary-button" type="button" onClick={() => void startSubscription(dataset.id, 'year')} disabled={!overview?.paymentProcessingEnabled || subscriptionLoading === `${dataset.id}:year`}>
                          {subscriptionLoading === `${dataset.id}:year` ? 'Opening…' : `Subscribe annually · ${formatMoney(dataset.annualPriceCents)}/yr`}
                        </button>
                      )}
                    </div>
                  )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="money" className="money-section">
        <div className="money-card">
          <span className="eyebrow">FINANCIAL ENGINE</span>
          <h2>Track verified sales and prepare seller payouts.</h2>
          <ul>
            <li>Only Stripe-confirmed paid orders count as marketplace revenue.</li>
            <li>Wallet balances, draft prices, leads, and pending payouts are not verified sales.</li>
            <li>Seller bank transfers and payout processing are not enabled in production.</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
