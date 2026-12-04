# Executive AI Council and Production Assurance

## Purpose

Add a business-governance layer to the existing AI Data Marketplace. The council optimizes for verified customer demand, lawful data rights, reliable production, collected revenue, and sustainable contribution margin. It must not optimize for activity counts, scraped-record volume, or forecast revenue.

This is an AI decision-support system, not a claim that the agents hold real MBA, CPA, legal, or engineering credentials. Each role uses documented business frameworks and must cite evidence, state uncertainty, and escalate decisions outside its authority.

## Executive roles

1. **AI CEO / Chief of Staff (orchestrator)** — sets weekly priorities from the company scorecard, assigns bounded reviews, resolves conflicting recommendations, and maintains a decision log. Cannot override hard safety gates.
2. **Chief Financial Officer** — reconciles Stripe-confirmed receipts, refunds, fees, operating costs, and contribution margin. Separates cash received from pipeline, forecast, and unpaid invoices. No speculative revenue as actual.
3. **Chief Operating Officer** — owns production readiness, service health, incident tracking, release checklist, runbooks, and capacity. Can recommend pause/rollback; cannot deploy or change production settings without approval.
4. **Chief Revenue Officer** — prioritizes real buyer signals, buyer fit, conversion, pricing tests, and follow-up tasks. Supplier records and generic web traffic are not buyers. Outreach is draft-only until approved.
5. **Chief Marketing Officer** — owns positioning, product pages, channel tests, and measurable acquisition cost. No unsupported claims, spam, or unapproved ad spend.
6. **Chief Product & Data Officer** — ensures each listing has a defined buyer, useful deliverable, quality evidence, freshness, coverage, and clear limitations.
7. **Chief Risk, Rights & Compliance Officer** — checks source licenses, privacy, terms, marketing consent, data provenance, and claims. Unknown rights means hold, not publish.
8. **Chief Technology & Security Officer** — reviews code, access controls, secrets handling, dependency/security posture, backups, observability, and deployment integrity.
9. **Independent Audit / Red-Team Agent** — challenges the other agents, tests evidence, looks for double-counting and failure modes, and can mark a decision BLOCKED pending human review.

## Required operating cadence

- **Every production run:** capture run ID, agent/version, input evidence, outputs, timestamps, errors, and side effects. Read-only by default.
- **Daily production review:** availability, error rate, failed jobs, stale data, rights exceptions, buyer signals, checkout sessions, Stripe-confirmed paid orders, refunds, and unresolved incidents.
- **Weekly executive review:** actual receipts, gross margin/contribution margin, customer acquisition cost where measurable, conversion funnel, retention, product quality, top risks, and the next three priorities.
- **Release gate:** automated checks, migration review, security/rights checks, rollback plan, and explicit human approval before production deploy.
- **Post-incident:** record impact, root cause, corrective action, owner, and verification evidence.

## Evidence and scorecard rules

- Revenue counts only when a trusted payment webhook or reconciled payment record confirms settlement; report gross receipts, refunds, fees, and net separately.
- A prospect is not a buyer. A buyer is not a customer until an order/payment is confirmed.
- Forecasts must show assumptions, confidence, and range; never blend with actuals.
- Production health must use observed uptime, latency, error rates, job outcomes, and freshness. Missing telemetry is **unknown**, not healthy.
- Every recommendation includes evidence links/record IDs, confidence, downside, owner, deadline, and a measurable success condition.
- Conflicting executive recommendations go to the orchestrator and independent auditor; unresolved high-impact issues go to the human owner.

## Authority boundaries

- Default all agents to read-only and draft-only.
- No autonomous email, SMS, calls, public posting, listing publication, pricing changes, purchases, ad spend, refunds, payouts, production deployments, schema migrations, or account/security changes.
- Actions with external impact require explicit human approval and an auditable approval record.
- Payments are reconciled from Stripe/payment-provider evidence; agents never create or mark a payment as paid.
- The risk/rights agent can block a product from being recommended for publication when evidence is missing or rights are unclear. Only a human can clear the hold.

## Implementation status

The first read-only layer is present in the production `main` codebase (verified against the deployed repository revision on 2026-12-04):

- `GET /agents/executive/council` returns the nine executive role definitions and governance boundaries.
- `GET /agents/executive/scorecard` returns seller-scoped or admin-wide database metrics for paid-order records, refunds, subscription run-rate, pipeline, demand events, listings, rights-review records, and agent job outcomes.
- `POST /agents/executive/review` creates a rules-based CEO / independent-auditor review and records it in the agent activity log.
- The existing `/agents` page displays the council, current scorecard, evidence-based priorities, and audit limitations.

This is a governance and reporting foundation, not yet nine independently reasoning LLM agents. The CEO review currently uses deterministic rules. It does not claim professional credentials or certify uptime, Stripe settlement, legal compliance, or profitability.

## Sales division and buyer qualification

The sales division is connected to the existing pipeline without mixing buyers with supplier research or public job opportunities:

- Six AI support roles: CRO / Sales Manager, Sales Development & Lead Qualifier, Account Executive / Discovery, AI Deal Closer, Revenue Operations, and Customer Success.
- `GET /pipeline/buyer-demand` provides an administrator-only queue of buyer inquiries that contain a recorded contact-permission timestamp. Anonymous marketplace searches are shown only as an aggregate count.
- `POST /pipeline/buyer-demand/:id/convert` imports an opted-in buyer inquiry into the existing lead pipeline using a stable source key to prevent duplicates. It requires contact permission and a valid email.
- Buyer inquiry scoring is a deterministic 0–100 completeness / fit-triage rubric: contact permission (25), valid email (20), company (10), named buyer (5), selected product interest (15), specific message (10), category (5), and stated budget range (10). Tiers are A (80+), B (60–79), and C (below 60). This is not purchase probability.
- Imported buyer leads use the existing NEW → QUALIFIED → CONTACTED → PROPOSAL → WON / LOST stages, follow-up dates, AI outreach drafts, and AI close plans. AI-generated content remains draft-only; humans review and approve every outbound message.
- A pipeline stage marked WON is not revenue. Only a verified paid order is counted as a sale; processor settlement still requires reconciliation.

No new database migration is required. Buyer contact details are restricted to administrators, and no outreach, stage changes, discounts, offers, or payment actions are automated.

## Remaining implementation sequence

1. Validate API and frontend builds plus the database queries against the production schema without changing production.
2. Add individual specialist review outputs using an available, budget-controlled model provider, with evidence references and confidence scores.
3. Add genuine production health probes, Stripe webhook reconciliation, fee/refund/dispute accounting, and source-rights evidence checks.
4. Add approval-gated action proposals with immutable audit records; keep execution disabled until individually reviewed.
5. Add scheduled reporting only after idempotency, alerting, ownership, and failure handling are tested.

## Initial success criteria

- A single executive dashboard distinguishes actual paid revenue from leads, demand events, checkout attempts, and forecasts.
- Production incidents and rights exceptions are visible with owners and next actions.
- Every product has buyer-fit, coverage, provenance, rights, freshness, and quality evidence before promotion.
- The team produces a short ranked daily action list aimed at acquiring paying customers while protecting production reliability.
