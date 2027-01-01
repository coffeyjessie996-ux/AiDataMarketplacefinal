'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type TraceEvent = { id: string; eventType: string; note: string; payload: any; createdAt: string };
type TraceCase = { id: string; taskName: string; status: string; input: any; events: TraceEvent[]; createdAt: string };
const panel: React.CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 16, marginBottom: 16 };
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: 10, marginTop: 5, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const button: React.CSSProperties = { border: 0, borderRadius: 7, padding: '10px 14px', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' };
const confidenceOptions = ['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN'];
const categories = ['IDENTITY','MOVEMENT','CARGO','CUSTODY_TRANSFER','INSPECTION_REPAIR','CLEANING','FLEXITANK_RECOVERY','WASTE_DISPOSITION','DOCUMENT','OTHER'];
const gemsa = {
  title: 'Gemsa Oils — BOL MEDUFO151718 container trace',
  billOfLading: 'MEDUFO151718', shipper: 'Olivarera San Antonio S.L.', consignee: 'Gemsa Oils Operations',
  cargo: 'Refined avocado oil — four flexitanks', hsCode: '15159099', batchNumber: 'L2660105791',
  vessel: 'MSC CARLOTTA', voyage: '613A', origin: 'Place of receipt reported as Malaga, Spain; agricultural origin unresolved',
  portOfLoading: 'Porto de Sines, Portugal', destination: 'Long Beach, California, USA',
  arrivalDate: '2026-05-06',
  containers: [
    { containerNumber: 'MSNU1894244', sealNumber: 'FX39685945', containerOwner: '', operator: 'MSC', sizeType: 'Flexitank load' },
    { containerNumber: 'MSMU3634469', sealNumber: 'FX39685788', containerOwner: '', operator: 'MSC', sizeType: 'Flexitank load' },
    { containerNumber: 'MSNU2559955', sealNumber: 'FX39685868', containerOwner: '', operator: 'MSC', sizeType: 'Flexitank load' },
    { containerNumber: 'MSMU3549752', sealNumber: 'FX39685908', containerOwner: '', operator: 'MSC', sizeType: 'Flexitank load' },
  ],
  scopeNotes: 'Reported total net weight 87,460 kg across four loads (21,780 kg; 21,760 kg; 21,760 kg; 21,800 kg). Third-party customs records conflict on country/origin labels. Do not infer agricultural origin from port of loading, place of receipt, or a database country field. Trace container owner, terminal gates, carrier handoffs, trucking, unloading, flexitank removal, waste manifests, and final recycler. All fields are initial research leads pending primary-document verification.',
};
const blankEvent = { category: 'MOVEMENT', title: '', eventDate: '', company: '', location: '', reference: '', sourceName: '', sourceUrl: '', confidence: 'UNCONFIRMED', details: '' };
function headers() { const token = localStorage.getItem('auth_token'); if (!token) throw new Error('Sign in with an administrator account to use this node.'); return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }; }
function label(value: string) { return value.replaceAll('_',' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); }

export default function ShippingContainerNodePage() {
  const [cases, setCases] = useState<TraceCase[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [eventDraft, setEventDraft] = useState(blankEvent);
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API}/shipping-containers/cases`, { headers: headers(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load container cases.');
      const next = Array.isArray(data.cases) ? data.cases : [];
      setCases(next); setSelectedId(current => current && next.some((x: TraceCase) => x.id === current) ? current : next[0]?.id || '');
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load container cases.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const selected = useMemo(() => cases.find(x => x.id === selectedId) || null, [cases, selectedId]);
  const events = selected?.events.filter(x => x.eventType === 'CONTAINER_TRACE_EVENT') || [];
  async function createGemsaCase() {
    setBusy('create'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/shipping-containers/cases`, { method: 'POST', headers: headers(), body: JSON.stringify(gemsa) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to create the Gemsa test case.');
      await load(); setSelectedId(data.researchCase.id); setNotice('Gemsa container-trace case created. Initial shipment fields are marked as leads pending verification.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create test case.'); }
    finally { setBusy(''); }
  }
  async function addEvent(e: FormEvent) {
    e.preventDefault(); if (!selected) return;
    setBusy('event'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/shipping-containers/cases/${selected.id}/events`, { method: 'POST', headers: headers(), body: JSON.stringify(eventDraft) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save trace event.');
      setEventDraft(blankEvent); await load(); setNotice('Trace event saved to the case audit trail.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save trace event.'); }
    finally { setBusy(''); }
  }
  const input = (name: string, value: string, onChange: (v: string) => void, props: any = {}) => <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 10 }}>{name}<input value={value} onChange={e => onChange(e.target.value)} style={field} {...props} /></label>;
  return <main style={{ minHeight: '100vh', padding: '24px 16px', background: '#0b1220', color: '#e5edf8' }}><div style={{ maxWidth: 1180, margin: '0 auto' }}>
    <AgentWorkspaceNav />
    <header style={{ marginBottom: 20 }}>
      <p style={{ color: '#38bdf8', letterSpacing: 2, fontSize: 11, fontWeight: 800 }}>CONTAINER IDENTITY · MOVEMENT · CUSTODY · RECOVERY</p>
      <h1 style={{ fontSize: 'clamp(30px, 5vw, 42px)', margin: '7px 0' }}>Shipping Container Intelligence Node</h1>
      <p style={{ color: '#a8b6ca', lineHeight: 1.6, maxWidth: 920 }}>Trace each container across carriers, terminals, trucking, receiving, inspection, cleaning, flexitank removal and waste recovery. Keep verified records separate from database leads and unresolved gaps.</p>
    </header>
    <section style={{ ...panel, borderColor: '#0e7490' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}><div><strong>Node controls</strong><p style={{ color: '#9fb0c6', fontSize: 12, margin: '5px 0 0' }}>Admin-only · Database-backed · Append-only event history · No external actions</p></div><button style={{ ...button, background: '#17263a', border: '1px solid #475569' }} onClick={() => void load()}>Refresh records</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginTop: 14 }}>{[['Cases',cases.length],['Containers',cases.reduce((n,c) => n + (c.input?.containers?.length || 0),0)],['Trace events',cases.reduce((n,c) => n + c.events.filter(e => e.eventType === 'CONTAINER_TRACE_EVENT').length,0)],['Open evidence gaps',cases.reduce((n,c) => n + (c.input?.containers?.length || 0),0)]].map(([k,v]) => <div key={String(k)} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 11 }}>{k}</div><strong style={{ fontSize: 25 }}>{v}</strong></div>)}</div>
    </section>
    {error && <p role="alert" style={{ background: '#451a1a', color: '#fecaca', padding: 12, borderRadius: 8 }}>{error}</p>}
    {notice && <p role="status" style={{ background: '#102a26', color: '#a7f3d0', padding: 12, borderRadius: 8 }}>{notice}</p>}
    <section style={panel}><h2 style={{ marginTop: 0 }}>Start with the Gemsa shipment</h2><p style={{ color: '#a8b6ca', lineHeight: 1.5 }}>Create a working trace for BOL MEDUFO151718 with its four reported container/seal pairs, MSC CARLOTTA voyage 613A, batch L2660105791, and Long Beach destination. These are research starting points, not independently verified container movement records.</p><button disabled={busy === 'create'} onClick={() => void createGemsaCase()} style={button}>{busy === 'create' ? 'Creating test case…' : 'Create Gemsa container-trace case'}</button></section>
    <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 16 }}><div style={panel}><h2 style={{ marginTop: 0 }}>Container case library</h2>{!cases.length && <p style={{ color: '#94a3b8' }}>No container cases yet.</p>}<div style={{ display: 'grid', gap: 8 }}>{cases.map(c => <button key={c.id} onClick={() => setSelectedId(c.id)} style={{ textAlign: 'left', padding: 12, borderRadius: 8, border: c.id === selectedId ? '1px solid #38bdf8' : '1px solid #334155', background: c.id === selectedId ? '#12314a' : '#17263a', color: '#e5edf8', cursor: 'pointer' }}><strong>{c.taskName}</strong><div style={{ color: '#94a3b8', fontSize: 11, marginTop: 5 }}>{c.input?.billOfLading || 'No BOL'} · {(c.input?.containers || []).length} containers · {c.events.length} audit events</div></button>)}</div></div>
      <div style={panel}>{!selected ? <p style={{ color: '#94a3b8' }}>Select a case to inspect its container identities and event history.</p> : <><h2 style={{ marginTop: 0 }}>{selected.taskName}</h2><p style={{ color: '#a8b6ca', fontSize: 12 }}>BOL: {selected.input?.billOfLading || 'Not recorded'} · Batch: {selected.input?.batchNumber || 'Not recorded'}</p><div style={{ display: 'grid', gap: 9 }}>{(selected.input?.containers || []).map((c: any) => <div key={c.containerNumber} style={{ border: '1px solid #334155', borderRadius: 8, padding: 10 }}><strong>{c.containerNumber}</strong><div style={{ color: '#94a3b8', fontSize: 12 }}>Seal: {c.sealNumber || 'Not recorded'} · Owner: {c.containerOwner || 'Unknown'} · Operator: {c.operator || 'Unverified'}</div></div>)}</div><div style={{ marginTop: 12, color: '#cbd5e1', fontSize: 13, lineHeight: 1.55 }}><div>Shipper: {selected.input?.shipper || 'Unknown'}</div><div>Consignee: {selected.input?.consignee || 'Unknown'}</div><div>Vessel / voyage: {selected.input?.vessel || 'Unknown'} / {selected.input?.voyage || 'Unknown'}</div><div>Port of loading: {selected.input?.portOfLoading || 'Unknown'}</div><div>Destination: {selected.input?.destination || 'Unknown'}</div><div>Cargo / HS: {selected.input?.cargo || 'Unknown'} / {selected.input?.hsCode || 'Unknown'}</div><p style={{ color: '#fcd34d' }}>{selected.input?.scopeNotes}</p></div></>}</div></section>
    {selected && <><section style={panel}><h2 style={{ marginTop: 0 }}>Record a trace event</h2><form onSubmit={addEvent}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }}><label style={{ color: '#cbd5e1', fontSize: 13 }}>Event category<select value={eventDraft.category} onChange={e => setEventDraft(s => ({ ...s, category: e.target.value }))} style={field}>{categories.map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>{input('Event title',eventDraft.title,v => setEventDraft(s => ({ ...s,title:v })),{ required:true })}{input('Date / time',eventDraft.eventDate,v => setEventDraft(s => ({ ...s,eventDate:v })),{ placeholder:'YYYY-MM-DD or ISO timestamp' })}{input('Company / party',eventDraft.company,v => setEventDraft(s => ({ ...s,company:v }))) }{input('Terminal / location',eventDraft.location,v => setEventDraft(s => ({ ...s,location:v }))) }{input('Container / seal / document reference',eventDraft.reference,v => setEventDraft(s => ({ ...s,reference:v }))) }{input('Source / publisher',eventDraft.sourceName,v => setEventDraft(s => ({ ...s,sourceName:v }))) }{input('Evidence URL (HTTPS)',eventDraft.sourceUrl,v => setEventDraft(s => ({ ...s,sourceUrl:v })),{ type:'url' })}<label style={{ color:'#cbd5e1',fontSize:13 }}>Evidence confidence<select value={eventDraft.confidence} onChange={e => setEventDraft(s => ({ ...s,confidence:e.target.value }))} style={field}>{confidenceOptions.map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label></div>
      <label style={{ display:'block',color:'#cbd5e1',fontSize:13,marginBottom:12 }}>Details and limitations<textarea required minLength={5} value={eventDraft.details} onChange={e => setEventDraft(s => ({ ...s,details:e.target.value }))} style={{ ...field,minHeight:90 }} placeholder="Record what the source proves, what it does not prove, and any conflicts." /></label><button disabled={busy === 'event'} style={button}>{busy === 'event' ? 'Saving event…' : 'Save trace event'}</button></form></section>
      <section style={panel}><h2 style={{ marginTop:0 }}>Movement and custody timeline</h2>{!events.length && <p style={{ color:'#94a3b8' }}>No movement records added yet. Add carrier, port, terminal, trucking, receipt, and recovery events as documents are verified.</p>}<div style={{ display:'grid',gap:10 }}>{events.map(e => <article key={e.id} style={{ borderLeft:'3px solid #38bdf8',padding:'8px 12px',background:'#17263a',borderRadius:6 }}><div style={{ display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap' }}><strong>{e.payload?.title || e.note}</strong><span style={{ color:'#fcd34d',fontSize:11 }}>{label(e.payload?.confidence || 'UNCONFIRMED')}</span></div><p style={{ color:'#94a3b8',fontSize:12,margin:'5px 0' }}>{label(e.payload?.category || 'OTHER')} · {e.payload?.eventDate || new Date(e.createdAt).toLocaleString()} · {e.payload?.company || 'Party unknown'} · {e.payload?.location || 'Location unknown'}</p><p style={{ color:'#cbd5e1',fontSize:13,lineHeight:1.5 }}>{e.payload?.details}</p>{e.payload?.sourceUrl && <a href={e.payload.sourceUrl} target="_blank" rel="noreferrer" style={{ color:'#93c5fd',fontSize:12 }}>Open source record ↗</a>}</article>)}</div></section></>}
  </div></main>;
}
