import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rootPage = readFileSync(new URL('../../web/app/page.tsx', import.meta.url), 'utf8');
const companionPage = readFileSync(new URL('../../web/app/companion-factory/page.tsx', import.meta.url), 'utf8');
const accessGate = readFileSync(new URL('../../web/app/components/CustomerAccessGate.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const companionStore = readFileSync(new URL('../src/routes/companion-store.ts', import.meta.url), 'utf8');
const checkoutSuccess = readFileSync(new URL('../../web/app/companion-factory/checkout/success/page.tsx', import.meta.url), 'utf8');
const registerPage = readFileSync(new URL('../../web/app/register/page.tsx', import.meta.url), 'utf8');

test('public homepage links to both Project EVERYTHING customer divisions', () => {
  assert.match(rootPage, /href="\\/marketplace"/);
  assert.match(rootPage, /href="\\/companion-factory"/);
  assert.match(rootPage, /Project EVERYTHING/);
});

test('customer storefront contains customer links but no internal workforce navigation', () => {
  assert.match(companionPage, /href="\\/companion-factory\\/family"/);
  assert.match(companionPage, /href="#shop"/);
  assert.match(companionPage, /href="#plans"/);
  assert.match(companionPage, /href="\\/login"/);
  assert.match(companionPage, /href="\\/register"/);
  assert.doesNotMatch(companionPage, /href="\\/(?:agent-factory|agents)"/);
});

test('customer access gate keeps the data marketplace public while protecting internal pages', () => {
  assert.match(accessGate, /pathname === '\\/marketplace'/);
  assert.match(accessGate, /localStorage\\.getItem\\('auth_token'\\)/);
  assert.match(accessGate, /\\/auth\\/me/);
  assert.match(accessGate, /data\\.user\\?\\.role !== 'admin'/);
  assert.match(accessGate, /const buyerRoom = pathname === '\\/buyer-deal-room'/);
  assert.match(accessGate, /window\\.location\\.replace\\(buyerRoom \\? '\\/login' : '\\/companion-factory'\\)/);
});

test('API protects internal business endpoints while preserving companion store and explicit public routes', () => {
  assert.match(api, /requireRole\\(\\['admin'\\]\\)\\(req, res, next\\)/);
  assert.match(api, /req\\.path\\.startsWith\\('\\/companion-store\\/'\\)/);
  assert.match(api, /req\\.path === '\\/auth\\/register'/);
  assert.match(api, /req\\.path === '\\/webhooks\\/stripe'/);
  assert.match(api, /req\\.method === 'POST' && req\\.path === '\\/buyer-inquiries'/);
});

test('new customer registrations are buyer accounts and cannot self-select seller access', () => {
  assert.match(registerPage, /role: 'buyer'/);
  assert.doesNotMatch(registerPage, /value="seller"/);
});

test('Companion Factory live checkout is separately gated by live Stripe credentials and a production webhook', () => {
  assert.match(companionStore, /function isProductionLiveConfigured/);
  assert.match(companionStore, /VERCEL_ENV === 'production'/);
  assert.match(companionStore, /STRIPE_SECRET_KEY\\?\\.startsWith\\('sk_live_'\\)/);
  assert.match(companionStore, /STRIPE_WEBHOOK_SECRET\\?\\.startsWith\\('whsec_'\\)/);
  assert.match(companionStore, /COMPANION_FACTORY_LIVE_CHECKOUT_ENABLED === 'true'/);
  assert.match(companionStore, /COMPANION_FACTORY_STRIPE_ACCOUNT_ID/);
  assert.match(companionStore, /stripe\\.accounts\\.retrieve\\(\\)/);
  assert.match(companionStore, /function checkoutMode/);
  assert.match(companionStore, /session\\.livemode !== \\(mode === 'live'\\)/);
  assert.match(companionStore, /cs_live_/);
  assert.doesNotMatch(companionStore, /VERCEL_ENV !== 'preview'[\\s\\S]{0,300}isTestStripeConfigured/);
});

test('customer storefront reflects the actual checkout mode without promising unavailable skills', () => {
  assert.match(companionPage, /setStoreMode\\(typeof data\\.mode/);
  assert.match(companionPage, /Buy now — \\$9\\.99/);
  assert.match(companionPage, /Temporarily unavailable/);
  assert.match(companionPage, /autonomous skill execution are not included yet/);
});

test('checkout confirmation uses neutral live-or-test payment wording', () => {
  assert.match(checkoutSuccess, /Verifying your payment securely with Stripe/);
  assert.match(checkoutSuccess, /SECURE CHECKOUT/);
  assert.doesNotMatch(checkoutSuccess, /TEST CHECKOUT|test payment/);
});
