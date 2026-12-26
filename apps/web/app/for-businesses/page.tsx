import type { Metadata } from 'next';
import BuyerInquiryForm from './buyer-inquiry-form';

export const metadata: Metadata = {
  title: 'Document & Data Cleanup for Businesses | Project EVERYTHING',
  description: 'Request a scoped pilot for document organization, spreadsheet extraction, and data quality checks.',
  alternates: { canonical: '/for-businesses' },
};

const deliverables = [
  { title: 'Document register', description: 'A structured list of customer-provided files with agreed identifiers, dates, types, and status fields.' },
  { title: 'Excel data extraction', description: 'Specified information transcribed into a clean spreadsheet using the customer’s field definitions.' },
  { title: 'Completeness checks', description: 'Duplicates, blank fields, and inconsistencies flagged for the customer’s review—not silently corrected.' },
  { title: 'Quality-control summary', description: 'A concise summary of files processed, fields completed, exceptions, and items needing human review.' },
];

const boundaries = [
  'You provide the documents and tell us exactly which fields to capture.',
  'We do not provide legal, accounting, engineering, environmental, title, underwriting, or regulatory opinions.',
  'We do not make business decisions or certify the accuracy of source documents.',
  'Do not send sensitive personal information, passwords, payment-card data, or confidential records through this inquiry form.',
  'No order is accepted and no payment is taken until we review the sample, confirm capacity, and agree to a written scope.',
];

export default function ForBusinessesPage() {
  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 18px 64px' }}>
      <nav aria-label="Main navigation" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 42 }}>
        <a href="/" style={{ color: '#f8fafc', fontWeight: 900, letterSpacing: '.12em', textDecoration: 'none' }}>PROJECT EVERYTHING</a>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <a href="/marketplace" style={{ color: '#cbd5e1', textDecoration: 'none' }}>Data marketplace</a>
          <a href="/companion-factory" style={{ color: '#cbd5e1', textDecoration: 'none' }}>Companion Factory</a>
        </div>
      </nav>

      <section style={{ padding: 'clamp(26px,5vw,58px)', borderRadius: 22, border: '1px solid rgba(56,189,248,.24)', background: 'radial-gradient(circle at 90% 10%, rgba(20,184,166,.18), transparent 35%), linear-gradient(135deg, #0f172a, #101d2a)' }}>
        <p style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800, letterSpacing: '.18em', margin: '0 0 14px' }}>BUSINESS DOCUMENT & DATA SERVICES</p>
        <h1 style={{ maxWidth: 820, color: '#fff', fontSize: 'clamp(2.2rem, 6vw, 4.2rem)', lineHeight: 1.06, letterSpacing: '-.045em', margin: '0 0 18px' }}>Turn scattered business records into organized, usable data.</h1>
        <p style={{ maxWidth: 790, color: '#cbd5e1', fontSize: 'clamp(1rem, 2vw, 1.15rem)', lineHeight: 1.75, margin: '0 0 24px' }}>We are opening with a narrow, AI-assisted service: organize customer-provided documents, extract agreed information into Excel, and flag missing or inconsistent fields so your team can review them.</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <a href="#buyer-inquiry" style={{ display: 'inline-flex', padding: '13px 19px', borderRadius: 9, background: 'linear-gradient(135deg,#38bdf8,#14b8a6)', color: '#04111b', fontWeight: 900, textDecoration: 'none' }}>Request a pilot quote</a>
          <a href="#scope" style={{ display: 'inline-flex', padding: '13px 19px', borderRadius: 9, border: '1px solid rgba(148,163,184,.4)', color: '#f8fafc', fontWeight: 700, textDecoration: 'none' }}>Review scope & limits</a>
        </div>
        <p style={{ color: '#9fb1c3', fontSize: 12, lineHeight: 1.6, margin: '16px 0 0' }}>Proposed introductory pilot: $99 for a small, simple batch—up to 10 text-based files or 50 spreadsheet rows, whichever limit is reached first. Final price and timing are confirmed only after sample review and written scope approval.</p>
      </section>

      <section style={{ marginTop: 48 }}>
        <p style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800, letterSpacing: '.16em' }}>WHAT YOU RECEIVE</p>
        <h2 style={{ color: '#fff', fontSize: 'clamp(1.7rem, 4vw, 2.4rem)', margin: '8px 0 22px' }}>A defined output your team can check.</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
          {deliverables.map((item) => <article key={item.title} style={{ padding: 21, border: '1px solid rgba(148,163,184,.18)', borderRadius: 14, background: 'rgba(15,23,42,.58)' }}>
            <h3 style={{ color: '#fff', fontSize: 18, margin: '0 0 9px' }}>{item.title}</h3>
            <p style={{ color: '#aebdce', lineHeight: 1.65, margin: 0 }}>{item.description}</p>
          </article>)}
        </div>
      </section>

      <section style={{ marginTop: 48 }}>
        <p style={{ color: '#67e8f9', fontSize: 12, fontWeight: 800, letterSpacing: '.16em' }}>HOW IT WORKS</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14 }}>
          {[
            ['1. Describe', 'Tell us the document types, approximate volume, fields, and output you need.'],
            ['2. Review', 'We review a suitable sample and decide whether the work fits our current capacity.'],
            ['3. Agree', 'You receive a written scope, fixed quote, and timing for approval.'],
            ['4. Deliver', 'After approval and payment, we complete the agreed work and provide the workbook and QC summary.'],
          ].map(([title, description]) => <article key={title} style={{ padding: 20, borderRadius: 14, background: 'rgba(15,23,42,.7)', border: '1px solid rgba(148,163,184,.15)' }}>
            <h3 style={{ color: '#fff', margin: '0 0 8px', fontSize: 18 }}>{title}</h3>
            <p style={{ color: '#aebdce', lineHeight: 1.65, margin: 0 }}>{description}</p>
          </article>)}
        </div>
      </section>

      <section id="scope" style={{ marginTop: 48, padding: 24, border: '1px solid rgba(245,158,11,.25)', borderRadius: 16, background: 'rgba(120,78,5,.10)' }}>
        <h2 style={{ color: '#fff', margin: '0 0 14px' }}>Scope and important limits</h2>
        <ul style={{ color: '#d3dce7', lineHeight: 1.8, paddingLeft: 22, margin: 0 }}>
          {boundaries.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>

      <BuyerInquiryForm />

      <footer style={{ marginTop: 42, paddingTop: 20, borderTop: '1px solid rgba(148,163,184,.15)', color: '#8293a7', fontSize: 13 }}>
        Project EVERYTHING · Early-stage business services · All engagements require agreed scope and capacity confirmation.
      </footer>
    </main>
  );
}
