import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const service = readFileSync(new URL('../src/services/opportunity-scout.ts', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../web/app/opportunity-scout/page.tsx', import.meta.url), 'utf8');
test('scout categorizes AI labeling and research opportunities deterministically', () => {
  assert.match(service, /Data labeling & AI evaluation/);
  assert.match(service, /Research & business intelligence/);
  assert.match(service, /classifyScoutItem/);
});
test('scout never invents economics or describes priority as a probability', () => {
  assert.match(service, /not_established/);
  assert.match(service, /No verified buyer price, delivery cost/);
  assert.match(service, /not a probability or profit forecast/);
});
test('repeat signals are limited to multiple listings in the current scan', () => {
  assert.match(service, /persistence over time not yet established/);
  assert.match(route, /item\.observationCount >= 3 && daysObserved >= 7/);
  assert.match(route, /not confirmed repeat demand/);
});
test('API restricts source links to official procurement and grant domains and performs no external actions', () => {
  assert.ok(route.includes("router.get('/opportunities/scout', requireAgentRole"));
  const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(cron, /remoteok\.com/i);
  assert.match(cron, /sam\.gov/);
  assert.match(cron, /grants\.gov/);
  assert.match(cron, /No applications, bids, messages, or payments are sent/);
  assert.match(cron, /persistOpportunityScoutScan\(prisma, inputs, tavilyApiKey \? 4 : 3\)/);
  assert.doesNotMatch(cron, /remoteAvailable/);
  assert.match(cron, /opportunityScoutRateLimit/);
  assert.match(cron, /Too many Opportunity Scout requests/);
});
test('executive review counts only pre-existing running tasks, not its own audit tasks', () => {
  const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
  const executive = cron.slice(cron.indexOf("router.get('/executive/daily'"));
  const runningCount = executive.indexOf("const runningJobs = await prisma.agentTaskRun.count({ where: { status: 'RUNNING' } });");
  const taskCreation = executive.indexOf("await startAgentTask(prisma, 'AI CEO / Chief of Staff'");
  assert.ok(runningCount >= 0 && runningCount < taskCreation);
  assert.doesNotMatch(executive, /failedJobs, runningJobs, rightsReviews/);
  assert.match(executive, /currentlyRunningJobs: runningJobs/);
});
test('dashboard shows source rights, acquisition effort and economics caveat', () => {
  assert.match(page, /Source and rights register/);
  assert.match(page, /Acquisition effort/);
  assert.match(page, /Economics: not established/);
  assert.match(page, /not endorsed or certified by the U\.S\. Department of Health and Human Services/);
  assert.match(page, /Review source terms/);
});

test('dated scan history, recurrence threshold, and scheduled cron are implemented', () => {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../prisma/migrations/20261203150000_opportunity_scout_history/migration.sql', import.meta.url), 'utf8');
  const cron = readFileSync(new URL('../src/routes/cron.ts', import.meta.url), 'utf8');
  const vercel = readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8');
  assert.match(schema, /model OpportunityScoutScan/);
  assert.match(schema, /scanDay\s+DateTime @unique @db\.Date/);
  assert.match(migration, /OpportunityScoutScan_scanDay_key/);
  assert.match(schema, /model OpportunityScoutItem/);
  assert.match(schema, /model OpportunityScoutScanItem/);
  assert.match(migration, /CREATE TABLE "OpportunityScoutScan"/);
  assert.match(migration, /CREATE TABLE "OpportunityScoutItem"/);
  assert.match(cron, /router\.get\('\/opportunities\/scout'/);
  assert.match(cron, /persistOpportunityScoutScan/);
  assert.match(vercel, /"path": "\/api\/cron\/opportunities\/scout"/);
  assert.match(vercel, /"schedule": "15 2 \* \* \*"/);
});
test('recurrence threshold requires three scans across seven days', () => {
  const route = readFileSync(new URL('../src/routes/agents.ts', import.meta.url), 'utf8');
  assert.match(route, /item\.observationCount >= 3 && daysObserved >= 7/);
  assert.match(route, /not confirmed repeat demand/);
  const service = readFileSync(new URL('../src/services/opportunity-scout.ts', import.meta.url), 'utf8');
  assert.match(service, /existing\?\.status === 'COMPLETED'/);
  assert.match(service, /alreadyCompleted: true/);
});
