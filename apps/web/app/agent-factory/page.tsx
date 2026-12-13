'use client';

import { useEffect, useMemo, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type SkillProfile = {
  serviceType: string;
  team: string;
  capabilities?: string[];
  workflow?: string[];
  qualityChecks?: string[];
  executionMode?: string;
  capabilityStatus?: string;
  restrictions?: string[];
};

type Catalog = {
  workSkillProfiles?: SkillProfile[];
  capabilityDisclosure?: {
    configuredProfiles?: number;
    status?: string;
    executionMode?: string;
    note?: string;
  };
  executiveCouncil?: Array<{ id: string; title: string; mandate: string; authority: string }>;
  specialistTeams?: Array<{ id: string; name: string; mission: string; skills: string[] }>;
};

const divisions = [
  { name: 'AI Agent Factory', status: 'First build priority', detail: 'Design, test, package, license, and maintain specialized business agents.', items: ['Sales and lead research', 'Spreadsheet and data cleanup', 'Grant opportunity research', 'Inventory and scheduling', 'Defensive security review', 'Customer support', 'Research and analytics'] },
  { name: 'Cartoon & Animation Studio', status: 'Production blueprint', detail: 'Original characters, short episodes, story worlds, books, and licensing-ready assets.', items: ['Character bible', 'Short-form episodes', 'Storyboards', 'Children’s story adaptations'] },
  { name: 'Music & Audio Studio', status: 'Production blueprint', detail: 'Original music, ambient tracks, sound effects, jingles, and creator audio packs.', items: ['Instrumental catalog', 'Sound-effect packs', 'Original jingles', 'Licensing metadata'] },
  { name: 'Writing & Publishing', status: 'Production blueprint', detail: 'Original poetry, stories, ebooks, journals, and commissioned writing.', items: ['Poetry collections', 'Short stories', 'Ebooks and journals', 'Editorial services'] },
  { name: 'Digital Art Factory', status: 'Production blueprint', detail: 'Original illustrations, stock assets, backgrounds, icons, and printable artwork.', items: ['Illustration collections', 'Stock-ready assets', 'Printable designs', 'Commercial license records'] },
  { name: 'Short-Video Network', status: 'Production blueprint', detail: 'Original shorts, educational clips, cartoon episodes, and repeatable channel formats.', items: ['Vertical video series', 'Educational clips', 'Character-led stories', 'Channel publishing kits'] },
  { name: 'Digital Product Factory', status: 'Build from existing platform', detail: 'Reusable spreadsheets, planners, templates, operating kits, and reports.', items: ['Excel and operations templates', 'Business forms and SOPs', 'Planners and calendars', 'Research and workflow kits'] },
  { name: 'Data & Intelligence Marketplace', status: 'Existing production foundation', detail: 'Properly sourced data products, weather intelligence, procurement research, and supplier intelligence.', items: ['Weather and geographic intelligence', 'Grant and procurement monitoring', 'Supplier and permit research', 'Licensed data feeds'] },
  { name: 'Global Buyer–Seller Network', status: 'Existing foundation; expand carefully', detail: 'Discover, verify, match, and coordinate consent-based buyer and seller opportunities.', items: ['Buyer demand verification', 'Supplier authority checks', 'Opt-in introductions', 'Deal and commission audit'] },
  { name: 'Contract & Service Delivery', status: 'Existing workforce foundation', detail: 'Match eligible paid work to proven delivery skills and quality-controlled workflows.', items: ['Research and data labeling', 'Spreadsheet and operations support', 'Scoped software and QA work', 'Proposal and deliverable preparation'] },
];

const starterProducts = [
  { id: 'B2B_LEAD_RESEARCH', name: 'Lead Research Agent', buyer: 'Small businesses and sales teams', outcome: 'Evidence-backed company research, fit scoring, and prospect briefs.', boundary: 'Research only; buyer intent and permission to contact must be verified separately.' },
  { id: 'SPREADSHEET_AUTOMATION', name: 'Spreadsheet Operations Agent', buyer: 'Operations and administration teams', outcome: 'CSV cleanup plans, Excel formulas, validation checks, and repeatable reports.', boundary: 'Requires customer-supplied files and authorized tools for direct file changes.' },
  { id: 'GRANT_RESEARCH', name: 'Grant Research Agent', buyer: 'Nonprofits and grant consultants', outcome: 'Opportunity summaries, deadline tracking, and eligibility question lists.', boundary: 'Does not certify eligibility or submit applications.' },
  { id: 'OPERATIONS_ANALYSIS', name: 'Inventory & Scheduling Agent', buyer: 'Warehouses and field operations', outcome: 'Materials tracking, location summaries, scheduling analysis, and SOP drafts.', boundary: 'No control of machinery, physical inventory, or staff decisions.' },
  { id: 'CYBERSECURITY_REVIEW', name: 'Defensive Security Review Agent', buyer: 'Website owners and developers', outcome: 'Authorized code/configuration reviews and responsible disclosure report drafts.', boundary: 'No third-party testing without exact written authorization and program scope.' },
  { id: 'CUSTOMER_SUPPORT_DRAFTS', name: 'Customer Support Agent', buyer: 'Service businesses and online stores', outcome: 'Ticket classification, FAQ drafts, and response suggestions.', boundary: 'No autonomous refunds, account changes, or customer messages.' },
  { id: 'BUSINESS_INTELLIGENCE', name: 'Business Intelligence Agent', buyer: 'Small and mid-sized businesses', outcome: 'KPI summaries, trend analysis, and decision-ready reports.', boundary: 'Uses supplied data; no invented metrics or unsupported causal claims.' },
  { id: 'CONTENT_WRITING', name: 'Creative Content Agent', buyer: 'Creators and marketing teams', outcome: 'Original scripts, product copy, poetry, and editorial drafts.', boundary: 'Original work only; no impersonation or unlicensed copying.' },
];

function titleCase(value: string) {
  return value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AgentFactoryPage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [activeDivision, setActiveDivision] = useState('All');
  const [showConfiguredSkills, setShowConfiguredSkills] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
        if (!token) throw new Error('Sign in with a seller or administrator account to view the live agent catalog.');
        const response = await fetch(`${API}/agents/catalog`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'The live agent catalog could not be loaded.');
        if (alive) setCatalog(data);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to load the agent catalog.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    return () => { alive = false; };
  }, []);

  const profiles = catalog?.workSkillProfiles || [];
  const configuredCount = profiles.length;
  const filteredProducts = useMemo(() => starterProducts.filter((item) => {
    const haystack = `${item.name} ${item.buyer} ${item.outcome} ${item.id}`.toLowerCase();
    return haystack.includes(query.toLowerCase());
  }), [query]);
  const filteredDivisions = activeDivision === 'All' ? divisions : divisions.filter((item) => item.name === activeDivision);

  return (
    <main style={{ minHeight: '100vh', background: '#07111f', color: '#e5edf7', padding: '28px 18px 64px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <a href="/dashboard" style={{ color: '#7dd3fc', textDecoration: 'none' }}>← Back to dashboard</a>
        <header style={{ padding: '28px 0 24px' }}>
          <div style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>Project EVERYTHING / Global Grain of Sand</div>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 52px)', lineHeight: 1.05, margin: '12px 0' }}>The Production Factory</h1>
          <p style={{ color: '#a9bbcf', fontSize: 17, maxWidth: 820, lineHeight: 1.65, margin: 0 }}>
            One operating platform for data products, specialized AI agents, creative assets, digital products, services, and consent-based buyer–seller matching.
          </p>
        </header>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 26 }}>
          {[
            ['Configured skill profiles', loading ? '…' : String(configuredCount), 'Existing task profiles; not independently certified agents'],
            ['Starter agent products', String(starterProducts.length), 'Product concepts for buyer validation and packaging'],
            ['Business divisions', String(divisions.length), 'One shared catalog and operating model'],
            ['Cleared revenue', 'Verify in finance ledger', 'No forecast or listing is counted as cash received'],
          ].map(([label, value, note]) => (
            <article key={label} style={{ background: '#101f32', border: '1px solid #263a50', borderRadius: 14, padding: 17 }}>
              <div style={{ color: '#91a7bf', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
              <div style={{ fontSize: 23, fontWeight: 800, margin: '8px 0' }}>{value}</div>
              <div style={{ color: '#91a7bf', fontSize: 12, lineHeight: 1.45 }}>{note}</div>
            </article>
          ))}
        </section>

        <section style={{ background: 'linear-gradient(135deg, #102a43, #13233b)', border: '1px solid #28506b', borderRadius: 18, padding: 22, marginBottom: 28 }}>
          <div style={{ color: '#67e8f9', fontWeight: 800, fontSize: 12, letterSpacing: 1.5 }}>THE AGENT FACTORY LOOP</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginTop: 15 }}>
            {['Find buyer demand', 'Design the agent', 'Build the workflow', 'Test and score', 'Package and license', 'Sell and support', 'Improve from results'].map((step, index) => (
              <div key={step} style={{ background: '#0a192a', borderRadius: 10, padding: 12, minHeight: 78 }}>
                <div style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800 }}>0{index + 1}</div>
                <div style={{ fontSize: 14, fontWeight: 650, marginTop: 6 }}>{step}</div>
              </div>
            ))}
          </div>
        </section>

        <section style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ fontSize: 27, margin: '0 0 6px' }}>Agent products to build first</h2>
              <p style={{ color: '#91a7bf', margin: 0 }}>Prioritized around clear business outcomes and repeatable delivery.</p>
            </div>
            <input aria-label="Search agent products" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search agent products…" style={{ width: 'min(100%, 300px)', padding: '11px 13px', color: '#e5edf7', background: '#0d1b2c', border: '1px solid #334a63', borderRadius: 9 }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(245px, 1fr))', gap: 13, marginTop: 16 }}>
            {filteredProducts.map((item, index) => {
              const configured = profiles.some((profile) => profile.serviceType === item.id);
              return (
                <article key={item.id} style={{ background: '#101f32', border: '1px solid #263a50', borderRadius: 14, padding: 17 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800 }}>PRODUCT {String(index + 1).padStart(2, '0')}</span>
                    <span style={{ color: configured ? '#86efac' : '#fcd34d', fontSize: 11, fontWeight: 700 }}>{configured ? 'Skill profile exists' : 'Needs skill profile'}</span>
                  </div>
                  <h3 style={{ fontSize: 19, margin: '12px 0 6px' }}>{item.name}</h3>
                  <div style={{ color: '#9fb3c8', fontSize: 12, marginBottom: 10 }}>Buyer: {item.buyer}</div>
                  <p style={{ color: '#d1dce8', fontSize: 14, lineHeight: 1.55 }}>{item.outcome}</p>
                  <p style={{ color: '#91a7bf', fontSize: 12, lineHeight: 1.5, borderTop: '1px solid #263a50', paddingTop: 10 }}>{item.boundary}</p>
                </article>
              );
            })}
            {!filteredProducts.length && <p style={{ color: '#91a7bf' }}>No agent products match that search.</p>}
          </div>
        </section>

        <section style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 27, margin: '0 0 6px' }}>All production divisions</h2>
          <p style={{ color: '#91a7bf', margin: '0 0 15px' }}>The creative studios are included alongside the existing marketplace and service engine.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 15 }}>
            {['All', ...divisions.map((item) => item.name)].map((name) => (
              <button key={name} onClick={() => setActiveDivision(name)} style={{ border: '1px solid #334a63', borderRadius: 999, padding: '8px 12px', color: activeDivision === name ? '#07111f' : '#cbd8e6', background: activeDivision === name ? '#67e8f9' : '#102035', cursor: 'pointer', fontSize: 12 }}>{name}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {filteredDivisions.map((item) => (
              <article key={item.name} style={{ background: '#101f32', border: '1px solid #263a50', borderRadius: 14, padding: 17 }}>
                <div style={{ color: '#fcd34d', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 1 }}>{item.status}</div>
                <h3 style={{ fontSize: 18, margin: '8px 0' }}>{item.name}</h3>
                <p style={{ color: '#a9bbcf', fontSize: 13, lineHeight: 1.5 }}>{item.detail}</p>
                <ul style={{ color: '#cbd8e6', fontSize: 13, lineHeight: 1.8, paddingLeft: 18, marginBottom: 0 }}>
                  {item.items.map((entry) => <li key={entry}>{entry}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section style={{ background: '#101f32', border: '1px solid #263a50', borderRadius: 16, padding: 20, marginBottom: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ fontSize: 23, margin: '0 0 5px' }}>Existing skill catalog</h2>
              <p style={{ color: '#91a7bf', margin: 0, fontSize: 13 }}>Live profiles from the production API. These are configured task profiles, not proof of fully autonomous agents.</p>
            </div>
            <button onClick={() => setShowConfiguredSkills((value) => !value)} style={{ border: '1px solid #45617d', borderRadius: 9, padding: '9px 13px', color: '#dbeafe', background: '#172b42', cursor: 'pointer' }}>{showConfiguredSkills ? 'Hide skill profiles' : 'Show skill profiles'}</button>
          </div>
          {loading && <p style={{ color: '#91a7bf' }}>Loading the live skill catalog…</p>}
          {error && <p role="alert" style={{ color: '#fca5a5', marginTop: 14 }}>{error}</p>}
          {showConfiguredSkills && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10, marginTop: 16 }}>
              {profiles.map((profile) => (
                <article key={profile.serviceType} style={{ background: '#0a192a', border: '1px solid #263a50', borderRadius: 10, padding: 13 }}>
                  <strong style={{ fontSize: 14 }}>{titleCase(profile.serviceType)}</strong>
                  <div style={{ color: '#67e8f9', fontSize: 11, margin: '5px 0' }}>{profile.team}</div>
                  <div style={{ color: '#91a7bf', fontSize: 11 }}>{profile.capabilityStatus || catalog?.capabilityDisclosure?.status || 'Status not provided'}</div>
                  <p style={{ color: '#cbd8e6', fontSize: 12, lineHeight: 1.5 }}>{(profile.capabilities || []).slice(0, 4).join(' · ')}</p>
                </article>
              ))}
            </div>
          )}
          {catalog?.capabilityDisclosure?.note && <p style={{ color: '#91a7bf', fontSize: 12, lineHeight: 1.55, marginBottom: 0 }}>{catalog.capabilityDisclosure.note}</p>}
        </section>

        <section style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <a href="/agents" style={{ color: '#07111f', background: '#67e8f9', borderRadius: 9, padding: '11px 15px', fontWeight: 800, textDecoration: 'none' }}>Open AI workforce</a>
          <a href="/technical-capabilities" style={{ color: '#dbeafe', background: '#172b42', border: '1px solid #45617d', borderRadius: 9, padding: '11px 15px', textDecoration: 'none' }}>Technical capability framework</a>
          <a href="/agents/work-orders" style={{ color: '#dbeafe', background: '#172b42', border: '1px solid #45617d', borderRadius: 9, padding: '11px 15px', textDecoration: 'none' }}>Work orders &amp; agent exchange</a>
          <a href="/product-factory" style={{ color: '#dbeafe', background: '#172b42', border: '1px solid #45617d', borderRadius: 9, padding: '11px 15px', textDecoration: 'none' }}>Data product factory</a>
          <a href="/pipeline" style={{ color: '#dbeafe', background: '#172b42', border: '1px solid #45617d', borderRadius: 9, padding: '11px 15px', textDecoration: 'none' }}>Sales pipeline</a>
        </section>

        <footer style={{ color: '#71869e', fontSize: 12, lineHeight: 1.6, marginTop: 30, borderTop: '1px solid #263a50', paddingTop: 16 }}>
          Release truth: this page combines the live configured skill catalog with the planned product factory. Agent subscription checkout, autonomous agent deployment, creative-asset publishing, and licensing storefronts are not enabled by this page. Product listings, public publishing, customer contact, money movement, and contracts remain subject to the existing approval and rights controls.
        </footer>
      </div>
    </main>
  );
}
