'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const GATES = [
  { key: 'IDENTIFIED_PAYER', label: 'Identified Payer', help: 'Must match the buyer account attached to the order.' },
  { key: 'SIGNED_SCOPE', label: 'Signed Scope', help: 'Record the signed scope document or controlled evidence reference.' },
  { key: 'AGREED_FEE', label: 'Agreed Fee', help: 'Must exactly match the linked order amount and currency.' },
  { key: 'ACCEPTANCE_CRITERIA', label: 'Acceptance Criteria', help: 'Record the agreed deliverable and acceptance evidence.' },
  { key: 'PAYMENT_STATUS', label: 'Payment Status', help: 'Can pass only after the payment workflow confirms the order is PAID.' },
] as const;

type Order = { id: string; datasetTitle: string; totalCents: number; currency: string; status: string; createdAt: string };
type GateCheck = { status: string; note: string; evidenceReference: string | null; checkedAt: string };
type Deal = {
  id: string; dealCode: string; title: string; buyerName: string; buyerContactEmail: string | null;
  orderId: string | null; contractValueCents: number | null; currency: string;
  deliveryAuthorizedAt: string | null; latestGates: Record<string, GateCheck>;
  order: { id: string; status: string; totalCents: number; currency: string } | null;
};
type Draft = { note: string; evidenceReference: string };

function money(cents: number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

export default function BuyerDealRoomPage() {
  const [deals, setDeals] = useState<Deal[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderId, setOrderId] = useState('');
  const [title, setTitle] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account to manage buyer deals.');
    return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [dealResponse, orderResponse] = await Promise.all([
        fetch(API + '/deal-control/deals', { headers: headers(), cache: 'no-store' }),
        fetch(API + '/dashboard/orders', { headers: headers(), cache: 'no-store' }),
      ]);
      const dealData = await dealResponse.json().catch(() => ({}));
      const orderData = await orderResponse.json().catch(() => ({}));
      if (!dealResponse.ok) throw new Error(dealData.error || 'Could not load Deal Control records.');
      if (!orderResponse.ok) throw new Error(orderData.error || 'Could not load buyer orders.');
      setDeals(dealData.deals || []); setOrders(orderData.orders || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the Buyer Deal Room.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createDeal(event: FormEvent) {
    event.preventDefault(); setBusy('create'); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/deal-control/deals', {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ orderId, title }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not create the buyer deal.');
      setTitle(''); setOrderId(''); setNotice('Deal created and linked to the buyer order. All five release checks start unpassed.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the buyer deal.'); }
    finally { setBusy(''); }
  }

  function draftFor(dealId: string, gateKey: string): Draft {
    return drafts[dealId + ':' + gateKey] || { note: '', evidenceReference: '' };
  }

  function updateDraft(dealId: string, gateKey: string, field: keyof Draft, value: string) {
    const key = dealId + ':' + gateKey;
    setDrafts(current => ({ ...current, [key]: { ...draftFor(dealId, gateKey), [field]: value } }));
  }

  async function recordGate(deal: Deal, gateKey: string, status: 'PASS' | 'FAIL' | 'CONDITIONAL') {
    const draft = draftFor(deal.id, gateKey);
    if (status === 'PASS' && (draft.note.trim().length < 12 || draft.evidenceReference.trim().length < 6)) {
      setError('A passing check needs a meaningful note and an evidence reference.'); return;
    }
    setBusy(deal.id + ':' + gateKey); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/deal-control/deals/' + encodeURIComponent(deal.id) + '/gates/' + gateKey, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ status, note: draft.note, evidenceReference: draft.evidenceReference }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not record the gate check.');
      setNotice(data.note || 'Gate check recorded.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record the gate check.'); }
    finally { setBusy(''); }
  }

  async function authorizeDelivery(deal: Deal) {
    setBusy(deal.id + ':authorize'); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/deal-control/deals/' + encodeURIComponent(deal.id) + '/authorize-delivery', { method: 'POST', headers: headers(), body: '{}' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data.error || 'Delivery remains locked.') + (data.blockedGates ? ' Blockers: ' + data.blockedGates.join(', ') : ''));
      setNotice('Delivery authorized after all five release checks passed.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not authorize delivery.'); }
    finally { setBusy(''); }
  }

  async function download(deal: Deal) {
    if (!deal.orderId) return;
    setBusy(deal.id + ':download'); setError('');
    try {
      const response = await fetch(API + '/orders/' + encodeURIComponent(deal.orderId) + '/download?format=csv', { headers: headers() });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'Download is still locked.'); }
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = deal.dealCode + '-dataset.csv';
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setNotice('The approved dataset download was requested.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Download failed.'); }
    finally { setBusy(''); }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#08111f', color: '#e5edf8', padding: '28px 18px 60px' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <a href='/' style={{ color: '#8ce4db', textDecoration: 'none' }}>← Project EVERYTHING</a>
        <p style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800, letterSpacing: 2, marginTop: 28 }}>COMMERCIAL CONTROL</p>
        <h1 style={{ fontSize: 'clamp(32px,5vw,48px)', margin: '8px 0 12px' }}>Buyer Deal Room</h1>
        <p style={{ color: '#b7c7d9', maxWidth: 820, lineHeight: 1.65 }}>Every linked order stays locked until payer identity, signed scope, agreed fee, acceptance criteria, and cleared payment are evidenced and delivery is authorized.</p>
        {error ? <p role='alert' style={{ background: '#421f2a', border: '1px solid #a44', padding: 12, borderRadius: 10 }}>{error}</p> : null}
        {notice ? <p role='status' style={{ background: '#12313b', border: '1px solid #2b7a73', padding: 12, borderRadius: 10 }}>{notice}</p> : null}
        <section style={{ marginTop: 24, padding: 20, border: '1px solid #294052', borderRadius: 16, background: '#101b2b' }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Create a deal from an existing order</h2>
          <form onSubmit={createDeal} style={{ display: 'grid', gridTemplateColumns: 'minmax(220px,1fr) minmax(220px,2fr) auto', gap: 12, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 6, color: '#b7c7d9', fontSize: 13 }}>Buyer order
              <select value={orderId} onChange={e => setOrderId(e.target.value)} required style={{ padding: 12, borderRadius: 8, background: '#08111f', color: '#e5edf8', border: '1px solid #42576d' }}>
                <option value=''>Choose an order…</option>
                {orders.map(order => <option key={order.id} value={order.id}>{order.datasetTitle} · {money(order.totalCents, order.currency)} · {order.status.toUpperCase()} · {order.id}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, color: '#b7c7d9', fontSize: 13 }}>Deal title
              <input value={title} onChange={e => setTitle(e.target.value)} required minLength={4} placeholder='Example: Buyer dataset delivery agreement' style={{ padding: 12, borderRadius: 8, background: '#08111f', color: '#e5edf8', border: '1px solid #42576d' }} />
            </label>
            <button disabled={busy === 'create' || !orderId || title.trim().length < 4} style={{ padding: '12px 18px', borderRadius: 8, border: 0, background: '#67d6cb', color: '#07131f', fontWeight: 800, cursor: 'pointer' }}>{busy === 'create' ? 'Creating…' : 'Create Deal'}</button>
          </form>
          <p style={{ color: '#8ea4bb', fontSize: 12, marginBottom: 0 }}>Buyer name, email, order amount, and currency are read from the selected order. No buyer identity is invented.</p>
        </section>
        <section style={{ marginTop: 30 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 22 }}>Deal release checklist</h2>
            <button onClick={() => void load()} disabled={loading} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #42576d', background: 'transparent', color: '#dce8f4' }}>Refresh</button>
          </div>
          {loading ? <p style={{ color: '#9fb2c7' }}>Loading deal records…</p> : null}
          {!loading && deals.length === 0 ? <p style={{ color: '#9fb2c7' }}>No Deal Control records yet. Select an order above to create the first one.</p> : null}
          <div style={{ display: 'grid', gap: 18 }}>
            {deals.map(deal => {
              const allPassed = GATES.every(gate => deal.latestGates?.[gate.key]?.status === 'PASS');
              const ready = Boolean(deal.deliveryAuthorizedAt) && allPassed && deal.order?.status === 'PAID';
              return (
                <article key={deal.id} style={{ border: '1px solid #294052', borderRadius: 16, padding: 18, background: '#101b2b' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
                    <div><p style={{ color: '#67d6cb', fontSize: 11, letterSpacing: 1.5, fontWeight: 800 }}>{deal.dealCode}</p><h3 style={{ fontSize: 20, margin: '4px 0 8px' }}>{deal.title}</h3><p style={{ color: '#b7c7d9', margin: 0 }}>{deal.buyerName} · {deal.buyerContactEmail || 'Buyer email on linked account'}</p></div>
                    <div style={{ textAlign: 'right' }}><strong>{deal.contractValueCents == null ? 'Fee not set' : money(deal.contractValueCents, deal.currency)}</strong><p style={{ color: '#9fb2c7', fontSize: 12, margin: '6px 0' }}>Order {deal.orderId || 'not linked'} · {deal.order?.status?.toUpperCase() || 'UNKNOWN'}</p><span style={{ color: ready ? '#8ce4db' : '#f0c37a', fontWeight: 800, fontSize: 12 }}>{ready ? 'RELEASE AUTHORIZED' : 'RELEASE LOCKED'}</span></div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginTop: 18 }}>
                    {GATES.map(gate => {
                      const current = deal.latestGates?.[gate.key]; const draft = draftFor(deal.id, gate.key); const gateBusy = busy === deal.id + ':' + gate.key;
                      return <div key={gate.key} style={{ border: '1px solid #34495e', borderRadius: 12, padding: 12, background: '#0b1524' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><strong style={{ fontSize: 14 }}>{gate.label}</strong><span style={{ color: current?.status === 'PASS' ? '#8ce4db' : '#f0c37a', fontSize: 11, fontWeight: 800 }}>{current?.status || 'NOT PASSED'}</span></div>
                        <p style={{ color: '#8ea4bb', fontSize: 12, lineHeight: 1.45 }}>{gate.help}</p>
                        <textarea value={draft.note} onChange={e => updateDraft(deal.id, gate.key, 'note', e.target.value)} placeholder='Evidence note (12+ characters)' rows={2} style={{ width: '100%', padding: 9, resize: 'vertical', borderRadius: 7, background: '#08111f', color: '#e5edf8', border: '1px solid #42576d', boxSizing: 'border-box' }} />
                        <input value={draft.evidenceReference} onChange={e => updateDraft(deal.id, gate.key, 'evidenceReference', e.target.value)} placeholder='Document URL or evidence ID' style={{ width: '100%', padding: 9, marginTop: 8, borderRadius: 7, background: '#08111f', color: '#e5edf8', border: '1px solid #42576d', boxSizing: 'border-box' }} />
                        <div style={{ display: 'flex', gap: 6, marginTop: 9, flexWrap: 'wrap' }}>
                          <button onClick={() => void recordGate(deal, gate.key, 'PASS')} disabled={gateBusy} style={{ padding: '7px 10px', borderRadius: 7, border: 0, background: '#1e746d', color: 'white' }}>Pass</button>
                          <button onClick={() => void recordGate(deal, gate.key, 'CONDITIONAL')} disabled={gateBusy} style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #8a7449', background: 'transparent', color: '#f0c37a' }}>Conditional</button>
                          <button onClick={() => void recordGate(deal, gate.key, 'FAIL')} disabled={gateBusy} style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #8a4a55', background: 'transparent', color: '#f0a5ae' }}>Fail</button>
                        </div>
                        {current?.evidenceReference ? <p style={{ color: '#8ea4bb', fontSize: 11, overflowWrap: 'anywhere' }}>Last evidence: {current.evidenceReference}</p> : null}
                      </div>;
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
                    <button onClick={() => void authorizeDelivery(deal)} disabled={ready || busy === deal.id + ':authorize'} style={{ padding: '10px 14px', borderRadius: 8, border: 0, background: allPassed && deal.order?.status === 'PAID' ? '#67d6cb' : '#34495e', color: '#07131f', fontWeight: 800 }}>{busy === deal.id + ':authorize' ? 'Checking…' : 'Authorize Delivery'}</button>
                    <button onClick={() => void download(deal)} disabled={!ready || busy === deal.id + ':download'} style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid #42576d', background: ready ? '#183e4a' : '#172334', color: ready ? '#d8fffb' : '#7389a3', fontWeight: 800, cursor: ready ? 'pointer' : 'not-allowed' }}>Download Full Dataset</button>
                    <a href='/api-access' aria-disabled={!ready} onClick={e => { if (!ready) e.preventDefault(); }} style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid #42576d', background: ready ? '#183e4a' : '#172334', color: ready ? '#d8fffb' : '#7389a3', fontWeight: 800, textDecoration: 'none', pointerEvents: ready ? 'auto' : 'none' }}>Access API</a>
                  </div>
                  <p style={{ color: '#7f95ab', fontSize: 11, marginBottom: 0 }}>A PASS is an administrator attestation backed by the evidence reference entered here. Payment is independently checked against the order status; the release endpoints re-check the gate server-side.</p>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
