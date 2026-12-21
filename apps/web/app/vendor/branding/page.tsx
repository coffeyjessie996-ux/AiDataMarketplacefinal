'use client';

import { useEffect, useState, type FormEvent } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const panel: React.CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 14 };
const input: React.CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 7, padding: 11, borderRadius: 8, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const muted: React.CSSProperties = { color: '#9aabc2', fontSize: 13, lineHeight: 1.55 };

export default function VendorBrandingPage() {
  const [brandColor, setBrandColor] = useState('#1F2937');
  const [legalText, setLegalText] = useState('');
  const [version, setVersion] = useState(1);
  const [logoConfigured, setLogoConfigured] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [previewRoomId, setPreviewRoomId] = useState('');
  const [previewSchema, setPreviewSchema] = useState('[{\"name\":\"field_name\",\"type\":\"string\",\"description\":\"Description\"}]');
  const [previewRows, setPreviewRows] = useState('[{\"field_name\":\"sanitized value\"}]');
  const [previewSourceEvidence, setPreviewSourceEvidence] = useState('');
  const [previewPiiReview, setPreviewPiiReview] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);

  async function load() {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with a vendor account.');
    const response = await fetch(`${API}/buyer-deal-rooms/vendor/branding`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to load organization branding.');
    setBrandColor(data.branding.brandColor || '#1F2937');
    setLegalText(data.branding.legalText || '');
    setVersion(data.branding.legalTextVersion || 1);
    setLogoConfigured(Boolean(data.branding.logoObjectKey));
    setLogoUrl(data.branding.logoUrl || '');
  }

  useEffect(() => { void load().catch(e => setError(e instanceof Error ? e.message : 'Unable to load branding.')); }, []);

  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in with a vendor account.');
      const response = await fetch(`${API}/buyer-deal-rooms/vendor/branding`, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandColor, legalText }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save branding.');
      setVersion(data.branding.legalTextVersion);
      setLogoConfigured(Boolean(data.branding.logoObjectKey));
      setNotice('Organization branding saved. Existing legal text is versioned; buyer rooms display the current saved version.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save branding.'); }
    finally { setBusy(false); }
  }


  async function uploadLogo(file?: File) {
    if (!file) return;
    setLogoBusy(true); setError(''); setNotice('');
    try {
      const allowed = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowed.includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP image.');
      if (file.size < 1 || file.size > 1024 * 1024) throw new Error('Logo must be no larger than 1 MB.');
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in with a vendor account.');
      const prepare = await fetch(`${API}/buyer-deal-rooms/vendor/branding/logo/upload-url`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ contentType: file.type }),
      });
      const prepared = await prepare.json().catch(() => ({}));
      if (!prepare.ok) throw new Error(prepared.error || 'Unable to prepare secure upload.');
      const upload = await fetch(prepared.signedUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!upload.ok) throw new Error('Private storage rejected the logo upload.');
      const complete = await fetch(`${API}/buyer-deal-rooms/vendor/branding/logo/complete`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ objectKey: prepared.objectKey }),
      });
      const completed = await complete.json().catch(() => ({}));
      if (!complete.ok) throw new Error(completed.error || 'Unable to verify the uploaded logo.');
      await load();
      setNotice('Logo uploaded to private vendor storage. Buyer rooms receive short-lived signed viewing links.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Logo upload failed.'); }
    finally { setLogoBusy(false); }
  }

  async function submitPreview(event: FormEvent) {
    event.preventDefault(); setPreviewBusy(true); setPreviewNotice('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in with a vendor account.');
      if (!previewRoomId.trim()) throw new Error('Enter the Buyer Deal Room ID.');
      const response = await fetch(`${API}/buyer-deal-rooms/${encodeURIComponent(previewRoomId.trim())}/preview`, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ schema: JSON.parse(previewSchema), rows: JSON.parse(previewRows), sourceEvidence: previewSourceEvidence, piiReview: previewPiiReview }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Preview submission failed.');
      setPreviewNotice(`Preview version ${data.version} submitted for independent review. It is not visible to buyers until an administrator approves it.`);
    } catch (e) { setPreviewNotice(e instanceof Error ? e.message : 'Preview submission failed.'); }
    finally { setPreviewBusy(false); }
  }

  return <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '24px 16px', fontFamily: 'Arial, sans-serif' }}>
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <a href="/dashboard" style={{ color: '#93c5fd' }}>← Dashboard</a>
      <header style={{ margin: '18px 0' }}><p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 800, letterSpacing: 1.2 }}>PROJECT EVERYTHING · VENDOR WORKSPACE</p><h1 style={{ fontSize: 30, margin: '6px 0' }}>Organization branding</h1><p style={muted}>Set the visual identity and legal text displayed in your buyer deal rooms.</p></header>
      {error && <div role="alert" style={{ ...panel, borderColor: '#9f4545', color: '#fecaca' }}>{error}</div>}
      {notice && <div role="status" style={{ ...panel, borderColor: '#2563eb', color: '#bfdbfe' }}>{notice}</div>}

      <section style={panel}>
        <h2 style={{ marginTop: 0, fontSize: 19 }}>Sanitized dataset preview submission</h2>
        <p style={muted}>Submit no more than five sanitized rows for a specific Buyer Deal Room. Do not include personal, confidential, licensed-restricted, or sensitive data. Submission is not buyer-visible until an administrator reviews source rights and privacy.</p>
        {previewNotice && <p role="status" style={muted}>{previewNotice}</p>}
        <form onSubmit={submitPreview}>
          <label style={muted}>Buyer Deal Room ID<input value={previewRoomId} onChange={e => setPreviewRoomId(e.target.value)} style={input} required /></label>
          <label style={muted}>Schema JSON<input value={previewSchema} onChange={e => setPreviewSchema(e.target.value)} style={input} required /></label>
          <label style={muted}>Sample rows JSON (maximum five)<textarea value={previewRows} onChange={e => setPreviewRows(e.target.value)} rows={5} style={input} required /></label>
          <label style={muted}>Source and reuse-rights evidence<textarea value={previewSourceEvidence} onChange={e => setPreviewSourceEvidence(e.target.value)} rows={3} style={input} required /></label>
          <label style={muted}>Privacy / PII review performed<textarea value={previewPiiReview} onChange={e => setPreviewPiiReview(e.target.value)} rows={3} style={input} required /></label>
          <button type="submit" disabled={previewBusy} style={{ padding: '10px 14px', borderRadius: 8, background: brandColor, color: '#fff', border: 0 }}>{previewBusy ? 'Submitting…' : 'Submit preview for review'}</button>
        </form>
      </section>
      <form onSubmit={save}>
        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Brand color</h2>
          <label style={muted}>Hex color<input type="color" value={brandColor} onChange={e => setBrandColor(e.target.value.toUpperCase())} style={{ ...input, height: 48, padding: 4 }} /></label>
          <p style={muted}>Saved color: <code>{brandColor}</code>. Buyer Deal Rooms use this as the vendor accent color.</p>
          <div style={{ borderTop: `5px solid ${brandColor}`, background: '#0b1423', borderRadius: 8, padding: 14 }}>Buyer room brand preview</div>
        </section>
        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Legal / NDA text</h2>
          <label style={muted}>Text shown in buyer rooms<textarea value={legalText} onChange={e => setLegalText(e.target.value)} maxLength={12000} rows={9} style={{ ...input, resize: 'vertical' }} placeholder="Enter your vendor terms or NDA text for buyer review." /></label>
          <p style={muted}>Current text version: {version}. A text change increments the version. Buyer/vendor confirmation records are separately versioned and hashed; they are auditable assent records, not certified e-signatures. Have legal text reviewed before use.</p>
        </section>
        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Company logo</h2>
          <p style={muted}>{logoConfigured ? 'A private vendor logo is configured.' : 'No logo is configured.'} PNG, JPEG, and WebP only; maximum 1 MB. Uploads use a vendor-scoped, short-lived signed URL and remain in a private bucket.</p>
          {logoUrl && <img src={logoUrl} alt="Current organization logo" style={{ display: 'block', maxWidth: 220, maxHeight: 100, objectFit: 'contain', marginBottom: 12, background: '#fff', borderRadius: 8, padding: 8 }} />}
          <label style={{ ...muted, display: 'block' }}>Upload organization logo
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={logoBusy} onChange={e => { void uploadLogo(e.target.files?.[0]); e.currentTarget.value = ''; }} style={{ ...input }} />
          </label>
          {logoBusy && <p role="status" style={muted}>Uploading and verifying private logo…</p>}
        </section>
        <button type="submit" disabled={busy} style={{ padding: '11px 16px', borderRadius: 8, background: brandColor, color: '#fff', border: 0, fontWeight: 800, cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save organization branding'}</button>
      </form>
    </div>
  </main>;
}
