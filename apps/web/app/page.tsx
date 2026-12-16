export default function HomePage() {
  return (
    <main style={{ minHeight: '100vh', background: 'linear-gradient(180deg,#f4f8fd 0%,#ffffff 58%,#eef7fb 100%)', color: '#14243b', padding: 'clamp(22px,5vw,64px)' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <p style={{ color: '#087e91', fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>GLOBAL GRAIN OF SAND</p>
        <h1 style={{ fontSize: 'clamp(38px,7vw,68px)', lineHeight: 1.02, maxWidth: 820, margin: '12px 0 18px' }}>Project EVERYTHING</h1>
        <p style={{ color: '#5d7088', maxWidth: 760, fontSize: 17, lineHeight: 1.7 }}>
          A connected platform for data products, business intelligence, and AI companions. Explore the marketplace or build an AI companion for personal and professional work.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(270px,1fr))', gap: 16, marginTop: 36 }}>
          <a href="/marketplace" style={{ display: 'block', padding: 24, borderRadius: 18, border: '1px solid #cde2f4', background: 'linear-gradient(145deg,#ffffff,#eff7ff)', boxShadow: '0 16px 38px rgba(28,55,90,.08)', color: 'inherit', textDecoration: 'none' }}>
            <span style={{ color: '#67d6cb', fontSize: 12, fontWeight: 800, letterSpacing: 1.5 }}>DATA & INTELLIGENCE</span>
            <h2 style={{ fontSize: 28, margin: '12px 0' }}>AI Data Marketplace</h2>
            <p style={{ color: '#b7c7d9', lineHeight: 1.6 }}>Discover published data products, choose file delivery, and access eligible recurring or API offerings.</p>
            <strong style={{ display: 'inline-block', marginTop: 12, color: '#1d4ed8' }}>Explore marketplace →</strong>
          </a>
          <a href="/companion-factory" style={{ display: 'block', padding: 24, borderRadius: 18, border: '1px solid #d5dcf7', background: 'linear-gradient(145deg,#ffffff,#f3f4ff)', boxShadow: '0 16px 38px rgba(28,55,90,.08)', color: 'inherit', textDecoration: 'none' }}>
            <span style={{ color: '#b6b9ff', fontSize: 12, fontWeight: 800, letterSpacing: 1.5 }}>AI COMPANION DIVISION</span>
            <h2 style={{ fontSize: 28, margin: '12px 0' }}>Companion Factory</h2>
            <p style={{ color: '#b7c7d9', lineHeight: 1.6 }}>Create a personal companion, business assistant, learning guide, or specialist AI character.</p>
            <strong style={{ display: 'inline-block', marginTop: 12, color: '#5b4fcf' }}>Explore companions →</strong>
          </a>
        </div>
        <p style={{ color: '#71839a', fontSize: 12, marginTop: 30 }}>Only published, rights-reviewed marketplace products are presented for sale. Product availability and delivery formats vary by source approval.</p>
      </div>
    </main>
  );
}
