# Project EVERYTHING — Shared Workforce Orchestrator Contract

Status: partially implemented on a feature branch; not merged or production-deployed. The current implementation provides admin-only task coordination and bounded read-only audit execution, not a fully autonomous specialist workforce.

## Existing production building blocks

The current API already has:
- `AgentTaskRun` in `apps/api/prisma/schema.prisma`, used by cron agents and the admin work-order queue.
- `apps/api/src/routes/agent-work-queue.ts`, an admin-only queue for approved `AgentWorkOrder` records.
- `apps/api/src/routes/agents.ts`, which exposes a configured specialist catalog and a small set of read-only jobs.
- `apps/api/src/services/agent-workforce-skills.ts`, the specialist-team and work-skill profile registry.
- Existing opportunity-scout, lead, work-order, and payment records that should be reused.

Do not create a second CRM, opportunity store, task queue, payment ledger, or workforce registry.

## Implementation status (feature branch)

The current implementation is being extended in `feature/shared-agent-orchestration-hardening`. The branch adds:
- An admin-only `GET /agent-orchestrator/roles` catalog that separates configured profiles from the limited profiles with bounded read-only audit executors.
- Parent/child task creation and assignment using the existing `AgentTaskRun` and append-only `AgentTaskEvent` records.
- Registered-role validation, parent idempotency keys, bounded retries, dependency checks, HTTPS evidence requirements for completion, and approval/rejection audit events.
- A parent approval gate: child work cannot start or be claimed by the runner until the parent is approved and queued.
- A new admin workspace at `/agents/orchestrator` linked from the workforce navigation.

Current executor limitation: `POST /agent-orchestrator/run-ready` runs only bounded, zero-cost, read-only database audits for an explicit subset of registered work-skill profiles. It does not call model APIs, browse, send communications, process customer files, submit bids, sign contracts, spend money, or deploy. Other profiles remain configured-only and must not be described as autonomous or production-qualified.

The branch is not merged. No production migration, deployment, or live customer-data change is authorized by this work. CI and full build verification remain outstanding until a safe non-Preview verification path is available.

## Target architecture

1. **Registry** — existing `specialistTeams` and work-skill profiles remain the canonical capability catalog. Each profile must declare supported task types, required inputs, allowed tools, risk class, approval requirements, output schema, and current status.
2. **Canonical task lifecycle** — extend the existing task-run model/queue with parent-child relationships, assigned role, dependencies, idempotency, structured input/output references, retry limits, and explicit blocked/approval states. Reuse `AgentTaskRun`; do not create a parallel task table.
3. **Orchestrator service** — validate a task against its profile, check permissions and evidence, create a child task, and record a handoff. The orchestrator plans and routes; it must not silently grant tools or authority to a profile.
4. **Opportunity workflow** — reuse existing opportunity scout and lead records. Keep distinct states for idea, hypothesis, researched opportunity, qualified buyer, proposal, accepted work order, invoice/order, pending payment, and cleared payment.
5. **Admin visibility** — extend the existing admin queue view/API to show assigned role, parent, dependency state, blockers, approval state, evidence references, and task result summaries.

## Proposed lifecycle

`DRAFT -> QUEUED -> RUNNING -> (BLOCKED | NEEDS_APPROVAL | COMPLETED | FAILED | CANCELLED)`

- `BLOCKED`: missing dependency, evidence, rights, or tool access.
- `NEEDS_APPROVAL`: owner decision required before the next action.
- Terminal states must be immutable except through an explicit retry/new-attempt event.
- A child cannot run until all declared dependencies are completed.
- Every retry uses an explicit attempt number and bounded retry policy.

## Handoff contract

Every handoff must record:
- parent task ID and child task ID
- sending role and receiving role
- task type and idempotency key
- minimal input payload or durable artifact reference
- evidence/source references and retrieval timestamps
- requested output schema and acceptance criteria
- permission/approval context
- created/completed timestamps and outcome

Do not copy secrets or unnecessary personal data into task payloads. Use references to authorized artifacts where possible.

## Initial cross-functional workflow

1. Business Intelligence produces a sourced opportunity brief.
2. Innovation proposes clearly labeled concepts from the evidence.
3. Business Model Design scopes a test offer and transparent assumptions.
4. Business Strategy prioritizes it against cost, fit, feasibility, and time-to-payment.
5. Operations Coordination decomposes approved work into tasks and dependencies.
6. Communications / Sales prepares or sends individualized outreach only within standing owner authorization and lawful contact rules.
7. Data Movement / domain specialists deliver only authorized, rights-cleared work.
8. QA verifies acceptance criteria and records evidence.
9. Finance reconciliation reads payment records; only verified cleared payments count as revenue.

## Safety and approval gates

- Default to zero-spend validation. Any paid spend requires explicit owner approval.
- Require owner approval for binding commitments, contract acceptance/signature, bids outside preapproved limits, purchases, financial transfers, payouts, public launches, production writes/migrations/deployments, and external data sharing not already authorized.
- Individualized buyer outreach may use only the owner's documented standing authority; verify recipient/source/relevance, prevent duplicate contact, honor opt-outs, and record message provenance.
- Data processing requires documented source rights, permitted purpose, destination, access, retention, and deletion requirements.
- Never infer tool access or permission from a role name.
- Configured profile != executable agent != independently verified capability.
- Do not mark a task complete without acceptance evidence.
- Do not represent leads, drafts, forecast margin, pending invoices, or pending payments as cleared revenue.

## Additive data design to evaluate before migration

Extend `AgentTaskRun` rather than creating a second queue. Candidate nullable fields:
- `parentTaskId` self-relation for parent/child tasks
- `assignedRoleId` / `assignedRoleName`
- `dependencyTaskIds` (or a normalized dependency relation if query requirements justify it)
- `idempotencyKey` with a unique constraint when present
- `attemptNumber` and `maxAttempts`
- `approvalStatus` and `approvalRequiredFor`
- `input` and `output` JSON with strict size and schema validation
- `evidenceRefs` JSON containing source/artifact identifiers, not raw secrets
- `blockedReason` and `resultSummary`

Before implementing these fields, inspect all existing `AgentTaskRun` creation/update sites and database migration conventions. Preserve backwards compatibility for cron and existing work-order tasks. Prefer a separate append-only `AgentTaskEvent` relation for handoffs, approval decisions, retries, and state transitions; never overwrite the audit trail.

## API contract to implement

Admin-only routes, consistent with the current API's authorization model:
- `GET /agents/workforce/tasks` — paginated task tree and counts.
- `POST /agents/workforce/tasks` — validate and enqueue a task using a registered role/profile.
- `POST /agents/workforce/tasks/:id/handoffs` — create a validated child task and append a handoff event.
- `POST /agents/workforce/tasks/:id/approvals` — record owner approval/denial; approval does not itself execute the action.
- `POST /agents/workforce/tasks/:id/retry` — create a bounded new attempt with idempotency protection.
- `GET /agents/workforce/roles` — list configured, executable, and independently verified status separately.

No route may expose arbitrary tool invocation or accept caller-supplied permission elevation.

## Required tests

- Role routing: direct and ambiguous task descriptions map to valid profiles; unknown tasks fail closed.
- Parent-child handoffs preserve task and evidence lineage.
- Dependencies prevent premature execution and cycles are rejected.
- Idempotency prevents duplicate queued work.
- Retries are bounded and create auditable attempts.
- Non-admin users cannot access workforce control routes.
- Approval-gated actions remain blocked without an owner approval record.
- Opt-outs and suppression records block outreach.
- Rights/access metadata is required before data movement.
- Legacy cron and work-order queue behavior remains unchanged.
- Cleared revenue is never derived from lead, forecast, or pending-payment fields.

## Delivery sequence

1. Complete model/route/worker call-site inventory and migration compatibility review.
2. Add additive schema and append-only event model with migration tests.
3. Implement orchestration service and unit tests.
4. Add admin-only API and integration tests.
5. Extend the existing admin queue UI.
6. Run API tests, TypeScript build, Prisma validation/generation, and security tests.
7. Request owner review. Merge to `main` and deploy only after explicit approval; then verify production behavior before describing roles as active.


## Dataset product ownership, RevOps, and governance

The authenticated admin-only `/dataset-products` API provides:
- `GET /dashboard`: dataset owner, configured targets, latest quality review, governance decision, and publish/delivery blockers.
- `GET /revops`: lead stages, order statuses, subscription intervals/statuses, product readiness, and explicit unavailable-metric notes.
- `PUT /:datasetId/profile`: assign an active user as product owner and configure freshness, completeness, and quality targets.
- `POST /:datasetId/reviews`: record measured completeness, quality, freshness timestamp, and evidence references.
- `POST /:datasetId/governance-decision`: record an administrator's scoped APPROVED or BLOCKED governance decision with evidence references.

The shared product gate is enforced by the Product Factory publish and dataset download paths. A product must have an active owner, a quality review with measured completeness/quality/freshness that meets configured targets, and a latest APPROVED governance decision. Missing or blocked governance decisions stop publication and delivery. Existing source-specific rights policy checks and seller attestations remain separate and still apply.

The governance endpoint records an administrator-entered review decision; it is not legal advice and does not itself prove that independent legal, privacy, security, product, and engineering reviewers participated. RevOps explicitly distinguishes database PAID-order status/gross value from processor settlement and cleared funds. Net dollar retention, API metering, overages, support-ticket quality/churn, and settlement reconciliation remain unavailable until their source systems are implemented.


## Buyer API credentials, entitlements, and usage metering

The authenticated `/api-access` management API supports:
- `POST /credentials`: issue a high-entropy API key. The raw secret is returned once; only a bcrypt hash (cost factor 12) and a display prefix are stored.
- `GET /credentials` and `DELETE /credentials/:credentialId`: list or revoke the signed-in buyer's own credentials.
- `POST /credentials/:credentialId/entitlements/:datasetId`: enable dataset access only after a completed paid order, an active subscription, or when the signed-in user owns the dataset. Product readiness and existing source-specific rights checks remain mandatory at delivery time.
- `GET /usage`: view current-period request/record counters and unpriced usage statements.
- `GET /api-access/v1/datasets/:datasetId`: server-to-server dataset access using the `x-api-key` header, with dataset entitlement checks, 30 requests/minute, 1,000 requests/month, and 100,000 records/month as initial hard limits.

Monthly counters and statements are keyed by buyer plus dataset, not by credential, so issuing multiple API keys does not multiply the buyer's monthly quota. Request events preserve credential-level attribution. Usage statements currently remain `UNPRICED`; there is no overage charge, automatic invoice, or Stripe usage charge. These are usage/audit records only.

The first delivery adapter intentionally supports only the source-reviewed NWS forecast product currently implemented in the marketplace. Other cross-industry products need their own source-rights and delivery adapters before API exposure. No Supabase migration has been applied and no production API keys or entitlements have been created.


## Subscription catalog and usage-pricing groundwork

The admin-only `/billing-catalog` API records draft plan and usage-rate definitions for the cross-industry marketplace:
- `GET /`: inspect plans and rate cards, including their approval state.
- `POST /plans`: create a DRAFT monthly or annual plan with optional included API request/record allowances.
- `POST /usage-rates`: create a DRAFT usage rate card with a metric key, unit, block size, and optional cents-per-block amount.

Every new record is forced to `DRAFT`, requires approval, and starts with no Stripe Product/Price ID or external Metronome rate-card ID. The API does not activate catalog entries, create Stripe objects, create Metronome objects, issue Checkout Sessions, invoice, or charge customers. Null prices are intentional until pricing is approved. Usage-based billing is planned around Metronome with Stripe subscriptions retained for recurring base fees; no Metronome integration or credentials are configured by this PR. Before launch, configure Stripe Tax and confirm active registrations for relevant jurisdictions; enabling automatic tax without registrations does not result in tax collection.
