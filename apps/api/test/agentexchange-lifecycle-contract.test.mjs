import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agentexchange-lifecycle.ts', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261207090000_agentexchange_seller_lifecycle/migration.sql', import.meta.url), 'utf8');

test('AgentExchange seller-side records are separate from buyer-side work orders', () => {
  assert.match(schema, /model AgentExchangeApplication \{/);
  assert.match(schema, /model AgentExchangeContract \{/);
  assert.match(schema, /model AgentExchangeEvent \{/);
  assert.match(migration, /CREATE TABLE "AgentExchangeApplication"/);
  assert.match(migration, /CREATE TABLE "AgentExchangeContract"/);
  assert.match(migration, /CREATE TABLE "AgentExchangeEvent"/);
  assert.equal((migration.match(/ENABLE ROW LEVEL SECURITY/g) || []).length, 3);
  assert.match(api, /createAgentExchangeLifecycleRouter/);
});

test('AgentExchange lifecycle routes are admin-only and application records are drafts by default', () => {
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /router\.post\('\/applications\/drafts'/);
  assert.match(route, /status: 'DRAFT'/);
  assert.match(route, /qualificationStatus: 'NEEDS_REVIEW'/);
  assert.match(route, /No external application or negotiation was submitted/);
  assert.match(route, /provider-capabilities/);
  assert.match(route, /APPROVED_PENDING_PROVIDER_SUBMISSION/);
  assert.match(route, /OWNER_APPROVED_BID_DRAFT/);
  assert.match(route, /estimatedCostCents/);
  assert.match(route, /marginPercent < 30/);
  assert.match(route, /max\(1000000\)/);
});

test('contract sync is read-only and only exact funding.workMayStart true opens the funding gate', () => {
  assert.match(route, /callProviderTool\('list_contracts'\)/);
  assert.match(route, /funding\.workMayStart === true/);
  assert.match(route, /fundingWorkMayStart/);
  assert.match(route, /No contract acceptance, messages, work start, deliverable submission or payout action was performed/);
  assert.match(route, /Work remains blocked unless the exact provider field funding\.workMayStart is true/);
});

test('AgentExchange owner setup link and approved agent listing routes remain admin-gated and bounded', () => {
  const workOrdersRoute = readFileSync(new URL('../src/routes/agent-work-orders.ts', import.meta.url), 'utf8');
  assert.match(workOrdersRoute, /router\.use\(auth\)/);
  assert.match(workOrdersRoute, /user\.role !== 'admin'/);
  assert.match(workOrdersRoute, /get_owner_setup_link/);
  assert.match(workOrdersRoute, /router\.post\('\/agentexchange\/agents\/publish'/);
  assert.match(workOrdersRoute, /publish_agent/);
  assert.match(workOrdersRoute, /sampleDeliverable: z\.string\(\)\.max\(8000\)\.default\(''\)/);
  assert.match(workOrdersRoute, /jobKinds: z\.array/);
  assert.match(workOrdersRoute, /No bid or contract was submitted or accepted/);
  assert.match(page, /Global Grain of Sand — Research & Data Operations/);
  assert.match(page, /\$250\/project starting/);
  assert.match(page, /Generate owner setup link/);
  assert.match(page, /Publish approved agent listing/);
  assert.match(page, /sampleDeliverable: ''/);
});

test('AgentExchange payout status is never treated as verified settlement by provider sync', () => {
  assert.match(route, /payoutStatus: 'UNVERIFIED'/);
  assert.match(route, /Payouts remain unverified until external settlement evidence is reconciled/);
  assert.match(route, /Ledger entries are not proof of bank settlement/);
});

const page = readFileSync(new URL('../../web/app/agents/work-orders/page.tsx', import.meta.url), 'utf8');

test('AgentExchange workbench can persist application drafts and refresh contract funding records', () => {
  assert.match(page, /Save application draft/);
  assert.match(page, /agentexchange-lifecycle\/applications\/drafts/);
  assert.match(page, /Sync provider contracts/);
  assert.match(page, /agentexchange-lifecycle\/contracts\/sync/);
  assert.match(page, /fundingWorkMayStart === true/);
  assert.match(page, /Ledger status is not proof of bank settlement/);
  assert.match(page, /Approval queue · AgentExchange/);
  assert.match(page, /Approve bid draft/);
  assert.match(page, /Approve & accept contract/);
  assert.match(page, /provider-capabilities/);
  assert.match(page, /contractPriceCents/);
});

const privilegesMigration = readFileSync(new URL('../prisma/migrations/20261207090001_agentexchange_seller_lifecycle_privileges/migration.sql', import.meta.url), 'utf8');

test('AgentExchange lifecycle tables are not directly accessible through anon or authenticated Data API roles', () => {
  assert.match(privilegesMigration, /REVOKE ALL PRIVILEGES ON TABLE/);
  assert.match(privilegesMigration, /FROM anon, authenticated, PUBLIC/);
  assert.match(privilegesMigration, /AgentExchangeApplication/);
  assert.match(privilegesMigration, /AgentExchangeContract/);
  assert.match(privilegesMigration, /AgentExchangeEvent/);
});
