import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createDealControlRouter } from '../src/routes/deal-control.ts';

async function withApi(t, evidenceState = 'included', corroborationStatus = 'two_provider_agreement') {
  const event = { id: 'payment-1', dealId: 'deal-1', eventType: 'PAYMENT_RECEIVED', status: 'PENDING_VERIFICATION', evidenceReference: 'bank-receipt:pending' };
  const evidence = {
    id: 'chain-evidence-1', chain: 'bitcoin', transactionHash: 'a'.repeat(64), state: evidenceState,
    providerCount: 2, verificationLevel: corroborationStatus, evidenceDigest: 'b'.repeat(64),
    observedAt: new Date('2026-12-28T12:00:00.000Z'),
    evidencePayload: { corroboration: { status: corroborationStatus } },
  };
  const prisma = {
    dealControlFinancialEvent: {
      findFirst: async () => event,
      update: async ({ data }) => Object.assign(event, data),
    },
    blockchainVerification: { findUnique: async () => evidence },
  };
  const app = express();
  app.use(express.json());
  const auth = (req, _res, next) => { req.user = { id: 'admin-1', name: 'Admin', role: 'admin' }; next(); };
  app.use('/deal-control', createDealControlRouter(prisma, auth));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/deal-control';
  t.after(async () => { server.close(); await once(server, 'close').catch(() => {}); });
  return { base, event };
}

test('blockchain evidence attaches to a pending payment without clearing or verifying it', async t => {
  const { base, event } = await withApi(t);
  const response = await fetch(base + '/deals/deal-1/financial-events/payment-1/blockchain-evidence', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ blockchainEvidenceRecordId: 'chain-evidence-1' }),
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.attached, true);
  assert.equal(result.paymentStatusUnchanged, true);
  assert.equal(event.status, 'PENDING_VERIFICATION');
  assert.match(event.evidenceReference, /BLOCKCHAIN_EVIDENCE:chain-evidence-1/);
  assert.equal(result.blockchainEvidence.evidenceDigest, 'b'.repeat(64));
});

test('disputed or non-included chain evidence cannot be attached', async t => {
  for (const [state, corroboration] of [['pending', 'two_provider_agreement'], ['included', 'provider_mismatch']]) {
    const { base, event } = await withApi(t, state, corroboration);
    const response = await fetch(base + '/deals/deal-1/financial-events/payment-1/blockchain-evidence', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blockchainEvidenceRecordId: 'chain-evidence-1' }),
    });
    assert.equal(response.status, 409);
    assert.equal(event.status, 'PENDING_VERIFICATION');
    assert.equal(event.evidenceReference, 'bank-receipt:pending');
  }
});
