'use client';

import { FormEvent, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Match = { id: string; opportunityTitle: string; opportunityUrl: string; buyer: string; matchScore: number; matchReason: string; status: string };
type Company = {
  id: string; name: string; website: string | null; country: string | null; capabilities: string[];
  sectors: string[]; description: string; source: string; sourceUrl: string | null; verificationStatus: string;
  relationshipStatus: string; fitScore: number; contactName: string | null; contactEmail: string | null;
  outreachSubject: string | null; outreachBody: string | null; outreachStatus: string; updatedAt: string; matches: Match[];
};
type Summary = { total: number; interested: number; qualified: number; active: number; matchCount: number };
const statusOptions = ['DISCOVERED','RESEARCHING','OUTREACH_DRAFT','CONTACTED','INTERESTED','QUALIFIED','ACTIVE','DECLINED'];
const card = 'rounded-xl border border-slate-800 bg-slate-900 p-4';

export default function PartnerDiscoveryPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, interested: 0, qualified: 0, active: 0, matchCount: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const [form, setForm] = useState({ name: '', website: '', country: '', capabilities: '', description: '' });

  async function request(path: string, init: RequestInit = {}) {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Please sign in with an administrator account.');
    const response = await fetch(`${API}/partner-discovery${path}`, {
      ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Partner discovery request failed.');
    return data;
  }

  async function load() {
    setLoading(true);
    try {
      const data = await request('/');
      setCompanies(data.companies || []);
      setSummary(data.summary || { total: 0, interested: 0, qualified: 0, active: 0, matchCount: 0 });
      setError('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to load partner records.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function scan() {
    setBusy(true); setNotice('Scanning supplier evidence and procurement opportunities…'); setDraft(null);
    try {
      const data = await request('/scan', { method: 'POST', body: '{}' });
      setNotice(`Scan complete: ${data.result.uniqueCompaniesFound} company prospects reviewed; ${data.result.matchesCreated + data.result.matchesUpdated} opportunity matches refreshed. No outreach sent.`);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Scan failed.'); setNotice(''); }
    finally { setBusy(false); }
  }

  async function addCompany(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await request('/companies', { method: 'POST', body: JSON.stringify({
        name: form.name, website: form.website || null, country: form.country || null,
        capabilities: form.capabilities.split(',').map(value => value.trim()).filter(Boolean),
        description: form.description, source: 'MANUAL',
      }) });
      setForm({ name: '', website: '', country: '', capabilities: '', description: '' });
      setNotice('Company prospect added as UNVERIFIED.'); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to add company.'); }
    finally { setBusy(false); }
  }

  async function updateStatus(id: string, relationshipStatus: string) {
    try { await request(`/companies/${id}`, { method: 'PATCH', body: JSON.stringify({ relationshipStatus }) }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to update status.'); }
  }

  async function createDraft(id: string) {
    setBusy(true); setDraft(null);
    try {
      const data = await request(`/companies/${id}/outreach-draft`, { method: 'POST', body: '{}' });
      setDraft(data.draft); setNotice('Outreach draft created. It has NOT been sent.'); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to create draft.'); }
    finally { setBusy(false); }
  }

  const filtered = companies.filter(company => [company.name, company.country || '', company.description, ...company.capabilities].join(' ').toLowerCase().includes(query.toLowerCase()));

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">Project EVERYTHING · AI workforce</p><h1 className="mt-2 text-3xl font-bold">Global Partner Discovery</h1><p className="mt-2 max-w-3xl text-sm text-slate-400">Find potential delivery firms worldwide, preserve evidence, match capabilities to buyer-issued opportunities, and manage recruitment. Discovery is not partner acceptance.</p></div>
        <button disabled={busy} onClick={() => void scan()} className="rounded-lg bg-cyan-700 px-4 py-3 font-semibold disabled:opacity-50">{busy ? 'Working…' : 'Run partner scan'}</button>
      </header>

      {error && <p role="alert" className="mb-4 rounded-lg border border-rose-800 bg-rose-950 p-3 text-rose-200">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-900 bg-emerald-950/40 p-3 text-emerald-200">{notice}</p>}

      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ['Prospects', summary.total], ['Suggested matches', summary.matchCount], ['Interested', summary.interested], ['Qualified', summary.qualified], ['Confirmed active', summary.active],
        ].map(([label, value]) => <div key={label} className={card}><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{value}</p></div>)}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Company prospect pipeline</h2><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search company, country or capability" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm sm:max-w-sm" /></div>
          {loading && <p className="text-slate-400">Loading partner records…</p>}
          {!loading && filtered.length === 0 && <div className={card}><p className="font-medium">No partner prospects yet.</p><p className="mt-1 text-sm text-slate-400">Run the scan to identify companies from the supplier research already collected, or add a known firm manually.</p></div>}
          <div className="grid gap-3">
            {filtered.map(company => <article key={company.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="text-lg font-semibold">{company.name}</h3><p className="mt-1 text-xs text-slate-400">{company.country || 'Country not identified'} · {company.source.replaceAll('_',' ').toLowerCase()}</p></div>
                <div className="flex flex-wrap gap-2"><span className="rounded-full border border-amber-800 px-2 py-1 text-xs text-amber-200">{company.verificationStatus}</span><span className="rounded-full border border-slate-700 px-2 py-1 text-xs">{company.relationshipStatus.replaceAll('_',' ')}</span></div>
              </div>
              <p className="mt-3 text-sm text-slate-300">{company.description}</p>
              <div className="mt-3 flex flex-wrap gap-2">{company.capabilities.map(capability => <span key={capability} className="rounded-md bg-slate-800 px-2 py-1 text-xs text-cyan-200">{capability}</span>)}</div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs"><span className="text-slate-400">Fit score: {company.fitScore}/100</span>{company.website && <a className="text-cyan-300 underline" href={company.website} target="_blank" rel="noreferrer">Company website</a>}{company.sourceUrl && <a className="text-cyan-300 underline" href={company.sourceUrl} target="_blank" rel="noreferrer">Source evidence</a>}</div>
              {company.matches.length > 0 && <div className="mt-4 border-t border-slate-800 pt-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Possible buyer-opportunity matches</p>{company.matches.map(match => <div key={match.id} className="mb-2 rounded-lg bg-slate-950 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><a className="text-sm font-medium text-cyan-300 underline" href={match.opportunityUrl} target="_blank" rel="noreferrer">{match.opportunityTitle}</a><span className="text-xs text-slate-300">{match.matchScore}% match</span></div><p className="mt-1 text-xs text-slate-400">{match.buyer} · {match.matchReason}</p></div>)}</div>}
              <div className="mt-4 flex flex-wrap gap-2"><label className="text-xs text-slate-400">Pipeline stage<select aria-label={`Stage for ${company.name}`} value={company.relationshipStatus} onChange={event => void updateStatus(company.id, event.target.value)} className="ml-2 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-slate-100">{statusOptions.map(status => <option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select></label><button disabled={busy} onClick={() => void createDraft(company.id)} className="rounded-md border border-cyan-800 px-3 py-1 text-xs text-cyan-200 disabled:opacity-50">Create outreach draft</button></div>
            </article>)}
          </div>
        </section>

        <aside className="space-y-4">
          <section className={card}>
            <h2 className="text-lg font-semibold">Add a known company</h2>
            <p className="mt-1 text-xs text-slate-400">Manual prospects are also marked UNVERIFIED until evidence is checked.</p>
            <form onSubmit={addCompany} className="mt-3 grid gap-2">
              <input required minLength={2} maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="Company name" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm" />
              <input type="url" value={form.website} onChange={event => setForm({ ...form, website: event.target.value })} placeholder="Website (https://…)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm" />
              <input value={form.country} onChange={event => setForm({ ...form, country: event.target.value })} placeholder="Country" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm" />
              <input value={form.capabilities} onChange={event => setForm({ ...form, capabilities: event.target.value })} placeholder="Capabilities, comma separated" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm" />
              <textarea value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} placeholder="Evidence / notes" rows={3} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm" />
              <button disabled={busy} className="rounded-lg bg-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50">Add prospect</button>
            </form>
          </section>
          <section className={card}>
            <h2 className="text-lg font-semibold">Operating safeguards</h2>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-xs text-slate-400"><li>Public supplier evidence creates a prospect, not a verified capability claim.</li><li>Suggested matches are not buyer approval or partner qualification.</li><li>Outreach is drafted only; no email is sent automatically.</li><li>Contracts, fees, bids and binding commitments remain approval-gated.</li></ul>
          </section>
        </aside>
      </div>

      {draft && <section className={`${card} mt-6`}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Outreach draft — not sent</h2><button onClick={() => setDraft(null)} className="rounded-md border border-slate-700 px-3 py-1 text-xs">Close</button></div><p className="mt-3 text-sm font-semibold">{draft.subject}</p><pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-sm text-slate-300">{draft.body}</pre></section>}
      <p className="mt-6 text-xs text-slate-500">The node uses existing public supplier research and procurement records. It does not yet have a paid external company-search provider, and it will not invent contacts, claim partner acceptance, or send messages without the established authorization and compliance checks.</p>
    </div>
  </main>;
}
