import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261212030000_agent_task_orchestration/migration.sql', import.meta.url), 'utf8');
const qualificationMigration = readFileSync(new URL('../prisma/migrations/20261214230000_agent_specialist_qualifications/migration.sql', import.meta.url), 'utf8');

test('AgentTaskRun supports backward-compatible parent/child orchestration metadata', () => {
  const task = schema.slice(schema.indexOf('model AgentTaskRun {'), schema.indexOf('model AgentTaskEvent {'));
  assert.match(task, /parentTaskId\s+String\?/);
  assert.match(task, /childTasks\s+AgentTaskRun\[\]/);
  assert.match(task, /assignedRoleName\s+String\?/);
  assert.match(task, /idempotencyKey\s+String\? @unique/);
  assert.match(task, /attemptNumber\s+Int\s+@default\(1\)/);
  assert.match(task, /maxAttempts\s+Int\s+@default\(1\)/);
  assert.match(task, /approvalStatus\s+String\s+@default\("NOT_REQUIRED"\)/);
  assert.match(task, /input\s+Json\?/);
  assert.match(task, /output\s+Json\?/);
  assert.match(task, /evidenceRefs\s+Json\?/);
});

test('AgentTaskEvent provides an append-oriented, indexed handoff/audit record', () => {
  assert.match(schema, /model AgentTaskEvent \{/);
  assert.match(schema, /task\s+AgentTaskRun\s+@relation\(fields: \[taskId\], references: \[id\], onDelete: Cascade\)/);
  assert.match(schema, /@@index\(\[taskId, createdAt\]\)/);
  assert.match(migration, /CREATE TABLE "AgentTaskEvent"/);
  assert.match(migration, /AgentTaskEvent_taskId_fkey/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});

test('migration preserves existing tasks with safe defaults and enforces idempotency', () => {
  assert.match(migration, /ADD COLUMN "attemptNumber" INTEGER NOT NULL DEFAULT 1/);
  assert.match(migration, /ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 1/);
  assert.match(migration, /ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED'/);
  assert.match(migration, /CREATE UNIQUE INDEX "AgentTaskRun_idempotencyKey_key"/);
  assert.match(migration, /ON DELETE SET NULL/);
});


test('versioned specialist qualifications are persisted with private RLS-protected evidence', () => {
  assert.match(schema, /model AgentSpecialistQualification \{/);
  for (const field of ['roleId','profileVersion','qualificationLevel','testSuiteId','testSuiteVersion','executorVersion','reviewerId','criterionScores','criticalGates','evidenceRefs','testedAt','expiresAt','status','limitations','permittedScopes']) assert.ok(schema.includes(field), 'missing qualification field ' + field);
  assert.match(qualificationMigration, /CREATE TABLE "AgentSpecialistQualification"/);
  assert.match(qualificationMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(qualificationMigration, /AgentSpecialistQualification_roleId_status_expiresAt_idx/);
});
