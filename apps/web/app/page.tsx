const services = [
  { number: '01', title: 'Document organization', text: 'Turn customer-provided files into a structured register with agreed identifiers, dates, types, and status fields.' },
  { number: '02', title: 'Excel data extraction', text: 'Move specified information into a clean, consistently structured workbook built around your field definitions.' },
  { number: '03', title: 'Data quality checks', text: 'Flag duplicates, blank fields, and inconsistencies so your team can review exceptions with confidence.' },
];

const glass = {
  background: 'rgba(8, 22, 42, .72)',
  border: '1px solid rgba(255,255,255,.22)',
  borderRadius: 22,
  boxShadow: '0 18px 55px rgba(0,0,0,.22)',
  backdropFilter: 'blur(12px)',
};

const linkStyle = { color: '#fff', textDecoration: 'none', fontWeight: 800, textShadow: '0 2px 8px rgba(0,0,0,.65)' };

export default function HomePage() {
  return (
    <main style={{
      minHeight: '100vh',
      color: '#fff',
      fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      backgroundColor: '#10243b',
      backgroundImage: 'linear-gradient(180deg,rgba(5,16,32,.76) 0%,rgba(5,18,36,.68) 48%,rgba(5,16,32,.86) 100%),url(https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=2200&q=90)',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundAttachment: 'fixed',
    }}>
      <div style={{ minHeight: '100vh', background: 'radial-gradient(ellipse at 82% 18%,rgba(43,155,255,.24),transparent 34%),radial-gradient(ellipse at 12% 58%,rgba(125,85,255,.17),transparent 38%)' }}>
        <div style={{ padding: '9px 20px', textAlign: 'center', background: 'rgba(4,13,27,.48)', borderBottom: '1px solid rgba(255,255,255,.14)', fontSize: 11, fontWeight: 900, letterSpacing: '.16em', textShadow: '0 2px 7px #000' }}>
          PRACTICAL BUSINESS SUPPORT · CLEAR SCOPE · HUMAN-REVIEWED OUTPUTS
        </div>
        <div style={{ maxWidth: 1220, margin: '0 auto', padding: '0 22px' }}>
          <nav aria-label="Main navigation" style={{ minHeight: 86, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18, flexWrap: 'wrap' }}>
            <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none', color: '#fff', textShadow: '0 2px 9px #000' }}>
              <span aria-hidden="true" style={{ width: 42, height: 42, display: 'grid', placeItems: 'center', borderRadius: 14, background: 'linear-gradient(135deg,#238cff,#8a5cff)', boxShadow: '0 8px 28px rgba(35,140,255,.42)', color: '#fff', fontSize: 21, fontWeight: 950 }}>E</span>
              <span><strong style={{ display: 'block', fontSize: 15, letterSpacing: '.09em', fontWeight: 950 }}>PROJECT EVERYTHING</strong><small style={{ color: '#f1f6ff', fontSize: 10, fontWeight: 800, letterSpacing: '.14em' }}>BUSINESS SERVICES & INTELLIGENCE</small></span>
            </a>
            <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap', fontSize: 13 }}>
              <a href="#services" style={linkStyle}>Services</a>
              <a href="/marketplace" style={linkStyle}>Data marketplace</a>
              <a href="/companion-factory" style={linkStyle}>AI companion division</a>
              <a href="/for-businesses#buyer-inquiry" style={{ padding: '12px 18px', borderRadius: 11, background: 'linear-gradient(135deg,#187bff,#7657ff)', color: '#fff', textDecoration: 'none', fontWeight: 900, boxShadow: '0 8px 26px rgba(28,110,255,.4)' }}>Talk about a project ↗</a>
            </div>
          </nav>

          <section style={{ position: 'relative', overflow: 'hidden', marginTop: 30, minHeight: 530, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 'clamp(32px,7vw,86px) 22px', borderRadius: 30, border: '1px solid rgba(255,255,255,.24)', background: 'linear-gradient(135deg,rgba(4,17,36,.63),rgba(12,35,62,.42))', boxShadow: '0 28px 90px rgba(0,0,0,.3)', backdropFilter: 'blur(5px)' }}>
            <div aria-hidden="true" style={{ position: 'absolute', width: 340, height: 340, border: '1px solid rgba(121,191,255,.38)', borderRadius: '50%', right: '-95px', top: '-130px', boxShadow: '0 0 0 28px rgba(121,191,255,.06),0 0 0 58px rgba(121,191,255,.04)' }} />
            <div aria-hidden="true" style={{ position: 'absolute', width: 210, height: 210, border: '1px solid rgba(191,160,255,.36)', borderRadius: '50%', left: '-65px', bottom: '-90px', boxShadow: '0 0 0 24px rgba(191,160,255,.06),0 0 0 50px rgba(191,160,255,.04)' }} />
            <div style={{ position: 'relative', zIndex: 1, maxWidth: 920 }}>
              <p style={{ margin: '0 0 20px', color: '#a9d7ff', fontSize: 12, fontWeight: 950, letterSpacing: '.23em', textShadow: '0 2px 9px #000' }}>BUSINESS SERVICES · DATA · INTELLIGENCE</p>
              <h1 style={{ margin: 0, fontSize: 'clamp(2.7rem,7vw,5.7rem)', lineHeight: 1.02, letterSpacing: '-.055em', fontWeight: 950, color: '#fff', textShadow: '0 4px 22px rgba(0,0,0,.85)' }}>Clarity for business.<br /><span style={{ color: '#b9dcff' }}>Confidence in every detail.</span></h1>
              <p style={{ maxWidth: 760, margin: '26px auto 30px', color: '#fff', fontSize: 'clamp(1.05rem,2vw,1.3rem)', lineHeight: 1.75, fontWeight: 750, textShadow: '0 2px 12px rgba(0,0,0,.95)' }}>Practical document organization, spreadsheet extraction, and data quality support to help teams turn complex information into structured, useful business outputs.</p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 14, flexWrap: 'wrap' }}>
                <a href="/for-businesses#buyer-inquiry" style={{ padding: '16px 23px', borderRadius: 12, background: 'linear-gradient(135deg,#238cff,#7657ff)', color: '#fff', fontWeight: 950, textDecoration: 'none', boxShadow: '0 10px 30px rgba(25,112,255,.42)' }}>Discuss a business project ↗</a>
                <a href="#services" style={{ padding: '16px 23px', borderRadius: 12, border: '2px solid rgba(255,255,255,.8)', background: 'rgba(3,15,31,.42)', color: '#fff', fontWeight: 900, textDecoration: 'none', textShadow: '0 2px 8px #000' }}>Explore our services</a>
              </div>
              <p style={{ margin: '20px 0 0', color: '#f0f6ff', fontSize: 12, lineHeight: 1.6, fontWeight: 750, textShadow: '0 2px 8px #000' }}>Every engagement starts with sample review, confirmed capacity, and an agreed written scope.</p>
            </div>
          </section>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 14, margin: '22px 0 68px' }}>
            {[
              ['01', 'Defined scope', 'Clear deliverables before work begins.'],
              ['02', 'Structured outputs', 'Organized files and usable spreadsheets.'],
              ['03', 'Quality visibility', 'Exceptions flagged for human review.'],
            ].map(([n, title, detail]) => <article key={n} style={{ ...glass, padding: 22, display: 'flex', gap: 15, alignItems: 'flex-start' }}>
              <span style={{ color: '#a9d7ff', fontSize: 14, fontWeight: 950 }}>{n}</span>
              <div><strong style={{ display: 'block', fontSize: 16, fontWeight: 950, textShadow: '0 2px 8px #000' }}>{title}</strong><span style={{ display: 'block', marginTop: 7, color: '#f0f5ff', fontSize: 13, lineHeight: 1.6, fontWeight: 650 }}>{detail}</span></div>
            </article>)}
          </section>

          <section id="services" style={{ padding: '12px 0 68px' }}>
            <div style={{ maxWidth: 760, margin: '0 auto 28px', textAlign: 'center', textShadow: '0 2px 10px #000' }}>
              <p style={{ color: '#b9dcff', fontSize: 12, fontWeight: 950, letterSpacing: '.2em' }}>WHAT WE DO</p>
              <h2 style={{ margin: '9px 0 13px', color: '#fff', fontSize: 'clamp(2.1rem,5vw,3.5rem)', letterSpacing: '-.045em', fontWeight: 950 }}>Reliable support for the work behind the work.</h2>
              <p style={{ color: '#f2f6ff', lineHeight: 1.75, fontWeight: 700 }}>Start with a focused business need. We review the requirements and confirm whether the work fits our current delivery capacity.</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(245px,1fr))', gap: 16 }}>
              {services.map((item) => <article key={item.number} style={{ ...glass, padding: 26 }}>
                <span style={{ color: '#b9dcff', fontSize: 12, fontWeight: 950, letterSpacing: '.14em' }}>{item.number} / SERVICE</span>
                <h3 style={{ margin: '18px 0 10px', fontSize: 21, letterSpacing: '-.02em', fontWeight: 950, textShadow: '0 2px 8px #000' }}>{item.title}</h3>
                <p style={{ margin: 0, color: '#f0f5ff', fontSize: 14, lineHeight: 1.75, fontWeight: 650 }}>{item.text}</p>
              </article>)}
            </div>
            <div style={{ marginTop: 22, textAlign: 'center' }}><a href="/for-businesses" style={{ color: '#c7e3ff', fontSize: 14, fontWeight: 950, textDecoration: 'none', textShadow: '0 2px 8px #000' }}>Explore business services and request a quote →</a></div>
          </section>

          <section style={{ ...glass, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 26, padding: 'clamp(25px,4vw,42px)', marginBottom: 64 }}>
            <div><p style={{ margin: '0 0 10px', color: '#b9dcff', fontSize: 12, fontWeight: 950, letterSpacing: '.17em' }}>BUILDING TOWARD</p><h2 style={{ margin: 0, fontSize: 28, fontWeight: 950, textShadow: '0 2px 8px #000' }}>A connected data ecosystem.</h2><p style={{ color: '#f0f5ff', lineHeight: 1.75, fontWeight: 650 }}>Our longer-term vision includes carefully reviewed data products and business intelligence tools. Marketplace listings appear only when publication and rights checks permit.</p><a href="/marketplace" style={{ color: '#c7e3ff', fontWeight: 950, textDecoration: 'none' }}>Visit the data marketplace →</a></div>
            <div><p style={{ margin: '0 0 10px', color: '#b9dcff', fontSize: 12, fontWeight: 950, letterSpacing: '.17em' }}>A SEPARATE INNOVATION TRACK</p><h3 style={{ margin: 0, fontSize: 24, fontWeight: 950, textShadow: '0 2px 8px #000' }}>AI Companion Factory</h3><p style={{ color: '#f0f5ff', lineHeight: 1.75, fontWeight: 650 }}>Explore the companion concepts as a distinct division within the wider Project EVERYTHING vision.</p><a href="/companion-factory" style={{ color: '#c7e3ff', fontWeight: 950, textDecoration: 'none' }}>Explore companion concepts →</a></div>
          </section>
          <footer style={{ borderTop: '1px solid rgba(255,255,255,.28)', padding: '24px 0 38px', color: '#f1f6ff', fontSize: 12, fontWeight: 700, display: 'flex', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap', textShadow: '0 2px 8px #000' }}>
            <span>© 2026 Project EVERYTHING · Business services and data initiatives</span><span>Engagements subject to scope and capacity confirmation.</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
