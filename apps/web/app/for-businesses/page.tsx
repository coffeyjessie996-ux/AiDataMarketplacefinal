import type { Metadata } from 'next';
import BuyerInquiryForm from './buyer-inquiry-form';

export const metadata: Metadata = {
  title: 'Business Document Processing & Data Cleanup Services',
  description: 'Business document organization, Excel data extraction, spreadsheet cleanup, and data quality checks. Request a scoped project review.',
  alternates: { canonical: '/for-businesses' },
};

const deliverables = [
  { number: '01', title: 'Document register', description: 'A structured list of customer-provided files with agreed identifiers, dates, types, and status fields.' },
  { number: '02', title: 'Excel data extraction', description: 'Specified information transcribed into a clean spreadsheet using your field definitions.' },
  { number: '03', title: 'Completeness checks', description: 'Duplicates, blank fields, and inconsistencies flagged for your team to review.' },
  { number: '04', title: 'Quality-control summary', description: 'A concise summary of files processed, fields completed, exceptions, and items needing human review.' },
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
    <main style={{ minHeight: '100vh', background: '#f5f7fb', color: '#14243a', fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      <div style={{ background: '#0b1728', color: '#c7d4e4', padding: '9px 22px', textAlign: 'center', fontSize: 12, letterSpacing: '.04em' }}>BUSINESS DOCUMENT & DATA SUPPORT · PROJECT EVERYTHING</div>
      <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 24px 70px' }}>
        <nav aria-label="Main navigation" style={{ minHeight: 82, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18, flexWrap: 'wrap' }}>
          <a href="/" style={{ color: '#14243a', textDecoration: 'none', fontWeight: 900, letterSpacing: '.1em' }}>PROJECT EVERYTHING</a>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13 }}><a href="/" style={{ color: '#52637a', textDecoration: 'none' }}>Home</a><a href="/marketplace" style={{ color: '#52637a', textDecoration: 'none' }}>Data marketplace</a></div>
        </nav>
        <section style={{ padding: 'clamp(30px,6vw,68px)', borderRadius: 26, background: 'linear-gradient(120deg,#0b1728,#153454 68%,#12615e)', color: '#fff', boxShadow: '0 24px 65px rgba(13,35,62,.16)' }}>
          <p style={{ color: '#7be4d5', fontSize: 11, fontWeight: 850, letterSpacing: '.19em' }}>BUSINESS DOCUMENT PROCESSING & DATA CLEANUP</p>
          <h1 style={{ maxWidth: 800, margin: '15px 0', fontSize: 'clamp(2.35rem,6vw,4.6rem)', lineHeight: 1.04, letterSpacing: '-.05em' }}>Bring order to your business information.</h1>
          <p style={{ maxWidth: 740, color: '#d1deeb', fontSize: 17, lineHeight: 1.8 }}>We help organize customer-provided documents, extract agreed information into Excel, and identify missing or inconsistent fields—so your team spends less time sorting and more time moving work forward.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 26 }}><a href="#buyer-inquiry" style={{ padding: '14px 20px', borderRadius: 10, background: '#70e0d1', color: '#09243a', fontWeight: 850, textDecoration: 'none' }}>Request a project review ↗</a><a href="#process" style={{ padding: '14px 20px', borderRadius: 10, border: '1px solid rgba(255,255,255,.35)', color: '#fff', fontWeight: 700, textDecoration: 'none' }}>How it works</a></div>
          <p style={{ color: '#b3c5d7', fontSize: 12, lineHeight: 1.6, marginTop: 20 }}>Proposed introductory pilot: $99 for up to 10 text-based files or 50 spreadsheet rows, whichever limit is reached first. Final price and timing are confirmed only after sample review and written scope approval.</p>
        </section>

        <section style={{ marginTop: 58 }}>
          <p style={{ color: '#155eef', fontSize: 11, fontWeight: 850, letterSpacing: '.17em' }}>DEFINED DELIVERABLES</p>
          <h2 style={{ maxWidth: 700, fontSize: 'clamp(1.9rem,4vw,2.8rem)', letterSpacing: '-.04em', margin: '8px 0 24px' }}>Clear outputs. No guesswork.</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
            {deliverables.map(item => <article key={item.number} style={{ padding: 23, border: '1px solid #e2e8f0', borderRadius: 17, background: '#fff', boxShadow: '0 10px 32px rgba(17,35,61,.04)' }}><span style={{ color: '#155eef', fontSize: 11, fontWeight: 900 }}>{item.number} / OUTPUT</span><h3 style={{ margin: '14px 0 9px', fontSize: 18 }}>{item.title}</h3><p style={{ margin: 0, color: '#6b7b90', lineHeight: 1.7, fontSize: 14 }}>{item.description}</p></article>)}
          </div>
        </section>

        <section id="process" style={{ marginTop: 58, padding: 'clamp(24px,4vw,38px)', borderRadius: 22, background: '#eaf1fc', border: '1px solid #dce6f4' }}>
          <p style={{ color: '#155eef', fontSize: 11, fontWeight: 850, letterSpacing: '.17em' }}>A CONTROLLED PROCESS</p><h2 style={{ margin: '8px 0 22px', fontSize: 26, letterSpacing: '-.03em' }}>From request to reviewed delivery.</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 16 }}>
            {[['1. Describe','Tell us the document types, volume, fields, and output you need.'],['2. Review','We review a suitable sample and confirm whether the work fits current capacity.'],['3. Agree','You receive a written scope, quote, and timing for approval.'],['4. Deliver','After approval and payment, we complete the agreed work and provide the workbook and QC summary.']].map(([title, description]) => <article key={title} style={{ padding: 18, borderRadius: 14, background: '#fff' }}><h3 style={{ margin: '0 0 8px', fontSize: 16 }}>{title}</h3><p style={{ margin: 0, color: '#6b7b90', fontSize: 13, lineHeight: 1.7 }}>{description}</p></article>)}
          </div>
        </section>

        <section id="scope" style={{ marginTop: 48, padding: 25, border: '1px solid #f0d9a8', borderRadius: 18, background: '#fffaf0' }}>
          <h2 style={{ margin: '0 0 13px', fontSize: 20 }}>Scope and important limits</h2><ul style={{ color: '#665b48', lineHeight: 1.85, paddingLeft: 22, margin: 0 }}>{boundaries.map(item => <li key={item}>{item}</li>)}</ul>
        </section>
        <div style={{ marginTop: 54 }}><BuyerInquiryForm /></div>
        <footer style={{ marginTop: 42, paddingTop: 20, borderTop: '1px solid #e1e7ef', color: '#8290a3', fontSize: 12 }}>Project EVERYTHING · Early-stage business services · All engagements require agreed scope and capacity confirmation.</footer>
      </div>
    </main>
  );
}
