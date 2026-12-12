import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/dataset-products.ts', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');

test('dataset product ownership and SLA models are relational and auditable', () => {
  assert.match(schema, /model DatasetProductProfile/);
  assert.match(schema, /ownerUserId\s+String\?/);
  assert.match(schema, /freshnessSlaHours\s+Int/);
  assert.match(schema, /completenessTargetPct\s+Float/);
  assert.match(schema, /model DatasetProductEvent/);
});

test('dataset product API is admin-only and validates ownership and SLA inputs', () => {
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /owner\.status !== 'ACTIVE'/);
  assert.match(route, /completenessTargetPct: z\.number\(\)\.min\(0\)\.max\(100\)/);
  assert.match(route, /qualityTargetScore: z\.number\(\)\.int\(\)\.min\(0\)\.max\(100\)/);
  assert.match(route, /QUALITY_SLA_REVIEW/);
  assert.match(route, /evidenceRefs: z\.array\(z\.string\(\)\.url\(\)\.max\(1000\)/);
  assert.match(route, /Evidence references must use HTTPS/);
  assert.match(route, /\.min\(1\)\.max\(20\)/);
});

test('dataset product route is mounted behind authentication', () => {
  assert.match(index, /createDatasetProductRouter/);
  assert.match(index, /app\.use\('\/dataset-products', createDatasetProductRouter\(prisma, requireAuth\)\)/);
});


test('governance approval must be renewed after a quality review or profile change', () => {
  const gates = readFileSync(new URL('../src/services/dataset-product-gates.ts', import.meta.url), 'utf8');
  assert.match(gates, /governanceDecision\.createdAt < latestReview\.createdAt/);
  assert.match(gates, /governanceDecision\.createdAt < profile\.updatedAt/);
  assert.match(gates, /missing verifiable HTTPS evidence references/);
});


test('governance approval scope must explicitly cover publication and buyer delivery', () => {
  const gates = readFileSync(new URL('../src/services/dataset-product-gates.ts', import.meta.url), 'utf8');
  assert.match(gates, /governanceDecision\.scope !== 'PUBLISH_AND_DELIVERY'/);
  assert.match(route, /scope: z\.literal\('PUBLISH_AND_DELIVERY'\)/);
});
