# Project EVERYTHING — Automated Blockchain Verification & Revenue

## Product contract

This is a commercial verification service, not a protocol validator that automatically earns a share of every public-chain transfer. Public blockchains do not pay arbitrary observers a percentage for reading transactions. Revenue must come from an explicit customer agreement, a paid API entitlement, a monitoring subscription, or an approved partner/referral arrangement.

The percentage applies to the customer-paid verification fee. The exact percentage, fee amount, provider allocation, customer agreement, and paid integration remain unapproved. Store the agreed percentage as basis points on each immutable charge record; do not invent a rate or charge customers until the owner approves it and the customer accepts the terms.

## Approved chain scope

- Phase 1: Bitcoin, Ethereum, Solana.
- Phase 2: BNB Chain, Polygon, after chain-specific parsers, independent providers, tests, and monitoring are ready.

## Phase 1 architecture

1. **Node and provider layer**
   - Keep the existing node manager and network-tip/reorganization observations.
   - Distinguish operator-controlled full nodes from third-party RPC/explorer endpoints.
   - Do not label a third-party RPC as an owned master node.
   - Do not buy hardware or paid RPC services without explicit approval.
2. **Automatic monitoring**
   - Customer/admin explicitly registers transaction hashes or supported wallet/address watch targets.
   - Implemented on the feature branch: customer-owned transaction-hash watch registrations, authenticated list/stop APIs, and a CRON_SECRET-protected batch worker (30 due watches per run) that reuses the existing read-only chain adapters and persists evidence. Transient failures are rescheduled; confirmed watches are checked less frequently. Address-level discovery is not implemented.
   - Start with transaction-hash monitoring because it can reuse the existing verifier. Address-level discovery is a separate adapter per chain and must not be represented as supported until implemented and tested.
   - Use CRON_SECRET with constant-time comparison, bounded batches, per-target rate limits, leases/locking, and audit records.
3. **Verification and evidence**
   - Reuse the existing read-only Bitcoin, Ethereum, and Solana adapters.
   - Require independent-source agreement for billable high-confidence reports; provider disagreement or single-source fallback is not a successful billable verification.
   - Record observations, provider identities, timestamps, confirmation/finality state, response digest, and reorganization changes.
   - Clearly distinguish inclusion/finality from payer identity, invoice matching, sanctions screening, and bank/payment settlement.
4. **Commercial metering**
   - Implemented on the feature branch: customer-accepted commercial agreements, fee draft ledger with idempotency, the customer's fee amount, agreed platform-share basis points, Project EVERYTHING share, provider remainder, currency and plan version. Customer acceptance is recorded by the authenticated customer, not asserted by an administrator.
   - Supported initial offers: per-verification API usage, monthly monitoring subscription, per-report audit, enterprise contract.
   - A percentage-of-transfer-value option is disabled until token/native-asset amount parsing, trusted USD valuation, exclusions/refunds, minimums/caps, contract terms, and customer consent are defined.
   - Never treat blockchain transfer value as Project EVERYTHING revenue. Only processor-confirmed customer fees count as cash received.
5. **Settlement**
   - Implemented on the feature branch: Stripe Checkout session creation behind BLOCKCHAIN_VERIFICATION_BILLING_ENABLED; production also requires BLOCKCHAIN_VERIFICATION_BILLING_LIVE_ENABLED. The existing signed Stripe webhook validates the session, customer, amount and currency and only marks the ledger PAID when Stripe reports payment_status=paid. No browser redirect can mark a fee paid. Checkout is disabled by default.
   - Browser redirects, blockchain inclusion, and a generated invoice are not payment confirmation.
   - No automatic custody, signing, transfer, or payment release.
6. **Security and privacy**
   - No private keys, seed phrases, signing credentials, or wallet custody.
   - Wallet/address monitoring requires explicit customer authorization and a documented purpose.
   - Do not fetch user-supplied RPC URLs; use approved provider allowlists and server-side configured endpoints.
   - Preserve actor/customer isolation, rate limits, data retention, and auditability.

## Release gates

- Unit and integration tests for each chain adapter, provider disagreement, timeout/retry, reorg/reversal, duplicate event, auth, tenant isolation, and billing idempotency.
- Automated worker test with a controlled fixture; verify scheduled trigger and successful persisted result.
- Billing test mode only until price, percentage (if any), commercial terms, and Stripe live configuration are explicitly approved.
- Validate Render deployment and health before merging to production `main`.
- No production database reset. Use additive, reviewed migrations only.

## Current verified baseline (2026-12-29)

- Authenticated, read-only verification exists for Bitcoin, Ethereum, and Solana.
- Bitcoin compares mempool.space and Blockstream; Ethereum/Solana use primary and secondary public RPC defaults.
- Evidence records and network-tip observations are persisted.
- Existing verifier's `paymentReleaseEligible` is always false.
- The feature branch now contains customer-owned watch registration, a bounded scheduled monitor, customer agreement acceptance, a customer dashboard section, a fee ledger, and gated Stripe Checkout/webhook reconciliation. Six additive migrations have been applied to the production Supabase database and verified; the application code remains staged on this branch. No default pricing percentage is set and billing flags remain off.
- Existing tests are mocked provider tests; they do not prove live provider behavior.
- The current node manager reports configured endpoints and probes them; it does not mean Project EVERYTHING operates owned full nodes.

## Next implementation sequence

1. Pass CI migration, API test, API build and web build checks on PR #229.
2. Configure GitHub Actions secret PROJECT_EVERYTHING_CRON_SECRET to match Render CRON_SECRET; the scheduled workflow runs every five minutes only after it is on the repository's default branch.
3. Review the commercial agreement template, exact customer fee, platform percentage, provider allocation and Stripe merchant/Connect responsibilities before enabling billing.
4. Test checkout in a non-production Stripe test environment; production charging requires both BLOCKCHAIN_VERIFICATION_BILLING_ENABLED=true and BLOCKCHAIN_VERIFICATION_BILLING_LIVE_ENABLED=true.
5. Apply additive migrations and deploy to Render only after CI passes and the release is approved.
6. Add address-level discovery and Phase 2 chains only after independent adapters and tests are ready.
