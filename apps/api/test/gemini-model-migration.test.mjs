import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
const research = readFileSync(new URL('../src/services/ai-research-agent.ts', import.meta.url), 'utf8');
const researchRoute = readFileSync(new URL('../src/routes/ai-research-agent.ts', import.meta.url), 'utf8');
const agents = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/services/agent-work-order-worker.ts', import.meta.url), 'utf8');
const buyerProspects = readFileSync(new URL('../src/routes/buyer-prospects.ts', import.meta.url), 'utf8');

test('all production Gemini fallback paths use the current Flash-Lite model by default', () => {
  for (const source of [cron, research, researchRoute, agents, worker, buyerProspects]) {
    assert.doesNotMatch(source, /gemini-2\.5-flash(?:-lite)?/);
  }
  assert.match(research, /GEMINI_RESEARCH_MODEL \|\| 'gemini-3\.5-flash-lite'/);
  assert.match(worker, /'gemini-3\.5-flash-lite'/);
});

test('scheduled buyer-intent search is fail-closed until paid search grounding is explicitly enabled', () => {
  assert.match(cron, /GEMINI_BUYER_EVIDENCE_SEARCH_ENABLED === 'true'/);
  assert.match(cron, /Buyer-intent web research is paused until paid-tier Google Search grounding/);
  assert.match(buyerProspects, /Gemini Search grounding fallback is paused until paid-tier search access/);
  assert.match(buyerProspects, /GEMINI_BUYER_EVIDENCE_SEARCH_ENABLED !== 'true'/);
});

test('buyer-intent evidence remains grounded and never auto-verifies intent or consent', () => {
  assert.match(cron, /groundingMetadata\?\.groundingChunks/);
  assert.match(cron, /buyerIntentAutoVerified: false/);
  assert.match(cron, /consentChanged: false/);
  assert.match(buyerProspects, /citedUrls\.has\(item\.url\)/);
  assert.match(buyerProspects, /autoVerified: false/);
  assert.match(buyerProspects, /consentChanged: false/);
});
