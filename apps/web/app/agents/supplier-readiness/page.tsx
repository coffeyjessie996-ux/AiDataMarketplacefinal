'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type EventRecord = {
  id: string;
  eventType: string;
  note: string;
  payload?: Record<string, any> | null;
  createdAt: string;
};

type Assessment = {
  id: string;
  taskName: string;
  status: string;
  message: string;
  input?: Record<string, any> | null;
  events: EventRecord[];
  createdAt: string;
};

const gates = [
  { id: 'BUSINESS_VERIFICATION', title: 'Business verification', description: 'Legal identity, registration, ownership, export authorization and operating location.' },
  { id: 'PRODUCTION_VERIFICATION', title: 'Production verification', description: 'Facility, extraction equipment, process method, installed capacity and monthly availability.' },
  { id: 'QUALITY_VERIFICATION', title: 'Quality verification', description: 'Batch COAs, independent testing, food-safety certificates and traceability.' },
  { id: 'LOGISTICS_VERIFICATION', title: 'Logistics verification', description: 'Packaging, flexitank or IBC availability, port, freight provider and delivery terms.' },
  { id: 'BUYER_QUALIFICATION', title: 'Buyer qualification', description: 'Identified buyer, actual specification, required quantity, procurement contact and timing.' },
] as const;

const statusOptions = ['NOT_VERIFIED', 'PASS', 'CONDITIONAL', 'FAIL'];
const evidenceTypes = ['OFFICIAL_RECORD', 'GOVERNMENT_RECORD', 'CUSTOMS_OR_SHIPPING', 'COMPANY_CLAIM', 'TRADE_DATABASE', 'CERTIFICATE_OR_COA', 'DIRECT_CORRESPONDENCE', 'OTHER'];

const emptySupplier = {
  supplierName: '', country: '', region: '', product: 'Crude avocado oil', oilGrade: 'Not verified',
  extractionMethod: 'Not verified', monthlyCapacityKg: '', availableMonthlyKg: '', certifications: '',
  buyerName: '', buyerCountry: '', buyerRequiredKg: '', buyerSpecification: '', notes: '',
};

function token() {
  return typeof window === 'undefined' ? '' : localStorage.getItem('auth_token') || '';
}

function statusColor(status: string) {
  if (status === 'PASS') return '#86efac';
  if (status === 'CONDITIONAL') return '#fcd34d';
  if (status === 'FAIL') return '#fca5a5';
  return '#cbd5e1';
}

function latestGate(events: EventRecord[], gateId: string) {
  return [...events].reverse().find(event => event.eventType === 'GATE_REVIEWED' && event.payload?.gateId === gateId);
}

function gateCounts(events: EventRecord[]) {
  const states = gates.map(gate => latestGate(events, gate.id)?.payload?.status || 'NOT_VERIFIED');
  return {
    pass: states.filter(value => value === 'PASS').length,
    conditional: states.filter(value => value === 'CONDITIONAL').length,
    fail: states.filter(value => value === 'FAIL').length,
    pending: states.filter(value => value === 'NOT_VERIFIED').length,
  };
}

export default function SupplierReadinessPage() {
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [supplier, setSupplier] = useState(emptySupplier);
  const [gateDrafts, setGateDrafts] = useState<Record<string, { status: string; evidenceNote: string; sourceName: string; sourceUrl: string; limitations: string }>>({});
  const [evidenceDrafts, setEvidenceDrafts] = useState<Record<string, { title: string; sourceName: string; sourceUrl: string; evidenceType: string; confidence: string; details: string }>>({});
  const [matchDrafts, setMatchDrafts] = useState<Record<string, { buyerName: string; buyerCountry: string; requiredKg: string; requiredGrade: string; deliveryTerm: string; specification: string; rationale: string }>>({});
  const [expanded, setExpanded] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const authToken = token();
      if (!authToken) throw new Error('Sign in with an administrator account to use this internal qualification node.');
      const response = await fetch(API + '/supplier-readiness/cases', {
        headers: { Authorization: 'Bearer ' + authToken },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to load supplier assessments.');
      setAssessments(Array.isArray(data.cases) ? data.cases : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load supplier assessments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => assessments.reduce((acc, assessment) => {
    const counts = gateCounts(assessment.events || []);
    return { cases: acc.cases + 1, passed: acc.passed + counts.pass, conditional: acc.conditional + counts.conditional, failed: acc.failed + counts.fail, pending: acc.pending + counts.pending };
  }, { cases: 0, passed: 0, conditional: 0, failed: 0, pending: 0 }), [assessments]);

  async function request(path: string, method: string, body?: unknown) {
    const authToken = token();
    if (!authToken) throw new Error('Your session has expired. Sign in again.');
    const response = await fetch(API + path, {
      method,
      headers: { Authorization: 'Bearer ' + authToken, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  }

  async function createAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      await request('/supplier-readiness/cases', 'POST', {
        ...supplier,
        monthlyCapacityKg: supplier.monthlyCapacityKg ? Number(supplier.monthlyCapacityKg) : null,
        availableMonthlyKg: supplier.availableMonthlyKg ? Number(supplier.availableMonthlyKg) : null,
        buyerRequiredKg: supplier.buyerRequiredKg ? Number(supplier.buyerRequiredKg) : null,
        certifications: supplier.certifications.split(',').map(value => value.trim()).filter(Boolean),
      });
      setSupplier(emptySupplier);
      setNotice('Supplier assessment created. All five gates remain unverified until evidence is reviewed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create supplier assessment.');
    } finally { setSaving(false); }
  }

  async function saveGate(caseId: string, gateId: string) {
    const draft = gateDrafts[caseId + ':' + gateId];
    if (!draft?.evidenceNote.trim()) { setError('Add an evidence note before reviewing a gate.'); return; }
    setSaving(true); setError(''); setNotice('');
    try {
      await request('/supplier-readiness/cases/' + caseId + '/gates/' + gateId, 'PATCH', draft);
      setNotice('Gate review saved to the audit history.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save gate review.');
    } finally { setSaving(false); }
  }

  async function saveEvidence(caseId: string) {
    const draft = evidenceDrafts[caseId];
    if (!draft) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await request('/supplier-readiness/cases/' + caseId + '/evidence', 'POST', draft);
      setEvidenceDrafts(current => ({ ...current, [caseId]: { title: '', sourceName: '', sourceUrl: '', evidenceType: 'OTHER', confidence: 'UNCONFIRMED', details: '' } }));
      setNotice('Evidence item saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save evidence.');
    } finally { setSaving(false); }
  }

  async function saveMatch(caseId: string) {
    const draft = matchDrafts[caseId];
    if (!draft) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await request('/supplier-readiness/cases/' + caseId + '/matches', 'POST', { ...draft, requiredKg: Number(draft.requiredKg) });
      setNotice('Buyer match saved. Capacity result: ' + result.capacityAssessment + '. Qualification still requires review.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save buyer match.');
    } finally { setSaving(false); }
  }

  const inputStyle: CSSProperties = { width: '100%', padding: '10px 11px', borderRadius: 8, border: '1px solid #334155', background: '#0b1220', color: '#e5edf8', boxSizing: 'border-box' };
  const buttonStyle: CSSProperties = { border: 0, borderRadius: 8, padding: '10px 14px', background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' };
  const panelStyle: CSSProperties = { background: '#101a2b', border: '1px solid #29384d', borderRadius: 12, padding: 16, marginBottom: 16 };
  const labelStyle: CSSProperties = { display: 'grid', gap: 6, color: '#cbd5e1', fontSize: 12, fontWeight: 650 };

  return (
    <main style={{ minHeight: '100vh', padding: '26px 16px 60px', background: '#0b1220', color: '#e5edf8' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <nav style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 22 }}>
          <a href="/agents" style={{ color: '#93c5fd', textDecoration: 'none' }}>← Workforce home</a>
          <a href="/agents/international-relationships" style={{ color: '#93c5fd', textDecoration: 'none' }}>International relationships →</a>
        </nav>

        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 11, fontWeight: 800 }}>PROJECT EVERYTHING · SUPPLIER INTELLIGENCE</p>
          <h1 style={{ fontSize: 'clamp(28px, 5vw, 42px)', margin: '7px 0 10px' }}>Supplier Readiness &amp; Buyer Matching</h1>
          <p style={{ color: '#a8b6ca', maxWidth: 820, lineHeight: 1.6, margin: 0 }}>
            Qualify suppliers against five evidence-backed gates, record buyer requirements, and maintain an auditable history. A recorded match is a research lead—not a purchase order or verified commitment.
          </p>
        </header>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 18 }}>
          {[
            ['Supplier cases', totals.cases],
            ['Passed gates', totals.passed],
            ['Conditional', totals.conditional],
            ['Failed', totals.failed],
            ['Unverified', totals.pending],
          ].map(([label, value]) => <div key={String(label)} style={{ ...panelStyle, marginBottom: 0 }}>
            <div style={{ color: '#94a3b8', fontSize: 12 }}>{label}</div>
            <strong style={{ display: 'block', fontSize: 27, marginTop: 4 }}>{value}</strong>
          </div>)}
        </section>

        {error && <p role="alert" style={{ padding: 12, borderRadius: 8, background: '#451a1a', color: '#fecaca' }}>{error}</p>}
        {notice && <p role="status" style={{ padding: 12, borderRadius: 8, background: '#102d25', color: '#bbf7d0' }}>{notice}</p>}

        <section style={panelStyle}>
          <h2 style={{ margin: '0 0 6px', fontSize: 19 }}>Create supplier assessment</h2>
          <p style={{ color: '#94a3b8', fontSize: 13, lineHeight: 1.5, marginTop: 0 }}>Only supplier name and country are required. Unknown values stay explicitly unverified.</p>
          <form onSubmit={createAssessment} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <label style={labelStyle}>Supplier / processor name<input required minLength={2} style={inputStyle} value={supplier.supplierName} onChange={e => setSupplier({ ...supplier, supplierName: e.target.value })} /></label>
            <label style={labelStyle}>Country<input required style={inputStyle} value={supplier.country} onChange={e => setSupplier({ ...supplier, country: e.target.value })} /></label>
            <label style={labelStyle}>Region / operating location<input style={inputStyle} value={supplier.region} onChange={e => setSupplier({ ...supplier, region: e.target.value })} /></label>
            <label style={labelStyle}>Product<input style={inputStyle} value={supplier.product} onChange={e => setSupplier({ ...supplier, product: e.target.value })} /></label>
            <label style={labelStyle}>Oil grade<input style={inputStyle} value={supplier.oilGrade} onChange={e => setSupplier({ ...supplier, oilGrade: e.target.value })} /></label>
            <label style={labelStyle}>Extraction method<input style={inputStyle} value={supplier.extractionMethod} onChange={e => setSupplier({ ...supplier, extractionMethod: e.target.value })} /></label>
            <label style={labelStyle}>Claimed monthly capacity (kg)<input type="number" min="0" style={inputStyle} value={supplier.monthlyCapacityKg} onChange={e => setSupplier({ ...supplier, monthlyCapacityKg: e.target.value })} /></label>
            <label style={labelStyle}>Available monthly volume (kg)<input type="number" min="0" style={inputStyle} value={supplier.availableMonthlyKg} onChange={e => setSupplier({ ...supplier, availableMonthlyKg: e.target.value })} /></label>
            <label style={labelStyle}>Certifications (comma separated)<input style={inputStyle} value={supplier.certifications} onChange={e => setSupplier({ ...supplier, certifications: e.target.value })} /></label>
            <label style={labelStyle}>Initial buyer / prospect<input style={inputStyle} value={supplier.buyerName} onChange={e => setSupplier({ ...supplier, buyerName: e.target.value })} /></label>
            <label style={labelStyle}>Buyer destination country<input style={inputStyle} value={supplier.buyerCountry} onChange={e => setSupplier({ ...supplier, buyerCountry: e.target.value })} /></label>
            <label style={labelStyle}>Buyer required volume (kg)<input type="number" min="1" style={inputStyle} value={supplier.buyerRequiredKg} onChange={e => setSupplier({ ...supplier, buyerRequiredKg: e.target.value })} /></label>
            <label style={{ ...labelStyle, gridColumn: '1 / -1' }}>Buyer specification<textarea rows={2} style={inputStyle} value={supplier.buyerSpecification} onChange={e => setSupplier({ ...supplier, buyerSpecification: e.target.value })} /></label>
            <label style={{ ...labelStyle, gridColumn: '1 / -1' }}>Research notes<textarea rows={2} style={inputStyle} value={supplier.notes} onChange={e => setSupplier({ ...supplier, notes: e.target.value })} /></label>
            <div style={{ gridColumn: '1 / -1' }}><button type="submit" disabled={saving} style={buttonStyle}>{saving ? 'Saving…' : 'Create qualification record'}</button></div>
          </form>
        </section>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, margin: '24px 0 12px' }}>
          <h2 style={{ fontSize: 21, margin: 0 }}>Supplier qualification register</h2>
          <button type="button" onClick={() => void load()} disabled={loading} style={{ ...buttonStyle, background: '#1e293b', border: '1px solid #475569' }}>{loading ? 'Refreshing…' : 'Refresh records'}</button>
        </div>

        {loading && assessments.length === 0 ? <p style={{ color: '#94a3b8' }}>Loading supplier assessments…</p> : assessments.length === 0 ? <div style={panelStyle}>No supplier assessments yet. Create the first record above.</div> : assessments.map(assessment => {
          const data = assessment.input || {};
          const counts = gateCounts(assessment.events || []);
          const isExpanded = expanded === assessment.id;
          const evidenceEvents = (assessment.events || []).filter(event => event.eventType === 'EVIDENCE_ADDED');
          const matchEvents = (assessment.events || []).filter(event => event.eventType === 'BUYER_MATCH_RECORDED');
          return <section key={assessment.id} style={panelStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div>
                <h3 style={{ margin: '0 0 5px', fontSize: 19 }}>{assessment.taskName}</h3>
                <p style={{ margin: 0, color: '#94a3b8', fontSize: 13 }}>{data.country || 'Country unverified'}{data.region ? ' · ' + data.region : ''} · {data.product || 'Product not specified'}</p>
                <p style={{ margin: '6px 0 0', color: '#cbd5e1', fontSize: 12 }}>Claimed capacity: {data.monthlyCapacityKg == null ? 'Not provided' : Number(data.monthlyCapacityKg).toLocaleString() + ' kg/month'} · Available: {data.availableMonthlyKg == null ? 'Not verified' : Number(data.availableMonthlyKg).toLocaleString() + ' kg/month'}</p>
              </div>
              <button type="button" onClick={() => setExpanded(isExpanded ? '' : assessment.id)} style={{ ...buttonStyle, background: '#1e293b', border: '1px solid #475569' }}>{isExpanded ? 'Hide details' : 'Open assessment'}</button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 13, fontSize: 12 }}>
              <span style={{ color: '#86efac' }}>{counts.pass} Pass</span>
              <span style={{ color: '#fcd34d' }}>{counts.conditional} Conditional</span>
              <span style={{ color: '#fca5a5' }}>{counts.fail} Fail</span>
              <span style={{ color: '#cbd5e1' }}>{counts.pending} Unverified</span>
              <span style={{ color: '#94a3b8' }}>{evidenceEvents.length} evidence items</span>
              <span style={{ color: '#94a3b8' }}>{matchEvents.length} buyer matches</span>
            </div>
            {isExpanded && <div style={{ marginTop: 18, display: 'grid', gap: 16 }}>
              <section>
                <h4 style={{ margin: '0 0 10px' }}>Five qualification gates</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
                  {gates.map(gate => {
                    const event = latestGate(assessment.events || [], gate.id);
                    const currentStatus = event?.payload?.status || 'NOT_VERIFIED';
                    const draftKey = assessment.id + ':' + gate.id;
                    const draft = gateDrafts[draftKey] || { status: currentStatus, evidenceNote: '', sourceName: '', sourceUrl: '', limitations: '' };
                    return <div key={gate.id} style={{ background: '#0b1220', border: '1px solid #334155', borderRadius: 10, padding: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                        <strong style={{ fontSize: 14 }}>{gate.title}</strong>
                        <span style={{ color: statusColor(currentStatus), fontSize: 10, fontWeight: 800 }}>{currentStatus.replaceAll('_', ' ')}</span>
                      </div>
                      <p style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.45 }}>{gate.description}</p>
                      {event && <p style={{ color: '#cbd5e1', fontSize: 12 }}>Latest review: {event.payload?.evidenceNote || event.note}</p>}
                      <label style={labelStyle}>Review status<select style={inputStyle} value={draft.status} onChange={e => setGateDrafts(current => ({ ...current, [draftKey]: { ...draft, status: e.target.value } }))}>{statusOptions.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
                      <label style={{ ...labelStyle, marginTop: 8 }}>Evidence / review note<textarea rows={2} style={inputStyle} value={draft.evidenceNote} onChange={e => setGateDrafts(current => ({ ...current, [draftKey]: { ...draft, evidenceNote: e.target.value } }))} placeholder="What was checked? What remains missing?" /></label>
                      <label style={{ ...labelStyle, marginTop: 8 }}>Source name<input style={inputStyle} value={draft.sourceName} onChange={e => setGateDrafts(current => ({ ...current, [draftKey]: { ...draft, sourceName: e.target.value } }))} /></label>
                      <label style={{ ...labelStyle, marginTop: 8 }}>HTTPS source URL<input style={inputStyle} value={draft.sourceUrl} onChange={e => setGateDrafts(current => ({ ...current, [draftKey]: { ...draft, sourceUrl: e.target.value } }))} placeholder="https://" /></label>
                      <label style={{ ...labelStyle, marginTop: 8 }}>Limitations / gaps<input style={inputStyle} value={draft.limitations} onChange={e => setGateDrafts(current => ({ ...current, [draftKey]: { ...draft, limitations: e.target.value } }))} /></label>
                      <button type="button" disabled={saving} onClick={() => void saveGate(assessment.id, gate.id)} style={{ ...buttonStyle, marginTop: 10 }}>Save gate review</button>
                    </div>;
                  })}
                </div>
              </section>

              <section style={{ borderTop: '1px solid #334155', paddingTop: 14 }}>
                <h4 style={{ margin: '0 0 10px' }}>Record independent evidence</h4>
                {(() => {
                  const draft = evidenceDrafts[assessment.id] || { title: '', sourceName: '', sourceUrl: '', evidenceType: 'OTHER', confidence: 'UNCONFIRMED', details: '' };
                  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 9 }}>
                    <input aria-label="Evidence title" style={inputStyle} placeholder="Evidence title" value={draft.title} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, title: e.target.value } }))} />
                    <input aria-label="Evidence source" style={inputStyle} placeholder="Source / publisher" value={draft.sourceName} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, sourceName: e.target.value } }))} />
                    <input aria-label="Evidence URL" style={inputStyle} placeholder="HTTPS source URL" value={draft.sourceUrl} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, sourceUrl: e.target.value } }))} />
                    <select aria-label="Evidence type" style={inputStyle} value={draft.evidenceType} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, evidenceType: e.target.value } }))}>{evidenceTypes.map(value => <option key={value}>{value}</option>)}</select>
                    <select aria-label="Evidence confidence" style={inputStyle} value={draft.confidence} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, confidence: e.target.value } }))}>{['UNCONFIRMED', 'STRONGLY_SUPPORTED', 'VERIFIED', 'DISPROVEN'].map(value => <option key={value}>{value}</option>)}</select>
                    <textarea aria-label="Evidence details" rows={2} style={{ ...inputStyle, gridColumn: '1 / -1' }} placeholder="Describe exactly what this evidence supports and what it does not prove." value={draft.details} onChange={e => setEvidenceDrafts(current => ({ ...current, [assessment.id]: { ...draft, details: e.target.value } }))} />
                    <div style={{ gridColumn: '1 / -1' }}><button type="button" disabled={saving} onClick={() => void saveEvidence(assessment.id)} style={buttonStyle}>Add evidence to audit trail</button></div>
                  </div>;
                })()}
                <div style={{ marginTop: 10, display: 'grid', gap: 7 }}>
                  {evidenceEvents.map(event => <div key={event.id} style={{ padding: 10, background: '#0b1220', borderRadius: 8, border: '1px solid #29384d' }}>
                    <strong>{event.payload?.title || event.note}</strong> · <span style={{ color: statusColor(event.payload?.confidence || 'UNCONFIRMED'), fontSize: 11 }}>{event.payload?.confidence || 'UNCONFIRMED'}</span>
                    <p style={{ margin: '4px 0', color: '#94a3b8', fontSize: 12 }}>{event.payload?.sourceName} · {event.payload?.evidenceType}</p>
                    <p style={{ margin: 0, fontSize: 12 }}>{event.payload?.details}</p>
                    {event.payload?.sourceUrl && <a href={event.payload.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#93c5fd', fontSize: 12 }}>Open source ↗</a>}
                  </div>)}
                </div>
              </section>

              <section style={{ borderTop: '1px solid #334155', paddingTop: 14 }}>
                <h4 style={{ margin: '0 0 10px' }}>Match a buyer requirement</h4>
                {(() => {
                  const draft = matchDrafts[assessment.id] || { buyerName: '', buyerCountry: '', requiredKg: '', requiredGrade: 'Crude avocado oil', deliveryTerm: 'Not specified', specification: '', rationale: '' };
                  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 9 }}>
                    <input aria-label="Buyer name" style={inputStyle} placeholder="Buyer company" value={draft.buyerName} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, buyerName: e.target.value } }))} />
                    <input aria-label="Buyer country" style={inputStyle} placeholder="Destination country" value={draft.buyerCountry} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, buyerCountry: e.target.value } }))} />
                    <input aria-label="Buyer required quantity" type="number" min="1" style={inputStyle} placeholder="Required kg / month" value={draft.requiredKg} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, requiredKg: e.target.value } }))} />
                    <input aria-label="Buyer oil grade" style={inputStyle} placeholder="Required oil grade" value={draft.requiredGrade} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, requiredGrade: e.target.value } }))} />
                    <input aria-label="Delivery term" style={inputStyle} placeholder="Incoterm / delivery term" value={draft.deliveryTerm} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, deliveryTerm: e.target.value } }))} />
                    <input aria-label="Buyer specification" style={inputStyle} placeholder="Key specification" value={draft.specification} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, specification: e.target.value } }))} />
                    <textarea aria-label="Match rationale" rows={2} style={{ ...inputStyle, gridColumn: '1 / -1' }} placeholder="Why might this supplier fit? Include evidence and unresolved gaps." value={draft.rationale} onChange={e => setMatchDrafts(current => ({ ...current, [assessment.id]: { ...draft, rationale: e.target.value } }))} />
                    <div style={{ gridColumn: '1 / -1' }}><button type="button" disabled={saving} onClick={() => void saveMatch(assessment.id)} style={buttonStyle}>Save buyer match for review</button></div>
                  </div>;
                })()}
                <div style={{ marginTop: 10, display: 'grid', gap: 7 }}>
                  {matchEvents.map(event => <div key={event.id} style={{ padding: 10, background: '#0b1220', borderRadius: 8, border: '1px solid #29384d' }}>
                    <strong>{event.payload?.buyerName}</strong> · {event.payload?.buyerCountry}
                    <p style={{ margin: '4px 0', color: '#94a3b8', fontSize: 12 }}>{Number(event.payload?.requiredKg || 0).toLocaleString()} kg/month · {event.payload?.requiredGrade} · {event.payload?.deliveryTerm}</p>
                    <p style={{ margin: '4px 0', fontSize: 12 }}>Capacity assessment: {event.payload?.capacityAssessment || 'UNVERIFIED'}{event.payload?.capacityCoveragePercent == null ? '' : ' (' + event.payload.capacityCoveragePercent + '%)'}</p>
                    <p style={{ margin: 0, color: '#94a3b8', fontSize: 12 }}>{event.payload?.rationale}</p>
                    <p style={{ margin: '5px 0 0', color: '#fcd34d', fontSize: 11 }}>Qualification status: REVIEW REQUIRED — no purchase order or buyer commitment implied.</p>
                  </div>)}
                </div>
              </section>

              <section style={{ borderTop: '1px solid #334155', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 7px' }}>Audit history</h4>
                <div style={{ display: 'grid', gap: 5 }}>
                  {(assessment.events || []).map(event => <div key={event.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, color: '#94a3b8', fontSize: 11 }}>
                    <span>{event.eventType} · {event.note}</span><span>{new Date(event.createdAt).toLocaleString()}</span>
                  </div>)}
                </div>
              </section>
            </div>}
          </section>;
        })}

        <p style={{ color: '#8291a7', fontSize: 11, lineHeight: 1.6, marginTop: 22 }}>
          Internal administrative tool. Evidence is append-only in the activity history. A PASS is an internal review decision, not legal certification or a guarantee of product quality. Buyer matches are research hypotheses until the buyer confirms requirements and the supplier confirms availability. No external emails, negotiations, payments or contracts are initiated by this node.
        </p>
      </div>
    </main>
  );
}
