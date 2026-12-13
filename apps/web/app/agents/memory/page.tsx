'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Memory = {
  sourceTaskId: string;
  agentName: string;
  taskName: string;
  completedAt: string;
  relevance: number;
  memory: {
    summary: string;
    lessons: string[];
    decisions: string[];
    openItems: string[];
    confidence: string;
    evidenceRefs: string[];
  };
};

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

export default function SharedAgentMemoryPage() {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [source, setSource] = useState('');

  const load = useCallback(async (search = '') => {
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Sign in with an administrator account to view workforce memory.');
      const suffix = search ? `?q=${encodeURIComponent(search)}` : '';
      const response = await fetch(`${API}/agents/memory${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load shared team memory.');
      setMemories(Array.isArray(result.memories) ? result.memories : []);
      setSource(result.source || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load shared team memory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void load(query.trim());
  };

  return (
    <main style={{ minHeight: '100vh', padding: '28px 18px', background: '#0b1220', color: '#e5edf8' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <AgentWorkspaceNav />
        <header style={{ marginBottom: 22 }}>
          <p style={{ color: '#60a5fa', letterSpacing: 2, fontSize: 12, fontWeight: 700 }}>WORKFORCE KNOWLEDGE</p>
          <h1 style={{ fontSize: 'clamp(30px, 5vw, 42px)', margin: '8px 0' }}>Shared Team Memory</h1>
          <p style={{ color: '#a8b6ca', lineHeight: 1.6, maxWidth: 820 }}>
            Past work is saved as reusable summaries, lessons, decisions, open items, and evidence references.
            Teams can retrieve relevant history before starting related work.
          </p>
        </header>

        <form onSubmit={submit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search past work, teams, buyers, research, or decisions"
            aria-label="Search shared memory"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '12px 14px', borderRadius: 9, border: '1px solid #334155', background: '#111c2e', color: '#f8fafc' }}
          />
          <button type="submit" disabled={loading} style={{ padding: '12px 18px', borderRadius: 9, border: '1px solid #3b82f6', background: '#1d4ed8', color: 'white', fontWeight: 700 }}>
            Search memory
          </button>
          <button type="button" disabled={loading} onClick={() => { setQuery(''); void load(); }} style={{ padding: '12px 18px', borderRadius: 9, border: '1px solid #334155', background: '#17263a', color: '#dbeafe' }}>
            Show latest
          </button>
        </form>

        <div style={{ color: '#94a3b8', fontSize: 13, marginBottom: 14 }}>
          {loading ? 'Loading memory…' : `${memories.length} memory records • ${source || 'live task history'}`}
        </div>
        {error && <p role="alert" style={{ padding: 14, borderRadius: 9, background: '#3f1d2a', color: '#fecdd3' }}>{error}</p>}
        {!loading && !error && memories.length === 0 && (
          <section style={{ padding: 22, border: '1px solid #334155', borderRadius: 12, background: '#101a2b' }}>
            <strong>No matching saved memories yet.</strong>
            <p style={{ color: '#a8b6ca', lineHeight: 1.5 }}>As agent runs complete through the connected task lifecycle, their summaries and lessons will appear here. Existing task history is not automatically treated as verified knowledge.</p>
          </section>
        )}

        <div style={{ display: 'grid', gap: 14 }}>
          {memories.map(item => (
            <article key={item.sourceTaskId} style={{ padding: 18, border: '1px solid #334155', borderRadius: 12, background: '#101a2b' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ color: '#f8fafc', fontSize: 16 }}>{item.agentName}</strong>
                  <p style={{ color: '#93c5fd', margin: '5px 0', fontSize: 13 }}>{item.taskName}</p>
                  <p style={{ color: '#94a3b8', margin: 0, fontSize: 12 }}>{dateLabel(item.completedAt)} • relevance {Math.round(item.relevance * 100)}%</p>
                </div>
                <span style={{ border: '1px solid #475569', borderRadius: 20, padding: '5px 10px', color: '#cbd5e1', fontSize: 11, textTransform: 'uppercase' }}>{item.memory.confidence.replace('_', ' ')}</span>
              </div>
              <p style={{ color: '#dbeafe', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{item.memory.summary}</p>
              {item.memory.lessons.length > 0 && <section><strong style={{ fontSize: 13 }}>Lessons</strong><ul>{item.memory.lessons.map((value, i) => <li key={i} style={{ color: '#cbd5e1', marginTop: 4 }}>{value}</li>)}</ul></section>}
              {item.memory.decisions.length > 0 && <section><strong style={{ fontSize: 13 }}>Decisions</strong><ul>{item.memory.decisions.map((value, i) => <li key={i} style={{ color: '#cbd5e1', marginTop: 4 }}>{value}</li>)}</ul></section>}
              {item.memory.openItems.length > 0 && <section><strong style={{ fontSize: 13 }}>Open items</strong><ul>{item.memory.openItems.map((value, i) => <li key={i} style={{ color: '#cbd5e1', marginTop: 4 }}>{value}</li>)}</ul></section>}
              {item.memory.evidenceRefs.length > 0 && <section><strong style={{ fontSize: 13 }}>Evidence</strong><ul>{item.memory.evidenceRefs.map((value, i) => <li key={i}><a href={value} target="_blank" rel="noreferrer" style={{ color: '#93c5fd', overflowWrap: 'anywhere' }}>{value}</a></li>)}</ul></section>}
            </article>
          ))}
        </div>
        <p style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.5, marginTop: 22 }}>
          Memory is a working aid, not an independent source of truth. Each item retains its completion date and confidence label. Verify current facts and source evidence before acting. Search uses inexpensive keyword matching and recency; no paid vector or embedding service is used.
        </p>
      </div>
    </main>
  );
}
