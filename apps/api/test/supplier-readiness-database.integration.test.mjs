import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createSupplierReadinessRouter } from '../src/routes/supplier-readiness.ts';

const databaseUrl = process.env.DATABASE_URL;

test('supplier readiness routes persist real PostgreSQL records and audit events', { skip: !databaseUrl }, async () => {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  await prisma.$connect();

  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => {
    const authorization = req.header('authorization');
    if (!authorization) return res.status(401).json({ error: 'Authentication required.' });
    req.user = { id: 'ci-supplier-readiness-admin', role: authorization === 'Bearer admin' ? 'admin' : 'buyer' };
    next();
  };
  app.use('/supplier-readiness', createSupplierReadinessRouter(prisma, auth));

  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/supplier-readiness`;
  const supplierName = `CI PostgreSQL Supplier ${randomUUID()}`;
  let caseId;

  const call = (path, method = 'GET', body) => fetch(base + path, {
    method,
    headers: { authorization: 'Bearer admin', ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  try {
    const created = await call('/cases', 'POST', {
      supplierName,
      country: 'Tanzania',
      availableMonthlyKg: 2500,
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    caseId = createdBody.assessment.id;
    assert.ok(caseId);

    const persistedCase = await prisma.agentTaskRun.findFirst({
      where: { id: caseId, agentType: 'supplier_readiness_case' },
    });
    assert.equal(persistedCase.taskName, supplierName);
    assert.equal(persistedCase.input.gates.BUSINESS_VERIFICATION, 'NOT_VERIFIED');

    const gate = await call(`/cases/${caseId}/gates/BUSINESS_VERIFICATION`, 'PATCH', {
      status: 'PASS',
      evidenceNote: 'CI verified that a named source is persisted.',
      sourceName: 'CI registry fixture',
      sourceUrl: 'https://registry.example.test/supplier/ci',
      limitations: 'Synthetic CI fixture; not a real supplier verification.',
    });
    assert.equal(gate.status, 201);

    const evidence = await call(`/cases/${caseId}/evidence`, 'POST', {
      title: 'CI evidence record',
      sourceName: 'CI evidence fixture',
      sourceUrl: 'https://evidence.example.test/record/ci',
      evidenceType: 'OTHER',
      confidence: 'UNCONFIRMED',
      details: 'Synthetic evidence used only to verify database persistence.',
    });
    assert.equal(evidence.status, 201);

    const match = await call(`/cases/${caseId}/matches`, 'POST', {
      buyerName: 'CI Prospective Buyer',
      buyerCountry: 'Italy',
      requiredKg: 3000,
      requiredGrade: 'Crude avocado oil',
      deliveryTerm: 'Not specified',
      rationale: 'Synthetic CI match; not a real buyer inquiry or commitment.',
    });
    assert.equal(match.status, 201);
    const matchBody = await match.json();
    assert.equal(matchBody.capacityAssessment, 'CAPACITY_GAP');
    assert.equal(matchBody.match.payload.qualificationStatus, 'REVIEW_REQUIRED');

    const listed = await call('/cases');
    assert.equal(listed.status, 200);
    const listedBody = await listed.json();
    const storedCase = listedBody.cases.find(item => item.id === caseId);
    assert.ok(storedCase, 'the list endpoint returns the PostgreSQL-backed case');
    assert.deepEqual(
      storedCase.events.map(event => event.eventType).sort(),
      ['CASE_CREATED', 'EVIDENCE_ADDED', 'GATE_REVIEWED', 'BUYER_MATCH_RECORDED'].sort(),
    );
    assert.equal(storedCase.events.find(event => event.eventType === 'GATE_REVIEWED').payload.reviewedByUserId, 'ci-supplier-readiness-admin');
    assert.equal(storedCase.events.find(event => event.eventType === 'EVIDENCE_ADDED').payload.recordedByUserId, 'ci-supplier-readiness-admin');
    assert.equal(storedCase.events.find(event => event.eventType === 'BUYER_MATCH_RECORDED').payload.qualificationStatus, 'REVIEW_REQUIRED');
    assert.equal(storedCase.recordsSaved, 3);
  } finally {
    if (caseId) {
      await prisma.agentTaskEvent.deleteMany({ where: { taskId: caseId } });
      await prisma.agentTaskRun.deleteMany({ where: { id: caseId, agentType: 'supplier_readiness_case' } });
    }
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await prisma.$disconnect();
  }
});
