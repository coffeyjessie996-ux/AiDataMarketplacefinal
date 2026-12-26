'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import LivingAiCompanion from './LivingAiCompanion';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Verification = {
  pathname: string;
  status: 'allowed' | 'error';
};

function isPublicPath(pathname: string) {
  return (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/marketplace' ||
    pathname === '/for-businesses' ||
    pathname === '/companion-factory' ||
    pathname.startsWith('/companion-factory/')
  );
}

export default function CustomerAccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [verification, setVerification] = useState<Verification | null>(null);
  const publicPath = isPublicPath(pathname);
  const isCompanionExperience =
    pathname === '/companion-factory' || pathname.startsWith('/companion-factory/');

  useEffect(() => {
    if (publicPath) return;
    let active = true;
    setVerification(null);

    const buyerRoom = pathname === '/buyer-deal-room';
    const token = window.localStorage.getItem('auth_token');
    if (!token) {
      window.location.replace(buyerRoom ? '/login' : '/companion-factory');
      return () => { active = false; };
    }

    fetch(`${API}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then(async response => {
        if (response.status === 401 || response.status === 403) {
          window.localStorage.removeItem('auth_token');
          window.location.replace(buyerRoom ? '/login' : '/companion-factory');
          throw new Error('Administrator sign-in required.');
        }
        if (!response.ok) throw new Error('Unable to verify administrator access.');
        return response.json();
      })
      .then(data => {
        if (!active) return;
        const allowedBuyerRoom = buyerRoom && data.user?.role === 'buyer';
        if (data.user?.role !== 'admin' && !allowedBuyerRoom) {
          window.location.replace(buyerRoom ? '/login' : '/companion-factory');
          return;
        }
        setVerification({ pathname, status: 'allowed' });
      })
      .catch(() => {
        if (active) setVerification({ pathname, status: 'error' });
      });

    return () => { active = false; };
  }, [pathname, publicPath]);

  if (!publicPath && verification?.pathname !== pathname) {
    return (
      <main role="status" style={{ minHeight: '55vh', display: 'grid', placeItems: 'center', padding: 24, color: '#e2e8f0', background: '#0f172a' }}>
        <p>Verifying account access…</p>
      </main>
    );
  }

  if (!publicPath && verification?.status === 'error') {
    return (
      <main role="alert" style={{ minHeight: '55vh', display: 'grid', placeItems: 'center', padding: 24, color: '#e2e8f0', background: '#0f172a' }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1>Admin access could not be verified</h1>
          <p>Please check your connection and try again. Internal tools remain locked until your administrator session is verified.</p>
          <button type="button" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </main>
    );
  }

  return (
    <>
      {children}
      {isCompanionExperience && <LivingAiCompanion />}
      {publicPath && (
        <footer
          style={{
            borderTop: '1px solid rgba(148,163,184,.22)',
            background: '#0b1220',
            color: '#cbd5e1',
            padding: '24px 20px',
            marginTop: 36,
          }}
        >
          <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
            <div>
              <strong style={{ display: 'block', color: '#f8fafc' }}>Project EVERYTHING</strong>
              <small>Business document, data preparation, and research support.</small>
            </div>
            <nav aria-label="Site navigation" style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
              <a href="/for-businesses" style={{ color: '#cbd5e1' }}>Business services</a>
              <a href="/marketplace" style={{ color: '#cbd5e1' }}>Data marketplace</a>
              <a href="/privacy" style={{ color: '#cbd5e1' }}>Privacy</a>
              <a href="/terms" style={{ color: '#cbd5e1' }}>Terms</a>
              <a href="mailto:coffeyjessie996@gmail.com" style={{ color: '#cbd5e1' }}>Contact</a>
            </nav>
          </div>
          <p style={{ maxWidth: 1180, margin: '14px auto 0', color: '#94a3b8', fontSize: 12 }}>
            © 2026 Project EVERYTHING. Early-stage business services; all engagements require agreed scope and capacity confirmation.
          </p>
        </footer>
      )}
    </>
  );
}
