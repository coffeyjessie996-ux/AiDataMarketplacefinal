import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/dataset-products.ts', import.meta.url), 'utf8');
const gate = readFileSync(new URL('../src/services/dataset-product-gates.ts', import.meta.url), 'utf8');

test('governance decisions have reviewer, scope, evidence and history', () => {
  assert.match(schema, /model DatasetGovernanceDecision/);
  assert.match(schema, /reviewerUserId\s+String/);
  assert.match(route, /router\.post\('\/:datasetId\/governance-decision'/);
  assert.match(route, /evidenceRefs: z\.array\(z\.string\(\)\.url\(\)\.max\(1000\)/);
  assert.ok(route.includes('Evidence references must use HTTPS.'));
  assert.match(route, /\.min\(1\)\.max\(20\)/);
});

test('governance approval is mandatory for product eligibility', () => {
  assert.match(gate, /No current governance approval explicitly covering publication and buyer delivery is recorded/);
  assert.match(route, /getDatasetProductGate\(prisma, dataset\.id\)/);
  assert.match(gate, /Governance approval predates the latest quality review/);
});
