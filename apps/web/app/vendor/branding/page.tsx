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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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

  return <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '24px 16px', fontFamily: 'Arial, sans-serif' }}>
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <a href="/dashboard" style={{ color: '#93c5fd' }}>← Dashboard</a>
      <header style={{ margin: '18px 0' }}><p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 800, letterSpacing: 1.2 }}>PROJECT EVERYTHING · VENDOR WORKSPACE</p><h1 style={{ fontSize: 30, margin: '6px 0' }}>Organization branding</h1><p style={muted}>Set the visual identity and legal text displayed in your buyer deal rooms.</p></header>
      {error && <div role="alert" style={{ ...panel, borderColor: '#9f4545', color: '#fecaca' }}>{error}</div>}
      {notice && <div role="status" style={{ ...panel, borderColor: '#2563eb', color: '#bfdbfe' }}>{notice}</div>}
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
          <p style={muted}>Current text version: {version}. A text change increments the version. This feature displays terms only; electronic signature and affirmative acceptance capture are not yet implemented. Have legal text reviewed before using it as a binding agreement.</p>
        </section>
        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Company logo</h2>
          <p style={muted}>{logoConfigured ? 'A logo storage reference is configured.' : 'No logo is configured.'} Secure logo upload and signed image delivery are still being implemented. A local file cannot be saved as a public logo until vendor-scoped storage and validation are complete.</p>
          <button type="button" disabled style={{ padding: '10px 14px', borderRadius: 8, background: '#263449', color: '#9aabc2', border: '1px solid #475569' }}>Logo upload not enabled yet</button>
        </section>
        <button type="submit" disabled={busy} style={{ padding: '11px 16px', borderRadius: 8, background: brandColor, color: '#fff', border: 0, fontWeight: 800, cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save organization branding'}</button>
      </form>
    </div>
  </main>;
}
