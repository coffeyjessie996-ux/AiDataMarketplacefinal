'use client';

import { usePathname } from 'next/navigation';
import LivingAiCompanion from './LivingAiCompanion';

export default function CustomerAccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isCompanionExperience =
    pathname === '/companion-factory' || pathname.startsWith('/companion-factory/');

  return (
    <>
      {children}
      {isCompanionExperience && <LivingAiCompanion />}
      <footer
        style={{
          borderTop: '1px solid rgba(148,163,184,.22)',
          background: '#0b1220',
          color: '#cbd5e1',
          padding: '24px 20px',
          marginTop: 36,
        }}
      >
        <div
          style={{
            maxWidth: 1180,
            margin: '0 auto',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div>
            <strong style={{ display: 'block', color: '#f8fafc' }}>AI Companion Factory</strong>
            <small>Your character. Your companion. Your possibilities.</small>
          </div>
          <nav aria-label="Legal and support" style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
            <a href="/privacy" style={{ color: '#cbd5e1' }}>Privacy Policy</a>
            <a href="/terms" style={{ color: '#cbd5e1' }}>Terms of Service</a>
            <a href="mailto:coffeyjessie996@gmail.com" style={{ color: '#cbd5e1' }}>Contact</a>
          </nav>
        </div>
        <p style={{ maxWidth: 1180, margin: '14px auto 0', color: '#94a3b8', fontSize: 12 }}>
          © 2026 AI Companion Factory.
        </p>
      </footer>
    </>
  );
}
