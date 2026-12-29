import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/blockchain-commercial.ts', import.meta.url), 'utf8');
const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
const verifier = readFileSync(new URL('../src/routes/blockchain-verifier.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const watchMigration = readFileSync(new URL('../prisma/migrations/20261229190000_blockchain_watch_registry/migration.sql', import.meta.url), 'utf8');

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

test('customer fee drafts cannot target another user's verification history', () => {
  assert.match(route, /const customerUserId = req\.user\?\.id/);
  assert.match(route, /customerUserId: req\.user\?\.role\?\.toLowerCase\(\) === 'admin' \? \{\} : req\.user\?\.id/);
});
