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


test('workforce role catalog reports configured profiles without falsely certifying autonomy', () => {
  assert.match(route, /router\.get\('\/roles'/);
  assert.match(route, /getAllWorkSkillProfiles\(\)/);
  assert.match(route, /executionStatus: boundedExecutorRoleIds\.has\(profile\.serviceType\) \? 'bounded_read_only_audit' : 'configured_only'/);
  assert.match(route, /not autonomous or independently qualified agents/i);
  assert.match(route, /boundedExecutorAvailable: boundedExecutorRoleIds\.has\(profile\.serviceType\)/);
});

test('specialist assignments are restricted to registered teams or work-skill profiles', () => {
  assert.match(route, /function isRegisteredRole/);
  assert.match(route, /unregisteredRoles/);
  assert.match(route, /Assignments must target a registered specialist team or work-skill profile/);
});

test('child execution requires an approved and queued parent task', () => {
  assert.match(route, /task\.parentTaskId/);
  assert.match(route, /parent\.approvalStatus/);
  assert.match(route, /parent task must be approved and queued before a child task can start/i);
  assert.match(route, /parentTask: \{ is: \{ approvalStatus:/);
});

test('approval rejection is recorded and cancels the task with an audit event', () => {
  assert.match(route, /router\.post\('\/tasks\/:id\/reject'/);
  assert.match(route, /approvalStatus: 'REJECTED'/);
  assert.match(route, /eventType: 'APPROVAL_DENIED'/);
  assert.match(route, /rejectedByUserId/);
});

test('parent task creation accepts an idempotency key and handles duplicate requests', () => {
  assert.match(route, /idempotencyKey: z\.string\(\)\.trim\(\)\.min\(8\)\.max\(160\)\.optional\(\)/);
  assert.match(route, /A task with that idempotency key already exists/);
});

test('worker audit selection cannot be overridden by arbitrary input payloads', () => {
  assert.doesNotMatch(route, /return requested \|\| roleMap/);
  assert.match(route, /return roleMap\[roleKey\] \|\| ''/);
});


test('parent approval and same-parent dependency checks are revalidated in serializable transactions', () => {
  assert.match(route, /isolationLevel: 'Serializable'/);
  assert.match(route, /parentTaskId: task\.parentTaskId/);
  assert.match(route, /parent\.approvalStatus/);
  assert.match(route, /parent\.status/);
});

test('internal task navigation is never recorded as independent acceptance evidence', () => {
  assert.match(route, /resultLinkType: 'internal_task_navigation_not_acceptance_evidence'/);
  assert.match(route, /evidenceRefs: \[\] as any/);
  assert.doesNotMatch(route, /evidenceRefs: \[evidenceUrl\]/);
});

test('specialist qualification records are persisted, version-bound, independently reviewed, and scope-limited', () => {
  assert.match(schema, /model AgentSpecialistQualification \{/);
  assert.match(route, /router\.post\('\/qualifications'/);
  assert.match(route, /router\.post\('\/qualifications\/:id\/decision'/);
  assert.match(route, /QUALIFICATION_PROFILE_VERSION/);
  assert.match(route, /QUALIFICATION_EXECUTOR_VERSION/);
  assert.match(route, /QUALIFICATION_TEST_SUITE_VERSION/);
  assert.match(route, /A different administrator must independently review/);
  assert.match(route, /score < 80/);
  assert.match(route, /WORKER_BLOCKED_QUALIFICATION/);
});


test('atomic claim locks parent and qualification rows to serialize revocation and approval races', () => {
  assert.match(route, /SELECT "id" FROM "AgentTaskRun" WHERE "id" = \$\{current\.parentTaskId\} FOR UPDATE/);
  assert.match(route, /SELECT "id" FROM "AgentSpecialistQualification" WHERE "id" = \$\{qualification\.id\} FOR UPDATE/);
  assert.match(route, /lockedQualification/);
  assert.match(route, /parentTaskId: current\.parentTaskId/);
});


test('specialist assignment stores the canonical serviceType used by qualification records', () => {
  assert.match(route, /function resolveRegisteredRoleId/);
  assert.match(route, /assignedRoleName: resolveRegisteredRoleId\(assignment\.roleName\)!/);
  assert.match(route, /profile\.serviceType\.toLowerCase\(\) === normalized/);
});
