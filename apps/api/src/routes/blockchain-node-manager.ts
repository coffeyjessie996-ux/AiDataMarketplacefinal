import express from 'express';
import type { PrismaClient } from '@prisma/client';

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

export function createBlockchainNodeManagerRouter(auth: express.RequestHandler, prisma: PrismaClient) {
  const router = express.Router();
  router.get('/network/monitor', auth, async (req, res) => {
    if (!(req as AuthReq).user?.id) return res.status(401).json({ error: 'Authentication required.' });
    const ethereumPrimary = safeEndpoint(process.env.ETHEREUM_RPC_URL) ?? new URL('https://ethereum-rpc.publicnode.com');
    const ethereumSecondary = safeEndpoint(process.env.ETHEREUM_RPC_URL_SECONDARY);
    const solanaPrimary = safeEndpoint(process.env.SOLANA_RPC_URL) ?? new URL('https://api.mainnet-beta.solana.com');
    const solanaSecondary = safeEndpoint(process.env.SOLANA_RPC_URL_SECONDARY);
    const providers = [
      { chain: 'bitcoin', name: 'mempool.space', endpoint: 'https://mempool.space/api', host: 'mempool.space' },
      { chain: 'bitcoin', name: 'Blockstream Esplora', endpoint: 'https://blockstream.info/api', host: 'blockstream.info' },
      { chain: 'ethereum', name: 'Ethereum primary RPC', endpoint: ethereumPrimary.toString(), host: ethereumPrimary.host },
      { chain: 'ethereum', name: 'Ethereum secondary RPC', endpoint: (ethereumSecondary ?? new URL('https://eth.llamarpc.com')).toString(), host: (ethereumSecondary ?? new URL('https://eth.llamarpc.com')).host },
      { chain: 'solana', name: 'Solana primary RPC', endpoint: solanaPrimary.toString(), host: solanaPrimary.host },
      { chain: 'solana', name: 'Solana secondary RPC', endpoint: (solanaSecondary ?? new URL('https://solana-rpc.publicnode.com')).toString(), host: (solanaSecondary ?? new URL('https://solana-rpc.publicnode.com')).host },
    ];
    const observations = await Promise.all(providers.map(async (provider: any) => {
      try {
        let blockHeight: bigint; let blockHash: string; let parentHash: string | null = null;
        if (provider.chain === 'bitcoin') {
          const h = await fetch(provider.endpoint + '/blocks/tip/height', { signal: AbortSignal.timeout(10000) });
          if (!h.ok) throw new Error('height_unavailable');
          const height = Number(await h.text());
          if (!Number.isSafeInteger(height) || height < 0) throw new Error('invalid_height');
          const b = await fetch(provider.endpoint + '/block-height/' + height, { signal: AbortSignal.timeout(10000) });
          if (!b.ok) throw new Error('hash_unavailable');
          blockHash = (await b.text()).trim().toLowerCase();
          if (!/^[0-9a-f]{64}$/.test(blockHash)) throw new Error('invalid_hash');
          blockHeight = BigInt(height);
        } else {
          const call = async (method: string, params: unknown[]) => {
            const response = await fetch(provider.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10000) });
            if (!response.ok) throw new Error('rpc_http_error');
            const payload = await response.json() as any;
            if (payload.error || payload.result == null) throw new Error('rpc_unavailable');
            return payload.result;
          };
          if (provider.chain === 'ethereum') {
            const block = await call('eth_getBlockByNumber', ['latest', false]);
            const height = Number.parseInt(block.number, 16);
            if (!Number.isSafeInteger(height) || !block.hash) throw new Error('invalid_block');
            blockHeight = BigInt(height); blockHash = String(block.hash).toLowerCase(); parentHash = block.parentHash ? String(block.parentHash).toLowerCase() : null;
          } else {
            const slot = await call('getSlot', [{ commitment: 'finalized' }]);
            const block = await call('getBlock', [slot, { commitment: 'finalized', transactionDetails: 'none', rewards: false }]);
            if (!block?.blockhash || !Number.isSafeInteger(Number(slot))) throw new Error('finalized_block_unavailable');
            blockHeight = BigInt(Number(slot)); blockHash = String(block.blockhash);
          }
        }
        let eventType = 'TIP_OBSERVED';
        let previous: { blockHeight: bigint; blockHash: string } | null = null;
        let persistenceStatus: 'saved' | 'unavailable' = 'unavailable';
        try {
          previous = await prisma.blockchainNodeObservation.findFirst({ where: { chain: provider.chain, provider: provider.name }, orderBy: { observedAt: 'desc' }, select: { blockHeight: true, blockHash: true } });
          if (previous && (blockHeight < previous.blockHeight || (blockHeight === previous.blockHeight && blockHash !== previous.blockHash))) eventType = 'POSSIBLE_TIP_REPLACEMENT';
          else if (previous && blockHeight === previous.blockHeight + BigInt(1) && parentHash && parentHash !== previous.blockHash) eventType = 'POSSIBLE_CHAIN_REORGANIZATION';
          await prisma.blockchainNodeObservation.create({ data: { chain: provider.chain, provider: provider.name, endpointHost: provider.host, blockHeight, blockHash, parentHash, eventType, previousBlockHeight: previous?.blockHeight ?? null, previousBlockHash: previous?.blockHash ?? null } });
          persistenceStatus = 'saved';
        } catch {
          // Preserve the live chain observation even when the evidence database is unavailable.
        }
        return { chain: provider.chain, provider: provider.name, endpointHost: provider.host, status: 'observed', persistenceStatus, blockHeight: blockHeight.toString(), blockHash, eventType, previousBlockHeight: previous?.blockHeight?.toString() ?? null, previousBlockHash: previous?.blockHash ?? null };
      } catch { return { chain: provider.chain, provider: provider.name, endpointHost: provider.host, status: 'unavailable', persistenceStatus: 'not_attempted' }; }
    }));
    const chains = (['bitcoin', 'ethereum', 'solana'] as const).map(chain => {
      const entries = observations.filter(item => item.chain === chain && item.status === 'observed');
      const heights = new Set(entries.map(item => item.blockHeight)); const hashes = new Set(entries.map(item => item.blockHash));
      return { chain, providerCount: entries.length, status: entries.length === 0 ? 'unavailable' : heights.size > 1 || hashes.size > 1 ? 'provider_disagreement' : entries.length === 1 ? 'single_provider_observation' : 'providers_agree_on_tip' };
    });
    let eventHistory: Array<Record<string, unknown>> = [];
    let historyStatus: 'available' | 'unavailable' = 'available';
    try {
      const recentEvents = await prisma.blockchainNodeObservation.findMany({
        orderBy: { observedAt: 'desc' },
        take: 40,
        select: { id: true, chain: true, provider: true, endpointHost: true, blockHeight: true, blockHash: true, parentHash: true, eventType: true, previousBlockHeight: true, previousBlockHash: true, observedAt: true },
      });
      eventHistory = recentEvents.map(event => ({
        ...event,
        blockHeight: event.blockHeight.toString(),
        previousBlockHeight: event.previousBlockHeight?.toString() ?? null,
      }));
    } catch {
      historyStatus = 'unavailable';
    }
    const evidencePersistence = observations.some(item => item.status === 'observed' && item.persistenceStatus !== 'saved') ? 'degraded' : 'available';
    return res.json({ observedAt: new Date().toISOString(), chains, observations, historyStatus, evidencePersistence, recentEvents: eventHistory, paymentReleaseEligible: false, limitations: 'Point-in-time RPC/explorer comparison, not a full-node consensus audit. Reorganization flags detect tip replacement or a parent-hash break at the immediately previous height; deep reorgs need continuous block-by-block monitoring. Providers may share infrastructure. If evidence persistence or history is unavailable, live provider observations may still be shown but are not durably recorded.' });
  });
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
