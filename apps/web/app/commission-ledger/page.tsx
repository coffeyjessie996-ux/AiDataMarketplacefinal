'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Deal = { id: string; requestTitle: string; supplierCompany: string; status: string; dealTracking: { stage: string } | null };
type Receipt = {
  id: string; introductionActivityId: string; deal: string; amountCents: number; currency: string;
  source: string; externalReference: string; evidenceUrl: string | null; evidenceNote: string;
  status: string; receivedAt: string | null; verifiedAt: string | null; reversalReason: string | null;
  history: { eventType: string; note: string; createdAt: string }[];
};
type Ledger = { summary: { clearedRevenueCents: number; clearedReceiptCount: number; pendingVerificationCount: number; reversedReceiptCount: number }; receipts: Receipt[]; note: string; updatedAt: string };
const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const panel: React.CSSProperties = { background: '#111d2e', border: '1px solid #293d57', borderRadius: 12, padding: 18 };
const field: React.CSSProperties = { width: '100%', marginTop: 5, padding: 10, borderRadius: 8, background: '#0a1424', color: '#e5edf8', border: '1px solid #30445e' };
const muted: React.CSSProperties = { color: '#91a5c0', fontSize: 12, lineHeight: 1.5 };
const date = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not recorded';

export default function CommissionLedgerPage() {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dealId, setDealId] = useState('');
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('BANK_STATEMENT');
  const [reference, setReference] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [receivedAt, setReceivedAt] = useState('');
  const [verificationNotes, setVerificationNotes] = useState<Record<string, string>>({});
  const [reversalNotes, setReversalNotes] = useState<Record<string, string>>({});

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account.');
    return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ledgerResponse, dealsResponse] = await Promise.all([
        fetch(API + '/agents/broker/admin/ledger', { headers: headers(), cache: 'no-store' }),
        fetch(API + '/agents/broker/admin/deals', { headers: headers(), cache: 'no-store' }),
      ]);
      const [ledgerData, dealsData] = await Promise.all([ledgerResponse.json(), dealsResponse.json()]);
      if (!ledgerResponse.ok) throw new Error(ledgerData.error || 'Could not load commission ledger.');
      if (!dealsResponse.ok) throw new Error(dealsData.error || 'Could not load broker deals.');
      setLedger(ledgerData);
      setDeals((dealsData.deals || []).filter((deal: Deal) => deal.status === 'APPROVED_FOR_MANUAL_INTRODUCTION' && ['CONTRACTED', 'FULFILLED', 'WON'].includes(deal.dealTracking?.stage || '')));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load commission ledger.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function recordReceipt(event: React.FormEvent) {
    event.preventDefault();
    const cents = Math.round(Number(amount) * 100);
    if (!dealId || !Number.isSafeInteger(cents) || cents <= 0) { setError('Choose a contracted deal and enter a valid receipt amount.'); return; }
    setBusy('new'); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals/' + encodeURIComponent(dealId) + '/receipts', {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ amountCents: cents, source, externalReference: reference, evidenceNote, evidenceUrl: evidenceUrl || null, receivedAt: receivedAt ? new Date(receivedAt).toISOString() : null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not record receipt.');
      setNotice(data.note || 'Receipt recorded pending verification.');
      setAmount(''); setReference(''); setEvidenceNote(''); setEvidenceUrl(''); setReceivedAt('');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not record receipt.'); }
    finally { setBusy(''); }
  }

  async function updateReceipt(receipt: Receipt, action: 'verify' | 'reverse') {
    const note = action === 'verify' ? verificationNotes[receipt.id] || '' : reversalNotes[receipt.id] || '';
    setBusy(receipt.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/receipts/' + encodeURIComponent(receipt.id) + '/' + action, {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify(action === 'verify' ? { verificationNote: note } : { reason: note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update receipt.');
      setNotice(data.note || 'Receipt updated.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update receipt.'); }
    finally { setBusy(''); }
  }

  return <main style={{ minHeight: '100vh', padding: 24, background: '#0b1220', color: '#e5edf8' }}>
    <div style={{ maxWidth: 1180, margin: '0 auto' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <a href="/deal-control" style={{ color: '#93c5fd' }}>← Deal Control Center</a>
        <button onClick={() => void load()} disabled={loading || Boolean(busy)} style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid #36506e', background: '#172a42', color: '#e5edf8' }}>Refresh ledger</button>
      </nav>
      <p style={{ color: '#4dd6cf', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>Project EVERYTHING · Finance control</p>
      <h1 style={{ fontSize: 32, fontWeight: 800, margin: '5px 0' }}>Verified Commission Ledger</h1>
      <p style={{ ...muted, maxWidth: 820 }}>A real cash ledger, not a sales forecast. Receipts begin pending. An administrator must independently check the bank, Stripe, or partner remittance record before the amount appears in cleared commission revenue.</p>
      {error && <div role="alert" style={{ margin: '16px 0', padding: 12, borderRadius: 9, background: '#421f2a', color: '#ffd5dc' }}>{error}</div>}
      {notice && <div role="status" style={{ margin: '16px 0', padding: 12, borderRadius: 9, background: '#123a31', color: '#c5f7df' }}>{notice}</div>}
      {ledger && <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12, margin: '22px 0' }}>
        <Metric label="Cleared commission revenue" value={money(ledger.summary.clearedRevenueCents)} />
        <Metric label="Cleared receipts" value={String(ledger.summary.clearedReceiptCount)} />
        <Metric label="Awaiting verification" value={String(ledger.summary.pendingVerificationCount)} />
        <Metric label="Reversed receipts" value={String(ledger.summary.reversedReceiptCount)} />
      </section>}
      <section style={{ ...panel, marginBottom: 22 }}>
        <h2 style={{ fontSize: 20, fontWeight: 750 }}>Record a commission receipt</h2>
        <p style={muted}>Only use this after a commission payment has actually arrived. The record remains pending until independently verified.</p>
        {deals.length === 0 ? <p style={{ ...muted, marginTop: 12 }}>No eligible contracted, fulfilled, or won deals are available yet.</p> : <form onSubmit={recordReceipt} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginTop: 14 }}>
          <label style={muted}>Eligible deal<select required value={dealId} onChange={e => setDealId(e.target.value)} style={field}><option value="">Choose a deal</option>{deals.map(deal => <option key={deal.id} value={deal.id}>{deal.requestTitle} — {deal.supplierCompany}</option>)}</select></label>
          <label style={muted}>Amount received (USD)<input required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" style={field}/></label>
          <label style={muted}>Payment source<select value={source} onChange={e => setSource(e.target.value)} style={field}><option value="BANK_STATEMENT">Bank statement</option><option value="PARTNER_REMITTANCE">Partner remittance</option><option value="STRIPE">Stripe</option><option value="CHECK">Check</option><option value="OTHER">Other</option></select></label>
          <label style={muted}>External transaction / remittance reference<input required value={reference} onChange={e => setReference(e.target.value)} maxLength={180} style={field}/></label>
          <label style={muted}>Received date<input type="datetime-local" value={receivedAt} onChange={e => setReceivedAt(e.target.value)} style={field}/></label>
          <label style={muted}>Evidence URL (HTTPS, optional)<input type="url" value={evidenceUrl} onChange={e => setEvidenceUrl(e.target.value)} style={field}/></label>
          <label style={{ ...muted, gridColumn: '1 / -1' }}>Evidence notes (minimum 20 characters)<textarea required minLength={20} maxLength={1200} value={evidenceNote} onChange={e => setEvidenceNote(e.target.value)} rows={3} style={field}/></label>
          <button disabled={Boolean(busy)} type="submit" style={{ padding: 11, borderRadius: 8, background: '#155e55', color: 'white', fontWeight: 700 }}>{busy === 'new' ? 'Recording…' : 'Record pending receipt'}</button>
        </form>}
      </section>
      <section>
        <h2 style={{ fontSize: 21, fontWeight: 750, marginBottom: 12 }}>Receipt register</h2>
        {loading && <p style={muted}>Loading ledger records…</p>}
        {!loading && ledger?.receipts.length === 0 && <div style={panel}>No commission receipts recorded. That is different from saying there are no active deals.</div>}
        <div style={{ display: 'grid', gap: 12 }}>
          {ledger?.receipts.map(receipt => <article key={receipt.id} style={panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div><strong style={{ fontSize: 18 }}>{money(receipt.amountCents)}</strong><p style={muted}>{receipt.deal} · {receipt.source.replaceAll('_', ' ')} · Ref: {receipt.externalReference}</p></div>
              <strong style={{ color: receipt.status === 'CLEARED' ? '#86efac' : receipt.status === 'REVERSED' ? '#fda4af' : '#fcd34d' }}>{receipt.status.replaceAll('_', ' ')}</strong>
            </div>
            <p style={muted}>Received: {date(receipt.receivedAt)} · Verified: {date(receipt.verifiedAt)}</p>
            <p style={{ ...muted, marginTop: 7 }}>{receipt.evidenceNote}</p>
            {receipt.evidenceUrl && <p><a href={receipt.evidenceUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>Open evidence record</a></p>}
            {receipt.reversalReason && <p style={{ color: '#fda4af', fontSize: 12 }}>Reversal: {receipt.reversalReason}</p>}
            {receipt.status === 'PENDING_VERIFICATION' && <div style={{ marginTop: 12 }}>
              <label style={muted}>Independent verification note (minimum 30 characters)<textarea value={verificationNotes[receipt.id] || ''} onChange={e => setVerificationNotes(prev => ({ ...prev, [receipt.id]: e.target.value }))} rows={2} style={field}/></label>
              <button disabled={Boolean(busy)} onClick={() => void updateReceipt(receipt, 'verify')} style={{ marginTop: 8, padding: '9px 12px', borderRadius: 8, background: '#14543f', color: '#d5ffeb', border: '1px solid #2c8c68' }}>Verify and clear receipt</button>
            </div>}
            {receipt.status === 'CLEARED' && <div style={{ marginTop: 12 }}>
              <label style={muted}>Reversal reason (minimum 20 characters)<textarea value={reversalNotes[receipt.id] || ''} onChange={e => setReversalNotes(prev => ({ ...prev, [receipt.id]: e.target.value }))} rows={2} style={field}/></label>
              <button disabled={Boolean(busy)} onClick={() => void updateReceipt(receipt, 'reverse')} style={{ marginTop: 8, padding: '9px 12px', borderRadius: 8, background: '#402330', color: '#ffdce4', border: '1px solid #85465a' }}>Reverse receipt</button>
            </div>}
            <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', color: '#93c5fd' }}>Audit history ({receipt.history.length})</summary>
              {receipt.history.map((event, index) => <p key={index} style={{ ...muted, marginTop: 6 }}>{date(event.createdAt)} · {event.eventType.replaceAll('_', ' ')} — {event.note}</p>)}
            </details>
          </article>)}
        </div>
      </section>
      {ledger && <p style={{ ...muted, marginTop: 22 }}>{ledger.note} Last refreshed {date(ledger.updatedAt)}.</p>}
    </div>
  </main>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <article style={panel}><p style={muted}>{label}</p><strong style={{ display: 'block', fontSize: 27, marginTop: 6 }}>{value}</strong></article>;
}
