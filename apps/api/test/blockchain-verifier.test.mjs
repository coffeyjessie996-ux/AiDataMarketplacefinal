import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/blockchain-verifier.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261226190000_blockchain_verification_evidence/migration.sql', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/blockchain-verifier/page.tsx', import.meta.url), 'utf8');

test('blockchain verification is authenticated and persists append-only evidence', () => {
  assert.ok(route.includes("router.post('/verify', auth, verificationLimiter"));
  assert.ok(route.includes("router.get('/history', auth, historyLimiter"));
  assert.match(route, /from 'express-rate-limit'/);
  assert.match(route, /STATIC_PROVIDER_HOSTS/);
  assert.match(route, /encodeURIComponent\(txid\)/);
  assert.match(route, /prisma\.blockchainVerification\.create/);
  assert.match(route, /prisma\.blockchainVerification\.findMany/);
  assert.match(schema, /model BlockchainVerification/);
  assert.match(migration, /REVOKE ALL PRIVILEGES/);
});

test('evidence records are actor-scoped and indexed for transaction history', () => {
  assert.match(route, /where: \{ actorUserId \}/);
  assert.match(route, /take: 50/);
  assert.match(schema, /@@index\(\[chain, transactionHash, createdAt\]\)/);
  assert.match(schema, /@@index\(\[actorUserId, createdAt\]\)/);
});

test('verifier never authorizes payment release or requests wallet secrets', () => {
  assert.match(route, /paymentReleaseEnabled: false/);
  assert.match(route, /paymentReleaseEligible: false/);
  assert.match(route, /Blockstream Esplora/);
  assert.match(route, /provider_mismatch/);
  assert.match(route, /ETHEREUM_RPC_URL_SECONDARY/);
  assert.match(route, /SOLANA_RPC_URL_SECONDARY/);
  assert.doesNotMatch(route, /privateKey|seedPhrase|mnemonic|signTransaction/i);
});

test('dashboard displays persisted evidence IDs and verification history', () => {
  assert.match(page, /Verification evidence history/);
  assert.match(page, /evidenceRecordId/);
  assert.match(page, /evidenceDigest/);
  assert.match(page, /Independent provider checks/);
  assert.match(page, /provider_mismatch/);
});
