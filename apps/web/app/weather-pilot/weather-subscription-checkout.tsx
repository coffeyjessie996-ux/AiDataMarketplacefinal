'use client';

import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const DATASET_ID = 'cmwrrde8l000hmh85ldalypz8';

type Subscription = {
  id: string;
  datasetId: string;
  datasetTitle: string;
  status: string;
  interval: string;
  amountCents: number;
  currency: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

export default function WeatherSubscriptionCheckout() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);

  async function loadSubscriptions(token: string) {
    const response = await fetch(API + '/subscriptions/', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Unable to load subscription status.');
    const items = Array.isArray(result.subscriptions) ? result.subscriptions as Subscription[] : [];
    setSubscriptions(items.filter(item => item.datasetId === DATASET_ID));
  }

  useEffect(() => {
    void fetch(API + '/subscriptions/weather-availability', { cache: 'no-store' })
      .then(async response => response.ok ? response.json() : { enabled: false })
      .then(result => setAvailable(result.enabled === true))
      .catch(() => setAvailable(false));

    const token = localStorage.getItem('auth_token');
    setSignedIn(Boolean(token));
    if (!token) return;
    void loadSubscriptions(token).catch(err => setError(err instanceof Error ? err.message : 'Unable to load subscription status.'));

    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id');
    if (params.get('subscription') === 'success' && sessionId) {
      void (async () => {
        try {
          const response = await fetch(API + '/subscriptions/checkout-session/' + encodeURIComponent(sessionId), {
            headers: { Authorization: 'Bearer ' + token },
            cache: 'no-store',
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || 'Payment status is still being confirmed.');
          setMessage(result.status === 'active' || result.status === 'trialing'
            ? 'Your monthly subscription is active.'
            : 'Checkout returned successfully. Stripe is confirming the subscription; refresh this page shortly for access.');
          await loadSubscriptions(token);
        } catch (err) {
          setMessage(err instanceof Error ? err.message : 'Subscription confirmation is still processing.');
        }
        window.history.replaceState({}, '', window.location.pathname);
      })();
    }
  }, []);

  async function startCheckout() {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      window.location.assign('/login?next=%2Fweather-pilot');
      return;
    }
    setBusy('checkout');
    setError('');
    setMessage('');
    try {
      const response = await fetch(API + '/subscriptions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ datasetId: DATASET_ID, interval: 'month' }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.checkoutUrl !== 'string') {
        throw new Error(result.error || 'Monthly checkout is not available right now.');
      }
      window.location.assign(result.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start monthly checkout.');
      setBusy('');
    }
  }

  async function openPortal(subscriptionId: string) {
    const token = localStorage.getItem('auth_token');
    if (!token) return window.location.assign('/login?next=%2Fweather-pilot');
    setBusy('portal');
    setError('');
    try {
      const response = await fetch(API + '/subscriptions/' + encodeURIComponent(subscriptionId) + '/portal', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.url !== 'string') throw new Error(result.error || 'Billing management is unavailable.');
      window.location.assign(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open billing management.');
      setBusy('');
    }
  }

  async function download(subscriptionId: string) {
    const token = localStorage.getItem('auth_token');
    if (!token) return window.location.assign('/login?next=%2Fweather-pilot');
    setBusy('download');
    setError('');
    try {
      const response = await fetch(API + '/subscriptions/' + encodeURIComponent(subscriptionId) + '/download', {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-store',
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Your current forecast is not available yet.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'current-weather-planning-forecast.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage('Your latest NWS-sourced forecast download has started.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download the current forecast.');
    } finally {
      setBusy('');
    }
  }

  const active = subscriptions.find(item => ['active', 'trialing'].includes(item.status));
  const buttonStyle: React.CSSProperties = {
    padding: '12px 18px', borderRadius: 9, border: 0, background: '#67e8f9',
    color: '#04111b', fontWeight: 800, cursor: 'pointer',
  };

  return (
    <section aria-labelledby="weather-subscription-heading" style={{ marginTop: 28, padding: 24, borderRadius: 16, background: 'linear-gradient(135deg,#102333,#0f172a)', border: '1px solid rgba(103,232,249,.35)' }}>
      <p style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800, letterSpacing: '.16em' }}>MONTHLY WEATHER DATA SERVICE</p>
      <h2 id="weather-subscription-heading" style={{ color: '#fff', fontSize: 28, margin: '8px 0 10px' }}>Charlotte-area weather planning</h2>
      <p style={{ color: '#cbd5e1', lineHeight: 1.65, maxWidth: 760 }}>A recurring monthly service delivering a fresh, source-attributed National Weather Service forecast for the reviewed Charlotte-area location. Includes current forecast periods, precipitation probability, wind, source timestamps, and CSV download. Forecasts change; this is planning information, not a safety determination.</p>
      <p style={{ color: '#fff', fontSize: 34, fontWeight: 900, margin: '12px 0' }}>$29 <span style={{ color: '#94a3b8', fontSize: 15, fontWeight: 500 }}>/ month · USD</span></p>
      {active ? (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <p style={{ color: '#86efac', margin: 0 }}>Subscription active{active.cancelAtPeriodEnd ? ' · scheduled to cancel at period end' : ''}.</p>
          <button type="button" style={buttonStyle} disabled={Boolean(busy)} onClick={() => void download(active.id)}>{busy === 'download' ? 'Preparing…' : 'Download current forecast'}</button>
          <button type="button" style={{ ...buttonStyle, background: '#172a40', color: '#e2e8f0', border: '1px solid #64748b' }} disabled={Boolean(busy)} onClick={() => void openPortal(active.id)}>{busy === 'portal' ? 'Opening…' : 'Manage or cancel'}</button>
        </div>
      ) : available === null ? (
        <p role="status" style={{ color: '#cbd5e1', marginBottom: 0 }}>Checking secure monthly checkout availability…</p>
      ) : available ? (
        <button type="button" style={buttonStyle} disabled={Boolean(busy)} onClick={() => void startCheckout()}>{busy === 'checkout' ? 'Opening secure checkout…' : signedIn ? 'Subscribe for $29/month' : 'Sign in to subscribe — $29/month'}</button>
      ) : (
        <p style={{ color: '#fcd34d', marginBottom: 0 }}>Monthly checkout is temporarily unavailable. No payment can be taken until live billing is ready.</p>
      )}
      {!signedIn && <p style={{ color: '#94a3b8', fontSize: 12, marginBottom: 0 }}>A marketplace account is required. You will review the monthly price and renewal terms on Stripe Checkout before confirming.</p>}
      {message && <p role="status" style={{ color: '#86efac', fontSize: 13 }}>{message}</p>}
      {error && <p role="alert" style={{ color: '#fecaca', fontSize: 13 }}>{error}</p>}
      <p style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.6, marginBottom: 0 }}>Billed monthly until cancelled. Manage or cancel through Stripe Billing Portal. Source: National Weather Service API (api.weather.gov); no NOAA/NWS endorsement is implied. Consult official alerts and on-site conditions. No guaranteed forecast accuracy or operational outcome.</p>
    </section>
  );
}
