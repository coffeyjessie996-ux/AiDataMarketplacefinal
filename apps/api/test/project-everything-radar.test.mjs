import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/deal-radar/page.tsx', import.meta.url), 'utf8');

test('Deal Radar is administrator-only and uses only opt-in buyer demand', () => {
  assert.match(route, /router\.get\('\/broker\/admin\/radar', requireBrokerAdmin/);
  assert.match(route, /status: 'BROKER_REQUEST_OPEN', contactConsentAt: \{ not: null \}/);
});

test('Deal Radar excludes supplier offers without authority, rights and intro consent attestations', () => {
  assert.match(route, /meta\.ownerAuthorized !== true \|\| meta\.rightsConfirmed !== true \|\| !meta\.introConsentAt/);
  assert.match(route, /self_attested_not_independently_verified/);
});

test('Deal Radar calculates directional fit without exposing personal contacts or claiming profit', () => {
  assert.match(route, /categoryMatch/);
  assert.match(route, /locationMatch/);
  assert.match(route, /priceFit/);
  assert.match(route, /spreadSignalCents/);
  assert.match(route, /not profit, margin, available cash/);
  assert.doesNotMatch(route.slice(route.indexOf("router.get('/broker/admin/radar'"), route.indexOf("router.get('/broker/admin/deals'")), /buyerEmail|supplierEmail|contactName/);
});

test('Deal Radar UI labels the budget spread as a non-profit signal and links to deal controls', () => {
  assert.match(page, /Deal Radar/);
  assert.match(page, /Budget less asking price/);
  assert.match(page, /not profit or verified margin/);
  assert.match(page, /Self-attested/);
  assert.match(page, /candidate pairs/i);
});
