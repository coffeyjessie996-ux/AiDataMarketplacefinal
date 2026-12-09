'use client';

import Link from 'next/link';
import styles from './family.module.css';

const principles = [
  { icon: '🛡️', title: 'Guardian-led controls', detail: 'A parent or legal guardian manages account setup, permissions, and connected services.' },
  { icon: '📍', title: 'Visible location sharing', detail: 'Location sharing is opt-in, clearly indicated, and available only through authorized device permissions.' },
  { icon: '💬', title: 'Age-appropriate companions', detail: 'Child companions focus on learning and creativity, with age-appropriate boundaries and guardian settings.' },
  { icon: '🔒', title: 'Separate child data', detail: 'Child profiles and family location data require separate access controls, retention limits, and privacy review.' },
];

const capabilities = [
  { icon: '📚', title: 'Learning companion', detail: 'Reading, math practice, explanations, and homework guidance that supports learning rather than doing all the work.' },
  { icon: '🗓️', title: 'Family routines', detail: 'Shared calendars, reminders, activity preparation, and household coordination.' },
  { icon: '🤝', title: 'Family check-ins', detail: 'Simple “I’m safe” check-ins and guardian-configured arrival or departure notifications.' },
];

export default function FamilyCompanionHubPage() {
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <nav className={styles.nav} aria-label="Companion Factory navigation">
          <Link href="/companion-factory" className={styles.brand}><span>✦</span> COMPANION FACTORY</Link>
          <div><Link href="/companion-factory">Personal companions</Link><Link href="#safety">Safety design</Link></div>
        </nav>

        <section className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>FAMILY COMPANION FACTORY</span>
            <h1>A helpful digital companion for every generation.</h1>
            <p>Bring family routines, age-appropriate learning companions, and guardian-managed safety tools into one thoughtfully designed family hub.</p>
            <a href="#features" className={styles.primary}>Explore the family experience <span>→</span></a>
            <p className={styles.notice}>Product concept preview — no child accounts, location data, or live tracking are being collected here.</p>
          </div>
          <div className={styles.art} aria-label="Illustration of a family of friendly AI companion characters">
            <div className={styles.halo} />
            <div className={styles.mascots}><span className={styles.mascot}>☀️</span><span className={styles.mascot}>🦊</span><span className={styles.mascot}>🌙</span></div>
            <div className={styles.artLabel}>A FAMILY OF COMPANIONS</div>
          </div>
        </section>

        <section className={styles.preview} aria-labelledby="preview-title">
          <div className={styles.previewHeader}><div><span className={styles.eyebrow}>FAMILY HUB CONCEPT</span><h2 id="preview-title">One place for family coordination.</h2></div><span className={styles.demoPill}>STATIC DEMO</span></div>
          <div className={styles.dashboard}>
            <aside className={styles.sidebar}><div className={styles.sideBrand}>⌂ <b>Family space</b></div><span className={styles.sideActive}>Overview</span><span>Companions</span><span>Check-ins</span><span>Safety settings</span><small>DEMO ONLY</small></aside>
            <div className={styles.dashMain}>
              <div className={styles.welcome}><div><span>FAMILY OVERVIEW</span><h3>Good day, family.</h3><p>Your family space at a glance.</p></div><span className={styles.avatar}>⌂</span></div>
              <div className={styles.statGrid}><article><small>FAMILY MEMBERS</small><strong>—</strong><span>Connect accounts to begin</span></article><article><small>ACTIVE COMPANIONS</small><strong>—</strong><span>No companions connected</span></article><article><small>LOCATION SHARING</small><strong>Off</strong><span>Not connected in this preview</span></article></div>
              <div className={styles.mapCard}><div><b>Family location sharing</b><span className={styles.offPill}>NOT CONNECTED</span></div><div className={styles.mapIllustration}><div className={styles.mapRoad} /><div className={styles.mapPin}>⌂</div><p>Location map appears only after a guardian enables an authorized connection.</p></div><small>No location is displayed or collected in this demo.</small></div>
              <div className={styles.checkin}><span>✓</span><div><b>Family check-ins</b><p>Optional check-ins can help family members communicate that they are safe.</p></div><em>Preview</em></div>
            </div>
          </div>
        </section>

        <section className={styles.features} id="features">
          <div className={styles.sectionIntro}><span className={styles.eyebrow}>FAMILY FEATURES</span><h2>Useful support, designed around trust.</h2></div>
          <div className={styles.featureGrid}>{capabilities.map(item => <article key={item.title}><span>{item.icon}</span><h3>{item.title}</h3><p>{item.detail}</p></article>)}</div>
        </section>

        <section className={styles.safety} id="safety">
          <div className={styles.sectionIntro}><span className={styles.eyebrow}>SAFETY IS A FOUNDATION</span><h2>Children deserve protection and transparency.</h2><p>Family features will not be enabled until account authorization, child privacy, security, and legal requirements have been reviewed and implemented.</p></div>
          <div className={styles.safetyGrid}>{principles.map(item => <article key={item.title}><span>{item.icon}</span><div><h3>{item.title}</h3><p>{item.detail}</p></div></article>)}</div>
        </section>

        <section className={styles.guardrails}>
          <h2>What this preview does not do</h2>
          <ul><li>It does not access GPS, device location, contacts, or a child’s phone.</li><li>It does not create child accounts or collect children’s personal information.</li><li>It does not provide covert tracking or hidden monitoring.</li><li>It does not claim emergency-response or real-time location capabilities.</li></ul>
        </section>

        <footer className={styles.footer}><Link href="/companion-factory">← Back to Companion Factory</Link><span>Family Companion Factory · Concept preview</span></footer>
      </div>
    </main>
  );
}
