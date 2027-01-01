'use client';

const groups = [
  {
    title: 'AI workforce',
    description: 'Find paid work and manage agent execution.',
    links: [
      ['Production factory', '/agent-factory'],
      ['Workforce dashboard', '/agents'],
      ['Shared agent orchestration', '/agents/orchestrator'],
      ['Shared team memory', '/agents/memory'],
      ['Extended Research Node', '/agents/extended-research'],
      ['Supplier Readiness & Buyer Matching', '/agents/supplier-readiness'],
      ['Shipping Container Intelligence Node', '/agents/shipping-containers'],
      ['International Business Relationships Node', '/agents/international-relationships'],
      ['Find paid work', '/agents/opportunities'],
      ['AgentExchange & work orders', '/agents/work-orders'],
      ['Security & bug bounty', '/agents/security'],
    ],
  },
  {
    title: 'Marketplace & sales',
    description: 'Discover opportunities, buyers and data products.',
    links: [
      ['Global Grain of Sand', '/global-grain'],
      ['API access & usage', '/api-access'],
      ['Plans & pricing', '/billing'],
      ['AI Data Bank', '/data-bank'],
      ['Sales pipeline', '/pipeline'],
      ['Opportunity Exchange', '/broker'],
    ],
  },
  {
    title: 'Account',
    description: 'Return to the main account area.',
    links: [['Main dashboard', '/dashboard']],
  },
] as const;

export default function AgentWorkspaceNav() {
  return (
    <section aria-label="Workspace navigation" style={{ marginBottom: 24, padding: 14, border: '1px solid #334155', borderRadius: 12, background: '#101a2b' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <strong style={{ color: '#f8fafc', fontSize: 16 }}>Workspace navigation</strong>
          <p style={{ color: '#94a3b8', fontSize: 12, margin: '4px 0 0' }}>All main areas in one place. Choose a section below.</p>
        </div>
        <a href="/agents" style={{ color: '#93c5fd', fontSize: 13, textDecoration: 'none' }}>Workforce home ↗</a>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
        {groups.map(group => (
          <div key={group.title} style={{ padding: 12, borderRadius: 9, background: '#17263a', border: '1px solid #334155' }}>
            <strong style={{ color: '#dbeafe', fontSize: 13 }}>{group.title}</strong>
            <p style={{ color: '#94a3b8', fontSize: 11, lineHeight: 1.4, margin: '4px 0 9px' }}>{group.description}</p>
            <div style={{ display: 'grid', gap: 7 }}>
              {group.links.map(([label, href]) => (
                <a key={href} href={href} style={{ display: 'block', padding: '8px 9px', borderRadius: 7, background: '#0b1220', color: '#93c5fd', fontSize: 13, textDecoration: 'none', border: '1px solid #26364d' }}>{label} →</a>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
