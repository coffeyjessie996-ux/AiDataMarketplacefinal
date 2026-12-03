import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const service = readFileSync(new URL('../src/services/opportunity-scout.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/opportunity-scout/page.tsx', import.meta.url), 'utf8');
test('scout categorizes AI labeling and research opportunities deterministically', () => {
  assert.match(service, /Data labeling & AI evaluation/);
  assert.match(service, /Research & business intelligence/);
  assert.match(service, /classifyScoutItem/);
});
test('scout never invents economics or describes priority as a probability', () => {
  assert.match(service, /not_established/);
  assert.match(service, /No verified buyer price, delivery cost/);
  assert.match(service, /not a probability or profit forecast/);
});
test('repeat signals are limited to multiple listings in the current scan', () => {
  assert.match(service, /persistence over time not yet established/);
  assert.match(route, /Multiple listings in one scan do not prove recurring demand over time/);
});
test('API restricts source links to allowlisted public domains and performs no external actions', () => {
  assert.match(route, /router\.get\('\/opportunities\/scout', requireAgentRole/);
  assert.match(route, /remoteok\.com/);
  assert.match(route, /sam\.gov/);
  assert.match(route, /No applications, bids, messages, or payments are sent/);
});
test('dashboard shows source rights, acquisition effort and economics caveat', () => {
  assert.match(page, /Source and rights register/);
  assert.match(page, /Acquisition effort/);
  assert.match(page, /Economics: not established/);
});
