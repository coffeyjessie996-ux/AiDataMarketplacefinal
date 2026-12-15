import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/routes/data-bank.ts', import.meta.url), 'utf8');
const rightsSource = readFileSync(new URL('../src/services/source-rights.ts', import.meta.url), 'utf8');
const indexSource = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const nwsValidatorStart = rightsSource.indexOf('export function isApprovedNwsForecastRecord');
const worldBankValidatorStart = rightsSource.indexOf('export function isApprovedWorldBankProcurementRecord');
const publishStart = source.indexOf("router.post('/products/:id/publish'");
const recordsStart = source.indexOf("router.get('/products/:id/records'", publishStart);
const downloadStart = source.indexOf("router.get('/products/:id/download'");
const publish = source.slice(publishStart, recordsStart);
const download = source.slice(downloadStart, source.indexOf('return router;', downloadStart));
const worldBankValidator = rightsSource.slice(worldBankValidatorStart, rightsSource.indexOf('export function isApprovedCommercialSourceRecord', worldBankValidatorStart));

test('World Bank procurement source approval is scoped to the exact CC BY 4.0 dataset and normalized notice schema', () => {
  assert.ok(nwsValidatorStart >= 0 && worldBankValidatorStart > nwsValidatorStart);
  assert.match(rightsSource, /'worldbank_procurement': \{\s*status: 'commercial_reuse_approved'/);
  assert.match(rightsSource, /datacatalog\.worldbank\.org\/search\/dataset\/0037795/);
  assert.match(worldBankValidator, /url\.hostname === 'projects\.worldbank\.org'/);
  assert.match(worldBankValidator, /procurement-detail/);
  assert.match(worldBankValidator, /payload\.recordType === 'global_public_procurement_notice'/);
  assert.match(worldBankValidator, /payload\.id === record\.sourceRecordId/);
  assert.match(worldBankValidator, /payload\.sourceUrl === record\.sourceUrl/);
  assert.match(worldBankValidator, /CC BY 4\.0/);
  assert.match(rightsSource, /export function isApprovedCommercialSourceRecord/);
});

test('Product Factory publishing requires approved source policy, seller review, evidence, and complete source records', () => {
  assert.match(publish, /sourceNames\.length !== 1/);
  assert.match(publish, /worldbank_procurement/);
  assert.match(publish, /isCommercialReuseApproved\(source\)/);
  assert.match(publish, /license-review-status:/);
  assert.match(publish, /license-review-evidence:/);
  assert.match(publish, /rightsConfirmed: z\.literal\(true\)/);
  assert.match(publish, /isApprovedCommercialSourceRecord\(approvedSource, record\)/);
  assert.match(publish, /getDatasetProductGate/);
  assert.doesNotMatch(publish, /source: 'usaspending\.gov'/);
});

test('World Bank product downloads use an allow-list and include CC BY attribution, terms, changes, and non-endorsement', () => {
  assert.match(download, /const isOwner = product\.sellerId === user\.id/);
  assert.match(download, /status: 'PAID'/);
  assert.match(download, /worldbank_procurement/);
  assert.match(download, /isApprovedCommercialSourceRecord\(deliverySource, record\)/);
  assert.match(download, /implementing_agency_if_supplied/);
  assert.match(download, /https:\/\/creativecommons\.org\/licenses\/by\/4\.0\//);
  assert.match(download, /worldbank\.org\/ext\/en\/legal\/terms-conditions\/datasets/);
  assert.match(download, /Normalized notice fields/);
  assert.match(download, /The World Bank does not endorse it/);
  assert.doesNotMatch(download, /payload\.aiResearchAnalysis/);
});

test('Stripe checkout and order delivery validate World Bank records before accepting or delivering a paid order', () => {
  assert.match(indexSource, /Automated checkout supports only source-reviewed NWS forecasts or World Bank Procurement Notices records/);
  assert.match(indexSource, /isApprovedCommercialSourceRecord\(approvedSource, record\)/);
  assert.match(indexSource, /Automated delivery supports only source-reviewed NWS forecasts or World Bank Procurement Notices records/);
  assert.match(indexSource, /isApprovedCommercialSourceRecord\(deliverySource, record\)/);
  assert.match(indexSource, /CC BY 4\.0/);
  assert.match(indexSource, /datasetTermsUrl/);
  assert.match(indexSource, /Normalized notice fields/);
});
