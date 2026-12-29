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
   - A scheduled worker polls eligible registrations, deduplicates observations, retries transient provider failures, and stops/reduces polling after terminal states or expiry.
   - Start with transaction-hash monitoring because it can reuse the existing verifier. Address-level discovery is a separate adapter per chain and must not be represented as supported until implemented and tested.
   - Use CRON_SECRET with constant-time comparison, bounded batches, per-target rate limits, leases/locking, and audit records.
3. **Verification and evidence**
   - Reuse the existing read-only Bitcoin, Ethereum, and Solana adapters.
   - Require independent-source agreement for billable high-confidence reports; provider disagreement or single-source fallback is not a successful billable verification.
   - Record observations, provider identities, timestamps, confirmation/finality state, response digest, and reorganization changes.
   - Clearly distinguish inclusion/finality from payer identity, invoice matching, sanctions screening, and bank/payment settlement.
4. **Commercial metering**
   - Maintain a separate BlockchainFeeLedger with idempotency keys, customer, monitored target, verification event, customer-paid fee amount, agreed platform-share basis points, calculated Project EVERYTHING share, remaining provider allocation, currency, pricing-plan version, charge status, and Stripe invoice/payment references. The additive schema migration is staged on this feature branch; it is not applied to production.
   - Supported initial offers: per-verification API usage, monthly monitoring subscription, per-report audit, enterprise contract.
   - A percentage-of-transfer-value option is disabled until token/native-asset amount parsing, trusted USD valuation, exclusions/refunds, minimums/caps, contract terms, and customer consent are defined.
   - Never treat blockchain transfer value as Project EVERYTHING revenue. Only processor-confirmed customer fees count as cash received.
5. **Settlement**
   - Stripe webhook signature verification is the only source of Stripe payment confirmation.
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
- No automatic transaction-discovery worker or operational percentage billing was found in the inspected production code. The feature branch now contains an additive fee-ledger schema/migration foundation; no pricing percentage is set and no payment flow is enabled.
- Existing tests are mocked provider tests; they do not prove live provider behavior.
- The current node manager reports configured endpoints and probes them; it does not mean Project EVERYTHING operates owned full nodes.

## Next implementation sequence

1. Add explicit customer watch registrations and an authenticated management API.
2. Add a CRON_SECRET-protected, bounded polling worker for registered transaction hashes.
3. Add an append-only verification usage/charge ledger with an inactive-by-default pricing policy.
4. Add Stripe test-mode invoice/checkout integration and signed webhook reconciliation; no live charges until owner approval.
5. Add customer-facing monitoring and usage views.
6. Add address-level discovery and Phase 2 chains only after independent adapters and tests are ready.
