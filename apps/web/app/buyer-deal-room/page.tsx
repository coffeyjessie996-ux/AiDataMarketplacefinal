'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const GATES = [
  ['IDENTIFIED_PAYER', 'Identified Payer'],
  ['SIGNED_SCOPE', 'Signed Scope'],
  ['AGREED_FEE', 'Agreed Fee'],
  ['ACCEPTANCE_CRITERIA', 'Acceptance Criteria'],
  ['PAYMENT_STATUS', 'Payment Status'],
] as const;
type Order = { id: string; datasetTitle: string; totalCents: number; currency: string; status: string; createdAt: string; deal: null | { id: string; dealCode: string; title: string; deliveryAuthorizedAt: string | null; latestGates: Record<string, { status: string; note: string; evidenceReference: string | null }> } };

function money(cents: number, currency: string) { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100); }

export default function BuyerDealRoomPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in to view your buyer orders.');
    return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  };
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch(API + '/buyer-deal-room/orders', { headers: headers(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load buyer orders.');
      setOrders(data.orders || []); setIsAdmin(Boolean(data.isAdmin));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load Buyer Deal Room.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  function isReady(order: Order) {
    return Boolean(order.deal?.deliveryAuthorizedAt) && order.status === 'PAID' && GATES.every(([key]) => {
      const check = order.deal?.latestGates[key];
      return check?.status === 'PASS' && check.note.trim().length >= 12 && (check.evidenceReference || '').trim().length >= 6;
    });
  }
  async function download(order: Order) {
    setBusy(order.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/orders/' + encodeURIComponent(order.id) + '/download?format=csv', { headers: headers() });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'Dataset delivery is still locked.'); }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = 'dataset-' + order.id + '.csv';
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setNotice('Your dataset download has started.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Download failed.'); }
    finally { setBusy(''); }
  }
  return (
    <main style={{ minHeight: '100vh', background: '#08111f', color: '#e5edf8', padding: '28px 18px 60px' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto' }}>
        <a href='/' style={{ color: '#8ce4db', textDecoration: 'none' }}>← Project EVERYTHING</a>
        <p style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800, letterSpacing: 2, marginTop: 28 }}>SECURE BUYER DELIVERY</p>
        <h1 style={{ fontSize: 'clamp(32px,5vw,48px)', margin: '8px 0 12px' }}>Buyer Deal Room</h1>
        <p style={{ color: '#b7c7d9', lineHeight: 1.65, maxWidth: 800 }}>Track the five mandatory release checks for each linked order. Full dataset downloads and API access stay locked until every check passes, delivery is authorized, and payment is cleared.</p>
        {isAdmin ? <p><a href='/buyer-deal-room/admin' style={{ color: '#f0d49d' }}>Open administrator deal controls →</a></p> : null}
        {error ? <p role='alert' style={{ background: '#421f2a', border: '1px solid #a44', padding: 12, borderRadius: 10 }}>{error}</p> : null}
        {notice ? <p role='status' style={{ background: '#12313b', border: '1px solid #2b7a73', padding: 12, borderRadius: 10 }}>{notice}</p> : null}
        {loading ? <p style={{ color: '#9fb2c7' }}>Loading your orders…</p> : null}
        {!loading && orders.length === 0 ? <p style={{ color: '#9fb2c7' }}>No buyer orders were found for this account.</p> : null}
        <div style={{ display: 'grid', gap: 16, marginTop: 22 }}>
          {orders.map(order => {
            const ready = isReady(order);
            return <article key={order.id} style={{ border: '1px solid #294052', borderRadius: 16, padding: 18, background: '#101b2b' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div><h2 style={{ fontSize: 20, margin: '0 0 8px' }}>{order.datasetTitle}</h2><p style={{ color: '#9fb2c7', fontSize: 12, margin: 0 }}>Order {order.id} · {new Date(order.createdAt).toLocaleString()}</p></div>
                <div style={{ textAlign: 'right' }}><strong>{money(order.totalCents, order.currency)}</strong><p style={{ color: '#9fb2c7', fontSize: 12, margin: '6px 0' }}>Payment: {order.status}</p><strong style={{ color: ready ? '#8ce4db' : '#f0c37a', fontSize: 12 }}>{ready ? 'DELIVERY UNLOCKED' : 'DELIVERY LOCKED'}</strong></div>
              </div>
              {order.deal ? <section style={{ marginTop: 18 }}>
                <p style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800 }}>{order.deal.dealCode} · {order.deal.title}</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(165px,1fr))', gap: 10 }}>
                  {GATES.map(([key, label]) => { const check = order.deal?.latestGates[key]; const passed = check?.status === 'PASS'; return <div key={key} style={{ padding: 12, borderRadius: 10, border: '1px solid #34495e', background: '#0b1524' }}><strong style={{ fontSize: 13 }}>{label}</strong><p style={{ color: passed ? '#8ce4db' : '#f0c37a', fontWeight: 800, fontSize: 11, margin: '8px 0 0' }}>{passed ? 'PASS' : check?.status || 'PENDING'}</p></div>; })}
                </div>
                <p style={{ color: '#9fb2c7', fontSize: 12 }}>Delivery authorization: {order.deal.deliveryAuthorizedAt ? 'Authorized' : 'Not yet authorized'}</p>
              </section> : <p style={{ color: '#f0c37a', marginTop: 18 }}>No Deal Room checklist is linked to this order yet. Existing marketplace order protections remain in effect.</p>}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
                <button onClick={() => void download(order)} disabled={!ready || busy === order.id} style={{ padding: '10px 14px', borderRadius: 8, border: 0, background: ready ? '#67d6cb' : '#34495e', color: ready ? '#07131f' : '#8ea4bb', fontWeight: 800, cursor: ready ? 'pointer' : 'not-allowed' }}>{busy === order.id ? 'Preparing…' : 'Download Full Dataset'}</button>
                <a href={ready ? '/api-access' : undefined} aria-disabled={!ready} onClick={e => { if (!ready) e.preventDefault(); }} style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid #42576d', background: ready ? '#183e4a' : '#172334', color: ready ? '#d8fffb' : '#7389a3', fontWeight: 800, textDecoration: 'none', pointerEvents: ready ? 'auto' : 'none' }}>Access API</a>
              </div>
            </article>;
          })}
        </div>
      </div>
    </main>
  );
}
