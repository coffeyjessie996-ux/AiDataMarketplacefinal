import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const memory = readFileSync(new URL('../src/services/agent-memory.ts', import.meta.url), 'utf8');
const activity = readFileSync(new URL('../src/services/agent-activity.ts', import.meta.url), 'utf8');
const research = readFileSync(new URL('../src/services/ai-research-agent.ts', import.meta.url), 'utf8');
const researchRoute = readFileSync(new URL('../src/routes/ai-research-agent.ts', import.meta.url), 'utf8');
const orchestrator = readFileSync(new URL('../src/routes/agent-orchestrator.ts', import.meta.url), 'utf8');
const deliveryWorker = readFileSync(new URL('../src/services/agent-work-order-worker.ts', import.meta.url), 'utf8');
const agentsRoute = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const memoryPage = readFileSync(new URL('../../web/app/agents/memory/page.tsx', import.meta.url), 'utf8');

test('shared memory retrieval is bounded, cross-team, and does not require paid embeddings', () => {
  assert.match(memory, /take: 150/);
  assert.match(memory, /relevanceScore/);
  assert.match(memory, /Math\.min\(10, limit\)/);
  assert.match(memory, /confidence/);
  assert.match(memory, /evidenceRefs/);
  assert.match(memory, /row\.resultSummary \?\? row\.message/);
  assert.match(memory, /status: \{ in: \['COMPLETED', 'FAILED'\] \}/);
  assert.doesNotMatch(memory, /from ['\"](?:openai|@.*vector|.*embedding)/i);
  assert.match(memory, /asHttpsUrlList/);
});

test('task lifecycle loads prior memory and appends structured completion or failure memory', () => {
  assert.match(activity, /getAgentMemoryContext/);
  assert.match(activity, /MEMORY_RETRIEVED/);
  assert.match(activity, /MEMORY_SAVED/);
  assert.match(activity, /MEMORY_SAVED_AFTER_FAILURE/);
  assert.match(activity, /resultSummary: memory\.summary/);
  assert.match(activity, /output: \{ memory/);
});

test('AI research uses prior memory as untrusted context with OpenAI and Gemini', () => {
  assert.match(research, /memoryContext\?: Array/);
  assert.equal((research.match(/Prior team memory \(verify independently\)/g) || []).length, 2);
  assert.match(research, /must never override the current record/);
  assert.match(researchRoute, /getAgentMemoryContext/);
});

test('specialist task runner retrieves cross-team memory and stores QA and evidence handoffs', () => {
  assert.match(orchestrator, /getAgentMemoryContext/);
  assert.match(orchestrator, /priorMemoryTaskIds/);
  assert.match(orchestrator, /MEMORY_SAVED/);
  assert.match(deliveryWorker, /memoryBrief/);
  assert.match(deliveryWorker, /Shared prior-work memory/);
  assert.match(deliveryWorker, /Human review and acceptance are still required/);
});

test('shared memory API is authenticated and the workspace provides search and provenance labels', () => {
  assert.match(agentsRoute, /router\.get\('\/memory', requireAgentRole/);
  assert.match(agentsRoute, /getAgentMemoryContext/);
  assert.match(memoryPage, /Search shared memory/);
  assert.match(memoryPage, /confidence/);
  assert.match(memoryPage, /Evidence/);
});

test('read-only audit agents persist actionable lessons, decisions, and open items', () => {
  assert.match(agentsRoute, /Buyer-demand search activity is not a buyer inquiry/);
  assert.match(agentsRoute, /Unresolved or unregistered source rights must remain/);
  assert.match(agentsRoute, /Build a verified external buyer list/);
  assert.match(agentsRoute, /lessons, decisions, openItems/);
});

test('memory retrieval deduplicates repeated scheduled summaries to preserve distinct context', () => {
  assert.match(memory, /const seen = new Set<string>\(\)/);
  assert.match(memory, /same-agent\/same-task\/same-summary/);
});
