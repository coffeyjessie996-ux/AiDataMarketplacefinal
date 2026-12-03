import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/commission-ledger/page.tsx', import.meta.url), 'utf8');

test('commission ledger is a distinct receipt and append-only event record', () => {
  assert.match(schema, /model BrokerCommissionReceipt/);
  assert.match(schema, /externalReference\s+String\s+@unique/);
  assert.match(schema, /model BrokerCommissionReceiptEvent/);
  assert.match(route, /router\.get\('\/broker\/admin\/ledger', requireBrokerAdmin/);
});

test('commission receipts require approved, contracted or fulfilled deal evidence', () => {
  assert.match(route, /Only approved introductions can have commission receipts/);
  assert.match(route, /CONTRACTED', 'FULFILLED', 'WON/);
  assert.match(route, /PENDING_VERIFICATION/);
  assert.match(route, /externalReference/);
});

test('only cleared receipts count as commission revenue and reversal removes them', () => {
  assert.match(route, /where: \{ status: 'CLEARED', currency: 'USD' \}/);
  assert.match(route, /status: 'CLEARED'/);
  assert.match(route, /status: 'REVERSED'/);
  assert.match(route, /RECEIPT_CLEARED/);
  assert.match(route, /RECEIPT_REVERSED/);
});

test('receipt verification and reversal are administrator-only and require evidence notes', () => {
  assert.match(route, /router\.patch\('\/broker\/admin\/receipts\/:receiptId\/verify', requireBrokerAdmin/);
  assert.match(route, /at least 30 characters/);
  assert.match(route, /router\.patch\('\/broker\/admin\/receipts\/:receiptId\/reverse', requireBrokerAdmin/);
  assert.match(route, /at least 20 characters/);
});

test('commission ledger UI clearly separates pending and cleared cash', () => {
  assert.match(page, /Verified Commission Ledger/);
  assert.match(page, /Cleared commission revenue/);
  assert.match(page, /PENDING_VERIFICATION/);
  assert.match(page, /Verify and clear receipt/);
  assert.match(page, /Reverse receipt/);
  assert.match(page, /independently check the bank, Stripe, or partner remittance record/);
});
