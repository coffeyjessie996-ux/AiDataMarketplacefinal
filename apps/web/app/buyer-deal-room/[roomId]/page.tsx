'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Check = { key: string; label: string; passed: boolean; status: string };
type RoomData = {
  id: string; status: string; viewer: { id: string; isBuyer: boolean; isVendor: boolean; isAdmin?: boolean }; dataset: { id: string; title: string; category: string; description: string };
  order: { id: string; totalCents: number; currency: string; status: string };
  branding: { brandColor: string; legalText: string; legalTextVersion: number; logoConfigured: boolean; logoUrl?: string | null };
  payer: { status: string; name: string | null; company: string | null; email: string | null };
  scope: { status: string; reference: string | null; version: number | null; text?: string | null; hash?: string | null; signerName: string | null; signedAt: string | null };
  fee: { cents: number | null; currency: string };
  acceptance: { status: string; criteria: string | null; version?: number; hash?: string | null };
  payment: { status: string; verifiedAt: string | null; method: string | null };
  checks: Check[]; releaseEligible: boolean;
  preview: { available: boolean; reason?: string; status?: string; schema?: Array<{name:string;type:string;description?:string}>; rows?: Array<Record<string,unknown>>; version?: number; approvedAt?: string | null; review?: {schema: Array<{name:string;type:string;description?:string}>; rows: Array<Record<string,unknown>>; sourceEvidence: string; piiReview: string; version: number} };
  auditEvents: Array<{ id: string; eventType: string; outcome: string; createdAt: string }>;
  agreements: Array<{ id: string; documentType: string; partyRole: string; signerName: string; documentVersion: number; documentHash: string; legalTextVersion: number; legalTextHash: string; acceptedAt: string }>;
};
const panel: React.CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 14 };
const muted: React.CSSProperties = { color: '#9aabc2', fontSize: 13, lineHeight: 1.55 };
const money = (cents: number | null, currency: string) => cents == null ? 'Not recorded' : new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);

export default function BuyerDealRoomPage() {
  const params = useParams<{ roomId: string }>();
  const roomId = params.roomId;
  const [room, setRoom] = useState<RoomData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [scopeText, setScopeText] = useState('');
  const [scopeReference, setScopeReference] = useState('');
  const [criteriaText, setCriteriaText] = useState('');
  const [signerName, setSignerName] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [previewReviewNote, setPreviewReviewNote] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const token = localStorage.getItem('auth_token');
        if (!token) throw new Error('Sign in to view this deal room.');
        const response = await fetch(`${API}/buyer-deal-rooms/${encodeURIComponent(roomId)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Unable to load this deal room.');
        if (active) { setRoom(data.room); setError(''); }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Unable to load this deal room.');
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [roomId]);

  const brandColor = room?.branding.brandColor || '#1F2937';
  async function performRoomAction(path: string, body: Record<string, unknown>) {
    setActionBusy(true); setActionMessage('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in to continue.');
      const response = await fetch(`${API}/buyer-deal-rooms/${encodeURIComponent(roomId)}${path}`, {
        method: path.includes('/agreements/') || path.endsWith('/preview/approve') ? 'POST' : 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Action could not be completed.');
      setActionMessage(data.status === 'AWAITING_OTHER_PARTY' ? 'Your acceptance is recorded. The other party must accept the same version.' : data.status === 'APPROVED' ? 'Preview approved and available to the buyer.' : 'Saved. Reloading the deal room…');
      window.location.reload();
    } catch (e) {
      setActionMessage(e instanceof Error ? e.message : 'Action could not be completed.');
    } finally { setActionBusy(false); }
  }
  const acceptedByViewer = (type: 'SCOPE' | 'ACCEPTANCE_CRITERIA', version: number | null | undefined) => room
    ? room.agreements.some(a => a.documentType === type && a.documentVersion === version &&
      ((room.viewer.isBuyer && a.partyRole === 'BUYER') || (room.viewer.isVendor && a.partyRole === 'VENDOR')))
    : false;
  return <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '24px 16px', fontFamily: 'Arial, sans-serif' }}>
    <div style={{ maxWidth: 980, margin: '0 auto' }}>
      <a href="/marketplace" style={{ color: '#93c5fd', textDecoration: 'none' }}>← Marketplace</a>
      {loading ? <p style={muted}>Loading secure deal room…</p> : error ? <section role="alert" style={{ ...panel, borderColor: '#9f4545', color: '#fecaca' }}>{error}</section> : room && <>
        <header style={{ ...panel, borderTop: `5px solid ${brandColor}` }}>
          <p style={{ color: brandColor, fontWeight: 800, fontSize: 12, letterSpacing: 1.3 }}>SECURE BUYER DEAL ROOM</p>
          <h1 style={{ fontSize: 30, margin: '6px 0' }}>{room.dataset.title}</h1>
          <p style={muted}>{room.dataset.category} · Order {room.order.id}</p>
          <p>{room.dataset.description}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <span style={{ border: '1px solid #475569', borderRadius: 20, padding: '5px 10px', fontSize: 12 }}>Order: {room.order.status}</span>
            <span style={{ border: '1px solid #475569', borderRadius: 20, padding: '5px 10px', fontSize: 12 }}>Payment: {room.payment.status}</span>
            <strong style={{ padding: '5px 10px', color: brandColor }}>{money(room.fee.cents, room.fee.currency)}</strong>
          </div>
          {room.branding.logoUrl && <img src={room.branding.logoUrl} alt="Vendor organization logo" style={{ display: 'block', maxWidth: 220, maxHeight: 100, objectFit: 'contain', marginTop: 12, background: '#fff', borderRadius: 8, padding: 8 }} />}
        </header>


        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Approved dataset preview</h2>
          {room.preview.available ? <>
            <p style={muted}>Seller-approved preview · version {room.preview.version} · reviewed {room.preview.approvedAt ? new Date(room.preview.approvedAt).toLocaleString() : 'timestamp unavailable'}</p>
            <p><strong>Schema</strong></p>
            <ul>{room.preview.schema?.map(field => <li key={field.name}><code>{field.name}</code> — {field.type}{field.description ? `: ${field.description}` : ''}</li>)}</ul>
            <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}><thead><tr>{room.preview.schema?.map(field => <th key={field.name} style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #475569' }}>{field.name}</th>)}</tr></thead><tbody>{room.preview.rows?.map((row, i) => <tr key={i}>{room.preview.schema?.map(field => <td key={field.name} style={{ padding: 8, borderBottom: '1px solid #334155' }}>{String(row[field.name] ?? '')}</td>)}</tr>)}</tbody></table></div>
          </> : <p style={muted}>{room.preview.reason || 'No approved preview is available.'}</p>}
        </section>

        {room.viewer.isAdmin && room.preview.review && <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Administrator preview review · version {room.preview.review.version}</h2>
          <p><strong>Source / rights evidence:</strong> {room.preview.review.sourceEvidence}</p>
          <p><strong>Privacy / PII review:</strong> {room.preview.review.piiReview}</p>
          <p><strong>Submitted schema:</strong> {JSON.stringify(room.preview.review.schema)}</p>
          <p><strong>Submitted sample rows:</strong> {JSON.stringify(room.preview.review.rows)}</p>
          <label>Independent review note
            <textarea value={previewReviewNote} onChange={e => setPreviewReviewNote(e.target.value)} rows={3} style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 8 }} />
          </label>
          <button disabled={actionBusy || previewReviewNote.trim().length < 20} onClick={() => performRoomAction('/preview/approve', { reviewerNote: previewReviewNote })} style={{ padding: 10, borderRadius: 8, marginTop: 10 }}>Approve preview for buyer display</button>
        </section>}
        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Five mandatory release checks</h2>
          <p style={muted}>Every check must pass before the full dataset or API access can be released.</p>
          <div style={{ display: 'grid', gap: 9 }}>
            {room.checks.map(check => <div key={check.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: 12, background: '#0b1423', border: '1px solid #334155', borderRadius: 9 }}>
              <div><strong>{check.label}</strong><div style={muted}>{check.status.replaceAll('_', ' ')}</div></div>
              <span style={{ color: check.passed ? '#86efac' : '#fca5a5', fontWeight: 800 }}>{check.passed ? 'PASS' : 'NOT PASSED'}</span>
            </div>)}
          </div>
          <p style={{ ...muted, marginBottom: 0 }}>{room.releaseEligible ? 'All five checks currently pass. Delivery remains subject to the existing dataset rights and product-readiness checks.' : 'Full dataset and API access remain locked until every required check is satisfied.'}</p>
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Commercial record</h2>
          <p><strong>Payer:</strong> {room.payer.name || 'Not recorded'} · {room.payer.company || 'Company not recorded'} · {room.payer.status}</p>
          <p><strong>Scope:</strong> {room.scope.status} · {room.scope.reference || 'Signed-scope evidence not recorded'}</p>
          <p><strong>Fee:</strong> {money(room.fee.cents, room.fee.currency)}</p>
          <p><strong>Acceptance:</strong> {room.acceptance.status}</p>
          <p><strong>Payment:</strong> {room.payment.status}{room.payment.verifiedAt ? ` · Verified ${new Date(room.payment.verifiedAt).toLocaleString()}` : ''}</p>
          {room.acceptance.criteria && <><h3 style={{ fontSize: 15 }}>Acceptance criteria</h3><p style={muted}>{room.acceptance.criteria}</p></>}
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Scope and acceptance confirmation</h2>
          <p style={muted}>Both the buyer and vendor must affirm the same version. Each acceptance is timestamped and tied to a SHA-256 content hash and the current vendor terms version. This is an auditable confirmation record, not a certified e-signature service.</p>
          {room.viewer.isVendor && <div style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
            <label>Propose scope text
              <textarea value={scopeText} onChange={e => setScopeText(e.target.value)} rows={5} placeholder="Describe deliverables, exclusions, schedule, responsibilities and delivery format." style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 8 }} />
            </label>
            <label>Scope document/reference
              <input value={scopeReference} onChange={e => setScopeReference(e.target.value)} placeholder="Document ID or agreed scope reference" style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 8 }} />
            </label>
            <button disabled={actionBusy} onClick={() => performRoomAction('/scope', { scopeText, scopeReference })} style={{ padding: 10, borderRadius: 8 }}>Save new scope version</button>
            <label>Propose acceptance criteria
              <textarea value={criteriaText} onChange={e => setCriteriaText(e.target.value)} rows={3} placeholder="Define objective tests for successful delivery." style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 8 }} />
            </label>
            <button disabled={actionBusy} onClick={() => performRoomAction('/acceptance-criteria', { acceptanceCriteria: criteriaText })} style={{ padding: 10, borderRadius: 8 }}>Save acceptance criteria version</button>
          </div>}
          <label>Type your account name to confirm
            <input value={signerName} onChange={e => setSignerName(e.target.value)} placeholder="Your authenticated account name" style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 8 }} />
          </label>
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {(['SCOPE', 'ACCEPTANCE_CRITERIA'] as const).map(type => {
              const isScope = type === 'SCOPE';
              const version = isScope ? room.scope.version : room.acceptance.version;
              const status = isScope ? room.scope.status : room.acceptance.status;
              const pending = status === 'PENDING_SIGNATURE';
              const alreadyAccepted = acceptedByViewer(type, version);
              return <div key={type} style={{ border: '1px solid #334155', borderRadius: 8, padding: 10 }}>
                <strong>{isScope ? 'Scope' : 'Acceptance criteria'} · v{version || '—'}</strong>
                <p style={muted}>{status.replaceAll('_', ' ')}{alreadyAccepted ? ' · Your acceptance is recorded' : ''}</p>
                {pending && !alreadyAccepted && (room.viewer.isBuyer || room.viewer.isVendor) &&
                  <button disabled={actionBusy || signerName.trim().length < 2} onClick={() => performRoomAction('/agreements/' + type + '/accept', { accepted: true, signerName })} style={{ padding: 9, borderRadius: 8 }}>I agree to this exact version</button>}
              </div>;
            })}
          </div>
          {room.agreements.length > 0 && <div style={{ marginTop: 16 }}>
            <h3 style={{ fontSize: 15 }}>Recorded agreement evidence</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              {room.agreements.map(a => <div key={a.id} style={{ border: '1px solid #334155', borderRadius: 8, padding: 10 }}>
                <strong>{a.documentType.replaceAll('_', ' ')} · {a.partyRole} · v{a.documentVersion}</strong>
                <p style={muted}>Accepted by {a.signerName} · {new Date(a.acceptedAt).toLocaleString()}</p>
                <p style={muted}>Document SHA-256: {a.documentHash.slice(0, 16)}… · Vendor terms v{a.legalTextVersion} · Terms SHA-256: {a.legalTextHash.slice(0, 16)}…</p>
              </div>)}
            </div>
          </div>}
          {actionMessage && <p role="status" style={muted}>{actionMessage}</p>}
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Dataset delivery</h2>
          <button type="button" disabled aria-disabled="true" style={{ width: '100%', padding: '12px 16px', borderRadius: 8, border: '1px solid #475569', background: '#263449', color: '#9aabc2', fontWeight: 800, cursor: 'not-allowed' }}>
            Download Full Dataset / Access API — Locked
          </button>
          <p style={muted}>Delivery remains disabled in this screen until the signed-scope, acceptance, payment, and server-side entitlement workflow is fully wired and verified. A displayed PASS alone never grants access.</p>
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>Dataset preview</h2>
          <p style={muted}>{room.preview.available ? 'An approved preview is available.' : room.preview.reason}</p>
          <p style={muted}>No full dataset content is exposed in this preview area.</p>
        </section>

        {room.branding.legalText && <section style={{ ...panel, borderLeft: `4px solid ${brandColor}` }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Vendor terms / NDA</h2>
          <p style={muted}>Version {room.branding.legalTextVersion}. Displayed for review; this screen does not record legal acceptance or constitute an electronic signature.</p>
          <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{room.branding.legalText}</div>
        </section>}

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Evidence & audit trail</h2>
          {room.auditEvents.length === 0 ? <p style={muted}>No events recorded yet.</p> : <ul style={muted}>{room.auditEvents.map(event => <li key={event.id}>{event.eventType.replaceAll('_', ' ')} · {event.outcome} · {new Date(event.createdAt).toLocaleString()}</li>)}</ul>}
        </section>
      </>}
    </div>
  </main>;
}
