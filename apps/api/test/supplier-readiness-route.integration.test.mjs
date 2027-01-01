import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { createSupplierReadinessRouter } from '../src/routes/supplier-readiness.ts';

function makeHarness() {
  const records = [];
  let nextId = 1;
  const events = {
    create: async ({ data }) => {
      const event = { id: 'event-' + nextId++, ...data, createdAt: new Date() };
      const parent = records.find(record => record.id === data.taskId);
      if (parent) parent.events.push(event);
      return event;
    },
  };
  const runs = {
    create: async ({ data }) => {
      const record = { id: 'case-' + nextId++, ...data, createdAt: new Date(), events: [] };
      records.push(record);
      return record;
    },
    findMany: async () => records,
    findFirst: async ({ where }) => records.find(record => record.id === where.id && record.agentType === where.agentType) || null,
    update: async ({ where, data }) => {
      const record = records.find(item => item.id === where.id);
      if (record && data.recordsSaved?.increment) record.recordsSaved = (record.recordsSaved || 0) + data.recordsSaved.increment;
      return record;
    },
  };
  const tx = { agentTaskRun: runs, agentTaskEvent: events };
  const prisma = { agentTaskRun: runs, agentTaskEvent: events, $transaction: callback => callback(tx) };
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => {
    const authorization = req.header('authorization');
    if (!authorization) return res.status(401).json({ error: 'Authentication required.' });
    req.user = { id: 'user-1', role: authorization === 'Bearer admin' ? 'admin' : 'buyer' };
    next();
  };
  app.use('/supplier-readiness', createSupplierReadinessRouter(prisma, auth));
  return { app, records };
}

test('supplier readiness routes enforce auth and persist assessment, evidence, gates and review-only matches', async () => {
  const { app, records } = makeHarness();
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/supplier-readiness`;
  const call = (path, method = 'GET', body, authorization = 'Bearer admin') =>
    fetch(base + path, {
      method,
      headers: { ...(authorization ? { authorization } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  try {
    assert.equal((await call('/cases', 'GET', undefined, '')).status, 401);
    assert.equal((await call('/cases', 'GET', undefined, 'Bearer buyer')).status, 403);

    const created = await call('/cases', 'POST', {
      supplierName: 'Example Oil Cooperative',
      country: 'Tanzania',
      availableMonthlyKg: 1000,
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const caseId = createdBody.assessment.id;
    assert.equal(createdBody.assessment.input.gates.BUSINESS_VERIFICATION, 'NOT_VERIFIED');
    assert.equal(createdBody.assessment.input.gates.BUYER_QUALIFICATION, 'NOT_VERIFIED');
    assert.equal(records[0].events[0].eventType, 'CASE_CREATED');

    const rejectedGate = await call(`/cases/${caseId}/gates/BUSINESS_VERIFICATION`, 'PATCH', {
      status: 'PASS', evidenceNote: 'Reviewed records', sourceName: '',
    });
    assert.equal(rejectedGate.status, 400);

    const acceptedGate = await call(`/cases/${caseId}/gates/BUSINESS_VERIFICATION`, 'PATCH', {
      status: 'CONDITIONAL', evidenceNote: 'Registration appears current; ownership remains unchecked.',
      sourceName: 'Company registry extract', sourceUrl: 'https://registry.example.test/company/1',
      limitations: 'Beneficial ownership not independently confirmed.',
    });
    assert.equal(acceptedGate.status, 201);
    assert.equal(records[0].events.at(-1).eventType, 'GATE_REVIEWED');
    assert.equal(records[0].events.at(-1).payload.reviewedByUserId, 'user-1');

    const rejectedEvidence = await call(`/cases/${caseId}/evidence`, 'POST', {
      title: 'Certificate', sourceName: 'Issuer', sourceUrl: 'http://insecure.example.test',
      evidenceType: 'CERTIFICATE_OR_COA', details: 'Certificate document received.',
    });
    assert.equal(rejectedEvidence.status, 400);

    const malformedEvidenceUrl = await call(`/cases/${caseId}/evidence`, 'POST', {
      title: 'Malformed source URL', sourceName: 'Issuer', sourceUrl: 'https://not a valid URL',
      evidenceType: 'OTHER', details: 'Malformed HTTPS URL must be rejected.',
    });
    assert.equal(malformedEvidenceUrl.status, 400);

    const malformedGateUrl = await call(`/cases/${caseId}/gates/QUALITY_VERIFICATION`, 'PATCH', {
      status: 'CONDITIONAL', evidenceNote: 'A source is listed but the URL is malformed.',
      sourceName: 'Testing laboratory', sourceUrl: 'https://bad host.example',
    });
    assert.equal(malformedGateUrl.status, 400);

    const match = await call(`/cases/${caseId}/matches`, 'POST', {
      buyerName: 'Prospective Buyer Ltd', buyerCountry: 'Italy', requiredKg: 2000,
      requiredGrade: 'Crude avocado oil', rationale: 'Initial research lead only; buyer demand is not confirmed.',
    });
    assert.equal(match.status, 201);
    const matchBody = await match.json();
    assert.equal(matchBody.capacityAssessment, 'CAPACITY_GAP');
    assert.equal(matchBody.match.payload.qualificationStatus, 'REVIEW_REQUIRED');
    assert.equal(records[0].events.at(-1).eventType, 'BUYER_MATCH_RECORDED');
    assert.equal(records[0].events.at(-1).payload.recordedByUserId, 'user-1');
    assert.equal(records[0].events.some(event => /EMAIL_SENT|PAYMENT|PURCHASE_ORDER/.test(event.eventType)), false);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
