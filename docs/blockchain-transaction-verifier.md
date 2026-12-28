# Project EVERYTHING — Blockchain Transaction Verifier

## Current scope

The verifier is an authenticated, read-only application feature for Bitcoin, Ethereum, and Solana. It does not request wallet access, private keys, seed phrases, or signing authority. Payment release is hard-disabled.

### Data sources and corroboration

- Bitcoin: queries both mempool.space and Blockstream Esplora. It compares transaction ID, inclusion state, block height/hash, and total output value.
- Ethereum: uses \`ETHEREUM_RPC_URL\` (or the publicnode default). An optional \`ETHEREUM_RPC_URL_SECONDARY\` adds a second RPC observation.
- Solana: uses \`SOLANA_RPC_URL\` (or the public Solana mainnet endpoint). An optional \`SOLANA_RPC_URL_SECONDARY\` adds a second RPC observation.

Set secondary URLs only when the operator has checked that they are genuinely independent providers/operators. Two endpoints behind the same infrastructure are not independent consensus. The application labels results as agreement, mismatch, secondary unavailable, or single-provider observation.

## Environment variables

\`\`\`env
ETHEREUM_RPC_URL=
ETHEREUM_RPC_URL_SECONDARY= # optional operator-selected override
SOLANA_RPC_URL=
SOLANA_RPC_URL_SECONDARY= # optional operator-selected override
\`\`\`

No new paid provider is required for the initial Bitcoin comparison. Public endpoints can rate-limit, change availability, or change terms; do not assume a service-level guarantee.

## Evidence ledger

Each successful verification stores:
- actor user ID, network, transaction hash and observed state;
- confirmation count, block height and block hash where available;
- provider name/count and corroboration level;
- SHA-256 fingerprint of the observed response;
- complete response payload and observation timestamp.

The history endpoint is authenticated and scoped to the requesting account. The feature exposes no edit/delete endpoint and database access is restricted from Supabase's public API roles. This is application-level append-only behavior, not cryptographic immutability: a database administrator or compromised server/database credential could still alter records. For high-assurance evidence, export the digest to a separately controlled, write-once system or sign it with a managed key and independently retain the signature.

## Status meanings

- Bitcoin \`included\`: seen in a block; confirmation depth is displayed separately.
- Ethereum \`included_success\` / \`included_reverted\`: receipt execution status, not business-purpose legitimacy.
- Solana \`processed\`, \`confirmed\`, \`finalized\`: network commitment states; only \`finalized\` is treated as final by this interface.
- \`provider_mismatch\`: material provider fields disagree. Treat as unverified and do not use for settlement.

## Deal Control payment evidence handoff

An administrator can attach an existing successful blockchain observation to a pending Deal Control payment event using:

`POST /api/deal-control/deals/:dealId/financial-events/:eventId/blockchain-evidence`

Request body:

```json
{ "blockchainEvidenceRecordId": "<saved BlockchainVerification.id>" }
```

The endpoint accepts only a successful inclusion state (Bitcoin `included`, Ethereum `included_success`, or Solana `finalized`) and rejects provider disagreement. It appends the evidence record ID and SHA-256 digest to the payment event's evidence reference. It deliberately leaves the financial event in `PENDING_VERIFICATION`; it does not mark the payment received/settled, count cleared revenue, pass the Payment Status gate, or authorize delivery. A human must independently confirm the actual funds settled through the payment processor or bank before using the existing administrative verification workflow. The evidence attachment is a supporting reference, not proof that the on-chain transaction belongs to the payer or matches the invoice amount.

The verifier UI includes this handoff after a successful lookup. The operator must provide the Deal ID and pending payment event ID. The endpoint is protected by the Deal Control administrator authorization middleware.
## Not yet enabled

- Owned Bitcoin full node, Ethereum execution + consensus clients, or Solana validator/RPC node.
- Independent quorum with three or more operator-controlled sources.
- Address sanctions, wallet risk, contract/program analysis, or identity checks.
- Automated settlement, payment release, custody, or signing.
- External WORM evidence retention, cryptographic signing, or formal audit certification.

Do not represent this feature as a payment guarantee, fraud clearance, sanctions clearance, or proof of identity. Do not connect it to automatic payment release until a separately reviewed settlement policy, multi-source quorum, operational monitoring, incident process, and end-to-end tests are approved.
