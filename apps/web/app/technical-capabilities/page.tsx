'use client';

import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Capability = {
  id: string;
  name: string;
  mission: string;
  skills: readonly string[];
  workProducts: readonly string[];
  evidenceToVerify: readonly string[];
  qualityGates: readonly string[];
  boundaries: readonly string[];
  capabilityStatus: string;
  executionMode: string;
  humanPartnerRequired: boolean;
};

type FrameworkResponse = {
  technicalCapabilityFramework?: Capability[];
  technicalCapabilityDisclosure?: { status?: string; executionMode?: string; note?: string };
};

const palette = { background: '#07111f', panel: '#101f32', border: '#263a50', text: '#e5edf7', muted: '#9fb3c8', accent: '#67e8f9' };

export default function TechnicalCapabilitiesPage() {
  const [data, setData] = useState<FrameworkResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const token = localStorage.getItem('auth_token');
        if (!token) throw new Error('Sign in with a seller or administrator account to view the capability framework.');
        const response = await fetch(`${API}/agents/catalog`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Unable to load the technical capability framework.');
        if (alive) setData(result);
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : 'Unable to load capability data.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, []);

  const capabilities = data?.technicalCapabilityFramework || [];
  const disclosure = data?.technicalCapabilityDisclosure;

  return (
    <main style={{ minHeight: '100vh', background: palette.background, color: palette.text, padding: '28px 18px 64px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <a href="/agent-factory" style={{ color: palette.accent, textDecoration: 'none' }}>← Back to Production Factory</a>
        <header style={{ padding: '26px 0 22px' }}>
          <div style={{ color: palette.accent, fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>PROJECT EVERYTHING / GLOBAL GRAIN OF SAND</div>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 48px)', lineHeight: 1.08, margin: '12px 0' }}>Technical Capability Framework</h1>
          <p style={{ color: palette.muted, fontSize: 16, lineHeight: 1.65, maxWidth: 850 }}>Seven specialist divisions define the skills, deliverables, evidence requirements, and quality gates used to match work to the right AI workflow and qualified human delivery partners.</p>
        </header>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 22 }}>
          {[
            ['Specialist divisions', loading ? '…' : String(capabilities.length), 'Configured capability profiles'],
            ['Evidence standard', 'Required', 'Named people, work samples, references, and credentials where required'],
            ['Execution mode', 'Draft and review', 'No claim of autonomous professional delivery'],
          ].map(([label, value, note]) => <article key={label} style={{ background: palette.panel, border: `1px solid ${palette.border}`, borderRadius: 13, padding: 16 }}>
            <div style={{ color: palette.muted, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</div>
            <div style={{ fontSize: 23, fontWeight: 800, margin: '8px 0' }}>{value}</div>
            <div style={{ color: palette.muted, fontSize: 12, lineHeight: 1.5 }}>{note}</div>
          </article>)}
        </section>

        {loading && <p style={{ color: palette.muted }}>Loading the live capability framework…</p>}
        {error && <p role="alert" style={{ color: '#fca5a5', background: '#351b27', borderRadius: 10, padding: 13 }}>{error}</p>}

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
          {capabilities.map((item, index) => <article key={item.id} style={{ background: palette.panel, border: `1px solid ${palette.border}`, borderRadius: 15, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
              <span style={{ color: palette.accent, fontSize: 11, fontWeight: 800 }}>DIVISION {String(index + 1).padStart(2, '0')}</span>
              <span style={{ color: '#fcd34d', fontSize: 10, fontWeight: 700, textAlign: 'right' }}>{item.capabilityStatus.replaceAll('_', ' ')}</span>
            </div>
            <h2 style={{ fontSize: 20, margin: '12px 0 7px' }}>{item.name}</h2>
            <p style={{ color: palette.muted, fontSize: 13, lineHeight: 1.55 }}>{item.mission}</p>
            <h3 style={{ fontSize: 13, margin: '16px 0 7px' }}>Skills covered</h3>
            <ul style={{ color: palette.text, fontSize: 12, lineHeight: 1.8, paddingLeft: 18 }}>{item.skills.map(skill => <li key={skill}>{skill}</li>)}</ul>
            <h3 style={{ fontSize: 13, margin: '16px 0 7px' }}>Expected work products</h3>
            <ul style={{ color: palette.text, fontSize: 12, lineHeight: 1.8, paddingLeft: 18 }}>{item.workProducts.map(value => <li key={value}>{value}</li>)}</ul>
            <h3 style={{ fontSize: 13, margin: '16px 0 7px' }}>Evidence to verify before bidding</h3>
            <ul style={{ color: palette.muted, fontSize: 12, lineHeight: 1.8, paddingLeft: 18 }}>{item.evidenceToVerify.map(value => <li key={value}>{value}</li>)}</ul>
            <h3 style={{ fontSize: 13, margin: '16px 0 7px' }}>Quality gates</h3>
            <ul style={{ color: palette.muted, fontSize: 12, lineHeight: 1.8, paddingLeft: 18 }}>{item.qualityGates.map(value => <li key={value}>{value}</li>)}</ul>
            <div style={{ borderTop: `1px solid ${palette.border}`, marginTop: 15, paddingTop: 12 }}>
              <div style={{ color: item.humanPartnerRequired ? '#fcd34d' : '#86efac', fontSize: 11, fontWeight: 800 }}>{item.humanPartnerRequired ? 'Qualified human partner required for professional delivery' : 'Human review still required for customer acceptance'}</div>
              {item.boundaries.map(value => <p key={value} style={{ color: palette.muted, fontSize: 11, lineHeight: 1.5, margin: '7px 0 0' }}>{value}</p>)}
            </div>
          </article>)}
        </section>

        {disclosure?.note && <section style={{ marginTop: 22, border: `1px solid ${palette.border}`, borderRadius: 12, padding: 16, color: palette.muted, fontSize: 12, lineHeight: 1.65 }}>
          <strong style={{ color: palette.text }}>Capability disclosure</strong>
          <p style={{ marginBottom: 0 }}>{disclosure.note}</p>
        </section>}
        {!loading && !error && capabilities.length === 0 && <p style={{ color: palette.muted }}>No technical capability profiles are currently exposed by the API.</p>}
      </div>
    </main>
  );
}
