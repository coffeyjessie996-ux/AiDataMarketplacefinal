const services = [
  { number: '01', title: 'Document organization', text: 'Turn customer-provided files into a structured register with agreed identifiers, dates, types, and status fields.' },
  { number: '02', title: 'Excel data extraction', text: 'Move specified information into a clean, consistently structured workbook built around your field definitions.' },
  { number: '03', title: 'Data quality checks', text: 'Flag duplicates, blank fields, and inconsistencies so your team can review exceptions with confidence.' },
];

const surface = { background: '#ffffff', border: '1px solid #e5eaf1', borderRadius: 22, boxShadow: '0 18px 55px rgba(17, 35, 61, .06)' };

export default function HomePage() {
  return (
    <main style={{ minHeight: '100vh', background: '#f5f7fb', color: '#14243a', fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      <div style={{ background: '#0b1728', color: '#c7d4e4', padding: '9px 22px', textAlign: 'center', fontSize: 12, letterSpacing: '.04em' }}>
        PRACTICAL BUSINESS SUPPORT · CLEAR SCOPE · HUMAN-REVIEWED OUTPUTS
      </div>
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 26px' }}>
        <nav aria-label="Main navigation" style={{ minHeight: 86, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none', color: '#14243a' }}>
            <span aria-hidden="true" style={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: 12, background: 'linear-gradient(135deg,#1d5cff,#12b8a6)', color: '#fff', fontSize: 19, fontWeight: 900 }}>E</span>
            <span><strong style={{ display: 'block', fontSize: 15, letterSpacing: '.09em' }}>PROJECT EVERYTHING</strong><small style={{ color: '#718096', fontSize: 10, letterSpacing: '.16em' }}>BUSINESS SERVICES & INTELLIGENCE</small></span>
          </a>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap', fontSize: 13, fontWeight: 650 }}>
            <a href="#services" style={{ color: '#42536b', textDecoration: 'none' }}>Services</a>
            <a href="/marketplace" style={{ color: '#42536b', textDecoration: 'none' }}>Data marketplace</a>
            <a href="/companion-factory" style={{ color: '#42536b', textDecoration: 'none' }}>AI companion division</a>
            <a href="/for-businesses#buyer-inquiry" style={{ padding: '11px 17px', borderRadius: 10, background: '#155eef', color: '#fff', textDecoration: 'none', boxShadow: '0 7px 18px rgba(21,94,239,.2)' }}>Talk about a project ↗</a>
          </div>
        </nav>

        <section style={{ position: 'relative', overflow: 'hidden', marginTop: 22, minHeight: 530, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,390px),1fr))', alignItems: 'stretch', borderRadius: 28, background: '#0b1b30', color: '#fff', boxShadow: '0 26px 70px rgba(13,35,62,.18)' }}>
          <div style={{ position: 'relative', zIndex: 2, padding: 'clamp(32px,5.5vw,72px)', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <p style={{ margin: '0 0 18px', color: '#78dfd0', fontSize: 11, fontWeight: 850, letterSpacing: '.2em' }}>BUSINESS SERVICES · DATA · INTELLIGENCE</p>
            <h1 style={{ maxWidth: 680, margin: 0, fontSize: 'clamp(2.6rem,5.3vw,4.8rem)', lineHeight: 1.02, letterSpacing: '-.055em', fontWeight: 780 }}>Clarity for business. <span style={{ color: '#78dfd0' }}>Confidence in every detail.</span></h1>
            <p style={{ maxWidth: 580, margin: '23px 0 28px', color: '#d2deeb', fontSize: 'clamp(1rem,1.8vw,1.14rem)', lineHeight: 1.8 }}>Practical document organization, spreadsheet extraction, and data quality support to help teams turn complex information into structured, useful business outputs.</p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <a href="/for-businesses#buyer-inquiry" style={{ padding: '15px 21px', borderRadius: 10, background: '#76dfd0', color: '#09243a', fontWeight: 850, textDecoration: 'none' }}>Discuss a business project ↗</a>
              <a href="#services" style={{ padding: '15px 21px', borderRadius: 10, border: '1px solid rgba(255,255,255,.34)', color: '#fff', fontWeight: 700, textDecoration: 'none' }}>View our services</a>
            </div>
            <p style={{ margin: '18px 0 0', color: '#a9bbcf', fontSize: 11, lineHeight: 1.6 }}>Every engagement starts with sample review, confirmed capacity, and an agreed written scope.</p>
          </div>
          <div style={{ position: 'relative', minHeight: 390, overflow: 'hidden', background: '#dbe5ee' }}>
            <div role="img" aria-label="Modern glass office towers in a contemporary business district" style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(90deg,rgba(11,27,48,.22),rgba(11,27,48,.02)),url(https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1500&q=85)', backgroundSize: 'cover', backgroundPosition: 'center' }} />
            <div style={{ position: 'absolute', left: 22, right: 22, bottom: 22, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ minHeight: 142, borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,.65)', boxShadow: '0 12px 32px rgba(5,20,38,.2)', backgroundImage: 'linear-gradient(0deg,rgba(8,24,42,.25),rgba(8,24,42,.02)),url(https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=700&q=85)', backgroundSize: 'cover', backgroundPosition: 'center' }} role="img" aria-label="Business professionals collaborating around a table" />
              <div style={{ minHeight: 142, borderRadius: 16, padding: 17, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', background: 'rgba(10,31,52,.91)', color: '#fff', boxShadow: '0 12px 32px rgba(5,20,38,.2)' }}>
                <span style={{ color: '#78dfd0', fontSize: 10, fontWeight: 850, letterSpacing: '.15em' }}>PROJECT EVERYTHING</span>
                <strong style={{ marginTop: 8, fontSize: 19, lineHeight: 1.2 }}>Business-minded. Detail-driven.</strong>
                <span style={{ marginTop: 7, color: '#c4d2e1', fontSize: 11, lineHeight: 1.5 }}>Clear scope. Organized delivery. Human review.</span>
              </div>
            </div>
          </div>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, margin: '18px 0 66px' }}>
          {[
            ['01', 'Defined scope', 'Clear deliverables before work begins.'],
            ['02', 'Structured outputs', 'Organized files and usable spreadsheets.'],
            ['03', 'Quality visibility', 'Exceptions flagged for human review.'],
          ].map(([n, title, detail]) => <article key={n} style={{ ...surface, padding: 19, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <span style={{ color: '#155eef', fontSize: 12, fontWeight: 900 }}>{n}</span>
            <div><strong style={{ display: 'block', fontSize: 14 }}>{title}</strong><span style={{ display: 'block', marginTop: 5, color: '#718096', fontSize: 12, lineHeight: 1.55 }}>{detail}</span></div>
          </article>)}
        </section>

        <section id="services" style={{ padding: '18px 0 62px' }}>
          <div style={{ maxWidth: 690, marginBottom: 26 }}>
            <p style={{ color: '#155eef', fontSize: 11, fontWeight: 850, letterSpacing: '.18em' }}>WHAT WE DO</p>
            <h2 style={{ margin: '8px 0 12px', color: '#14243a', fontSize: 'clamp(2rem,4vw,3.2rem)', letterSpacing: '-.045em' }}>Reliable support for the work behind the work.</h2>
            <p style={{ color: '#68788d', lineHeight: 1.75 }}>Start with a focused business need. We review the requirements and confirm whether the work fits our current delivery capacity.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
            {services.map((item) => <article key={item.number} style={{ ...surface, padding: 25 }}>
              <span style={{ color: '#155eef', fontSize: 11, fontWeight: 900, letterSpacing: '.12em' }}>{item.number} / SERVICE</span>
              <h3 style={{ margin: '18px 0 10px', fontSize: 20, letterSpacing: '-.02em' }}>{item.title}</h3>
              <p style={{ margin: 0, color: '#6b7b90', fontSize: 14, lineHeight: 1.75 }}>{item.text}</p>
            </article>)}
          </div>
          <div style={{ marginTop: 18 }}><a href="/for-businesses" style={{ color: '#155eef', fontSize: 13, fontWeight: 800, textDecoration: 'none' }}>Explore business services and request a quote →</a></div>
        </section>

        <section style={{ ...surface, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(250px,1fr))', gap: 22, padding: 'clamp(24px,4vw,38px)', marginBottom: 60, background: '#edf3ff' }}>
          <div><p style={{ margin: '0 0 10px', color: '#155eef', fontSize: 11, fontWeight: 850, letterSpacing: '.16em' }}>BUILDING TOWARD</p><h2 style={{ margin: 0, fontSize: 26, letterSpacing: '-.035em' }}>A connected data ecosystem.</h2><p style={{ color: '#65758a', lineHeight: 1.7 }}>Our longer-term vision includes carefully reviewed data products and business intelligence tools. Marketplace listings appear only when publication and rights checks permit.</p><a href="/marketplace" style={{ color: '#155eef', fontWeight: 800, fontSize: 13, textDecoration: 'none' }}>Visit the data marketplace →</a></div>
          <div style={{ borderLeft: '1px solid #d5dfef', paddingLeft: 24 }}><p style={{ margin: '0 0 10px', color: '#64748b', fontSize: 11, fontWeight: 850, letterSpacing: '.16em' }}>A SEPARATE INNOVATION TRACK</p><h3 style={{ margin: 0, fontSize: 22 }}>AI Companion Factory</h3><p style={{ color: '#65758a', lineHeight: 1.7 }}>Explore the companion concepts as a distinct division within the wider Project EVERYTHING vision.</p><a href="/companion-factory" style={{ color: '#155eef', fontWeight: 800, fontSize: 13, textDecoration: 'none' }}>Explore companion concepts →</a></div>
        </section>
        <footer style={{ borderTop: '1px solid #e1e7ef', padding: '22px 0 34px', color: '#8290a3', fontSize: 12, display: 'flex', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
          <span>© 2026 Project EVERYTHING · Business services and data initiatives</span><span>Engagements subject to scope and capacity confirmation.</span>
        </footer>
      </div>
    </main>
  );
}
