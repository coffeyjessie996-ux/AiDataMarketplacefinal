# Blockchain node manager

The node manager adds a server-side inventory and live reachability check for Project EVERYTHING's blockchain infrastructure. It is a configuration/operations layer; it does not install, operate, or claim ownership of a node.

## API

Authenticated endpoint: `GET /blockchain/nodes`

Returns configured node labels, chain, role, endpoint hostname, independence group, probe status, and latency. It never returns full endpoint URLs, usernames, passwords, tokens, or RPC credentials. It only probes URLs supplied through server environment variables. URLs must use HTTPS, except loopback HTTP endpoints for local development. User-supplied URLs are never fetched.

A healthy probe means the configured endpoint answered a minimal chain-specific health request. It does not establish ownership, geographic independence, consensus correctness, validator status, or a second independent operator.

## Environment configuration

| Variable | Purpose |
| --- | --- |
| `BITCOIN_RPC_URL` | Bitcoin Core JSON-RPC endpoint |
| `BITCOIN_RPC_USER` | Bitcoin Core RPC username (optional if reverse proxy auth is used) |
| `BITCOIN_RPC_PASSWORD` | Bitcoin Core RPC password |
| `ETHEREUM_RPC_URL` | Ethereum execution JSON-RPC endpoint |
| `ETHEREUM_RPC_URL_SECONDARY` | Separate Ethereum execution RPC endpoint |
| `ETHEREUM_BEACON_API_URL` | Ethereum consensus client Beacon API base URL |
| `SOLANA_RPC_URL` | Solana validator/full-node JSON-RPC endpoint |
| `SOLANA_RPC_URL_SECONDARY` | Separate Solana RPC endpoint |

Keep secrets in the hosting platform's encrypted environment-variable store. Never commit credentials or expose them in client-side variables. Do not label a hosted RPC endpoint as an owned node unless the operator and infrastructure have been independently verified.

## Recommended infrastructure sequence

1. Start with the no-cost configuration monitor and public endpoints already used by the verifier.
2. When hardware and reliable connectivity are available, operate Bitcoin Core with adequate storage and enable the RPC interface only on a private network.
3. For Ethereum, run an execution client and a consensus client together; the Beacon API is monitored separately. A validator client is not required merely to read and verify transactions.
4. Add a Solana validator/RPC node only when capacity, hardware, maintenance, and customer demand justify it.
5. Assign independent operators and failure domains before treating two nodes as independent corroboration. A second URL under the same operator/account is not necessarily independent.

## Operational and safety boundaries

- Probes are read-only and time out after five seconds.
- Only fixed server environment variables are used; this prevents an authenticated user from turning the API into an arbitrary-URL/SSRF fetch service.
- Node manager status does not authorize payment release. The verifier remains read-only and `paymentReleaseEligible` remains false.
- The manager currently reports endpoint reachability, not block-by-block consensus comparisons or reorg alarms. Those are later stages requiring sustained node operation and chain-specific comparison logic.
- No production database migration, paid provider, hardware purchase, merge, or deployment is performed by this branch change.
