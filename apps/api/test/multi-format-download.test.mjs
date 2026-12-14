import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const subscriptions = readFileSync(new URL('../src/routes/subscriptions.ts', import.meta.url), 'utf8');
const web = readFileSync(new URL('../../web/app/dashboard/page.tsx', import.meta.url), 'utf8');
const catalog = readFileSync(new URL('../../web/app/marketplace/page.tsx', import.meta.url), 'utf8');

test('paid dataset downloads expose a bounded set of explicit formats', () => {
  assert.match(index, /\['csv', 'json', 'ndjson', 'tsv'\]\.includes\(requestedFormat\)/);
  assert.match(index, /requestedFormat === 'json'/);
  assert.match(index, /requestedFormat === 'ndjson'/);
  assert.match(index, /requestedFormat === 'tsv'/);
  assert.match(index, /text\/csv; charset=utf-8/);
  assert.match(index, /private, no-store/);
});

test('subscription downloads offer the same file formats as one-time purchases', () => {
  assert.match(subscriptions, /\['csv', 'json', 'ndjson', 'tsv'\]\.includes\(requestedFormat\)/);
  assert.match(subscriptions, /requestedFormat === 'json'/);
  assert.match(subscriptions, /requestedFormat === 'ndjson'/);
  assert.match(subscriptions, /requestedFormat === 'tsv'/);
  assert.match(subscriptions, /text\/csv; charset=utf-8/);
});

test('file delivery retains source provenance in structured formats', () => {
  assert.match(index, /_provenance:/);
  assert.match(index, /sourceRecordId: record\.sourceRecordId/);
  assert.match(index, /sourceUrl: record\.sourceUrl/);
  assert.match(index, /retrievedAt: record\.retrievedAt\.toISOString\(\)/);
});

test('buyer purchase history exposes each supported download format', () => {
  for (const format of ['csv', 'json', 'ndjson', 'tsv']) {
    assert.ok(web.includes(`['${format}'` ) || web.includes(`'${format}'`));
  }
});

test('public catalog only offers the current source-approved adapter for automated file checkout', () => {
  assert.match(catalog, /sources\[0\] === 'nws_api_forecasts'/);
  assert.match(catalog, /license-review-status:seller_reviewed/);
  assert.match(catalog, /Delivery review required/);
});
