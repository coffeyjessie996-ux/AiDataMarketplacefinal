'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Deal = {
  id: string; requestId: string; offerId: string; requestTitle: string; category: string;
  buyerName: string; buyerCompany: string | null; supplierCompany: string; supplierUserId: string;
  status: string; requestedAt: string; buyerOptedIn: boolean; supplierAttested: boolean;
  decisionAt: string | null; decisionNote: string | null; buyerContactSharingAllowed: boolean; supplierContactSharingAllowed: boolean;
  buyerContactEmail: string | null; supplierContactEmail: string | null;
  dealTracking: { stage: string; expectedValueCents: number | null; commissionPercent: number | null; note: string | null; evidenceReference: string | null; updatedAt: string } | null; actionItems: DealAction[];
};
type DealAction = { actionId: string; title: string; details: string; assignedTo: 'BUYER' | 'SUPPLIER' | 'BROKER'; dueAt: string; status: 'OPEN' | 'BLOCKED' | 'COMPLETED'; completionNote: string | null; evidenceReference: string | null; createdAt: string; updatedAt?: string };
type Queue = { ok: boolean; counts: { pending: number; approved: number; declined: number }; deals: Deal[]; updatedAt: string; note: string };

const date = (value: string) => new Date(value).toLocaleString();
const moneyLabel = (value: number) => value.toLocaleString();

export default function DealControlCenterPage() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [stageDrafts, setStageDrafts] = useState<Record<string, { stage: string; expectedValue: string; commission: string; note: string; evidenceReference: string }>>({});
  const [actionDrafts, setActionDrafts] = useState<Record<string, { title: string; details: string; assignedTo: 'BUYER' | 'SUPPLIER' | 'BROKER'; dueAt: string }>>({});
  const [actionCompletionDrafts, setActionCompletionDrafts] = useState<Record<string, { completionNote: string; evidenceReference: string }>>({});

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account.');
    return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals', { headers: headers(), cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load the deal review queue.');
      setQueue(data);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load the deal review queue.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function review(deal: Deal, decision: 'approve' | 'decline') {
    setBusy(deal.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals/' + encodeURIComponent(deal.id), {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ decision, note: notes[deal.id] || '' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not review this request.');
      setNotice(data.note || 'Review saved.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not review this request.'); }
    finally { setBusy(''); }
  }


  function stageDraft(deal: Deal) {
    return stageDrafts[deal.id] ?? {
      stage: deal.dealTracking?.stage || 'INTRODUCTION_APPROVED',
      expectedValue: deal.dealTracking?.expectedValueCents == null ? '' : (deal.dealTracking.expectedValueCents / 100).toFixed(2),
      commission: deal.dealTracking?.commissionPercent == null ? '' : String(deal.dealTracking.commissionPercent),
      note: deal.dealTracking?.note || '',
      evidenceReference: deal.dealTracking?.evidenceReference || '',
    };
  }

  async function saveStage(deal: Deal) {
    const draft = stageDraft(deal);
    const expected = draft.expectedValue.trim() === '' ? null : Math.round(Number(draft.expectedValue) * 100);
    const commission = draft.commission.trim() === '' ? null : Number(draft.commission);
    if (expected !== null && (!Number.isSafeInteger(expected) || expected < 0)) {
      setError('Enter a valid non-negative expected deal value.'); return;
    }
    if (commission !== null && (!Number.isFinite(commission) || commission < 0 || commission > 50)) {
      setError('Commission estimate must be between 0 and 50%.'); return;
    }
    if (['CONTRACTED', 'FULFILLED', 'WON'].includes(draft.stage) && draft.note.trim().length < 30) {
      setError('Add at least 30 characters describing the agreement or fulfillment evidence before saving this milestone.'); return;
    }
    if (['CONTRACTED', 'FULFILLED', 'WON'].includes(draft.stage) && draft.evidenceReference.trim().length < 6) {
      setError('Add a document URL or internal evidence-record reference for this milestone.'); return;
    }
    setBusy(deal.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals/' + encodeURIComponent(deal.id) + '/stage', {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ stage: draft.stage, expectedValueCents: expected, commissionPercent: commission, note: draft.note, evidenceReference: draft.evidenceReference }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save deal tracking.');
      setNotice(data.note || 'Deal tracking saved.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save deal tracking.'); }
    finally { setBusy(''); }
  }

  function actionDraft(deal: Deal) {
    return actionDrafts[deal.id] ?? { title: '', details: '', assignedTo: 'BROKER' as const, dueAt: '' };
  }

  async function createAction(deal: Deal) {
    const draft = actionDraft(deal);
    if (draft.title.trim().length < 4 || !draft.dueAt) { setError('Enter a task title and due date.'); return; }
    setBusy(deal.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals/' + encodeURIComponent(deal.id) + '/actions', {
        method: 'POST', headers: headers(),
        body: JSON.stringify(draft),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not create task.');
      setActionDrafts(prev => ({ ...prev, [deal.id]: { title: '', details: '', assignedTo: 'BROKER', dueAt: '' } }));
      setNotice(data.note || 'Internal deal task created.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create task.'); }
    finally { setBusy(''); }
  }

  async function updateAction(deal: Deal, action: DealAction, status: 'OPEN' | 'BLOCKED' | 'COMPLETED') {
    const draft = actionCompletionDrafts[action.actionId] ?? { completionNote: '', evidenceReference: '' };
    if (status === 'COMPLETED' && (draft.completionNote.trim().length < 30 || draft.evidenceReference.trim().length < 6)) {
      setError('Completion requires a note of at least 30 characters and an evidence reference.'); return;
    }
    setBusy(deal.id); setError(''); setNotice('');
    try {
      const response = await fetch(API + '/agents/broker/admin/deals/' + encodeURIComponent(deal.id) + '/actions/' + encodeURIComponent(action.actionId), {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ status, completionNote: draft.completionNote, evidenceReference: draft.evidenceReference }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not update task.');
      setNotice(data.note || 'Task update saved.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update task.'); }
    finally { setBusy(''); }
  }

  const pending = queue?.deals.filter(deal => deal.status === 'PENDING_HUMAN_REVIEW') ?? [];
  const reviewed = queue?.deals.filter(deal => deal.status !== 'PENDING_HUMAN_REVIEW') ?? [];

  return <main style={{ minHeight: '100vh', padding: 24, background: '#0b1220', color: '#e5edf8' }}>
    <div style={{ maxWidth: 1120, margin: '0 auto' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <a href="/dashboard" style={{ color: '#93c5fd' }}>← Dashboard</a>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <a href="/deal-desk" style={{ color: '#72d8c5', fontWeight: 800 }}>Commercial Deal Desk</a>
          <a href="/broker" style={{ color: '#93c5fd' }}>Opportunity Exchange</a>
          <a href="/pipeline" style={{ color: '#93c5fd' }}>Sales pipeline</a>
          <a href="/commission-ledger" style={{ color: '#93c5fd' }}>Commission ledger</a>
          <a href="/deal-radar" style={{ color: '#93c5fd' }}>Deal radar</a>
          <button onClick={() => void load()} disabled={loading || Boolean(busy)} style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid #36506e', background: '#172a42', color: '#e5edf8' }}>Refresh queue</button>
        </div>
      </nav>
      <p style={{ color: '#4dd6cf', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>Project EVERYTHING · Admin only</p>
      <h1 style={{ fontSize: 32, fontWeight: 800, margin: '5px 0' }}>Deal Control Center</h1>
      <p style={{ color: '#9aabc2', maxWidth: 760, lineHeight: 1.6 }}>Review requested buyer–supplier introductions, check consent attestations, and record decisions. Approval authorizes a human to coordinate a manual introduction; it never sends messages or transfers contact details automatically.</p>
      {queue && <p style={{ color: '#70839d', fontSize: 12 }}>Live queue snapshot · Updated {date(queue.updatedAt)}</p>}
      {error && <div role="alert" style={{ margin: '16px 0', padding: 12, borderRadius: 9, background: '#421f2a', color: '#ffd5dc' }}>{error}</div>}
      {notice && <div role="status" style={{ margin: '16px 0', padding: 12, borderRadius: 9, background: '#123a31', color: '#c5f7df' }}>{notice}</div>}
      {queue && <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, margin: '22px 0' }}>
        <Metric label="Awaiting review" value={queue.counts.pending} />
        <Metric label="Approved for manual intro" value={queue.counts.approved} />
        <Metric label="Declined" value={queue.counts.declined} />
      </section>}
      {loading && <p style={{ color: '#9aabc2' }}>Loading live review records…</p>}
      {!loading && queue && <section>
        <h2 style={{ fontSize: 21, fontWeight: 750, marginBottom: 12 }}>Pending introduction requests</h2>
        {pending.length === 0 ? <div style={panel}>No pending introduction requests. New requests will appear here when a buyer or supplier requests a match.</div> : <div style={{ display: 'grid', gap: 14 }}>
          {pending.map(deal => <article key={deal.id} style={panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div><span style={{ color: '#72d8c5', fontSize: 11, fontWeight: 800 }}>{deal.category}</span><h3 style={{ fontSize: 18, fontWeight: 750, margin: '5px 0' }}>{deal.requestTitle}</h3></div>
              <span style={{ color: '#f4cf82', fontSize: 12 }}>Pending human review</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12, marginTop: 12 }}>
              <div><p style={muted}>Buyer</p><strong>{deal.buyerName}</strong><p style={small}>{deal.buyerCompany || 'Company not provided'}</p></div>
              <div><p style={muted}>Supplier</p><strong>{deal.supplierCompany}</strong><p style={small}>Provider account on file</p></div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
              <Consent ok={deal.buyerOptedIn} label="Buyer opted in to introductions" />
              <Consent ok={deal.supplierAttested} label="Supplier authority, rights & intro consent attested" />\n              <Consent ok={deal.buyerContactSharingAllowed} label="Buyer contact-sharing consent" />\n              <Consent ok={deal.supplierContactSharingAllowed} label="Supplier contact-sharing consent" />
            </div>
            <p style={small}>Requested {date(deal.requestedAt)} · Contacts remain private in this queue.</p>
            <label style={{ display: 'block', marginTop: 14, color: '#9aabc2', fontSize: 12 }}>Internal review note (optional)</label>
            <textarea value={notes[deal.id] || ''} onChange={event => setNotes(prev => ({ ...prev, [deal.id]: event.target.value }))} rows={2} maxLength={500} placeholder="Record verification steps or why this request should not proceed…" style={{ width: '100%', marginTop: 6, padding: 10, borderRadius: 8, background: '#0a1424', color: '#e5edf8', border: '1px solid #30445e' }} />
            <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', marginTop: 12 }}>
              <button disabled={Boolean(busy) || !deal.buyerOptedIn || !deal.supplierAttested || !deal.buyerContactSharingAllowed || !deal.supplierContactSharingAllowed} onClick={() => void review(deal, 'approve')} style={{ padding: '10px 14px', borderRadius: 8, background: '#14543f', color: '#d5ffeb', border: '1px solid #2c8c68', fontWeight: 700 }}>{busy === deal.id ? 'Saving…' : 'Approve for manual introduction'}</button>
              <button disabled={Boolean(busy)} onClick={() => void review(deal, 'decline')} style={{ padding: '10px 14px', borderRadius: 8, background: '#402330', color: '#ffdce4', border: '1px solid #85465a', fontWeight: 700 }}>Decline</button>
            </div>
          </article>)}
        </div>}
      </section>}
      {!loading && queue && <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: 21, fontWeight: 750, marginBottom: 12 }}>Review history</h2>
        {reviewed.length === 0 ? <div style={panel}>No completed reviews yet.</div> : <div style={{ display: 'grid', gap: 10 }}>
          {reviewed.map(deal => <article key={deal.id} style={panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><strong>{deal.requestTitle}</strong><span style={{ color: deal.status === 'DECLINED' ? '#ff9eae' : '#82e0ad', fontSize: 12 }}>{deal.status.replaceAll('_', ' ')}</span></div>
            <p style={small}>{deal.buyerName} ↔ {deal.supplierCompany} · Reviewed {deal.decisionAt ? date(deal.decisionAt) : 'date not recorded'}</p>
            {deal.decisionNote && <p style={small}>Note: {deal.decisionNote}</p>}
            
            {deal.status === 'APPROVED_FOR_MANUAL_INTRODUCTION' && <div style={{ marginTop: 14, padding: 12, borderRadius: 8, background: '#0a1424', border: '1px solid #30445e' }}>
              <strong style={{ fontSize: 13 }}>Deal stage, evidence & commission forecast</strong>
              <p style={small}>Move the deal forward only when the milestone is supported. Forecasts are not earned commissions or actual revenue.</p>
              {(() => {
                const stages = ['INTRODUCTION_APPROVED', 'DISCOVERY', 'NEGOTIATION', 'CONTRACTED', 'FULFILLED', 'WON'];
                const current = deal.dealTracking?.stage || 'INTRODUCTION_APPROVED';
                const currentIndex = stages.indexOf(current);
                return <div aria-label="Deal milestone progress" style={{ display: 'grid', gridTemplateColumns: 'repeat(6,minmax(0,1fr))', gap: 4, margin: '12px 0' }}>
                  {stages.map((stage, index) => <div key={stage} style={{ minWidth: 0, borderTop: '4px solid ' + (current === 'LOST' ? '#824254' : index <= currentIndex ? '#2caa83' : '#34445d'), paddingTop: 5 }}>
                    <span style={{ color: index <= currentIndex && current !== 'LOST' ? '#bdf5d8' : '#91a5c0', fontSize: 9, overflowWrap: 'anywhere' }}>{stage.replaceAll('_', ' ')}</span>
                  </div>)}
                </div>;
              })()}
              <p style={small}>Evidence gates: CONTRACTED requires a note identifying the agreement and date; FULFILLED requires delivery/acceptance evidence; WON requires prior fulfillment and outcome evidence. Record commission payments separately in the Verified Commission Ledger.</p>
              {deal.dealTracking?.evidenceReference && <p style={small}>Latest evidence reference: {deal.dealTracking.evidenceReference}</p>}
              {(() => { const draft = stageDraft(deal); return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 9, marginTop: 10 }}>
                <label style={small}>Stage<select value={draft.stage} onChange={event => setStageDrafts(prev => ({ ...prev, [deal.id]: { ...draft, stage: event.target.value } }))} style={fieldStyle}><option value="INTRODUCTION_APPROVED">Introduction approved</option><option value="DISCOVERY">Discovery</option><option value="NEGOTIATION">Negotiation</option><option value="CONTRACTED">Contracted</option><option value="FULFILLED">Fulfilled</option><option value="WON">Won</option><option value="LOST">Lost</option></select></label>
                <label style={small}>Expected deal value ($)<input inputMode="decimal" value={draft.expectedValue} onChange={event => setStageDrafts(prev => ({ ...prev, [deal.id]: { ...draft, expectedValue: event.target.value } }))} placeholder="Not set" style={fieldStyle}/></label>
                <label style={small}>Commission estimate (%)<input inputMode="decimal" value={draft.commission} onChange={event => setStageDrafts(prev => ({ ...prev, [deal.id]: { ...draft, commission: event.target.value } }))} placeholder="Not set" style={fieldStyle}/></label>
                <label style={{ ...small, gridColumn: '1 / -1' }}>Milestone evidence note {['CONTRACTED', 'FULFILLED', 'WON'].includes(draft.stage) ? '(required · at least 30 characters)' : '(optional internal note)'}<textarea value={draft.note} onChange={event => setStageDrafts(prev => ({ ...prev, [deal.id]: { ...draft, note: event.target.value } }))} maxLength={500} rows={3} placeholder={draft.stage === 'CONTRACTED' ? 'Identify agreement type, signing/confirmation date, and where the signed record is retained. Do not paste confidential contract terms.' : draft.stage === 'FULFILLED' ? 'Describe delivery completion, date, and buyer acceptance or other fulfillment evidence.' : draft.stage === 'WON' ? 'Describe the verified successful outcome and supporting record. Record actual commission receipts separately.' : 'Add internal progress notes or verification gaps.'} style={fieldStyle}/></label>
                <label style={{ ...small, gridColumn: '1 / -1' }}>Evidence record reference {['CONTRACTED', 'FULFILLED', 'WON'].includes(draft.stage) ? '(required · HTTPS URL or internal record ID)' : '(optional)'}<input value={draft.evidenceReference} onChange={event => setStageDrafts(prev => ({ ...prev, [deal.id]: { ...draft, evidenceReference: event.target.value } }))} maxLength={500} placeholder="HTTPS document link or internal evidence ID" style={fieldStyle}/></label>
              </div>; })()}
              {deal.dealTracking?.expectedValueCents != null && deal.dealTracking.commissionPercent != null && <p style={{ color: '#a9e7d0', fontSize: 12, marginTop: 9 }}>Latest forecast: {(deal.dealTracking.expectedValueCents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })} deal × {deal.dealTracking.commissionPercent}% commission = {((deal.dealTracking.expectedValueCents * deal.dealTracking.commissionPercent / 100) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })} estimated commission</p>}
              <button disabled={Boolean(busy)} onClick={() => void saveStage(deal)} style={{ marginTop: 10, padding: '8px 12px', borderRadius: 8, background: '#17385f', color: '#e5edf8', border: '1px solid #42658b' }}>{busy === deal.id ? 'Saving…' : 'Save deal stage & forecast'}</button>
            </div>}
            {deal.status === 'APPROVED_FOR_MANUAL_INTRODUCTION' && <div style={{ marginTop: 14, padding: 12, borderRadius: 8, background: '#0a1424', border: '1px solid #30445e' }}>
              <strong style={{ fontSize: 13 }}>Deal responsibilities & fulfillment checklist</strong>
              <p style={small}>Tasks are internal coordination records only. Assigning a party does not notify them or create an obligation. A task can be completed only with a written note and evidence reference.</p>
              {deal.actionItems?.length ? <div style={{ display: 'grid', gap: 9, margin: '12px 0' }}>
                {deal.actionItems.map(action => <div key={action.actionId} style={{ border: '1px solid #30445e', borderRadius: 8, padding: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13 }}>{action.title}</strong>
                    <span style={{ color: action.status === 'COMPLETED' ? '#bdf5d8' : action.status === 'BLOCKED' ? '#ffd1a3' : '#a9c9f5', fontSize: 11 }}>{action.status.replaceAll('_', ' ')}</span>
                  </div>
                  {action.details && <p style={small}>{action.details}</p>}
                  <p style={small}>Responsible: {action.assignedTo} · Due: {date(action.dueAt)}</p>
                  {action.status === 'COMPLETED' ? <p style={small}>Evidence: {action.evidenceReference || 'Not supplied'} · {action.completionNote || ''}</p> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, marginTop: 8 }}>
                    <label style={small}>Completion note (30+ characters)<textarea value={actionCompletionDrafts[action.actionId]?.completionNote || ''} onChange={event => setActionCompletionDrafts(prev => ({ ...prev, [action.actionId]: { ...(prev[action.actionId] || { completionNote: '', evidenceReference: '' }), completionNote: event.target.value } }))} rows={2} maxLength={500} style={fieldStyle}/></label>
                    <label style={small}>Evidence reference<input value={actionCompletionDrafts[action.actionId]?.evidenceReference || ''} onChange={event => setActionCompletionDrafts(prev => ({ ...prev, [action.actionId]: { ...(prev[action.actionId] || { completionNote: '', evidenceReference: '' }), evidenceReference: event.target.value } }))} maxLength={500} placeholder="HTTPS URL or internal record ID" style={fieldStyle}/></label>
                    <div style={{ display: 'flex', alignItems: 'end', gap: 6, flexWrap: 'wrap' }}>
                      <button disabled={Boolean(busy)} onClick={() => void updateAction(deal, action, 'BLOCKED')} style={{ padding: '7px 10px', borderRadius: 7, background: '#402f22', color: '#ffe0b5', border: '1px solid #80613f' }}>Mark blocked</button>
                      <button disabled={Boolean(busy)} onClick={() => void updateAction(deal, action, 'COMPLETED')} style={{ padding: '7px 10px', borderRadius: 7, background: '#14543f', color: '#d5ffeb', border: '1px solid #2c8c68' }}>Complete with evidence</button>
                    </div>
                  </div>}
                </div>)}
              </div> : <p style={small}>No responsibilities recorded yet.</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 8, marginTop: 10 }}>
                {(() => { const draft = actionDraft(deal); return <>
                  <label style={small}>Task title<input value={draft.title} onChange={event => setActionDrafts(prev => ({ ...prev, [deal.id]: { ...draft, title: event.target.value } }))} maxLength={120} placeholder="Confirm delivery schedule" style={fieldStyle}/></label>
                  <label style={small}>Responsible party<select value={draft.assignedTo} onChange={event => setActionDrafts(prev => ({ ...prev, [deal.id]: { ...draft, assignedTo: event.target.value as 'BUYER' | 'SUPPLIER' | 'BROKER' } }))} style={fieldStyle}><option value="BROKER">Broker / internal</option><option value="BUYER">Buyer</option><option value="SUPPLIER">Supplier</option></select></label>
                  <label style={small}>Due date<input type="date" value={draft.dueAt} onChange={event => setActionDrafts(prev => ({ ...prev, [deal.id]: { ...draft, dueAt: event.target.value } }))} style={fieldStyle}/></label>
                  <label style={{ ...small, gridColumn: '1 / -1' }}>Task details (optional)<textarea value={draft.details} onChange={event => setActionDrafts(prev => ({ ...prev, [deal.id]: { ...draft, details: event.target.value } }))} maxLength={500} rows={2} style={fieldStyle}/></label>
                  <button disabled={Boolean(busy)} onClick={() => void createAction(deal)} style={{ justifySelf: 'start', padding: '8px 12px', borderRadius: 8, background: '#17385f', color: '#e5edf8', border: '1px solid #42658b' }}>Add internal task</button>
                </>; })()}
              </div>
            </div>}
{deal.status === 'APPROVED_FOR_MANUAL_INTRODUCTION' && deal.buyerContactEmail && deal.supplierContactEmail && <div style={{ marginTop: 12, padding: 12, borderRadius: 8, background: '#0a1424', border: '1px solid #2c604e' }}>
              <strong style={{ color: '#bdf5d8', fontSize: 12 }}>Private contact handoff · mutual consent recorded</strong>
              <p style={small}>Buyer: {deal.buyerContactEmail}</p>
              <p style={small}>Supplier: {deal.supplierContactEmail}</p>
              <p style={small}>These details are visible only in this administrator-only queue. No email was sent automatically.</p>
            </div>}
          </article>)}
        </div>}
      </section>}
      {queue && <p style={{ ...small, marginTop: 22 }}>{queue.note} No forecast value, proposed commission, or expected deal size is counted as revenue. Only cleared receipts belong in actual revenue reporting.</p>}
    </div>
  </main>;
}

const panel: React.CSSProperties = { background: '#111d2e', border: '1px solid #293d57', borderRadius: 12, padding: 18 };
const fieldStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: 5, padding: 8, borderRadius: 7, background: '#101d30', color: '#e5edf8', border: '1px solid #30445e' };
const muted: React.CSSProperties = { color: '#90a4bf', fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, margin: '0 0 5px' };
const small: React.CSSProperties = { color: '#91a5c0', fontSize: 12, lineHeight: 1.5 };
function Metric({ label, value }: { label: string; value: number }) {
  return <article style={{ ...panel, padding: 16 }}><p style={muted}>{label}</p><strong style={{ fontSize: 30 }}>{moneyLabel(value)}</strong></article>;
}
function Consent({ ok, label }: { ok: boolean; label: string }) {
  return <span style={{ border: '1px solid ' + (ok ? '#28664f' : '#824254'), background: ok ? '#123a31' : '#3b202b', color: ok ? '#bdf5d8' : '#ffd1dc', borderRadius: 20, padding: '6px 9px', fontSize: 11 }}>{ok ? '✓ ' : '⚠ '}{label}</span>;
}
