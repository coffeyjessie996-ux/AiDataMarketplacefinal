'use client';

import { useEffect, useMemo, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Prospect = {
  id: string; organizationName: string; website: string; email?: string | null; sourceUrl: string; evidenceSummary: string;
  score: number; stage: string; channel: string; employeeCount: number | null; yearsOperating: number | null;
  hasRelevantData: boolean; qualificationStatus: string; qualificationReasons: string[];
  buyerIntentStatus: string; buyerIntentEvidenceUrl: string | null; consentStatus: string;
  consentEvidenceUrl: string | null; externalContactAllowed: boolean; updatedAt: string;
  buyerIntentCandidates?: Array<{ url: string; title: string; evidence: string; sourceType?: string; publishedDate?: string | null }>;
  buyerIntentResearchAt?: string; buyerIntentResearchFinding?: string;
};
type Counts = { total: number; strongResearchMatches: number; buyerIntentVerified: number; consentVerified: number; contactable: number };
const channels = [
  { id: 'DATARADE', title: 'Datarade provider marketplace', kind: 'Data distribution', terms: 'Commission-only tier: $0/year, 30% commission, subject to eligibility and listing limits.', fit: 'For publishing rights-cleared data products. Not a buyer commitment.', url: 'https://providers.datarade.ai/apply' },
  { id: 'MICRO1', title: 'micro1 data partnership referrals', kind: 'Company referral', terms: '$50,000 advertised for qualifying enterprise data partnership deals up to $700k; eligibility and payout approval apply.', fit: 'Target established companies with 30+ employees and substantial operational records.', url: 'https://www.micro1.ai/company-referral' },
  { id: 'HANDSHAKE', title: 'Handshake AI data partnership referrals', kind: 'Company referral', terms: '$10,000 advertised referral bonus when a qualifying company deal closes; conditions apply.', fit: 'Target companies with 20+ employees and 3+ years operating.', url: 'https://joinhandshake.com/ai/data-partnerships/referral/' },
];
const moneylessDate = (value: string) => new Date(value).toLocaleDateString();
const channelName = (value: string) => ({ DIRECT_BUYER: 'Direct buyer', MICRO1_REFERRAL: 'micro1 referral', HANDSHAKE_REFERRAL: 'Handshake referral' }[value] || value);
const statusColor = (value: string) => value === 'VERIFIED' ? 'text-emerald-300' : value === 'REJECTED' ? 'text-rose-300' : 'text-amber-300';

export default function BuyerProspectsPage() {
  const [items, setItems] = useState<Prospect[]>([]);
  const [counts, setCounts] = useState<Counts>({ total: 0, strongResearchMatches: 0, buyerIntentVerified: 0, consentVerified: 0, contactable: 0 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scouting, setScouting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [website, setWebsite] = useState('');
  const [businessEmail, setBusinessEmail] = useState('');
  const [channel, setChannel] = useState('MICRO1_REFERRAL');
  const [sourceUrl, setSourceUrl] = useState('');
  const [evidenceSummary, setEvidenceSummary] = useState('');
  const [employeeCount, setEmployeeCount] = useState('');
  const [yearsOperating, setYearsOperating] = useState('');
  const [hasRelevantData, setHasRelevantData] = useState(false);
  const [buyerIntentEvidenceUrl, setBuyerIntentEvidenceUrl] = useState('');
  const [reviewEvidence, setReviewEvidence] = useState<Record<string, string>>({});
  const [reviewing, setReviewing] = useState<Record<string, boolean>>({});
  const [reviewFeedback, setReviewFeedback] = useState<Record<string, string>>({});
  const [outreachDrafts, setOutreachDrafts] = useState<Record<string, { subject: string; body: string }>>({});
  const [contactVerified, setContactVerified] = useState<Record<string, boolean>>({});

  async function request(path: string, init: RequestInit = {}) {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Please sign in with an admin account.');
    const response = await fetch(API + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(init.headers || {}) },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  async function load() {
    setLoading(true);
    try {
      const data = await request('/partner-revenue/buyer-prospects');
      const prospects = (data.prospects || []) as Prospect[];
      setItems(prospects);
      setReviewEvidence(current => {
        const next = { ...current };
        for (const prospect of prospects) {
          const candidate = prospect.buyerIntentCandidates?.[0];
          const key = prospect.id + ':BUYER_INTENT';
          if (candidate?.url && !next[key]) next[key] = candidate.url;
        }
        return next;
      });
      setCounts(data.counts || { total: 0, strongResearchMatches: 0, buyerIntentVerified: 0, consentVerified: 0, contactable: 0 });
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load buyer prospects.');
    } finally { setLoading(false); }
  }


  async function runScout() {
    setScouting(true); setError(''); setNotice('');
    try {
      const result = await request('/partner-revenue/buyer-prospects/scout/run', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(result.message || 'AI research scout completed. Review all source evidence before any external action.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run AI research scout.');
    } finally { setScouting(false); }
  }

  useEffect(() => { void load(); }, []);

  const sorted = useMemo(() => [...items].sort((a, b) => b.score - a.score), [items]);

  async function addProspect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      await request('/partner-revenue/buyer-prospects', {
        method: 'POST',
        body: JSON.stringify({
          organizationName, website, email: businessEmail || null, channel, sourceUrl, evidenceSummary,
          employeeCount: employeeCount ? Number(employeeCount) : null,
          yearsOperating: yearsOperating ? Number(yearsOperating) : null,
          hasRelevantData,
          buyerIntentEvidenceUrl: buyerIntentEvidenceUrl || null,
        }),
      });
      setOrganizationName(''); setWebsite(''); setBusinessEmail(''); setSourceUrl(''); setEvidenceSummary('');
      setEmployeeCount(''); setYearsOperating(''); setHasRelevantData(false); setBuyerIntentEvidenceUrl('');
      setNotice('Prospect saved as research-only. Buyer intent and consent remain unverified.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save prospect.');
    } finally { setSaving(false); }
  }


  async function findEvidence(item: Prospect) {
    const key = item.id + ':BUYER_INTENT';
    setReviewFeedback(old => ({ ...old, [key]: 'Searching public sources…' }));
    setReviewing(old => ({ ...old, [key]: true }));
    try {
      const result = await request('/partner-revenue/buyer-prospects/' + item.id + '/evidence-search', { method: 'POST', body: JSON.stringify({}) });
      if (result.candidates?.length) {
        const best = result.candidates[0];
        setReviewEvidence(old => ({ ...old, [key]: best.url }));
        setReviewFeedback(old => ({ ...old, [key]: 'Found: ' + best.title + ' — ' + best.evidence + ' (not verified; review the source below).' }));
      } else {
        setReviewFeedback(old => ({ ...old, [key]: result.finding || 'No direct buyer-demand source found. Search did not fill a URL.' }));
      }
    } catch (err) {
      setReviewFeedback(old => ({ ...old, [key]: 'Search failed: ' + (err instanceof Error ? err.message : 'Unknown error') }));
    } finally {
      setReviewing(old => ({ ...old, [key]: false }));
    }
  }


  function defaultOutreach(item: Prospect) {
    return {
      subject: 'A question about data and AI services for ' + item.organizationName,
      body: 'Hello ' + item.organizationName + ' team,\\n\\nI am reaching out on behalf of AI Data Marketplace. We help organizations source and work with data products, research, analytics, and AI data services.\\n\\nAre you currently evaluating outside data or research partners for any active project? If so, I would be glad to learn what requirements you are looking to fill and whether there may be a fit.\\n\\nIf this is not relevant, please let us know and we will not contact you again.',
    };
  }

  async function prepareOutreach(item: Prospect) {
    const draft = outreachDrafts[item.id] || defaultOutreach(item);
    setReviewing(old => ({ ...old, [item.id + ':OUTREACH']: true }));
    setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: 'Checking permission and saving draft…' }));
    try {
      await request('/partner-revenue/buyer-prospects/' + item.id + '/outreach-draft', {
        method: 'POST', body: JSON.stringify(draft),
      });
      setOutreachDrafts(old => ({ ...old, [item.id]: draft }));
      setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: 'Draft saved. It has not been sent.' }));
    } catch (err) {
      setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: err instanceof Error ? err.message : 'Unable to save outreach draft.' }));
    } finally { setReviewing(old => ({ ...old, [item.id + ':OUTREACH']: false })); }
  }

  async function sendOutreach(item: Prospect) {
    const draft = outreachDrafts[item.id];
    if (!draft || !contactVerified[item.id]) {
      setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: 'Verify this business email address and save the draft before sending.' }));
      return;
    }
    setReviewing(old => ({ ...old, [item.id + ':OUTREACH']: true }));
    try {
      const result = await request('/gmail/send', {
        method: 'POST',
        body: JSON.stringify({ leadId: item.id, ...draft, approved: true, contactVerified: true, idempotencyKey: crypto.randomUUID() }),
      });
      setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: result.message || 'Message sent.' }));
      setNotice('Outreach send result recorded by Gmail.');
      await load();
    } catch (err) {
      setReviewFeedback(old => ({ ...old, [item.id + ':OUTREACH']: err instanceof Error ? err.message : 'Unable to send message.' }));
    } finally { setReviewing(old => ({ ...old, [item.id + ':OUTREACH']: false })); }
  }

  async function review(item: Prospect, reviewType: 'BUYER_INTENT' | 'CONSENT', decision: 'VERIFIED' | 'REJECTED') {
    const key = item.id + ':' + reviewType;
    const evidenceUrl = (reviewEvidence[key] || '').trim();
    if (!evidenceUrl) {
      setReviewFeedback(old => ({ ...old, [key]: 'Enter the supporting evidence URL first.' }));
      return;
    }
    try {
      new URL(evidenceUrl);
      if (!evidenceUrl.startsWith('https://')) throw new Error('Use a secure HTTPS evidence link.');
    } catch (err) {
      setReviewFeedback(old => ({ ...old, [key]: err instanceof Error ? err.message : 'Enter a valid HTTPS URL.' }));
      return;
    }
    setReviewing(old => ({ ...old, [key]: true }));
    setReviewFeedback(old => ({ ...old, [key]: 'Saving review…' }));
    setError(''); setNotice('');
    try {
      await request('/partner-revenue/buyer-prospects/' + item.id + '/review', {
        method: 'POST',
        body: JSON.stringify({ reviewType, decision, evidenceUrl, note: 'Human admin review recorded in Buyer Prospects.' }),
      });
      setReviewFeedback(old => ({ ...old, [key]: 'Saved successfully.' }));
      setNotice('Review saved. No outreach or external action was triggered.');
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save review.';
      setReviewFeedback(old => ({ ...old, [key]: 'Save failed: ' + message }));
      setError(message);
    } finally {
      setReviewing(old => ({ ...old, [key]: false }));
    }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-8 p-4 text-slate-100 md:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-cyan-300">Project EVERYTHING · Revenue engine</p>
          <h1 className="mt-2 text-3xl font-bold">Buyer & partner prospect queue</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-400">Research organizations from public, attributable evidence. Keep referral programs, buyer demand, consent, work orders, and collected payments separate.</p>
          <p className="mt-2 text-xs text-slate-500">The AI scout screens up to three supplier records per UTC day, requires cited official-company evidence, excludes sensitive or regulated work, and never contacts prospects. Buyer intent and consent remain separate human-review gates.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={scouting} onClick={() => void runScout()} title="Screens up to three public USAspending suppliers. One run per UTC day." className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold hover:bg-cyan-600 disabled:opacity-50">{scouting ? 'Researching…' : 'Run AI research scout'}</button>
          <button onClick={() => void load()} className="rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800">Refresh queue</button>
        </div>
      </header>

      {error && <div role="alert" className="rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/30 p-3 text-sm text-emerald-200">{notice}</div>}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ['Research prospects', counts.total],
          ['Strong research matches', counts.strongResearchMatches],
          ['Buyer intent verified', counts.buyerIntentVerified],
          ['Consent verified', counts.consentVerified],
          ['Contactable by policy', counts.contactable],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"><div className="text-2xl font-bold">{value}</div><div className="mt-1 text-xs text-slate-400">{label}</div></div>)}
      </section>

      <section className="space-y-3">
        <div><h2 className="text-xl font-semibold">Verified commercial channels</h2><p className="text-sm text-slate-400">These are programs or distribution channels, not named buyers or guaranteed revenue.</p></div>
        <div className="grid gap-4 lg:grid-cols-3">
          {channels.map(item => <article key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-cyan-300">{item.kind}</div>
            <h3 className="mt-2 font-semibold">{item.title}</h3>
            <p className="mt-2 text-sm text-slate-300">{item.terms}</p>
            <p className="mt-2 text-sm text-slate-400">{item.fit}</p>
            <a className="mt-3 inline-block text-sm text-cyan-300 underline" href={item.url} target="_blank" rel="noreferrer">Official program page</a>
          </article>)}
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <form onSubmit={addProspect} className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div><h2 className="text-xl font-semibold">Add a company prospect</h2><p className="mt-1 text-sm text-slate-400">Use organization-level public evidence only. Do not enter personal contact details.</p></div>
          <label className="block text-sm">Organization name<input required minLength={2} value={organizationName} onChange={e => setOrganizationName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <label className="block text-sm">Official website<input required type="url" value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://example.com" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <label className="block text-sm">Verified business email, if publicly listed<input type="email" value={businessEmail} onChange={e => setBusinessEmail(e.target.value)} placeholder="procurement@example.com" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <label className="block text-sm">Qualification route<select value={channel} onChange={e => setChannel(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2"><option value="MICRO1_REFERRAL">micro1 company referral</option><option value="HANDSHAKE_REFERRAL">Handshake AI company referral</option><option value="DIRECT_BUYER">Direct buyer demand</option></select></label>
          <label className="block text-sm">Primary public evidence URL<input required type="url" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} placeholder="https://..." className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <label className="block text-sm">Evidence summary<textarea required minLength={40} value={evidenceSummary} onChange={e => setEvidenceSummary(e.target.value)} rows={4} placeholder="Summarize only what the cited public source actually establishes." className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">Employee count, if verified<input type="number" min="0" value={employeeCount} onChange={e => setEmployeeCount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
            <label className="block text-sm">Years operating, if verified<input type="number" min="0" value={yearsOperating} onChange={e => setYearsOperating(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={hasRelevantData} onChange={e => setHasRelevantData(e.target.checked)} className="mt-1" /><span>Public evidence indicates relevant operational/data assets (for example, SOPs, project histories, support records, or structured datasets).</span></label>
          <label className="block text-sm">Buyer-intent evidence URL, if a real request exists<input type="url" value={buyerIntentEvidenceUrl} onChange={e => setBuyerIntentEvidenceUrl(e.target.value)} placeholder="Optional; RFP, buyer request, or explicit procurement page" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2" /></label>
          <button disabled={saving} className="w-full rounded-lg bg-cyan-700 px-4 py-3 font-semibold hover:bg-cyan-600 disabled:opacity-50">{saving ? 'Saving…' : 'Save research prospect'}</button>
          <p className="text-xs text-slate-500">Fit score is a research triage aid, not proof of willingness to buy, program acceptance, or contract eligibility.</p>
        </form>

        <section className="space-y-3">
          <div><h2 className="text-xl font-semibold">Prospect queue</h2><p className="text-sm text-slate-400">Research-only records are not buyer inquiries or approved work orders.</p></div>
          {loading ? <div className="rounded-xl border border-slate-800 p-6 text-slate-400">Loading live prospect records…</div> : sorted.length === 0 ? <div className="rounded-xl border border-dashed border-slate-700 p-6"><p className="font-semibold">No company prospects have been verified and added yet.</p><p className="mt-2 text-sm text-slate-400">The queue is intentionally empty rather than filled with guessed companies. Add an organization only after you have a source URL and a factual evidence summary.</p></div> : sorted.map(item => <article key={item.id} className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{item.organizationName}</h3><a href={item.website} target="_blank" rel="noreferrer" className="text-xs text-cyan-300 underline">{item.website}</a></div><div className="rounded-lg bg-slate-800 px-3 py-2 text-center"><div className="text-xl font-bold">{item.score}</div><div className="text-[10px] uppercase text-slate-400">fit score</div></div></div>
            <div className="flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-slate-800 px-2 py-1">{channelName(item.channel)}</span><span className="rounded-full bg-slate-800 px-2 py-1">{item.qualificationStatus}</span></div>
            <p className="text-sm text-slate-300">{item.evidenceSummary}</p>
            <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-cyan-300 underline">Evidence source</a>
            {item.buyerIntentCandidates?.length ? <div className="space-y-2 rounded-lg border border-cyan-900/60 bg-cyan-950/20 p-3">
              <p className="text-xs font-semibold text-cyan-200">Automatically discovered buyer-demand evidence · review required</p>
              {item.buyerIntentCandidates.map((candidate, index) => <div key={candidate.url + index} className="text-xs">
                <a href={candidate.url} target="_blank" rel="noreferrer" className="font-semibold text-cyan-300 underline">{candidate.title}</a>
                <p className="mt-1 text-slate-300">{candidate.evidence}</p>
                <span className="text-slate-500">{candidate.sourceType || 'Public source'}{candidate.publishedDate ? ' · ' + candidate.publishedDate : ''}</span>
              </div>)}
              {item.buyerIntentResearchAt && <p className="text-[11px] text-slate-500">Last automated scan: {moneylessDate(item.buyerIntentResearchAt)}</p>}
            </div> : null}
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div>Buyer intent: <strong className={statusColor(item.buyerIntentStatus)}>{item.buyerIntentStatus}</strong></div>
              <div>Consent: <strong className={statusColor(item.consentStatus)}>{item.consentStatus}</strong></div>
            </div>
            {item.email ? <div className="rounded-lg border border-slate-800 p-3 text-xs">
              <p>Business email: <strong>{item.email}</strong></p>
              <div className="mt-2 space-y-2">
                <input aria-label="Outreach subject" value={(outreachDrafts[item.id] || defaultOutreach(item)).subject} onChange={e => setOutreachDrafts(old => ({ ...old, [item.id]: { ...(old[item.id] || defaultOutreach(item)), subject: e.target.value } }))} className="w-full rounded border border-slate-700 bg-slate-950 p-2" />
                <textarea aria-label="Outreach message" rows={5} value={(outreachDrafts[item.id] || defaultOutreach(item)).body} onChange={e => setOutreachDrafts(old => ({ ...old, [item.id]: { ...(old[item.id] || defaultOutreach(item)), body: e.target.value } }))} className="w-full rounded border border-slate-700 bg-slate-950 p-2" />
                <button type="button" disabled={!!reviewing[item.id + ':OUTREACH']} onClick={() => void prepareOutreach(item)} className="rounded border border-cyan-700 px-3 py-2 font-semibold disabled:opacity-50">Save outreach draft</button>
                <label className="flex items-start gap-2 text-slate-400"><input type="checkbox" checked={!!contactVerified[item.id]} onChange={e => setContactVerified(old => ({ ...old, [item.id]: e.target.checked }))} className="mt-0.5" /><span>I independently verified this is a current business contact address.</span></label>
                <button type="button" disabled={!!reviewing[item.id + ':OUTREACH'] || !contactVerified[item.id] || item.buyerIntentStatus !== 'VERIFIED' || item.consentStatus !== 'VERIFIED'} onClick={() => void sendOutreach(item)} className="rounded bg-cyan-800 px-3 py-2 font-semibold disabled:opacity-40">Send authorized email</button>
                {reviewFeedback[item.id + ':OUTREACH'] && <p role="status" className="text-cyan-200">{reviewFeedback[item.id + ':OUTREACH']}</p>}
              </div>
            </div> : <p className="text-xs text-slate-500">No business email recorded; outreach is unavailable.</p>}
            <div className="space-y-2 rounded-lg border border-slate-800 p-3">
              <div className="flex flex-wrap items-center gap-2"><label className="block text-xs text-slate-400">Evidence URL for human review<input type="url" inputMode="url" value={reviewEvidence[item.id + ':BUYER_INTENT'] || ''} onChange={e => { setReviewEvidence(old => ({ ...old, [item.id + ':BUYER_INTENT']: e.target.value })); setReviewFeedback(old => ({ ...old, [item.id + ':BUYER_INTENT']: '' })); }} placeholder="https://..." className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2" /></label><button type="button" disabled={!!reviewing[item.id + ':BUYER_INTENT']} onPointerDown={() => setReviewFeedback(old => ({ ...old, [item.id + ':BUYER_INTENT']: 'Button pressed — starting evidence search…' }))} onClick={() => { void findEvidence(item); }} aria-label="Find supporting URL for buyer intent" className="mt-2 min-h-11 touch-manipulation rounded border border-cyan-700 px-4 py-3 text-sm font-semibold disabled:opacity-50">{reviewing[item.id + ':BUYER_INTENT'] ? 'Searching…' : 'Find supporting URL'}</button></div>
              {reviewFeedback[item.id + ':BUYER_INTENT'] && <p role="status" aria-live="polite" className="text-xs text-cyan-200">{reviewFeedback[item.id + ':BUYER_INTENT']}</p>}
              <div className="flex flex-wrap gap-2"><button type="button" disabled={!!reviewing[item.id + ':BUYER_INTENT']} onClick={() => void review(item, 'BUYER_INTENT', 'VERIFIED')} className="rounded bg-emerald-900 px-3 py-2 text-xs disabled:opacity-50">{reviewing[item.id + ':BUYER_INTENT'] ? 'Saving…' : 'Verify buyer intent'}</button><button type="button" disabled={!!reviewing[item.id + ':BUYER_INTENT']} onClick={() => void review(item, 'BUYER_INTENT', 'REJECTED')} className="rounded bg-rose-950 px-3 py-2 text-xs disabled:opacity-50">Reject intent evidence</button></div>
              <label className="block text-xs text-slate-400">Separate consent evidence URL<input type="url" inputMode="url" value={reviewEvidence[item.id + ':CONSENT'] || ''} onChange={e => { setReviewEvidence(old => ({ ...old, [item.id + ':CONSENT']: e.target.value })); setReviewFeedback(old => ({ ...old, [item.id + ':CONSENT']: '' })); }} placeholder="Explicit opt-in / permission evidence" className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2" /></label>
              {reviewFeedback[item.id + ':CONSENT'] && <p role="status" aria-live="polite" className="text-xs text-cyan-200">{reviewFeedback[item.id + ':CONSENT']}</p>}
              <div className="flex flex-wrap gap-2"><button type="button" disabled={!!reviewing[item.id + ':CONSENT']} onClick={() => void review(item, 'CONSENT', 'VERIFIED')} className="rounded bg-emerald-900 px-3 py-2 text-xs disabled:opacity-50">{reviewing[item.id + ':CONSENT'] ? 'Saving…' : 'Verify consent'}</button><button type="button" disabled={!!reviewing[item.id + ':CONSENT']} onClick={() => void review(item, 'CONSENT', 'REJECTED')} className="rounded bg-rose-950 px-3 py-2 text-xs disabled:opacity-50">Reject consent evidence</button></div>
            </div>
            <p className="text-[11px] text-slate-500">Updated {moneylessDate(item.updatedAt)} · No email, phone, outreach, proposal, work order, or payment is created here.</p>
          </article>)}
        </section>
      </section>
    </main>
  );
}
