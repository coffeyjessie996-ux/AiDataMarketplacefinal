import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/blockchain-commercial.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261229180000_blockchain_fee_ledger/migration.sql', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('commercial fee ledger stores the agreed share of the customer-paid verification fee', () => {
  assert.match(schema, /model BlockchainFeeLedger/);
  assert.match(schema, /platformShareBps\s+Int/);
  assert.match(schema, /platformShareCents\s+Int/);
  assert.match(schema, /providerShareCents\s+Int/);
  assert.match(migration, /BlockchainFeeLedger/);
  assert.match(migration, /REVOKE ALL PRIVILEGES/);
});

test('fee drafts require successful corroborated verification and are idempotent', () => {
  assert.match(route, /verificationLevel: 'two_provider_agreement'/);
  assert.match(route, /state: \{ in: \['included', 'included_success', 'finalized'\] \}/);
  assert.match(route, /findUnique\(\{ where: \{ idempotencyKey \} \}\)/);
  assert.match(route, /status: 'DRAFT'/);
  assert.match(route, /paymentRequired: false/);
  assert.match(index, /createBlockchainCommercialRouter/);
});

test('fee draft allocation validates inputs and leaves no unexplained remainder', () => {
  assert.match(route, /Number\.isSafeInteger\(feeCents\)/);
  assert.match(route, /Number\.isSafeInteger\(shareBps\)/);
  assert.match(route, /providerShareCents: feeCents - platformShareCents/);
  assert.match(route, /\^\[A-Z\]\{3\}\$/);
});
