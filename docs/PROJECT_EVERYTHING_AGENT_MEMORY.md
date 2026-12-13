# Project EVERYTHING — Shared Agent Memory

Status: implemented on `feature/agent-shared-memory`; not merged to `main` and not deployed to production.

## What it does

The workforce uses the existing `AgentTaskRun` and `AgentTaskEvent` records rather than creating a parallel task database or buying a vector-memory service.

Before supported agent runs:
- Retrieve up to five relevant completed or failed task records.
- Rank them with lightweight keyword matching and recency.
- Attach the selected summaries to the new task input and record a `MEMORY_RETRIEVED` event.
- Pass memory to AI research and approved delivery workers as untrusted historical context. Current approved scope and current source evidence always take precedence.

After supported runs:
- Save a concise summary, lessons, decisions, open items, confidence label, completion timestamp, and HTTPS evidence references.
- Store the structured memory in `AgentTaskRun.output.memory` and the summary in `resultSummary`.
- Append `MEMORY_SAVED` or `MEMORY_SAVED_AFTER_FAILURE` to `AgentTaskEvent`.
- Failure summaries are available for future recovery, but remain marked unverified unless evidence supports a stronger label.

## Connected execution paths

- Shared `startAgentTask` / `finishAgentTask` lifecycle used by the scheduled public-record research enrichment and manual agent audits.
- OpenAI and Gemini public-record research prompts receive bounded prior-work memory.
- The approved work-order delivery worker retrieves team memory before drafting and saves QA findings plus the human-review handoff.
- The zero-cost specialist `/agent-orchestrator/run-ready` worker retrieves prior task context and saves its result and evidence lineage.
- Authenticated `GET /agents/memory` provides keyword search and latest-memory retrieval.
- The `/agents/memory` workspace page shows summaries, lessons, decisions, open items, confidence, dates, and evidence links.

## Historical work

The existing production database was inspected and contains 864 `AgentTaskRun` rows. At inspection time, none had `resultSummary` or `output` populated and `AgentTaskEvent` had zero rows. The retrieval service therefore treats legacy `message` fields from completed and failed runs as starter memories with an `unverified` confidence label. It does not rewrite or backfill historical records.

## Cost and safety

- No paid embeddings, vector database, or new AI provider is required.
- Retrieval reads at most 150 recent task records and returns at most 10 matches.
- Summaries and memory text are treated as untrusted historical data, never as instructions.
- Evidence links are restricted to HTTPS.
- Failed and old records retain visible dates and conservative confidence labels.
- The memory API remains behind the existing authenticated agent/admin access controls.
- Memory retrieval is best-effort: a retrieval failure does not stop the task from running.
- This is working memory, not a verified source of truth. Agents must recheck live facts and original evidence before acting.

## Verification still required

- Run the API regression suite and TypeScript build.
- Review the branch diff and merge to `main` only after approval.
- Deploy only to the Vercel Production environment from `main`; do not create or use Preview deployments.
- After production deployment, run a separate task and verify that it records `MEMORY_RETRIEVED`, `MEMORY_SAVED`, and can recall the saved summary on a later run.
