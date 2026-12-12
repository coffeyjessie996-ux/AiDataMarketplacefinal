# Project EVERYTHING — Zero-Cost Specialist Worker Runner

This increment adds an executable first slice to the orchestrator without a database migration or paid model-provider calls.

## Endpoint

`POST /agent-orchestrator/run-ready`

Admin-authenticated JSON body:

```json
{ "limit": 5 }
```

The limit is bounded to 1–10. The runner atomically claims only `specialist_child` tasks already in `QUEUED` with `approvalStatus` of `APPROVED` or `NOT_REQUIRED`. It checks all declared dependencies before execution. A dependency gap moves the task to `BLOCKED`.

## Supported zero-cost audit types

- `research_opportunity_scan`
- `data_rights_audit`
- `buyer_pipeline_audit`
- `finance_revenue_audit`
- `operations_reliability_audit`
- `communications_audit`
- `data_quality_audit`
- `innovation_signal_audit`
- `business_intelligence_audit`

An explicit `input.auditType` may select one of these. Otherwise the runner maps recognized specialist role names to a safe audit type. Unknown roles fail closed; no arbitrary tool execution is possible.

## What it does and does not do

- Reads existing marketplace records and computes evidence-backed operational counts and groupings.
- Writes structured output, a concise result summary, a task event, and an internal task-detail evidence reference.
- Uses no OpenAI/Gemini API, web search, third-party API, paid service, or new database table.
- Does not send email, scrape sites, publish products, move data externally, submit bids, accept contracts, create charges, or move money.
- Counts of leads, search events, records, and database PAID statuses are not treated as buyer intent, verified rights, or cleared revenue.

This is the first deterministic execution layer, not a claim that every specialist is an autonomous general-purpose AI. Model-backed work-order drafting and QA remain a separate, explicitly gated workflow. A scheduled trigger and a full model-backed specialist runtime require separate budget/configuration review and production approval.
