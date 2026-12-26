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
    <main style={{ minHeight: '100vh', background: "linear-gradient(180deg,rgba(5,16,32,.68),rgba(5,16,32,.84)), url('https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=2200&q=90') center/cover fixed", color: '#fff', fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      <div style={{ background: 'rgba(4,13,27,.48)', color: '#fff', textShadow: '0 2px 12px rgba(0,0,0,.5)', padding: '9px 22px', textAlign: 'center', fontSize: 12, letterSpacing: '.04em' }}>BUSINESS DOCUMENT & DATA SUPPORT · PROJECT EVERYTHING</div>
      <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 24px 70px' }}>
        <nav aria-label="Main navigation" style={{ minHeight: 82, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18, flexWrap: 'wrap' }}>
          <a href="/" style={{ color: '#fff', textDecoration: 'none', fontWeight: 900, textShadow: '0 2px 12px rgba(0,0,0,.65)', letterSpacing: '.1em' }}>PROJECT EVERYTHING</a>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13 }}><a href="/" style={{ color: '#fff', textDecoration: 'none', fontWeight: 750, textShadow: '0 2px 10px rgba(0,0,0,.7)' }}>Home</a><a href="/marketplace" style={{ color: '#fff', fontWeight: 750, textShadow: '0 2px 10px rgba(0,0,0,.7)', textDecoration: 'none' }}>Data marketplace</a></div>
        </nav>
        <section style={{ padding: 'clamp(30px,6vw,68px)', borderRadius: 26, background: 'linear-gradient(120deg,rgba(4,17,36,.82),rgba(12,35,62,.72) 68%,rgba(29,39,79,.68))', border: '1px solid rgba(255,255,255,.2)', color: '#fff', boxShadow: '0 24px 65px rgba(0,0,0,.28)', backdropFilter: 'blur(10px)' }}>
          <p style={{ color: '#b9dcff', fontSize: 11, fontWeight: 850, letterSpacing: '.19em' }}>BUSINESS DOCUMENT PROCESSING & DATA CLEANUP</p>
          <h1 style={{ maxWidth: 800, margin: '15px 0', fontSize: 'clamp(2.35rem,6vw,4.6rem)', lineHeight: 1.04, letterSpacing: '-.05em' }}>Bring order to your business information.</h1>
          <p style={{ maxWidth: 740, color: '#f0f5ff', fontSize: 17, lineHeight: 1.8 }}>We help organize customer-provided documents, extract agreed information into Excel, and identify missing or inconsistent fields—so your team spends less time sorting and more time moving work forward.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 26 }}><a href="#buyer-inquiry" style={{ padding: '14px 20px', borderRadius: 10, background: 'linear-gradient(135deg,#238cff,#7657ff)', color: '#fff', fontWeight: 850, textDecoration: 'none' }}>Request a project review ↗</a><a href="#process" style={{ padding: '14px 20px', borderRadius: 10, border: '1px solid rgba(255,255,255,.35)', color: '#fff', fontWeight: 700, textDecoration: 'none' }}>How it works</a></div>
          <p style={{ color: '#e5efff', fontSize: 12, lineHeight: 1.6, marginTop: 20 }}>Proposed introductory pilot: $99 for up to 10 text-based files or 50 spreadsheet rows, whichever limit is reached first. Final price and timing are confirmed only after sample review and written scope approval.</p>
        </section>

        <section style={{ marginTop: 58 }}>
          <p style={{ color: '#b9dcff', fontSize: 11, fontWeight: 850, letterSpacing: '.17em' }}>DEFINED DELIVERABLES</p>
          <h2 style={{ maxWidth: 700, fontSize: 'clamp(1.9rem,4vw,2.8rem)', letterSpacing: '-.04em', margin: '8px 0 24px' }}>Clear outputs. No guesswork.</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
            {deliverables.map(item => <article key={item.number} style={{ padding: 23, border: '1px solid rgba(255,255,255,.24)', borderRadius: 17, background: 'rgba(8,22,42,.72)', color: '#fff', boxShadow: '0 10px 32px rgba(0,0,0,.2)', backdropFilter: 'blur(9px)' }}><span style={{ color: '#b9dcff', fontSize: 11, fontWeight: 900 }}>{item.number} / OUTPUT</span><h3 style={{ margin: '14px 0 9px', fontSize: 18 }}>{item.title}</h3><p style={{ margin: 0, color: '#e0eaf5', lineHeight: 1.7, fontSize: 14 }}>{item.description}</p></article>)}
          </div>
        </section>

        <section id="process" style={{ marginTop: 58, padding: 'clamp(24px,4vw,38px)', borderRadius: 22, background: 'rgba(8,22,42,.78)', border: '1px solid rgba(255,255,255,.22)', color: '#fff', backdropFilter: 'blur(10px)' }}>
          <p style={{ color: '#155eef', fontSize: 11, fontWeight: 850, letterSpacing: '.17em' }}>A CONTROLLED PROCESS</p><h2 style={{ margin: '8px 0 22px', fontSize: 26, letterSpacing: '-.03em' }}>From request to reviewed delivery.</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 16 }}>
            {[['1. Describe','Tell us the document types, volume, fields, and output you need.'],['2. Review','We review a suitable sample and confirm whether the work fits current capacity.'],['3. Agree','You receive a written scope, quote, and timing for approval.'],['4. Deliver','After approval and payment, we complete the agreed work and provide the workbook and QC summary.']].map(([title, description]) => <article key={title} style={{ padding: 18, borderRadius: 14, background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.16)', color: '#fff' }}><h3 style={{ margin: '0 0 8px', fontSize: 16 }}>{title}</h3><p style={{ margin: 0, color: '#e0eaf5', fontSize: 13, lineHeight: 1.7 }}>{description}</p></article>)}
          </div>
        </section>

        <section id="scope" style={{ marginTop: 48, padding: 25, border: '1px solid rgba(185,220,255,.28)', borderRadius: 18, background: 'rgba(8,22,42,.78)', color: '#fff', backdropFilter: 'blur(9px)' }}>
          <h2 style={{ margin: '0 0 13px', fontSize: 20 }}>Scope and important limits</h2><ul style={{ color: '#eaf2ff', lineHeight: 1.85, paddingLeft: 22, margin: 0 }}>{boundaries.map(item => <li key={item}>{item}</li>)}</ul>
        </section>
        <div style={{ marginTop: 54 }}><BuyerInquiryForm /></div>
        <footer style={{ marginTop: 42, paddingTop: 20, borderTop: '1px solid rgba(255,255,255,.25)', color: '#e4edf8', textShadow: '0 2px 10px rgba(0,0,0,.65)', fontSize: 12 }}>Project EVERYTHING · Early-stage business services · All engagements require agreed scope and capacity confirmation.</footer>
      </div>
    </main>
  );
}
