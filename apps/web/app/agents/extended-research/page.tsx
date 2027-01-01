'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type ResearchEvent = { id: string; eventType: string; note: string; payload: any; createdAt: string };
type ResearchCase = { id: string; taskName: string; status: string; message: string; input: any; events: ResearchEvent[]; createdAt: string };
type CaseDraft = { title: string; objective: string; scope: string; targetEntities: string };
type EvidenceDraft = { title: string; entityName: string; sourceName: string; sourceUrl: string; evidenceType: string; confidence: string; details: string };
type RelationshipDraft = { fromEntity: string; toEntity: string; relationshipType: string; confidence: string; evidenceEventIds: string[]; notes: string };

const emptyCase: CaseDraft = { title: '', objective: '', scope: '', targetEntities: '' };
const emptyEvidence: EvidenceDraft = { title: '', entityName: '', sourceName: '', sourceUrl: '', evidenceType: 'OFFICIAL_RECORD', confidence: 'UNCONFIRMED', details: '' };
const emptyRelationship: RelationshipDraft = { fromEntity: '', toEntity: '', relationshipType: '', confidence: 'UNCONFIRMED', evidenceEventIds: [], notes: '' };
const panel: React.CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 16, marginBottom: 16 };
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: 10, marginTop: 5, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const button: React.CSSProperties = { border: 0, borderRadius: 7, padding: '10px 14px', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' };
const secondary: React.CSSProperties = { border: '1px solid #475569', borderRadius: 7, padding: '9px 12px', background: '#17263a', color: '#e5edf8', cursor: 'pointer' };
const confidenceColor: Record<string, string> = { VERIFIED: '#86efac', STRONGLY_SUPPORTED: '#93c5fd', UNCONFIRMED: '#fcd34d', DISPROVEN: '#fca5a5' };
function authHeaders() { const token = localStorage.getItem('auth_token'); if (!token) throw new Error('Sign in with an administrator account to use the Extended Research Node.'); return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }; }
function pretty(value: string) { return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); }

export default function ExtendedResearchNodePage() {
  const [cases, setCases] = useState<ResearchCase[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [caseDraft, setCaseDraft] = useState(emptyCase);
  const [evidenceDraft, setEvidenceDraft] = useState(emptyEvidence);
  const [relationshipDraft, setRelationshipDraft] = useState(emptyRelationship);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [handoffs, setHandoffs] = useState<any[]>([]);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API}/extended-research/cases`, { headers: authHeaders(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load research cases.');
      const next = Array.isArray(data.cases) ? data.cases : [];
      setCases(next);
      setSelectedId(current => current && next.some((item: ResearchCase) => item.id === current) ? current : next[0]?.id || '');
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load research cases.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(() => cases.find(item => item.id === selectedId) || null, [cases, selectedId]);
  const evidence = selected?.events.filter(item => item.eventType === 'EVIDENCE_ADDED') || [];
  const relationships = selected?.events.filter(item => item.eventType === 'RELATIONSHIP_MAPPED') || [];
  const teamHandoffs = selected?.events.filter(item => item.eventType === 'TEAM_HANDOFF_RECOMMENDED') || [];

  async function request(path: string, body: any) {
    const response = await fetch(`${API}${path}`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  async function createCase(event: FormEvent) {
    event.preventDefault(); setBusy('case'); setError(''); setNotice('');
    try {
      const data = await request('/extended-research/cases', { ...caseDraft, targetEntities: caseDraft.targetEntities.split('\n').map(x => x.trim()).filter(Boolean) });
      setCaseDraft(emptyCase); await load(); setSelectedId(data.researchCase.id); setNotice('Research case created and saved to the shared database.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create research case.'); }
    finally { setBusy(''); }
  }

  async function addEvidence(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    setBusy('evidence'); setError(''); setNotice('');
    try {
      await request(`/extended-research/cases/${selected.id}/evidence`, { ...evidenceDraft, observedAt: new Date().toISOString() });
      setEvidenceDraft(emptyEvidence); await load(); setNotice('Evidence record saved. Its source and confidence classification are retained in the case audit trail.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save evidence.'); }
    finally { setBusy(''); }
  }

  async function addRelationship(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    setBusy('relationship'); setError(''); setNotice('');
    try {
      await request(`/extended-research/cases/${selected.id}/relationships`, relationshipDraft);
      setRelationshipDraft(emptyRelationship); await load(); setNotice('Relationship saved. Treat it according to its evidence confidence, not as an assumed fact.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save relationship.'); }
    finally { setBusy(''); }
  }

  async function recommendHandoffs() {
    if (!selected) return;
    setBusy('handoffs'); setError(''); setNotice('');
    try {
      const data = await request(`/extended-research/cases/${selected.id}/handoffs`, { note: 'Recommended by Extended Research Node for cross-team review.' });
      setHandoffs(data.created || []); await load();
      setNotice(data.message || 'Draft team handoffs saved.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create handoffs.'); }
    finally { setBusy(''); }
  }

  const input = (label: string, value: string, onChange: (value: string) => void, props: any = {}) => (
    <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 10 }}>{label}
      <input value={value} onChange={e => onChange(e.target.value)} style={field} {...props} />
    </label>
  );

  return (
    <main style={{ minHeight: '100vh', padding: '24px 16px', background: '#0b1220', color: '#e5edf8' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 20 }}>
          <p style={{ color: '#38bdf8', letterSpacing: 2, fontSize: 11, fontWeight: 800 }}>CROSS-BORDER · MULTI-SOURCE · EVIDENCE FIRST</p>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 42px)', margin: '7px 0' }}>Extended Research Node</h1>
          <p style={{ color: '#a8b6ca', lineHeight: 1.6, maxWidth: 900 }}>A shared investigation workspace for tracing companies, shipments, suppliers, equipment, facilities, contracts and commercial relationships. Every finding is classified, source-linked and kept separate from assumptions.</p>
        </header>

        <section style={{ ...panel, borderColor: '#0e7490' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div><strong>Research node controls</strong><p style={{ color: '#9fb0c6', fontSize: 12, margin: '5px 0 0' }}>Database-backed case records · Admin-only · No external messages or spending</p></div>
            <button style={secondary} onClick={() => void load()}>Refresh cases</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10, marginTop: 14 }}>
            {[['Open cases', cases.length], ['Evidence records', cases.reduce((n,c) => n + c.events.filter(e => e.eventType === 'EVIDENCE_ADDED').length, 0)], ['Mapped relationships', cases.reduce((n,c) => n + c.events.filter(e => e.eventType === 'RELATIONSHIP_MAPPED').length, 0)], ['Team handoff batches', cases.reduce((n,c) => n + c.events.filter(e => e.eventType === 'TEAM_HANDOFF_RECOMMENDED').length, 0)]].map(([label,value]) => <div key={String(label)} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 8, padding: 12 }}><div style={{ color: '#94a3b8', fontSize: 11 }}>{label}</div><strong style={{ fontSize: 25 }}>{value}</strong></div>)}
          </div>
        </section>

        {error && <p role="alert" style={{ background: '#451a1a', color: '#fecaca', padding: 12, borderRadius: 8 }}>{error}</p>}
        {notice && <p role="status" style={{ background: '#102a26', color: '#a7f3d0', padding: 12, borderRadius: 8 }}>{notice}</p>}

        <section style={panel}>
          <h2 style={{ marginTop: 0 }}>Open a research case</h2>
          <form onSubmit={createCase}>
            {input('Case title', caseDraft.title, value => setCaseDraft(s => ({ ...s, title: value })), { required: true, placeholder: 'Example: Avocado oil supply-chain trace' })}
            <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 10 }}>Research objective<textarea required minLength={10} value={caseDraft.objective} onChange={e => setCaseDraft(s => ({ ...s, objective: e.target.value }))} style={{ ...field, minHeight: 80 }} placeholder="What do we need to establish, verify, or disprove?" /></label>
            <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 10 }}>Scope and constraints<textarea value={caseDraft.scope} onChange={e => setCaseDraft(s => ({ ...s, scope: e.target.value }))} style={{ ...field, minHeight: 70 }} placeholder="Countries, dates, evidence standards, restrictions, deadlines…" /></label>
            <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 12 }}>Target companies / entities (one per line)<textarea value={caseDraft.targetEntities} onChange={e => setCaseDraft(s => ({ ...s, targetEntities: e.target.value }))} style={{ ...field, minHeight: 65 }} placeholder="Olivarera San Antonio&#10;Aguacatera Colombiana&#10;Gemsa Oils" /></label>
            <button disabled={busy === 'case'} style={button}>{busy === 'case' ? 'Saving case…' : 'Create research case'}</button>
          </form>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(270px,1fr))', gap: 16 }}>
          <div style={panel}>
            <h2 style={{ marginTop: 0 }}>Case library</h2>
            {!cases.length && <p style={{ color: '#94a3b8' }}>No research cases yet. Open one above to begin.</p>}
            <div style={{ display: 'grid', gap: 8 }}>
              {cases.map(item => <button key={item.id} onClick={() => setSelectedId(item.id)} style={{ textAlign: 'left', padding: 12, borderRadius: 8, border: item.id === selectedId ? '1px solid #38bdf8' : '1px solid #334155', background: item.id === selectedId ? '#12314a' : '#17263a', color: '#e5edf8', cursor: 'pointer' }}>
                <strong>{item.taskName}</strong><div style={{ color: '#94a3b8', fontSize: 11, marginTop: 5 }}>{new Date(item.createdAt).toLocaleString()} · {item.events.length} audit events</div>
              </button>)}
            </div>
          </div>

          <div style={{ ...panel, minWidth: 0 }}>
            {!selected ? <p style={{ color: '#94a3b8' }}>Select a research case to manage its evidence and relationship map.</p> : <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div><p style={{ color: '#38bdf8', fontSize: 10, letterSpacing: 1.5, fontWeight: 800, margin: 0 }}>ACTIVE INVESTIGATION</p><h2 style={{ margin: '5px 0' }}>{selected.taskName}</h2></div>
                <span style={{ color: '#86efac', fontSize: 12 }}>{selected.status}</span>
              </div>
              <p style={{ color: '#cbd5e1', lineHeight: 1.5 }}>{selected.input?.objective}</p>
              <p style={{ color: '#94a3b8', fontSize: 12 }}>{selected.input?.scope || 'No additional scope constraints recorded.'}</p>
              {!!selected.input?.targetEntities?.length && <p style={{ color: '#bfdbfe', fontSize: 12 }}>Entities: {selected.input.targetEntities.join(' · ')}</p>}
              <button disabled={busy === 'handoffs'} onClick={() => void recommendHandoffs()} style={button}>{busy === 'handoffs' ? 'Preparing handoffs…' : 'Recommend work to all 6 teams'}</button>
              <p style={{ color: '#94a3b8', fontSize: 11, lineHeight: 1.45 }}>This creates draft work recommendations for review. It does not start background agents or override team authority.</p>
              {teamHandoffs.map(item => <div key={item.id} style={{ borderTop: '1px solid #334155', paddingTop: 8, marginTop: 8 }}><strong style={{ fontSize: 12 }}>{item.note}</strong><p style={{ color: '#94a3b8', fontSize: 11 }}>{new Date(item.createdAt).toLocaleString()}</p></div>)}
            </>}
          </div>
        </section>

        {selected && <>
          <section style={panel}>
            <h2 style={{ marginTop: 0 }}>Add sourced evidence</h2>
            <form onSubmit={addEvidence}>
              {input('Evidence title', evidenceDraft.title, value => setEvidenceDraft(s => ({ ...s, title: value })), { required: true })}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
                {input('Company / entity', evidenceDraft.entityName, value => setEvidenceDraft(s => ({ ...s, entityName: value })))}
                {input('Source / publisher', evidenceDraft.sourceName, value => setEvidenceDraft(s => ({ ...s, sourceName: value })), { required: true })}
                {input('Source URL (HTTPS)', evidenceDraft.sourceUrl, value => setEvidenceDraft(s => ({ ...s, sourceUrl: value })), { type: 'url', placeholder: 'https://…' })}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
                <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13 }}>Evidence type<select value={evidenceDraft.evidenceType} onChange={e => setEvidenceDraft(s => ({ ...s, evidenceType: e.target.value }))} style={field}>{['OFFICIAL_RECORD','GOVERNMENT_RECORD','CUSTOMS_OR_SHIPPING','COMPANY_CLAIM','TRADE_DATABASE','NEWS_OR_REPORT','DIRECT_CORRESPONDENCE','OTHER'].map(x => <option key={x} value={x}>{pretty(x)}</option>)}</select></label>
                <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13 }}>Confidence<select value={evidenceDraft.confidence} onChange={e => setEvidenceDraft(s => ({ ...s, confidence: e.target.value }))} style={field}>{['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN'].map(x => <option key={x} value={x}>{pretty(x)}</option>)}</select></label>
              </div>
              <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 12 }}>Finding and limitations<textarea required minLength={5} value={evidenceDraft.details} onChange={e => setEvidenceDraft(s => ({ ...s, details: e.target.value }))} style={{ ...field, minHeight: 90 }} placeholder="What does this source establish? What does it not establish?" /></label>
              <button disabled={busy === 'evidence'} style={button}>{busy === 'evidence' ? 'Saving evidence…' : 'Add evidence record'}</button>
            </form>
          </section>

          <section style={panel}>
            <h2 style={{ marginTop: 0 }}>Map a business relationship</h2>
            <form onSubmit={addRelationship}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
                {input('From entity', relationshipDraft.fromEntity, value => setRelationshipDraft(s => ({ ...s, fromEntity: value })), { required: true })}
                {input('To entity', relationshipDraft.toEntity, value => setRelationshipDraft(s => ({ ...s, toEntity: value })), { required: true })}
                {input('Relationship type', relationshipDraft.relationshipType, value => setRelationshipDraft(s => ({ ...s, relationshipType: value })), { required: true, placeholder: 'e.g. shipped machinery to' })}
                <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13 }}>Confidence<select value={relationshipDraft.confidence} onChange={e => setRelationshipDraft(s => ({ ...s, confidence: e.target.value }))} style={field}>{['VERIFIED','STRONGLY_SUPPORTED','UNCONFIRMED','DISPROVEN'].map(x => <option key={x} value={x}>{pretty(x)}</option>)}</select></label>
              </div>
              {evidence.length > 0 && <fieldset style={{ border: '1px solid #334155', borderRadius: 8, padding: 10, margin: '4px 0 12px' }}>
                <legend style={{ color: '#cbd5e1', fontSize: 12 }}>Link supporting evidence (optional)</legend>
                <div style={{ display: 'grid', gap: 7 }}>
                  {evidence.map(item => <label key={item.id} style={{ color: '#a8b6ca', fontSize: 12, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <input type="checkbox" checked={relationshipDraft.evidenceEventIds.includes(item.id)} onChange={e => setRelationshipDraft(s => ({ ...s, evidenceEventIds: e.target.checked ? [...s.evidenceEventIds, item.id] : s.evidenceEventIds.filter(id => id !== item.id) }))} />
                    <span>{item.payload?.title || item.note}</span>
                  </label>)}
                </div>
              </fieldset>}
              <label style={{ display: 'block', color: '#cbd5e1', fontSize: 13, marginBottom: 12 }}>Notes<textarea value={relationshipDraft.notes} onChange={e => setRelationshipDraft(s => ({ ...s, notes: e.target.value }))} style={{ ...field, minHeight: 65 }} placeholder="Dates, shipment references, caveats…" /></label>
              <button disabled={busy === 'relationship'} style={button}>{busy === 'relationship' ? 'Saving relationship…' : 'Save relationship'}</button>
            </form>
          </section>

          <section style={panel}>
            <h2 style={{ marginTop: 0 }}>Evidence register ({evidence.length})</h2>
            {!evidence.length && <p style={{ color: '#94a3b8' }}>No evidence recorded yet.</p>}
            <div style={{ display: 'grid', gap: 10 }}>
              {evidence.map(item => <article key={item.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 9, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><strong>{item.payload?.title || item.note}</strong><strong style={{ color: confidenceColor[item.payload?.confidence] || '#fcd34d', fontSize: 11 }}>{pretty(item.payload?.confidence || 'UNCONFIRMED')}</strong></div>
                <p style={{ color: '#a8b6ca', fontSize: 12, margin: '6px 0' }}>{item.payload?.entityName || 'Entity not specified'} · {item.payload?.sourceName} · {pretty(item.payload?.evidenceType || 'OTHER')}</p>
                {item.payload?.sourceUrl && <a href={item.payload.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd', fontSize: 12 }}>Open source ↗</a>}
                <p style={{ color: '#cbd5e1', fontSize: 13, lineHeight: 1.5, marginBottom: 0 }}>{item.payload?.details}</p>
                <p style={{ color: '#64748b', fontSize: 10 }}>Recorded {new Date(item.createdAt).toLocaleString()} · Evidence ID {item.id}</p>
              </article>)}
            </div>
          </section>

          <section style={panel}>
            <h2 style={{ marginTop: 0 }}>Relationship map ({relationships.length})</h2>
            {!relationships.length && <p style={{ color: '#94a3b8' }}>No relationships mapped yet. Add each connection with its own confidence rating.</p>}
            <div style={{ display: 'grid', gap: 8 }}>
              {relationships.map(item => <article key={item.id} style={{ background: '#17263a', border: '1px solid #334155', borderRadius: 9, padding: 12 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><strong>{item.payload?.fromEntity}</strong><span style={{ color: '#38bdf8' }}>→ {item.payload?.relationshipType} →</span><strong>{item.payload?.toEntity}</strong></div>
                <p style={{ color: confidenceColor[item.payload?.confidence] || '#fcd34d', fontSize: 11, marginBottom: 4 }}>{pretty(item.payload?.confidence || 'UNCONFIRMED')}</p>
                {item.payload?.notes && <p style={{ color: '#a8b6ca', fontSize: 12 }}>{item.payload.notes}</p>}
              </article>)}
            </div>
          </section>
        </>}
        <footer style={{ color: '#64748b', fontSize: 11, lineHeight: 1.5, padding: '8px 0 24px' }}>Evidence labels are analyst assessments, not legal certifications. A company claim or trade-database entry is not equivalent to an original customs record. External actions remain disabled; draft handoffs are not active agents.</footer>
      </div>
    </main>
  );
}
