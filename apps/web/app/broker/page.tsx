'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type RequestCard = {
  id: string; title: string; category: string; companyName: string; description: string;
  location: string; budgetCents: number | null; createdAt: string; status: string; isOwner: boolean;
};
type OfferCard = {
  id: string; title: string; category: string; companyName: string; description: string;
  location: string; askingPriceCents: number | null; website: string | null; createdAt: string; isOwner: boolean;
};
type Match = { requestId: string; candidates: { offer: OfferCard; score: number }[] };
type Board = { ok: boolean; requests: RequestCard[]; offers: OfferCard[]; matches: Match[]; note: string };

const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '12px 13px', borderRadius: 9, border: '1px solid #34445d', background: '#0b1423', color: '#edf4ff', marginTop: 6 };
const labelStyle: React.CSSProperties = { display: 'block', color: '#d7e3f4', fontSize: 13, fontWeight: 650, marginBottom: 12 };
const panelStyle: React.CSSProperties = { background: '#111d30', border: '1px solid #2b3d57', borderRadius: 14, padding: 18 };

export default function BrokerExchangePage() {
  const [mode, setMode] = useState<'request' | 'offer'>('request');
  const [board, setBoard] = useState<Board | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [introBusy, setIntroBusy] = useState('');
  const [introNotice, setIntroNotice] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [request, setRequest] = useState({ title: '', category: 'Data & research', companyName: '', description: '', location: '', budget: '', timing: '', allowIntroductions: false, allowContactSharing: false });
  const [offer, setOffer] = useState({ title: '', category: 'Data & research', companyName: '', description: '', location: '', website: '', askingPrice: '', ownerAuthorized: false, rightsConfirmed: false, allowIntroductions: false, allowContactSharing: false });

  const token = () => typeof window === 'undefined' ? '' : localStorage.getItem('auth_token') || '';

  const loadBoard = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const auth = token();
      if (!auth) throw new Error('Sign in to use the Opportunity Exchange.');
      const response = await fetch(`${API}/agents/broker/board`, { headers: { Authorization: `Bearer ${auth}` }, cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not load the exchange.');
      setBoard(body as Board);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load the exchange.'); }
    finally { setBusy(false); }
  }, []);

  useEffect(() => { void loadBoard(); }, [loadBoard]);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const auth = token();
      if (!auth) throw new Error('Sign in before posting an opportunity.');
      const endpoint = mode === 'request' ? 'requests' : 'offers';
      const payload = mode === 'request'
        ? { ...request, budgetCents: request.budget ? Math.round(Number(request.budget) * 100) : 0 }
        : { ...offer, askingPriceCents: offer.askingPrice ? Math.round(Number(offer.askingPrice) * 100) : 0 };
      const response = await fetch(`${API}/agents/broker/${endpoint}`, {
        method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not save this post.');
      setNotice(body.note || 'Saved successfully.');
      if (mode === 'request') setRequest({ title: '', category: 'Data & research', companyName: '', description: '', location: '', budget: '', timing: '', allowIntroductions: false, allowContactSharing: false });
      else setOffer({ title: '', category: 'Data & research', companyName: '', description: '', location: '', website: '', askingPrice: '', ownerAuthorized: false, rightsConfirmed: false, allowIntroductions: false, allowContactSharing: false });
      await loadBoard();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this post.'); }
    finally { setSaving(false); }
  }


  async function requestIntroduction(requestId: string, offerId: string) {
    setIntroBusy(offerId); setIntroNotice(''); setError('');
    try {
      const auth = token();
      if (!auth) throw new Error('Sign in before requesting an introduction.');
      const response = await fetch(API + '/agents/broker/introduction-requests', {
        method: 'POST', headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, offerId }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not request this introduction.');
      setIntroNotice(body.note || 'Introduction request sent for review.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not request this introduction.'); }
    finally { setIntroBusy(''); }
  }

  const field = (name: string, value: string, onChange: (value: string) => void, placeholder: string, required = false, type = 'text') => (
    <label style={labelStyle}>{name}{required ? ' *' : ''}
      <input required={required} type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />
    </label>
  );
  const area = (name: string, value: string, onChange: (value: string) => void, placeholder: string) => (
    <label style={labelStyle}>{name} *
      <textarea required minLength={10} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={4} style={{ ...inputStyle, resize: 'vertical' }} />
    </label>
  );
  const check = (checked: boolean, onChange: (checked: boolean) => void, text: string) => (
    <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', color: '#c5d2e4', fontSize: 13, lineHeight: 1.5, margin: '10px 0' }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ marginTop: 3 }} />{text}
    </label>
  );
  const money = (cents: number | null) => cents ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(cents / 100) : 'Price not listed';

  return (
    <main style={{ minHeight: '100vh', background: '#09111e', color: '#edf4ff', padding: '28px 16px 60px' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <nav style={{ display: 'flex', gap: 18, marginBottom: 26, flexWrap: 'wrap' }}>
          <a href="/dashboard" style={{ color: '#91baff' }}>← Dashboard</a>
          <a href="/agents" style={{ color: '#91baff' }}>AI Agents</a>
          <a href="/pipeline" style={{ color: '#91baff' }}>Sales pipeline</a>
        </nav>
        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#72b4ff', letterSpacing: 2, fontSize: 11, fontWeight: 800 }}>PROJECT EVERYTHING · REVERSE MARKETPLACE</p>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 46px)', lineHeight: 1.05, margin: '8px 0 12px' }}>Post a need. Find the supply.</h1>
          <p style={{ maxWidth: 780, color: '#a9bad0', lineHeight: 1.65 }}>Buyers describe what they need. Providers list what they are authorized to supply. The matching engine ranks potential fits so the right opportunity can be found instead of waiting for someone to browse a catalog.</p>
        </header>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10, marginBottom: 18 }}>
          <div style={panelStyle}><div style={{ color: '#91a5c0', fontSize: 12 }}>Open buyer requests</div><strong style={{ fontSize: 28 }}>{board?.requests.filter(x => x.status === 'BROKER_REQUEST_OPEN').length ?? '—'}</strong></div>
          <div style={panelStyle}><div style={{ color: '#91a5c0', fontSize: 12 }}>Authorized supplier offers</div><strong style={{ fontSize: 28 }}>{board?.offers.length ?? '—'}</strong></div>
          <div style={panelStyle}><div style={{ color: '#91a5c0', fontSize: 12 }}>Candidate matches</div><strong style={{ fontSize: 28 }}>{board?.matches.reduce((n, m) => n + m.candidates.length, 0) ?? '—'}</strong></div>
        </section>

        {error && <p role="alert" style={{ background: '#451d27', color: '#ffd1d8', padding: 12, borderRadius: 9 }}>{error}</p>}
        {notice && <p role="status" style={{ background: '#123a31', color: '#c5f7df', padding: 12, borderRadius: 9 }}>{notice}</p>}{introNotice && <p role="status" style={{ background: '#123a31', color: '#c5f7df', padding: 12, borderRadius: 9 }}>{introNotice}</p>}

        <section style={{ ...panelStyle, marginBottom: 20 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
            <button type="button" onClick={() => setMode('request')} style={{ padding: '10px 15px', borderRadius: 8, border: '1px solid #385274', background: mode === 'request' ? '#2457a3' : '#0b1423', color: 'white', fontWeight: 700 }}>I need something</button>
            <button type="button" onClick={() => setMode('offer')} style={{ padding: '10px 15px', borderRadius: 8, border: '1px solid #385274', background: mode === 'offer' ? '#2457a3' : '#0b1423', color: 'white', fontWeight: 700 }}>I can supply something</button>
          </div>
          <form onSubmit={submit}>
            {mode === 'request' ? <>
              <h2 style={{ marginTop: 0 }}>Tell the network what you need</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
                {field('Request title', request.title, v => setRequest(p => ({ ...p, title: v })), 'e.g. 5,000 verified contractor records', true)}
                <label style={labelStyle}>Category *
                  <select required value={request.category} onChange={e => setRequest(p => ({ ...p, category: e.target.value }))} style={inputStyle}>
                    {['Data & research', 'Weather intelligence', 'Data labeling', 'Industrial supplies', 'Equipment & surplus', 'Business services', 'Computing & storage', 'Contract work', 'Other'].map(x => <option key={x}>{x}</option>)}
                  </select>
                </label>
                {field('Company (optional)', request.companyName, v => setRequest(p => ({ ...p, companyName: v })), 'Business name')}
                {field('Location', request.location, v => setRequest(p => ({ ...p, location: v })), 'City, state, remote, or anywhere')}
                {field('Budget in USD (optional)', request.budget, v => setRequest(p => ({ ...p, budget: v })), 'e.g. 500', false, 'number')}
                {field('Needed by', request.timing, v => setRequest(p => ({ ...p, timing: v })), 'e.g. within 30 days')}
              </div>
              {area('Describe the need', request.description, v => setRequest(p => ({ ...p, description: v })), 'Include quantity, specifications, quality requirements, and what a successful delivery looks like.')}
              {check(request.allowIntroductions, v => setRequest(p => ({ ...p, allowIntroductions: v })), 'I agree that this request may be shown to potential providers for matching. My name, email, and direct contact details will not be displayed publicly.')}
               {check(request.allowContactSharing, v => setRequest(p => ({ ...p, allowContactSharing: v })), 'If an administrator approves a match, I consent to my email address being shared privately with that matched supplier so we can discuss the deal.')}
            </> : <>
              <h2 style={{ marginTop: 0 }}>List something you are authorized to provide</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
                {field('Offer title', offer.title, v => setOffer(p => ({ ...p, title: v })), 'e.g. Licensed weather data feed', true)}
                <label style={labelStyle}>Category *
                  <select required value={offer.category} onChange={e => setOffer(p => ({ ...p, category: e.target.value }))} style={inputStyle}>
                    {['Data & research', 'Weather intelligence', 'Data labeling', 'Industrial supplies', 'Equipment & surplus', 'Business services', 'Computing & storage', 'Contract work', 'Other'].map(x => <option key={x}>{x}</option>)}
                  </select>
                </label>
                {field('Provider or business name', offer.companyName, v => setOffer(p => ({ ...p, companyName: v })), 'Your business or provider name', true)}
                {field('Location', offer.location, v => setOffer(p => ({ ...p, location: v })), 'City, state, remote, or anywhere')}
                {field('Asking price in USD (optional)', offer.askingPrice, v => setOffer(p => ({ ...p, askingPrice: v })), 'e.g. 250', false, 'number')}
                {field('Public website (optional)', offer.website, v => setOffer(p => ({ ...p, website: v })), 'https://example.com')}
              </div>
              {area('Describe what you can supply', offer.description, v => setOffer(p => ({ ...p, description: v })), 'Include quantity/capacity, specifications, availability, delivery terms, and any restrictions.')}
              {check(offer.ownerAuthorized, v => setOffer(p => ({ ...p, ownerAuthorized: v })), 'I own this offer or am authorized by its owner to offer it.')}
              {check(offer.rightsConfirmed, v => setOffer(p => ({ ...p, rightsConfirmed: v })), 'I have the legal rights and permissions to provide this product or service, and the information is accurate.')}
              {check(offer.allowIntroductions, v => setOffer(p => ({ ...p, allowIntroductions: v })), 'I consent to my offer being shown to potential buyers and to receiving introduction requests. My private contact details will not be displayed publicly.')}
               {check(offer.allowContactSharing, v => setOffer(p => ({ ...p, allowContactSharing: v })), 'If an administrator approves a match, I consent to my business email being shared privately with that matched buyer.')}
            </>}
            <button disabled={saving} type="submit" style={{ marginTop: 8, padding: '12px 18px', border: 0, borderRadius: 8, background: saving ? '#43536c' : '#2672d9', color: 'white', fontWeight: 800, cursor: saving ? 'wait' : 'pointer' }}>{saving ? 'Saving…' : mode === 'request' ? 'Post buyer request' : 'Post supplier offer'}</button>
          </form>
        </section>

        <section style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Live opportunity board</h2>
            <button type="button" onClick={() => void loadBoard()} disabled={busy} style={{ padding: '9px 13px', borderRadius: 8, border: '1px solid #405775', background: '#14233a', color: 'white' }}>{busy ? 'Refreshing…' : 'Refresh board'}</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 14 }}>
            <div style={panelStyle}>
              <h3 style={{ marginTop: 0 }}>Buyer demand</h3>
              {board?.requests.length ? board.requests.map(item => {
                const match = board.matches.find(m => m.requestId === item.id);
                return <article key={item.id} style={{ borderTop: '1px solid #2b3d57', padding: '13px 0' }}>
                  <div style={{ color: '#7eb6ff', fontSize: 11, fontWeight: 800 }}>{item.category} · {item.status === 'BROKER_REQUEST_PRIVATE' ? 'PRIVATE' : 'OPEN'}</div>
                  <strong>{item.title}</strong>
                  <p style={{ color: '#b3c3d8', fontSize: 13, lineHeight: 1.5 }}>{item.description}</p>
                  <div style={{ color: '#91a5c0', fontSize: 12 }}>{item.location || 'Location not specified'} · {item.budgetCents ? money(item.budgetCents) + ' budget' : 'Budget not disclosed'}</div>
                  {match?.candidates.length ? <div style={{ marginTop: 10, padding: 10, background: '#0b1423', borderRadius: 8 }}>
                    <strong style={{ fontSize: 12 }}>Top candidate matches</strong>
                    {match.candidates.map(({ offer: candidate, score }) => <div key={candidate.id} style={{ marginTop: 8, fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{candidate.title}</b><span style={{ color: '#8ee4b6' }}>{score}% fit</span></div>
                      <span style={{ color: '#91a5c0' }}>{candidate.companyName} · {candidate.location || 'Location not listed'}</span>
                      {item.isOwner && <button type="button" disabled={Boolean(introBusy)} onClick={() => void requestIntroduction(item.id, candidate.id)} style={{ display: 'block', marginTop: 6, padding: '7px 10px', borderRadius: 7, border: '1px solid #42658b', background: '#17385f', color: 'white', fontSize: 11, fontWeight: 700 }}>{introBusy === candidate.id ? 'Submitting…' : 'Request introduction for review'}</button>}
                    </div>)}
                  </div> : null}
                </article>;
              }) : <p style={{ color: '#91a5c0', fontSize: 13 }}>No opted-in buyer requests yet. Post the first need to start the network.</p>}
            </div>
            <div style={panelStyle}>
              <h3 style={{ marginTop: 0 }}>Authorized supply</h3>
              {board?.offers.length ? board.offers.map(item => <article key={item.id} style={{ borderTop: '1px solid #2b3d57', padding: '13px 0' }}>
                <div style={{ color: '#8ee4b6', fontSize: 11, fontWeight: 800 }}>{item.category} · SELF-ATTESTED</div>
                <strong>{item.title}</strong>
                <p style={{ color: '#b3c3d8', fontSize: 13, lineHeight: 1.5 }}>{item.description}</p>
                <div style={{ color: '#91a5c0', fontSize: 12 }}>{item.companyName} · {item.location || 'Location not listed'} · {money(item.askingPriceCents)}</div>
                {item.website && <a href={item.website} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 8, color: '#91baff', fontSize: 12 }}>Provider website ↗</a>}
              </article>) : <p style={{ color: '#91a5c0', fontSize: 13 }}>No opted-in supplier offers yet. Invite authorized providers to list what they can deliver.</p>}
            </div>
          </div>
        </section>
        <p style={{ color: '#8093ad', fontSize: 12, lineHeight: 1.6 }}>{board?.note || 'Sign in to load the opportunity exchange.'} No automatic outreach, contract signing, payment collection, or payouts are enabled by this pilot.</p>
      </div>
    </main>
  );
}
