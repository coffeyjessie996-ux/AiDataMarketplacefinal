'use client';

import './living-ai-companion.css';
import { useEffect, useMemo, useState } from 'react';

const shortcuts = [
  { label: 'Meet the AI workforce', href: '/agents', icon: '👥', detail: 'See departments and configured skills' },
  { label: 'Companion Factory', href: '/companion-factory', icon: '🧞', detail: 'Create and customize AI characters' },
  { label: 'Open Agent Factory', href: '/agent-factory', icon: '⚙️', detail: 'Design and package specialist agents' },
  { label: 'View work orders', href: '/agents/work-orders', icon: '📋', detail: 'Review queued work and results' },
  { label: 'Create digital products', href: '/product-factory', icon: '🎨', detail: 'Explore the product production area' },
];

const GREETING = 'Greetings, human! I am LS, your personal AI companion. My systems are online, my personality is activated, and I am ready to assist you. What shall we create today?';
const VOICE_PREFS_KEY = 'companion-factory.ls-voice.v1';

export default function LivingAiCompanion() {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState('auto');
  const [voiceURI, setVoiceURI] = useState('');
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const supported = typeof window !== 'undefined' &&
      'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
    setVoiceSupported(supported);
    if (!supported) return;
    const synth = window.speechSynthesis;
    const loadVoices = () => setVoices(synth.getVoices());
    loadVoices();
    synth.addEventListener('voiceschanged', loadVoices);
    try {
      const saved = window.localStorage.getItem(VOICE_PREFS_KEY);
      if (saved) {
        const prefs = JSON.parse(saved);
        if (typeof prefs.language === 'string') setVoiceLanguage(prefs.language);
        if (typeof prefs.voiceURI === 'string') setVoiceURI(prefs.voiceURI);
      }
    } catch { /* Keep browser defaults when local preferences are unavailable. */ }
    return () => {
      synth.removeEventListener('voiceschanged', loadVoices);
      synth.cancel();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify({ language: voiceLanguage, voiceURI }));
    } catch { /* Voice preferences remain usable for this session. */ }
  }, [voiceLanguage, voiceURI]);

  useEffect(() => {
    if (!voiceSupported) return;
    const synth = window.speechSynthesis;
    const update = () => setSpeaking(synth.speaking);
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [voiceSupported]);

  const languages = useMemo(() => {
    const unique = new Map<string, string>();
    voices.forEach((voice) => {
      if (voice.lang) unique.set(voice.lang, voice.lang);
    });
    return Array.from(unique.values()).sort((a, b) => a.localeCompare(b));
  }, [voices]);

  function speakGreeting() {
    if (!voiceSupported) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(GREETING);
    const preferredLanguage = voiceLanguage === 'auto' ? navigator.language : voiceLanguage;
    const selectedVoice = voices.find((voice) => voice.voiceURI === voiceURI) ||
      voices.find((voice) => voice.lang.toLowerCase() === preferredLanguage.toLowerCase()) ||
      voices.find((voice) => voice.lang.toLowerCase().startsWith(preferredLanguage.split('-')[0].toLowerCase())) ||
      voices.find((voice) => voice.default) || voices[0];
    if (selectedVoice) {
      utterance.voice = selectedVoice;
      utterance.lang = selectedVoice.lang;
    } else {
      utterance.lang = preferredLanguage || 'en-US';
    }
    // A slightly lower rate and brighter pitch create a friendly synthetic character style.
    utterance.rate = 0.94;
    utterance.pitch = 1.16;
    utterance.volume = 1;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  }

  function stopGreeting() {
    if (voiceSupported) window.speechSynthesis.cancel();
    setSpeaking(false);
  }

  return (
    <div className="living-ai-root">
      {open && (
        <section className="living-ai-panel" role="dialog" aria-modal="false" aria-labelledby="living-ai-title">
          <header className="living-ai-panel-head">
            <div>
              <span className="living-ai-kicker">COMPANION FACTORY</span>
              <h2 id="living-ai-title">Meet LS</h2>
            </div>
            <button className="living-ai-close" onClick={() => { stopGreeting(); setOpen(false); }} aria-label="Close companion">×</button>
          </header>
          <div className="living-ai-greeting">
            <div className="living-ai-mini-avatar" aria-hidden="true">✦</div>
            <div>
              <strong>Greetings, human! I&apos;m LS.</strong>
              <p>Your personal AI companion character. My visual identity and greeting are ready; live AI conversation and professional task execution are still being connected.</p>
            </div>
          </div>
          <div className="living-ai-voice">
            <label htmlFor="ls-voice-language">Spoken language</label>
            <select id="ls-voice-language" value={voiceLanguage} onChange={(event) => { setVoiceLanguage(event.target.value); setVoiceURI(''); }}>
              <option value="auto">Automatic · device language</option>
              {languages.map((language) => <option key={language} value={language}>{language}</option>)}
            </select>
            <label htmlFor="ls-voice-choice">Available device voice</label>
            <select id="ls-voice-choice" value={voiceURI} onChange={(event) => setVoiceURI(event.target.value)} disabled={!voiceSupported || voices.length === 0}>
              <option value="">Best match for selected language</option>
              {voices.filter((voice) => voiceLanguage === 'auto' || voice.lang.toLowerCase().startsWith(voiceLanguage.toLowerCase())).map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>
              ))}
            </select>
            <div className="living-ai-voice-actions">
              <button type="button" onClick={speakGreeting} disabled={!voiceSupported}>▶ {speaking ? 'Replay LS greeting' : 'Hear LS speak'}</button>
              <button type="button" onClick={stopGreeting} disabled={!voiceSupported || !speaking}>■ Stop</button>
            </div>
            <p className="living-ai-voice-note">
              {voiceSupported
                ? 'Uses voices installed on this device. Available languages and the exact sound can vary by browser and device.'
                : 'Speech playback is not supported in this browser. The greeting remains available as text.'}
            </p>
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
            {expanded ? 'Hide how this works' : 'What can LS do today?'}
          </button>
          {expanded && <p className="living-ai-disclosure">LS can introduce the Companion Factory and open its product areas. The current voice is browser-based speech playback, not a connected AI conversation or a guaranteed identical voice across languages. Skills, saved identity sync, and live professional work are still under development.</p>}
          <div className="living-ai-panel-foot"><span className="living-ai-dot" /> Character interface ready · Conversation runtime not connected</div>
        </section>
      )}
      <button className={`living-ai-launcher ${open ? 'is-open' : ''}`} onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close LS companion' : 'Open LS companion'} aria-expanded={open}>
        <span className="living-ai-orbit" />
        <span className="living-ai-bottle" aria-hidden="true">✦</span>
        <span className="living-ai-genie" aria-hidden="true">
          <svg viewBox="0 0 100 112" role="img" aria-label="LS friendly AI character">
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
        <span className="living-ai-launcher-label">{open ? 'Close LS' : 'Meet LS'}</span>
      </button>
    </div>
  );
}
