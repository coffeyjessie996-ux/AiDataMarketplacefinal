import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const route = readFileSync(new URL('../src/routes/buyer-prospects.ts', import.meta.url), 'utf8');
const evidenceRoute = route.slice(
  route.indexOf("router.post('/:id/evidence-search'"),
  route.indexOf("router.post('/:id/review'")
);

test('buyer evidence search can run with Gemini when OpenAI quota is exhausted or absent', () => {
  assert.match(evidenceRoute, /const geminiKey = process\.env\.GEMINI_API_KEY/);
  assert.match(evidenceRoute, /if \(!openAiKey && !geminiKey\)/);
  assert.match(evidenceRoute, /generativelanguage\.googleapis\.com/);
  assert.match(evidenceRoute, /tools: \[\{ google_search: \{\} \}\]/);
  assert.match(evidenceRoute, /provider = 'gemini'/);
});

test('Gemini evidence URLs must be grounded in Google Search citations', () => {
  assert.match(evidenceRoute, /groundingMetadata\?\.groundingChunks/);
  assert.match(evidenceRoute, /citedUrls\.has\(item\.url\)/);
  assert.match(evidenceRoute, /url\.protocol === 'https:'/);
});

test('evidence research never verifies buyer intent or consent automatically', () => {
  assert.match(evidenceRoute, /autoVerified: false/);
  assert.match(evidenceRoute, /consentChanged: false/);
  assert.match(evidenceRoute, /No buyer intent or consent status was changed/);
});
