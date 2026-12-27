import express from 'express';

type AuthReq = express.Request & { user?: { id?: string } };

type NodeConfig = {
  id: string;
  chain: 'bitcoin' | 'ethereum' | 'solana';
  role: 'owned_full_node' | 'execution_client' | 'consensus_client' | 'validator_rpc' | 'third_party_rpc';
  label: string;
  endpoint?: string;
  authUser?: string;
  authPassword?: string;
  independenceGroup: string;
  probe: 'bitcoin' | 'ethereum' | 'beacon' | 'solana';
};

function safeEndpoint(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname))) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function configuredNodes(): NodeConfig[] {
  const nodes: NodeConfig[] = [];
  const bitcoin = safeEndpoint(process.env.BITCOIN_RPC_URL);
  if (bitcoin) nodes.push({
    id: 'bitcoin-core-primary', chain: 'bitcoin', role: 'owned_full_node',
    label: 'Bitcoin Core full node', endpoint: bitcoin.toString(),
    authUser: process.env.BITCOIN_RPC_USER, authPassword: process.env.BITCOIN_RPC_PASSWORD,
    independenceGroup: 'project-everything-bitcoin-core', probe: 'bitcoin',
  });
  const eth = safeEndpoint(process.env.ETHEREUM_RPC_URL);
  if (eth) nodes.push({
    id: 'ethereum-execution-primary', chain: 'ethereum', role: 'execution_client',
    label: 'Ethereum execution RPC', endpoint: eth.toString(),
    independenceGroup: 'ethereum-primary', probe: 'ethereum',
  });
  const ethSecondary = safeEndpoint(process.env.ETHEREUM_RPC_URL_SECONDARY);
  if (ethSecondary) nodes.push({
    id: 'ethereum-execution-secondary', chain: 'ethereum', role: 'third_party_rpc',
    label: 'Ethereum secondary RPC', endpoint: ethSecondary.toString(),
    independenceGroup: 'ethereum-secondary', probe: 'ethereum',
  });
  const beacon = safeEndpoint(process.env.ETHEREUM_BEACON_API_URL);
  if (beacon) nodes.push({
    id: 'ethereum-consensus-primary', chain: 'ethereum', role: 'consensus_client',
    label: 'Ethereum beacon / consensus API', endpoint: beacon.toString(),
    independenceGroup: 'ethereum-consensus', probe: 'beacon',
  });
  const solana = safeEndpoint(process.env.SOLANA_RPC_URL);
  if (solana) nodes.push({
    id: 'solana-validator-primary', chain: 'solana', role: 'validator_rpc',
    label: 'Solana validator RPC', endpoint: solana.toString(),
    independenceGroup: 'solana-primary', probe: 'solana',
  });
  const solanaSecondary = safeEndpoint(process.env.SOLANA_RPC_URL_SECONDARY);
  if (solanaSecondary) nodes.push({
    id: 'solana-rpc-secondary', chain: 'solana', role: 'third_party_rpc',
    label: 'Solana secondary RPC', endpoint: solanaSecondary.toString(),
    independenceGroup: 'solana-secondary', probe: 'solana',
  });
  return nodes;
}

async function probeNode(node: NodeConfig) {
  if (!node.endpoint) return { reachable: false, latencyMs: null, detail: 'not_configured' };
  const started = Date.now();
  const controller = AbortSignal.timeout(5000);
  try {
    let response: Response;
    if (node.probe === 'beacon') {
      response = await fetch(new URL('/eth/v1/node/health', node.endpoint), { signal: controller });
    } else {
      const method = node.probe === 'bitcoin' ? 'getblockchaininfo'
        : node.probe === 'ethereum' ? 'eth_chainId' : 'getHealth';
      const body = node.probe === 'solana'
        ? { jsonrpc: '2.0', id: 1, method, params: [] }
        : { jsonrpc: '2.0', id: 1, method, params: [] };
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (node.authUser && node.authPassword) headers.authorization = 'Basic ' + Buffer.from(node.authUser + ':' + node.authPassword).toString('base64');
      response = await fetch(node.endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: controller });
    }
    if (!response.ok) return { reachable: false, latencyMs: Date.now() - started, detail: 'http_' + response.status };
    if (node.probe === 'beacon') {
      return { reachable: response.status === 200, latencyMs: Date.now() - started, detail: response.status === 200 ? 'healthy' : 'unhealthy' };
    }
    const payload = await response.json() as { result?: unknown; error?: unknown };
    const reachable = payload.error == null && payload.result != null;
    return { reachable, latencyMs: Date.now() - started, detail: reachable ? 'healthy' : 'rpc_error_or_empty_result' };
  } catch {
    return { reachable: false, latencyMs: Date.now() - started, detail: 'probe_failed_or_timeout' };
  }
}

export function createBlockchainNodeManagerRouter(auth: express.RequestHandler) {
  const router = express.Router();
  router.get('/nodes', auth, async (req, res) => {
    if (!(req as AuthReq).user?.id) return res.status(401).json({ error: 'Authentication required.' });
    const nodes = configuredNodes();
    const results = await Promise.all(nodes.map(async node => {
      const health = await probeNode(node);
      return {
        id: node.id,
        chain: node.chain,
        role: node.role,
        label: node.label,
        endpointHost: new URL(node.endpoint!).host,
        independenceGroup: node.independenceGroup,
        status: health.reachable ? 'healthy' : 'unhealthy',
        latencyMs: health.latencyMs,
        detail: health.detail,
        ownership: node.role === 'owned_full_node' || node.role === 'execution_client' || node.role === 'consensus_client' || node.role === 'validator_rpc'
          ? 'configured_endpoint_unverified_operator'
          : 'third_party_provider',
      };
    }));
    const configuredChains = [...new Set(nodes.map(node => node.chain))];
    return res.json({
      nodes: results,
      summary: {
        configured: results.length,
        healthy: results.filter(node => node.status === 'healthy').length,
        unhealthy: results.filter(node => node.status === 'unhealthy').length,
        missingChains: (['bitcoin', 'ethereum', 'solana'] as const).filter(chain => !configuredChains.includes(chain)),
      },
      security: 'Credentials and full endpoint URLs are never returned. Only server environment-configured endpoints are probed; no user-supplied URL is fetched.',
      limitations: 'A healthy RPC response proves endpoint reachability only. It does not prove independent ownership, geographic diversity, consensus correctness, or validator operation.',
    });
  });
  return router;
}
