'use client';

import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Revenue = { leads: number; conversions: number; pendingCommissionCents: number; approvedCommissionCents: number; cashReceivedCents: number; feesCents: number; reversedCents: number };
type Opportunity = {
  id: string; name: string; category: string; programType: string; officialUrl: string; termsUrl: string;
  status: string; eligibilityNotes: string; rightsNotes: string; commercialTerms: string;
  lastCheckedAt: string | null; updatedAt: string; revenue: Revenue;
  events: Array<{ id: string; eventType: string; amountCents: number | null; note: string; occurredAt: string }>;
};
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export default function PartnerRevenuePage() {
  const [items, setItems] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [eventType, setEventType] = useState('LEAD');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  async function load() {
    setLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(`${API}/partner-revenue/opportunities`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load partner revenue.');
      setItems(data.opportunities || []);
      setSelected(current => current || data.opportunities?.[0]?.id || '');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load partner revenue.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function recordEvent(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    try {
      const token = localStorage.getItem('auth_token');
      const response = await fetch(`${API}/partner-revenue/opportunities/${selected}/events`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType, amountCents: amount ? Math.round(Number(amount) * 100) : undefined, note }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save event.');
      setAmount(''); setNote(''); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save event.'); }
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm uppercase tracking-widest text-cyan-400">AI Data Marketplace</p><h1 className="text-3xl font-bold">Partner revenue</h1><p className="mt-1 text-sm text-slate-400">Partner channels that can bring buyers or referrals without building every customer relationship yourself.</p></div>
        <div className="flex gap-3"><a className="rounded-lg border border-slate-700 px-4 py-2" href="/operations">Operations</a><button onClick={() => void load()} className="rounded-lg bg-cyan-700 px-4 py-2">Refresh</button></div>
      </header>
      {error && <p role="alert" className="mb-4 rounded-lg border border-rose-700 bg-rose-950 p-3 text-rose-200">{error}</p>}
      {loading && <p className="text-slate-400">Loading live partner registry…</p>}
      {!loading && items.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-900 p-5">No partner opportunities are recorded yet.</p>}
      <section className="grid gap-4 md:grid-cols-2">
        {items.map(item => <article key={item.id} className="rounded-xl border border-slate-800 bg-slate-900 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl font-semibold">{item.name}</h2><p className="text-sm text-slate-400">{item.category} · {item.programType.replaceAll('_', ' ').toLowerCase()}</p></div><span className="rounded-full border border-amber-700 px-3 py-1 text-xs text-amber-200">{item.status.replaceAll('_', ' ')}</span></div>
          <p className="mt-3 text-sm text-slate-300">{item.eligibilityNotes}</p>
          <p className="mt-2 text-sm text-slate-300"><strong>Rights gate:</strong> {item.rightsNotes}</p>
          <p className="mt-2 text-sm text-slate-300"><strong>Commercial terms:</strong> {item.commercialTerms}</p>
          <p className="mt-3 flex flex-wrap gap-4 text-sm"><a className="text-cyan-300 underline" href={item.officialUrl} target="_blank" rel="noreferrer">Official program</a><a className="text-cyan-300 underline" href={item.termsUrl} target="_blank" rel="noreferrer">Terms / rights</a></p>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-slate-400">Leads / conversions</p><p className="font-semibold">{item.revenue.leads} / {item.revenue.conversions}</p></div>
            <div><p className="text-slate-400">Pending commission</p><p className="font-semibold">{money(item.revenue.pendingCommissionCents)}</p></div>
            <div><p className="text-slate-400">Approved commission</p><p className="font-semibold">{money(item.revenue.approvedCommissionCents)}</p></div>
            <div><p className="text-slate-400">Cash received</p><p className="font-semibold text-emerald-300">{money(item.revenue.cashReceivedCents)}</p></div>
          </div>
          <p className="mt-3 text-xs text-slate-500">Updated {new Date(item.updatedAt).toLocaleString()} · figures come only from manually recorded events.</p>
        </article>)}
      </section>
      {items.length > 0 && <section className="mt-7 rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="text-xl font-semibold">Record partner activity</h2>
        <p className="mt-1 text-sm text-slate-400">Log actual referrals and partner-reported commission events. Cash received must mean money has actually settled.</p>
        <form onSubmit={recordEvent} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Partner<select className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={selected} onChange={e => setSelected(e.target.value)}>{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-sm">Event<select className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={eventType} onChange={e => setEventType(e.target.value)}>{['LEAD','CONVERSION','COMMISSION_PENDING','COMMISSION_APPROVED','CASH_RECEIVED','FEE','REVERSED'].map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>
          <label className="text-sm">Amount in USD (required for commission/cash/fee events)<input className="mt-1 w-full rounded-lg bg-slate-800 p-3" type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" /></label>
          <label className="text-sm">Note / reference<input className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={note} onChange={e => setNote(e.target.value)} maxLength={2000} placeholder="Partner statement, invoice or referral details" /></label>
          <button className="rounded-lg bg-cyan-700 px-4 py-3 font-semibold sm:col-span-2">Save activity</button>
        </form>
      </section>}
      <p className="mt-6 text-xs text-slate-500">This tracker does not apply to programs, accept legal terms, publish datasets, send partner outreach, or create referral links. Partner approval and written commercial terms are required before earning claims are made.</p>
    </div>
  </main>;
}
