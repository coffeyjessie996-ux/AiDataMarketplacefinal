import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/blockchain-commercial.ts', import.meta.url), 'utf8');
const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
const verifier = readFileSync(new URL('../src/routes/blockchain-verifier.ts', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const watchMigration = readFileSync(new URL('../prisma/migrations/20261229190000_blockchain_watch_registry/migration.sql', import.meta.url), 'utf8');
const agreementMigration = readFileSync(new URL('../prisma/migrations/20261229200000_blockchain_commercial_agreements/migration.sql', import.meta.url), 'utf8');
const checkoutMigration = readFileSync(new URL('../prisma/migrations/20261229210000_blockchain_fee_checkout/migration.sql', import.meta.url), 'utf8');
const acceptanceMigration = readFileSync(new URL('../prisma/migrations/20261229220000_blockchain_agreement_customer_acceptance/migration.sql', import.meta.url), 'utf8');

test('customer transaction watches are opt-in and owner-scoped', () => {
  assert.match(schema, /model BlockchainWatch/);
  assert.match(schema, /@@unique\(\[ownerUserId, chain, transactionHash\]\)/);
  assert.match(route, /router\.post\('\/watches', requireAuth/);
  assert.match(route, /where: \{ ownerUserId \}/);
  assert.match(route, /where: \{ id: String\(req\.params\.id\), ownerUserId \}/);
  assert.match(watchMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(watchMigration, /REVOKE ALL PRIVILEGES/);
});

test('scheduled monitor is cron-secret protected and read-only', () => {
  assert.match(cron, /router\.get\('\/blockchain\/monitor'/);
  assert.match(cron, /authorized\(req\.headers\.authorization, secret\)/);
  assert.match(cron, /take: 30/);
  assert.match(cron, /No invoices, charges, transfers, or automatic fee collection/);
  assert.match(verifier, /export async function verifyBitcoin/);
  assert.match(verifier, /export async function verifyEthereum/);
  assert.match(verifier, /export async function verifySolana/);
});

test('commercial agreement cannot be accepted by an administrator on behalf of customer', () => {
  assert.match(schema, /acceptedByUserId\s+String\?/);
  assert.match(schema, /acceptedAt\s+DateTime\?/);
  assert.match(schema, /termsText\s+String/);
  assert.match(route, /termsText\.length < 30/);
  assert.match(agreementMigration, /CREATE TABLE/);
  assert.match(acceptanceMigration, /DROP NOT NULL/);
  assert.match(route, /router\.post\('\/agreements\/\:id\/accept', requireAuth/);
  assert.match(route, /acceptedByUserId: customerUserId/);
  assert.match(route, /const acceptedAt = new Date\(\)/);
});

test('fee draft requires customer-accepted agreement and server-stored rates', () => {
  assert.match(route, /const customerUserId = req\.user\?\.id/);
  assert.match(route, /blockchainCommercialAgreement\.findFirst/);
  assert.match(route, /acceptedByUserId: customerUserId/);
  assert.match(route, /customerFeeCents: agreement\.customerFeeCents/);
  assert.match(route, /platformShareBps: agreement\.platformShareBps/);
  assert.match(route, /where: req\.user\?\.role\?\.toLowerCase\(\) === 'admin'/);
});

test('Stripe checkout is opt-in and only signed paid webhook can mark fee paid', () => {
  assert.match(schema, /stripeCheckoutSessionId\s+String\?\s+@unique/);
  assert.match(checkoutMigration, /CREATE UNIQUE INDEX/);
  assert.match(route, /BLOCKCHAIN_VERIFICATION_BILLING_ENABLED !== 'true'/);
  assert.match(route, /stripe\.checkout\.sessions\.create/);
  assert.match(api, /stripe\.webhooks\.constructEvent/);
  assert.match(api, /productType === 'blockchain_verification_fee'/);
  assert.match(api, /feeSession\.payment_status !== 'paid'/);
  assert.match(api, /status: 'PAID', paidAt: new Date\(\)/);
});
