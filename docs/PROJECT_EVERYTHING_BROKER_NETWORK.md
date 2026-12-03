# Project EVERYTHING: Buyer–Seller Broker Network

## Purpose

Extend the existing AI Data Marketplace into a consent-based opportunity and deal-matching network. The platform may identify a buyer, identify a seller, match them, qualify the opportunity, and coordinate an introduction where both sides have agreed. It must not claim to represent either side, hold funds, bind a party, or publish an offer without the required authorization.

## Initial implementation boundary

Build on the existing production application and data model. Reuse:
- `SupplierResearchRecord` for sourced supplier/resource intelligence.
- `BuyerDemandEvent` for demand signals (a search signal is not a confirmed buyer).
- `Lead` and `LeadActivity` for the sales pipeline.
- `PartnerOpportunity` and `PartnerRevenueEvent` for approved referral programs and auditable commissions.
- `AgentTaskRun` for agent execution history.

Do not create duplicate CRM or payment ledgers.

## Opportunity categories

1. Data and information products: weather, permits, public procurement, supplier intelligence, and properly licensed datasets.
2. Physical supply and surplus: industrial materials, equipment, reusable inventory, and by-products. Require owner authority, accurate condition/quantity, and lawful transport/disposal.
3. Contract and service matching: data labeling, research, spreadsheet/SAP support, AI services, and subcontracting. Require eligibility and capability checks.
4. Digital capacity: storage, compute, bandwidth, and GPU capacity. Require provider ownership/control, network terms, security, and realistic utilization economics.
5. Referral and reseller partnerships: only programs with verified official terms, eligibility, disclosures, and tracked referral attribution.

## Agent pipeline

1. **Scout** — collect from allowlisted public or licensed sources; store source URL, retrieval time, source identifier, and terms/rights status.
2. **Normalizer** — deduplicate, normalize units/currency/location, and preserve original source facts.
3. **Verifier** — mark each fact as source-confirmed, independently corroborated, user-provided, or unverified. Reject fabricated contact details and stale listings.
4. **Rights & compliance gate** — record source terms, owner/seller authority, resale/brokerage permission, privacy review, export/sanctions or regulated-goods checks where applicable, and consent to introduce parties.
5. **Buyer matcher** — match verified supply to buyer demand and buyer demand to qualified suppliers using category, location, quantity, timing, specifications, and budget.
6. **Deal analyst** — calculate gross deal value, estimated costs, proposed fee, expected margin, confidence, and time-to-close. Never label estimates as revenue.
7. **Deal coordinator** — prepare an introduction brief and draft messages. Send only after the relevant party has opted in and the account owner has approved the communication.
8. **Revenue auditor** — record only fees/commissions actually received, with a verifiable payment or partner reference.

## Matching and ranking

Rank candidates on:
- buyer intent strength and recency;
- seller authority and availability;
- fit of specification, geography, quantity, and timing;
- verified price and expected gross margin;
- acquisition, fulfilment, logistics, and compliance costs;
- source freshness and evidence quality;
- time to payment and likelihood of repeat demand;
- rights/consent status.

A public listing, search event, lead, quote, verbal interest, or unsigned agreement is not a sale. Only cleared funds or confirmed partner remittance count as cash received.

## Deal states

`DISCOVERED → NEEDS_VERIFICATION → RIGHTS_REVIEW → MATCH_CANDIDATE → BUYER_OPTED_IN → SELLER_OPTED_IN → INTRODUCTION_APPROVED → INTRODUCED → NEGOTIATING → CONTRACTED → FULFILLED → CASH_RECEIVED`

Terminal or exception states: `REJECTED`, `EXPIRED`, `DISPUTED`, `CANCELLED`.

Transitions must be audited. `INTRODUCED` requires both sides' consent and a recorded authorization. `CONTRACTED` requires evidence of a signed agreement. `CASH_RECEIVED` requires a reconciled payment/commission record.

## Monetization options

- disclosed success fee under a written brokerage/referral agreement;
- supplier or buyer subscription for qualified intelligence;
- fixed-fee research and data products with documented rights;
- metered API/data-feed access where licensing permits;
- affiliate/referral commissions under the program's written terms.

Never invent a commission rate or promise a close. Show fee payer, fee basis, timing, refund/chargeback treatment, and conflicts before either side accepts.

## Automation and approval policy

**May run automatically:** source collection from allowlisted endpoints, deduplication, freshness checks, scoring, candidate matching, internal summaries, alerts, and draft preparation.

**Must remain approval-gated:** paid source access, account creation, applications/bids, contacting parties, sharing personal/contact data, publishing offers, representing a party, negotiating binding terms, accepting deposits, signing agreements, charging fees, refunds, payouts, and any action that creates legal or financial obligations.

## Security and privacy

- Never scrape behind logins, bypass access controls, or ignore robots/contractual restrictions.
- Respect source licenses, API rate limits, privacy law, anti-spam rules, and opt-outs.
- Keep contact details private until consent to introduce is recorded.
- Do not broker regulated or prohibited goods/services, stolen goods, counterfeit goods, wildlife, weapons, controlled substances, or other unlawful transactions.
- For high-risk or jurisdiction-dependent transactions, require qualified human/legal review.
- Avoid holding client funds; use a licensed payment provider and clear written terms if payments are later supported.

## First pilot

Start with three low-friction pilots that fit existing capabilities:
1. Weather/permit/supplier intelligence subscriptions for local contractors.
2. Data-labeling and research service requests matched to eligible subcontractors.
3. Verified supplier/industrial surplus introductions only when owner authority and buyer demand are documented.

Measure: verified opportunities, opt-in buyer/seller pairs, approved introductions, quotes, signed deals, cleared cash received, gross margin, time-to-close, and disputes. Do not use raw lead counts as revenue.

## Definition of done

A pilot is not production-ready until it has:
- source allowlists and source-rights metadata;
- explicit buyer and seller consent records;
- role-protected APIs and audit history;
- duplicate-safe matching and idempotent tasks;
- tests for consent, authorization, stale listings, and prohibited categories;
- a dashboard that separates leads, matches, introductions, contracts, and cash received;
- documented rollback and operational monitoring.

This document is the implementation specification, not a claim that these workflows are already deployed or that any deal/revenue exists.


## Verified commission receipt ledger

The admin-only `/commission-ledger` page records a commission only after an actual payment has been received. Each receipt stores the linked approved introduction, amount, currency, payment source, unique external transaction/remittance reference, evidence note, optional HTTPS evidence URL, received date, and verification history.

Receipt lifecycle:
- `PENDING_VERIFICATION`: logged by an administrator; excluded from revenue totals.
- `CLEARED`: administrator records how the external bank, Stripe, check, or partner remittance evidence was independently checked; included in cleared commission revenue.
- `REVERSED`: a previously cleared receipt is reversed with a required reason; excluded from cleared revenue while the original and reversal remain in the audit history.

Only introductions at `CONTRACTED`, `FULFILLED`, or `WON` may receive a commission receipt. External references are unique to prevent duplicate recording. Verification and reversal use conditional database updates to prevent concurrent double-clearing or double-reversal.

This is a manual reconciliation ledger, not a Stripe webhook integration or bank connection. The app cannot independently see an external bank account or partner remittance. The administrator must check the source record outside the app and describe that check. The migration is additive and must be reviewed and applied through the normal production database migration process only after approval; it has not been run against production.


## Demand-first Deal Radar

The administrator-only `/deal-radar` view compares open buyer requests that explicitly opted into introductions with supplier offers carrying self-attested authority, rights, and introduction-consent metadata. It ranks candidate pairs using description overlap, category match, location match, and whether an asking price fits the buyer's stated budget.

The radar returns aggregate counts, buyer request summaries, and up to five candidate suppliers per request. It does not expose buyer or supplier email addresses. The displayed budget-minus-asking-price value is only a screening signal; it is not profit, margin, cash, a confirmed commission, or evidence of supplier availability. Supplier claims remain self-attested until a human independently checks them. The endpoint is read-only and administrator-only.


## Opportunity Scout

The authenticated seller/admin `/opportunity-scout` dashboard and `GET /agents/opportunities/scout` endpoint group publicly discoverable Remote OK job listings and previously collected SAM.gov API notices into opportunity themes. The deterministic score is a triage heuristic based on category relevance and the presence of compensation/date evidence; it is not a win probability, demand forecast, or expected revenue.

The dashboard distinguishes multiple listings observed in one scan from recurring demand over time. A recurring-demand claim requires repeated observations across dated scans and independent buyer evidence; this first version does not yet retain scan history. It also shows acquisition effort and suggested monetization routes while leaving economics as not established until actual buyer pricing, supplier/delivery costs, fees, taxes, and fulfillment capacity are known.

Remote OK and SAM.gov are internal discovery sources only in this implementation. Listings link to their original sources; no scraped content is licensed for resale. SAM.gov records are previously collected API notices only, not a fresh API harvest. Source terms, eligibility, deadlines, and rights must be checked before action. The scout never applies, bids, emails, contacts, publishes listings, or moves money. No production database migration or external automation is required for this dashboard.


### Dated scan history and scheduled discovery

Opportunity Scout now records a dated scan snapshot and normalized listing observations in additive Prisma tables. Each item tracks its first and latest observation timestamps and the number of completed scans in which it appeared. A unique UTC scan-day key makes retries idempotent so a second run on the same day cannot inflate recurrence counts. The Vercel Cron is configured for 02:15 UTC daily, after the existing SAM.gov and Grants.gov collection jobs, and samples. Vercel activates scheduled Cron jobs only on a production deployment; this schedule will not begin running until the reviewed migrations and feature branch are released to production:
- Remote OK public job metadata (capped at 250 listings per scan; internal research only; each card identifies Remote OK as the source and links directly to the original listing as its API attribution terms require).
- Up to 400 previously collected SAM.gov and Grants.gov public notices (the collectors remain the source of those official API records).

A listing is called persistent only after it has appeared in at least three scans spanning seven or more days. This is strictly a listing-persistence signal, not repeat buyer demand, contract win probability, awarded funding, or revenue. Failed scans are recorded as failed and do not replace the last completed scan displayed in the dashboard. Repeated observations update the existing normalized record; scan-to-item relations preserve dated evidence.

The scan is authenticated with the existing `CRON_SECRET`. It does not send messages, apply for jobs, submit bids, publish products, create sales leads, or move money. Source metadata remains internal research only; no source content is offered for resale. The additive migration is committed on the feature branch but must be reviewed and applied through the normal release process before the production cron can persist data.
