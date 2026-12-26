export default function HomePage() {
  return (
    <main style={{ minHeight: '100vh', background: '#08111f', color: '#e5edf8', padding: 'clamp(22px,5vw,64px)' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <nav aria-label="Main navigation" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <a href="/" style={{ color: '#e5edf8', textDecoration: 'none', fontWeight: 900, letterSpacing: 2 }}>PROJECT EVERYTHING</a>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <a href="/for-businesses" style={{ color: '#a7f3d0', textDecoration: 'none' }}>Business services</a>
            <a href="/marketplace" style={{ color: '#b7c7d9', textDecoration: 'none' }}>Data marketplace</a>
            <a href="/companion-factory" style={{ color: '#b7c7d9', textDecoration: 'none' }}>Companion Factory</a>
          </div>
        </nav>

        <section style={{ marginTop: 54, padding: 'clamp(28px,6vw,64px)', borderRadius: 24, border: '1px solid #285b59', background: 'radial-gradient(circle at 88% 8%,rgba(20,184,166,.22),transparent 35%),linear-gradient(145deg,#102a32,#101a2b)' }}>
          <p style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800, letterSpacing: 2, margin: 0 }}>GLOBAL GRAIN OF SAND · BUSINESS SERVICES</p>
          <h1 style={{ fontSize: 'clamp(38px,7vw,66px)', lineHeight: 1.02, maxWidth: 820, margin: '16px 0 20px' }}>Get your business documents organized and your data ready to use.</h1>
          <p style={{ color: '#c5d3e2', maxWidth: 760, fontSize: 18, lineHeight: 1.7, margin: '0 0 28px' }}>
            Project EVERYTHING is opening with a focused, AI-assisted document and data cleanup service. We organize customer-provided records, extract agreed fields into Excel, and flag missing or inconsistent information for your team to review.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <a href="/for-businesses#buyer-inquiry" style={{ display: 'inline-flex', padding: '14px 20px', borderRadius: 10, background: 'linear-gradient(135deg,#6ee7d8,#34d399)', color: '#06201d', fontWeight: 900, textDecoration: 'none' }}>Request a $99 pilot quote</a>
            <a href="/for-businesses" style={{ display: 'inline-flex', padding: '14px 20px', borderRadius: 10, border: '1px solid #557c83', color: '#e5edf8', fontWeight: 700, textDecoration: 'none' }}>How it works</a>
          </div>
          <p style={{ color: '#91a7b9', fontSize: 12, lineHeight: 1.6, marginTop: 18 }}>No payment is taken with this request. We review the requirements and confirm the scope, price, and timing before any order is accepted.</p>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 14, marginTop: 20 }}>
          {[
            ['01', 'Organized records', 'A clear document register and structured folders or file list.'],
            ['02', 'Excel extraction', 'Customer-specified fields entered into a clean workbook.'],
            ['03', 'Quality checks', 'Duplicates, missing fields, and inconsistencies flagged for review.'],
          ].map(([number, title, description]) => (
            <article key={number} style={{ padding: 22, borderRadius: 16, border: '1px solid rgba(148,163,184,.18)', background: 'rgba(15,23,42,.68)' }}>
              <span style={{ color: '#67d6cb', fontWeight: 900, fontSize: 13 }}>{number}</span>
              <h2 style={{ color: '#fff', fontSize: 20, margin: '10px 0' }}>{title}</h2>
              <p style={{ color: '#aebdce', lineHeight: 1.6, margin: 0 }}>{description}</p>
            </article>
          ))}
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14, marginTop: 36 }}>
          <a href="/marketplace" style={{ display: 'block', padding: 22, borderRadius: 16, border: '1px solid #2b5260', background: 'linear-gradient(145deg,#12313b,#101a2b)', color: 'inherit', textDecoration: 'none' }}>
            <span style={{ color: '#67d6cb', fontSize: 11, fontWeight: 800, letterSpacing: 1.3 }}>FUTURE DATA PRODUCTS</span>
            <h2 style={{ fontSize: 23, margin: '10px 0' }}>AI Data Marketplace</h2>
            <p style={{ color: '#b7c7d9', lineHeight: 1.6 }}>Explore available data products. Listings are offered only when publication and rights checks allow.</p>
          </a>
          <a href="/companion-factory" style={{ display: 'block', padding: 22, borderRadius: 16, border: '1px solid #3c4664', background: 'linear-gradient(145deg,#242b4a,#101a2b)', color: 'inherit', textDecoration: 'none' }}>
            <span style={{ color: '#b6b9ff', fontSize: 11, fontWeight: 800, letterSpacing: 1.3 }}>AI COMPANION DIVISION</span>
            <h2 style={{ fontSize: 23, margin: '10px 0' }}>Companion Factory</h2>
            <p style={{ color: '#b7c7d9', lineHeight: 1.6 }}>Explore personal and professional AI companion concepts.</p>
          </a>
        </section>
        <p style={{ color: '#7389a3', fontSize: 12, marginTop: 30 }}>Project EVERYTHING is an early-stage service provider. All work is subject to sample review, written scope, capacity confirmation, and customer approval.</p>
      </div>
    </main>
  );
}
