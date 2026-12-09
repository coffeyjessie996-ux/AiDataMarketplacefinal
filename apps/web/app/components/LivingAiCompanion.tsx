'use client';

import './living-ai-companion.css';

import { useState } from 'react';

const shortcuts = [
  { label: 'Meet the AI workforce', href: '/agents', icon: '👥', detail: 'See departments and configured skills' },
  { label: 'Companion Factory', href: '/companion-factory', icon: '🧞', detail: 'Create and customize AI characters' },
  { label: 'Open Agent Factory', href: '/agent-factory', icon: '⚙️', detail: 'Design and package specialist agents' },
  { label: 'View work orders', href: '/agents/work-orders', icon: '📋', detail: 'Review queued work and results' },
  { label: 'Create digital products', href: '/product-factory', icon: '🎨', detail: 'Explore the product production area' },
];

export default function LivingAiCompanion() {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="living-ai-root">
      {open && (
        <section className="living-ai-panel" role="dialog" aria-modal="false" aria-labelledby="living-ai-title">
          <header className="living-ai-panel-head">
            <div>
              <span className="living-ai-kicker">PROJECT EVERYTHING</span>
              <h2 id="living-ai-title">Your AI companion</h2>
            </div>
            <button className="living-ai-close" onClick={() => setOpen(false)} aria-label="Close companion">×</button>
          </header>
          <div className="living-ai-greeting">
            <div className="living-ai-mini-avatar" aria-hidden="true">🧞</div>
            <div>
              <strong>Well hello! I'm Genie.</strong>
              <p>I can help you find the right team and open the tools they use. What would you like to work on?</p>
            </div>
          </div>
          <div className="living-ai-shortcuts">
            {shortcuts.map((item) => (
              <a href={item.href} key={item.href} className="living-ai-shortcut">
                <span className="living-ai-shortcut-icon" aria-hidden="true">{item.icon}</span>
                <span><strong>{item.label}</strong><small>{item.detail}</small></span>
                <span className="living-ai-arrow" aria-hidden="true">›</span>
              </a>
            ))}
          </div>
          <button className="living-ai-expand" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
            {expanded ? 'Hide how this works' : 'What can Genie do?'}
          </button>
          {expanded && <p className="living-ai-disclosure">This is the first visual companion release. Its character, greeting, and navigation are interactive; live AI conversation, voice, and agent status updates will be connected in a later release.</p>}
          <div className="living-ai-panel-foot"><span className="living-ai-dot" /> Companion interface ready · Live chat not connected</div>
        </section>
      )}
      <button className={`living-ai-launcher ${open ? 'is-open' : ''}`} onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close Genie companion' : 'Open Genie companion'} aria-expanded={open}>
        <span className="living-ai-orbit" />
        <span className="living-ai-bottle" aria-hidden="true">✦</span>
        <span className="living-ai-genie" aria-hidden="true">
          <svg viewBox="0 0 100 112" role="img" aria-label="Friendly genie character">
            <defs>
              <linearGradient id="genieBody" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9ff7ff"/><stop offset=".52" stopColor="#45c9ef"/><stop offset="1" stopColor="#5275e8"/></linearGradient>
              <linearGradient id="genieTail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8ef5f0"/><stop offset="1" stopColor="#6578ed"/></linearGradient>
            </defs>
            <path d="M49 70 C47 83 65 85 60 96 C55 106 35 103 25 96 C39 98 44 91 38 85 C32 79 38 73 40 69Z" fill="url(#genieTail)"/>
            <path d="M31 60 C18 64 16 76 8 77 C18 85 33 81 39 72Z" fill="url(#genieBody)"/>
            <path d="M67 60 C82 60 84 72 94 70 C90 82 74 83 65 72Z" fill="url(#genieBody)"/>
            <path d="M29 47 C25 25 37 10 52 10 C69 10 78 26 72 48 C69 61 61 67 50 67 C39 67 32 60 29 47Z" fill="url(#genieBody)" stroke="#c9fbff" strokeWidth="2"/>
            <path d="M31 31 C25 19 32 8 46 8 C53 0 69 7 70 18 C60 13 54 18 46 17 C40 24 36 28 31 31Z" fill="#e8fbff"/>
            <path d="M39 39 Q43 43 47 39 M56 39 Q60 43 64 39" fill="none" stroke="#174c78" strokeWidth="3" strokeLinecap="round"/>
            <path d="M45 51 Q51 57 58 50" fill="none" stroke="#174c78" strokeWidth="2.8" strokeLinecap="round"/>
            <path d="M35 28 Q51 21 68 29" fill="none" stroke="#e4ffff" strokeWidth="2" opacity=".7"/>
            <circle cx="76" cy="17" r="4" fill="#ffe8a3"/>
          </svg>
        </span>
        <span className="living-ai-launcher-label">{open ? 'Close Genie' : 'Meet Genie'}</span>
      </button>
    </div>
  );
}
