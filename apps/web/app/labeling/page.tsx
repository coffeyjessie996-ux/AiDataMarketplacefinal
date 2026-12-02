'use client';

import { FormEvent, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Job = {
  id: string; serviceType: string; projectTitle: string; brief: string; recordCount: number;
  outputFormat: string; dataSourceDescription: string; dueDate: string | null; status: string;
  quoteAmountCents: number | null; quotedAt: string | null; adminNote: string; createdAt: string;
  events: Array<{ id: string; eventType: string; note: string; createdAt: string }>;
  customer?: { id: string; name: string; email: string };
};
const services = [
  ['BUSINESS_CLASSIFICATION', 'Business record classification'],
  ['WEATHER_QA', 'Weather data quality checks'],
  ['AI_RESPONSE_EVALUATION', 'AI response evaluation'],
  ['DATA_CLEANUP', 'Data cleanup and deduplication'],
];
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export default function LabelingPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [serviceType, setServiceType] = useState('BUSINESS_CLASSIFICATION');
  const [projectTitle, setProjectTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [recordCount, setRecordCount] = useState('100');
  const [outputFormat, setOutputFormat] = useState('CSV');
  const [dataSourceDescription, setDataSourceDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [noSensitiveDataConfirmed, setNoSensitiveDataConfirmed] = useState(false);
  const [quoteInputs, setQuoteInputs] = useState<Record<string, string>>({});
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});

  const token = () => localStorage.getItem('auth_token') || '';
  async function load() {
    setLoading(true); setError('');
    try {
      const auth = { headers: { Authorization: 'Bearer ' + token() }, cache: 'no-store' as RequestCache };
      const [ownResponse, meResponse] = await Promise.all([
        fetch(API + '/labeling/jobs', auth),
        fetch(API + '/auth/me', auth),
      ]);
      const [ownData, meData] = await Promise.all([ownResponse.json().catch(() => ({})), meResponse.json().catch(() => ({}))]);
      if (!ownResponse.ok) throw new Error(ownData.error || 'Unable to load labeling requests.');
      setJobs(Array.isArray(ownData.jobs) ? ownData.jobs : []);
      const admin = meResponse.ok && meData.user?.role === 'admin';
      setIsAdmin(admin);
      if (admin) {
        const adminResponse = await fetch(API + '/labeling/admin/jobs', auth);
        const adminData = await adminResponse.json().catch(() => ({}));
        if (!adminResponse.ok) throw new Error(adminData.error || 'Unable to load admin queue.');
        setJobs(Array.isArray(adminData.jobs) ? adminData.jobs : []);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to load labeling requests.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch(API + '/labeling/jobs', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceType, projectTitle, brief, recordCount: Number(recordCount), outputFormat,
          dataSourceDescription, ...(dueDate ? { dueDate: new Date(dueDate).toISOString() } : {}),
          rightsConfirmed, noSensitiveDataConfirmed,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to submit request.');
      setProjectTitle(''); setBrief(''); setDataSourceDescription(''); setDueDate('');
      setRightsConfirmed(false); setNoSensitiveDataConfirmed(false);
      setMessage(data.message || 'Quote request submitted. No payment was taken.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to submit request.'); }
    finally { setSaving(false); }
  }

  async function adminUpdate(job: Job, status: string) {
    setError(''); setMessage('');
    try {
      const rawQuote = quoteInputs[job.id];
      const response = await fetch(API + '/labeling/admin/jobs/' + encodeURIComponent(job.id), {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          ...(status === 'QUOTED' && rawQuote ? { quoteAmountCents: Math.round(Number(rawQuote) * 100) } : {}),
          ...(adminNotes[job.id] ? { adminNote: adminNotes[job.id] } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to update job.');
      setMessage('Request updated. No charge or payout was initiated.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update job.'); }
  }

  async function acceptQuote(job: Job) {
    setError(''); setMessage('');
    try {
      const response = await fetch(API + '/labeling/jobs/' + encodeURIComponent(job.id) + '/accept-quote', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token() },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to accept quote.');
      setMessage(data.message || 'Quote accepted. No payment was taken.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to accept quote.'); }
  }

  async function cancelJob(job: Job) {
    setError('');
    try {
      const response = await fetch(API + '/labeling/jobs/' + encodeURIComponent(job.id) + '/cancel', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token() },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to cancel request.');
      setMessage('Request cancelled.'); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to cancel request.'); }
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm uppercase tracking-widest text-cyan-400">AI Data Marketplace</p><h1 className="text-3xl font-bold">Data labeling &amp; quality assurance</h1><p className="mt-1 text-sm text-slate-400">Request classification, weather-data checks, AI response evaluation or data cleanup.</p></div>
        <div className="flex gap-3"><a className="rounded-lg border border-slate-700 px-4 py-2" href="/dashboard">Dashboard</a><button onClick={() => void load()} className="rounded-lg bg-cyan-700 px-4 py-2">Refresh</button></div>
      </header>
      {error && <p role="alert" className="mb-4 rounded-lg border border-rose-700 bg-rose-950 p-3 text-rose-200">{error}</p>}
      {message && <p role="status" className="mb-4 rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-emerald-200">{message}</p>}
      <section className="mb-7 rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="text-xl font-semibold">Request a quote</h2>
        <p className="mt-1 text-sm text-slate-400">Describe the job and expected output. Do not upload data, passwords, personal email archives, credentials or sensitive personal information here. We will agree a secure transfer method only after review.</p>
        <form onSubmit={submit} className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="text-sm">Service type<select className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={serviceType} onChange={e => setServiceType(e.target.value)}>{services.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-sm">Project title<input required minLength={4} maxLength={120} className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={projectTitle} onChange={e => setProjectTitle(e.target.value)} placeholder="e.g. Classify 2,000 supplier records" /></label>
          <label className="text-sm md:col-span-2">What work do you need? (minimum 30 characters)<textarea required minLength={30} maxLength={5000} rows={4} className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={brief} onChange={e => setBrief(e.target.value)} placeholder="Describe the labels, evaluation rubric, quality rules and any edge cases." /></label>
          <label className="text-sm">Approximate number of records<input required type="number" min="1" max="100000000" className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={recordCount} onChange={e => setRecordCount(e.target.value)} /></label>
          <label className="text-sm">Desired output<select className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={outputFormat} onChange={e => setOutputFormat(e.target.value)}>{['CSV','JSON','JSONL','XLSX','OTHER'].map(v => <option key={v}>{v}</option>)}</select></label>
          <label className="text-sm md:col-span-2">Where did the data come from, and what rights do you have to use it?<textarea required minLength={10} maxLength={2000} rows={2} className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={dataSourceDescription} onChange={e => setDataSourceDescription(e.target.value)} placeholder="Describe ownership, license, source and any restrictions." /></label>
          <label className="text-sm">Target completion date (optional)<input type="date" className="mt-1 w-full rounded-lg bg-slate-800 p-3" value={dueDate} onChange={e => setDueDate(e.target.value)} /></label>
          <div className="space-y-3 rounded-lg border border-slate-700 p-3 text-sm md:col-span-2">
            <label className="flex items-start gap-2"><input type="checkbox" checked={rightsConfirmed} onChange={e => setRightsConfirmed(e.target.checked)} required className="mt-1" /><span>I own this data or have authority to submit it for the requested processing, and its use is lawful.</span></label>
            <label className="flex items-start gap-2"><input type="checkbox" checked={noSensitiveDataConfirmed} onChange={e => setNoSensitiveDataConfirmed(e.target.checked)} required className="mt-1" /><span>This request does not involve passwords, account credentials, personal email archives, or sensitive personal information.</span></label>
          </div>
          <button disabled={saving} className="rounded-lg bg-cyan-700 px-4 py-3 font-semibold disabled:opacity-50 md:col-span-2">{saving ? 'Submitting…' : 'Submit quote request — no charge'}</button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="text-xl font-semibold">{isAdmin ? 'All customer requests' : 'Your requests'}</h2>
        {loading ? <p className="mt-3 text-slate-400">Loading saved requests…</p> : jobs.length === 0 ? <p className="mt-3 text-slate-400">No labeling requests have been submitted yet.</p> : <div className="mt-4 space-y-4">
          {jobs.map(job => <article key={job.id} className="rounded-lg border border-slate-700 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{job.projectTitle}</h3><p className="text-xs text-slate-400">{job.serviceType.replaceAll('_',' ')} · {job.recordCount.toLocaleString()} records · {job.outputFormat} · {new Date(job.createdAt).toLocaleString()}</p>{job.customer && <p className="mt-1 text-xs text-slate-400">Customer: {job.customer.name} · {job.customer.email}</p>}</div><span className="rounded-full border border-slate-600 px-3 py-1 text-xs">{job.status.replaceAll('_',' ')}</span></div>
            <p className="mt-3 whitespace-pre-wrap text-sm text-slate-300">{job.brief}</p>
            <p className="mt-2 text-xs text-slate-400">Data provenance: {job.dataSourceDescription}</p>
            {job.quoteAmountCents !== null && <p className="mt-3 font-semibold">Quote: {money(job.quoteAmountCents)}</p>}
            {job.adminNote && <p className="mt-2 rounded bg-slate-800 p-3 text-sm text-slate-300">Team note: {job.adminNote}</p>}
            {isAdmin && <div className="mt-4 grid gap-2 md:grid-cols-3">
              <input type="number" min="1" step="0.01" value={quoteInputs[job.id] || ''} onChange={e => setQuoteInputs(old => ({...old,[job.id]:e.target.value}))} placeholder="Quote amount (USD)" className="rounded-lg bg-slate-800 p-2 text-sm" />
              <input value={adminNotes[job.id] ?? job.adminNote} onChange={e => setAdminNotes(old => ({...old,[job.id]:e.target.value}))} placeholder="Internal/customer note" className="rounded-lg bg-slate-800 p-2 text-sm" />
              <div className="flex flex-wrap gap-2">
                {job.status === 'REQUESTED' || job.status === 'NEEDS_INFO' ? <><button onClick={() => void adminUpdate(job,'NEEDS_INFO')} className="rounded bg-slate-700 px-3 py-2 text-xs">Need info</button><button onClick={() => void adminUpdate(job,'QUOTED')} className="rounded bg-cyan-700 px-3 py-2 text-xs">Send quote</button><button onClick={() => void adminUpdate(job,'DECLINED')} className="rounded bg-rose-900 px-3 py-2 text-xs">Decline</button></> : null}
                {job.status === 'ACCEPTED' && <button onClick={() => void adminUpdate(job,'IN_PROGRESS')} className="rounded bg-cyan-700 px-3 py-2 text-xs">Start work</button>}
                {job.status === 'IN_PROGRESS' && <button onClick={() => void adminUpdate(job,'QUALITY_REVIEW')} className="rounded bg-cyan-700 px-3 py-2 text-xs">Send to QA</button>}
                {job.status === 'QUALITY_REVIEW' && <><button onClick={() => void adminUpdate(job,'COMPLETED')} className="rounded bg-emerald-800 px-3 py-2 text-xs">Complete after QA</button><button onClick={() => void adminUpdate(job,'IN_PROGRESS')} className="rounded bg-slate-700 px-3 py-2 text-xs">Return to work</button></>}
              </div>
            </div>}
            {!isAdmin && job.status === 'QUOTED' && <button onClick={() => void acceptQuote(job)} className="mt-3 rounded-lg bg-cyan-700 px-4 py-2 text-sm">Accept quote (no payment taken)</button>}
            {!isAdmin && ['REQUESTED','NEEDS_INFO','QUOTED'].includes(job.status) && <button onClick={() => void cancelJob(job)} className="ml-2 mt-3 rounded-lg border border-slate-600 px-4 py-2 text-sm">Cancel request</button>}
            <details className="mt-3"><summary className="cursor-pointer text-xs text-slate-400">Activity history</summary><ul className="mt-2 space-y-1 text-xs text-slate-400">{job.events.map(event => <li key={event.id}>{new Date(event.createdAt).toLocaleString()} · {event.eventType} · {event.note}</li>)}</ul></details>
          </article>)}
        </div>}
      </section>
      <p className="mt-5 text-xs text-slate-500">Quote-first pilot. This page does not charge cards, process payouts, accept third-party workers, or automatically publish customer data. Delivery and secure transfer are arranged manually after review.</p>
    </div>
  </main>;
}
