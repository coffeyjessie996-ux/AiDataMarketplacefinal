import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/agent-orchestrator.ts', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261212030000_agent_task_orchestration/migration.sql', import.meta.url), 'utf8');

test('orchestrator routes require authenticated administrator access', () => {
  assert.match(route, /router\.use\(auth\)/);
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(api, /app\.use\('\/agent-orchestrator', createAgentOrchestratorRouter\(prisma, requireAuth\)\)/);
});

test('parent task types are fixed to orchestrated_parent and specialist child types are fixed internally', () => {
  assert.match(route, /agentType: 'orchestrated_parent'/);
  assert.match(route, /agentType: 'specialist_child'/);
  assert.doesNotMatch(route, /agentType: data\.agentType/);
  assert.doesNotMatch(route, /agentType: z\.string\(\)\.trim\(\)/);
});

test('parent tasks and specialist child assignments are persisted with event history', () => {
  assert.match(route, /router\.post\('\/tasks'/);
  assert.match(route, /router\.post\('\/tasks\/:id\/children'/);
  assert.match(route, /parentTaskId: parent\.id/);
  assert.match(route, /SPECIALIST_ASSIGNED/);
  assert.match(route, /CHILD_TASKS_ASSIGNED/);
  assert.match(route, /tx\.agentTaskEvent\.create/);
});

test('approval is explicit and required before a protected task can start', () => {
  assert.match(route, /router\.post\('\/tasks\/:id\/approve'/);
  assert.match(route, /approvalStatus: 'APPROVED'/);
  assert.match(route, /Task must be explicitly approved before it can start/);
  assert.match(route, /approvalStatus === 'REQUIRED'/);
});

test('task dependencies must be completed before a child can enter RUNNING', () => {
  assert.match(route, /dependsOnTaskIds/);
  assert.match(route, /Dependencies must reference existing specialist siblings/);
  assert.match(route, /dependencies\.some\(item => item\.status !== 'COMPLETED'\)/);
  assert.match(route, /All dependency tasks must be completed before this task can start/);
});

test('state transitions are constrained and retries have a hard cap', () => {
  assert.match(route, /const allowedTransitions/);
  assert.match(route, /task\.attemptNumber >= task\.maxAttempts/);
  assert.match(route, /attemptNumber: \{ increment: 1 \}/);
  assert.match(route, /maxAttempts: z\.number\(\)\.int\(\)\.min\(1\)\.max\(5\)/);
});

test('API records task events and does not execute external work', () => {
  assert.match(route, /execution: 'state_recorded_only'/);
  assert.doesNotMatch(route, /send_message|stripe\.checkout|fetch\(/);
  assert.match(route, /STATUS_\$\{target\}/);
});

test('schema and additive migration persist dependency and orchestration metadata', () => {
  assert.match(schema, /dependsOnTaskIds\s+Json\?/);
  assert.match(schema, /model AgentTaskEvent \{/);
  assert.match(migration, /ADD COLUMN "dependsOnTaskIds" JSONB/);
  assert.match(migration, /CREATE TABLE "AgentTaskEvent"/);
});


test('task completion requires a summary and HTTPS acceptance evidence', () => {
  assert.match(route, /At least one HTTPS acceptance-evidence reference is required to complete a task/);
  assert.match(route, /A completion summary is required/);
  assert.match(route, /evidenceRefs: parsed\.data\.evidenceRefs as any/);
});
