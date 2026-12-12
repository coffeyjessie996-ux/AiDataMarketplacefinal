'use client';

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import AgentWorkspaceNav from '../agents/AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Entitlement = {
  id: string; datasetId: string; status: string; planCode?: string;
  monthlyRequestLimit: number; monthlyRecordLimit: number; requestsPerMinute: number;
  expiresAt?: string | null;
};
type Credential = {
  id: string; name: string; keyPrefix: string; status: string;
  lastUsedAt?: string | null; createdAt: string; entitlements: Entitlement[];
};
type UsageEntitlement = Entitlement & {
  usageLedger?: { requestCount: number; recordsServed: number } | null;
  usageStatement?: { requestsUsed: number; recordsServed: number; status: string; amountCents: number | null } | null;
};
type UsageCredential = { id: string; name: string; keyPrefix: string; status: string; entitlements: UsageEntitlement[] };
type Usage = { periodStart: string; periodEnd: string; credentials: UsageCredential[]; billingNote: string };

const panel: CSSProperties = { background: '#101a2b', border: '1px solid #334155', borderRadius: 12, padding: 18, marginBottom: 16 };
const field: CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 6, padding: 10, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const primary: CSSProperties = { border: 0, borderRadius: 7, padding: '10px 14px', background: '#1d4ed8', color: 'white', fontWeight: 700, cursor: 'pointer' };
const secondary: CSSProperties = { border: '1px solid #475569', borderRadius: 7, padding: '9px 12px', background: '#1e293b', color: '#e2e8f0', cursor: 'pointer' };
const muted: CSSProperties = { color: '#94a3b8', fontSize: 13, lineHeight: 1.5 };
const moneyOrDash = (value: number | null | undefined) => value == null ? 'Not priced' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value / 100);

export default function ApiAccessPage() {
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [name, setName] = useState('Production integration');
  const [datasetId, setDatasetId] = useState('');
  const [selectedCredentialId, setSelectedCredentialId] = useState('');
  const [newKey, setNewKey] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in to manage buyer API access.');
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    try {
      const auth = headers();
      const [credentialResponse, usageResponse] = await Promise.all([
        fetch(`${API}/api-access/credentials`, { headers: auth, cache: 'no-store' }),
        fetch(`${API}/api-access/usage`, { headers: auth, cache: 'no-store' }),
      ]);
      const credentialData = await credentialResponse.json().catch(() => ({}));
      const usageData = await usageResponse.json().catch(() => ({}));
      if (!credentialResponse.ok) throw new Error(credentialData.error || 'Unable to load API credentials.');
      if (!usageResponse.ok) throw new Error(usageData.error || 'Unable to load API usage.');
      const list = Array.isArray(credentialData.credentials) ? credentialData.credentials : [];
      setCredentials(list);
      setUsage(usageData as Usage);
      setSelectedCredentialId(current => current || list.find((item: Credential) => item.status === 'ACTIVE')?.id || '');
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load API access.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createCredential(event: FormEvent) {
    event.preventDefault();
    setBusy('create'); setError(''); setNotice(''); setNewKey('');
    try {
      const response = await fetch(`${API}/api-access/credentials`, {
        method: 'POST', headers: headers(), body: JSON.stringify({ name }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to create API key.');
      setNewKey(data.apiKey);
      setNotice('API key created. Copy it now; the secret is displayed only once.');
      await load();
      setSelectedCredentialId(data.credential.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to create API key.'); }
    finally { setBusy(''); }
  }

  async function enableDataset(event: FormEvent) {
    event.preventDefault();
    if (!selectedCredentialId || !datasetId.trim()) return;
    setBusy('entitlement'); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/api-access/credentials/${encodeURIComponent(selectedCredentialId)}/entitlements/${encodeURIComponent(datasetId.trim())}`, {
        method: 'POST', headers: headers(), body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to enable dataset access.');
      setNotice(data.note || 'Dataset entitlement enabled.');
      setDatasetId('');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to enable dataset access.'); }
    finally { setBusy(''); }
  }

  async function revoke(id: string) {
    if (!window.confirm('Revoke this API key? Integrations using it will stop working.')) return;
    setBusy(id); setError(''); setNotice('');
    try {
      const response = await fetch(`${API}/api-access/credentials/${encodeURIComponent(id)}`, { method: 'DELETE', headers: headers() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to revoke API key.');
      setNotice('API key revoked.');
      if (selectedCredentialId === id) setSelectedCredentialId('');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to revoke API key.'); }
    finally { setBusy(''); }
  }

  const allUsage = usage?.credentials.flatMap(credential => credential.entitlements.map(entitlement => ({
    credentialName: credential.name, credentialPrefix: credential.keyPrefix, ...entitlement,
  }))) ?? [];

  return (
    <main style={{ minHeight: '100vh', background: '#0b1220', color: '#e5edf8', padding: '28px 18px', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 20 }}>
          <p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 700, letterSpacing: 1.2 }}>PROJECT EVERYTHING · BUYER DEVELOPER TOOLS</p>
          <h1 style={{ fontSize: 30, margin: '6px 0 8px' }}>API access & usage</h1>
          <p style={muted}>Create and revoke API credentials, grant eligible dataset access, and inspect monthly request usage. API secrets are shown once and stored only as hashes.</p>
        </header>

        {error && <div role="alert" style={{ ...panel, borderColor: '#b45353', color: '#fecaca' }}>{error}</div>}
        {notice && <div role="status" style={{ ...panel, borderColor: '#3b82f6', color: '#bfdbfe' }}>{notice}</div>}

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Create an API key</h2>
          <form onSubmit={createCredential} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ flex: '1 1 260px', fontSize: 13, color: '#cbd5e1' }}>Credential name
              <input value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={80} required style={field} />
            </label>
            <button type="submit" disabled={busy !== '' || name.trim().length < 2} style={primary}>{busy === 'create' ? 'Creating…' : 'Create key'}</button>
          </form>
          {newKey && <div style={{ marginTop: 16, padding: 14, background: '#071b2a', border: '1px solid #2563eb', borderRadius: 8 }}>
            <strong style={{ color: '#bfdbfe' }}>Copy your new secret now</strong>
            <code style={{ display: 'block', overflowWrap: 'anywhere', padding: 10, margin: '8px 0', background: '#020617', borderRadius: 6 }}>{newKey}</code>
            <button type="button" style={secondary} onClick={() => { void navigator.clipboard.writeText(newKey).then(() => setNotice('API key copied to clipboard.')).catch(() => setError('Clipboard unavailable; select and copy the key manually.')); }}>Copy key</button>
            <p style={muted}>This secret will not be shown again. Store it in your server-side secret manager; never put it in browser code, public repositories, or a NEXT_PUBLIC_ environment variable.</p>
          </div>}
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Enable access to a dataset</h2>
          <p style={muted}>Use a dataset ID from a published product. The server checks ownership or a recorded paid order/active subscription, plus the product quality, governance, and source-rights gates. A PAID database status is not independent proof of processor settlement.</p>
          <form onSubmit={enableDataset} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, alignItems: 'end' }}>
            <label style={{ fontSize: 13, color: '#cbd5e1' }}>API credential
              <select value={selectedCredentialId} onChange={event => setSelectedCredentialId(event.target.value)} required style={field}>
                <option value="">Choose an active key</option>
                {credentials.filter(item => item.status === 'ACTIVE').map(item => <option key={item.id} value={item.id}>{item.name} · {item.keyPrefix}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 13, color: '#cbd5e1' }}>Dataset ID
              <input value={datasetId} onChange={event => setDatasetId(event.target.value)} required placeholder="Paste published dataset ID" style={field} />
            </label>
            <button type="submit" disabled={busy !== '' || !selectedCredentialId || !datasetId.trim()} style={primary}>{busy === 'entitlement' ? 'Checking…' : 'Check & enable'}</button>
          </form>
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Your credentials</h2>
          {credentials.length === 0 ? <p style={muted}>No API keys have been created for this account.</p> : <div style={{ display: 'grid', gap: 10 }}>
            {credentials.map(item => <article key={item.id} style={{ padding: 13, borderRadius: 8, background: '#17263a', border: '1px solid #334155' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <div><strong>{item.name}</strong><div style={muted}><code>{item.keyPrefix}…</code> · {item.status} · {item.entitlements.length} entitlement(s)</div></div>
                {item.status === 'ACTIVE' && <button type="button" disabled={busy !== ''} style={secondary} onClick={() => void revoke(item.id)}>{busy === item.id ? 'Revoking…' : 'Revoke key'}</button>}
              </div>
              {item.entitlements.length > 0 && <ul style={{ ...muted, marginBottom: 0 }}>{item.entitlements.map(entitlement => <li key={entitlement.id}>Dataset <code>{entitlement.datasetId}</code> · {entitlement.status} · {entitlement.monthlyRequestLimit.toLocaleString()} requests / month · {entitlement.monthlyRecordLimit.toLocaleString()} records / month · {entitlement.requestsPerMinute}/min</li>)}</ul>}
            </article>)}
          </div>}
        </section>

        <section style={panel}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Usage this month</h2>
          {usage && <p style={muted}>{new Date(usage.periodStart).toLocaleDateString()} – {new Date(usage.periodEnd).toLocaleDateString()}</p>}
          {allUsage.length === 0 ? <p style={muted}>No dataset entitlements or metered usage yet.</p> : <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr>{['Credential', 'Dataset', 'Requests', 'Records', 'Request cap', 'Record cap', 'Statement'].map(label => <th key={label} style={{ textAlign: 'left', padding: 9, borderBottom: '1px solid #475569', color: '#bfdbfe' }}>{label}</th>)}</tr></thead>
              <tbody>{allUsage.map((item, index) => <tr key={`${item.id}-${index}`}>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{item.credentialName}</td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}><code>{item.datasetId}</code></td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{(item.usageLedger?.requestCount ?? item.usageStatement?.requestsUsed ?? 0).toLocaleString()}</td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{(item.usageLedger?.recordsServed ?? item.usageStatement?.recordsServed ?? 0).toLocaleString()}</td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{item.monthlyRequestLimit.toLocaleString()}</td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{item.monthlyRecordLimit.toLocaleString()}</td>
                <td style={{ padding: 9, borderBottom: '1px solid #26364d' }}>{item.usageStatement?.status ?? 'No statement'} · {moneyOrDash(item.usageStatement?.amountCents)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          <p style={{ ...muted, marginBottom: 0 }}>{usage?.billingNote || 'Usage is metered against hard quotas. Overage billing is not enabled.'}</p>
        </section>

        <section style={{ ...panel, borderColor: '#475569' }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Integration notes</h2>
          <ul style={muted}>
            <li>Call the data endpoint from your server using <code>x-api-key</code>; do not expose keys in client-side code.</li>
            <li>Endpoint: <code>GET /api-access/v1/datasets/&lt;datasetId&gt;</code>.</li>
            <li>Current delivery adapter supports only the reviewed NWS forecast product; other verticals need their own approved source adapter.</li>
            <li>Default starter quotas are hard limits. There is no automatic overage invoice or usage charge; statements remain unpriced.</li>
            <li>Creating credentials does not create a paid subscription or guarantee a dataset entitlement.</li>
          </ul>
        </section>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" style={secondary} disabled={busy !== ''} onClick={() => void load()}>Refresh usage</button>
          <a href="/global-grain" style={{ color: '#93c5fd', alignSelf: 'center' }}>Explore data products →</a>
        </div>
      </div>
    </main>
  );
}
