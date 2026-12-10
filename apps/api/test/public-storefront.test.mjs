import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rootPage = readFileSync(new URL('../../web/app/page.tsx', import.meta.url), 'utf8');
const companionPage = readFileSync(new URL('../../web/app/companion-factory/page.tsx', import.meta.url), 'utf8');
const accessGate = readFileSync(new URL('../../web/app/components/CustomerAccessGate.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const registerPage = readFileSync(new URL('../../web/app/register/page.tsx', import.meta.url), 'utf8');

test('public homepage sends visitors to the Companion Factory storefront', () => {
  assert.match(rootPage, /redirect\('\/companion-factory'\)/);
});

test('customer storefront contains customer links but no internal workforce navigation', () => {
  assert.match(companionPage, /href="\/companion-factory\/family"/);
  assert.match(companionPage, /href="#shop"/);
  assert.match(companionPage, /href="#plans"/);
  assert.match(companionPage, /href="\/login"/);
  assert.match(companionPage, /href="\/register"/);
  assert.doesNotMatch(companionPage, /href="\/(?:agent-factory|agents)"/);
});

test('customer access gate verifies the session and requires the admin role for internal pages', () => {
  assert.match(accessGate, /localStorage\.getItem\('auth_token'\)/);
  assert.match(accessGate, /\/auth\/me/);
  assert.match(accessGate, /data\.user\?\.role !== 'admin'/);
  assert.match(accessGate, /window\.location\.replace\('\/companion-factory'\)/);
});

test('API protects internal business endpoints while preserving companion store and explicit public routes', () => {
  assert.match(api, /requireRole\(\['admin'\]\)\(req, res, next\)/);
  assert.match(api, /req\.path\.startsWith\('\/companion-store\/'\)/);
  assert.match(api, /req\.path === '\/auth\/register'/);
  assert.match(api, /req\.path === '\/webhooks\/stripe'/);
  assert.match(api, /req\.method === 'POST' && req\.path === '\/buyer-inquiries'/);
});

test('new customer registrations are buyer accounts and cannot self-select seller access', () => {
  assert.match(registerPage, /role: 'buyer'/);
  assert.doesNotMatch(registerPage, /value="seller"/);
});
