import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

type Chain = 'bitcoin' | 'ethereum' | 'solana';

const RPC_TIMEOUT_MS = 12000;
const STATIC_PROVIDER_HOSTS = new Set([
  'mempool.space',
  'blockstream.info',
  'ethereum-rpc.publicnode.com',
  'eth.llamarpc.com',
  'api.mainnet-beta.solana.com',
  'solana-rpc.publicnode.com',
]);

function trustedProviderUrl(rawUrl: string) {
  const url = new URL(rawUrl);
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  const secureTransport = url.protocol === 'https:' || localHttp;
  const configuredEndpoints = [
    process.env.ETHEREUM_RPC_URL,
    process.env.ETHEREUM_RPC_URL_SECONDARY,
    process.env.SOLANA_RPC_URL,
    process.env.SOLANA_RPC_URL_SECONDARY,
  ].filter((value): value is string => Boolean(value));
  const isConfiguredEndpoint = configuredEndpoints.some(value => {
    try {
      return new URL(value).origin === url.origin;
    } catch {
      return false;
    }
  });

  if (!secureTransport || url.username || url.password ||
      (!STATIC_PROVIDER_HOSTS.has(url.hostname) && !isConfiguredEndpoint)) {
    throw new Error('The configured blockchain provider URL is not permitted.');
  }
  return url;
}

async function readJson(rawUrl: string, init?: RequestInit) {
  // Only fixed public providers or explicitly configured server-side RPC endpoints
  // may be contacted. User transaction IDs are encoded as path segments below.
  const url = trustedProviderUrl(rawUrl);
  const response = await fetch(url.toString(), { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
  if (!response.ok) throw new Error('The network data provider returned HTTP ' + response.status + '.');
  return response.json() as Promise<any>;
}

async function rpc(url: string, method: string, params: unknown[]) {
  const payload = await readJson(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (payload.error) throw new Error(String(payload.error.message || 'Blockchain RPC error.'));
  return payload.result;
}

export function evidenceDigest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function verifyBitcoin(txid: string) {
  const providers = [
    { name: 'mempool.space', base: 'https://mempool.space/api' },
    { name: 'Blockstream Esplora', base: 'https://blockstream.info/api' },
  ];
  const observations = await Promise.allSettled(providers.map(async provider => {
    const [tx, status, tip] = await Promise.all([
      readJson(new URL('tx/' + encodeURIComponent(txid), provider.base + '/').toString()),
      readJson(new URL('tx/' + encodeURIComponent(txid) + '/status', provider.base + '/').toString()),
      readJson(provider.base + '/blocks/tip/height'),
    ]);
    const confirmed = status.confirmed === true && Number.isInteger(status.block_height);
    return {
      provider: provider.name,
      txid: String(tx.txid || txid).toLowerCase(),
      confirmed,
      blockHeight: confirmed ? Number(status.block_height) : null,
      blockHash: confirmed ? status.block_hash ?? null : null,
      confirmationCount: confirmed ? Math.max(0, Number(tip) - Number(status.block_height) + 1) : 0,
      totalOutputSatoshis: Array.isArray(tx.vout) ? tx.vout.reduce((sum: number, output: any) => sum + Number(output.value || 0), 0) : 0,
      inputCount: Array.isArray(tx.vin) ? tx.vin.length : null,
      outputCount: Array.isArray(tx.vout) ? tx.vout.length : null,
      feeSatoshis: Number.isFinite(tx.fee) ? tx.fee : null,
      blockTime: confirmed && status.block_time ? Number(status.block_time) : null,
    };
  }));
  const good = observations.flatMap(item => item.status === 'fulfilled' ? [item.value] : []);
  if (!good.length) throw new Error('Both Bitcoin data providers failed to return transaction data.');
  const primary = good[0];
  const mismatchFields: string[] = [];
  if (good.length > 1) {
    for (const field of ['txid', 'confirmed', 'blockHeight', 'blockHash', 'totalOutputSatoshis'] as const) {
      if (good.some(item => item[field] !== primary[field])) mismatchFields.push(field);
    }
  }
  const corroborationStatus = good.length < 2 ? 'secondary_provider_unavailable' : mismatchFields.length ? 'provider_mismatch' : 'two_provider_agreement';
  return {
    chain: 'bitcoin' as const,
    transactionHash: txid,
    state: mismatchFields.length ? 'provider_mismatch' : primary.confirmed ? 'included' : 'pending',
    confirmationCount: primary.confirmationCount,
    blockHeight: primary.blockHeight,
    blockHash: primary.blockHash,
    transactionTime: primary.blockTime ? new Date(primary.blockTime * 1000).toISOString() : null,
    transactionFacts: { inputCount: primary.inputCount, outputCount: primary.outputCount, totalOutputSatoshis: primary.totalOutputSatoshis, feeSatoshis: primary.feeSatoshis },
    provider: primary.provider,
    providerCount: good.length,
    verificationLevel: corroborationStatus,
    corroboration: { status: corroborationStatus, providers: observations.map((item, index) => item.status === 'fulfilled' ? { name: item.value.provider, status: 'responded' } : { name: providers[index].name, status: 'unavailable' }), mismatchFields },
    riskFlags: ['Address and sanctions screening are not performed by this verifier.', 'Bitcoin confirmation depth is reported; no universal finality threshold is asserted.', ...(mismatchFields.length ? ['Independent providers disagree. Treat this result as unverified until investigated.'] : [])],
    paymentReleaseEligible: false,
  };
}

export async function verifyEthereum(txHash: string) {
  const url = process.env.ETHEREUM_RPC_URL || 'https://ethereum-rpc.publicnode.com';
  const secondaryUrl = process.env.ETHEREUM_RPC_URL_SECONDARY || 'https://eth.llamarpc.com';
  const tx = await rpc(url, 'eth_getTransactionByHash', [txHash]);
  if (!tx) throw new Error('Transaction hash was not found by the Ethereum provider.');
  const receipt = await rpc(url, 'eth_getTransactionReceipt', [txHash]);
  const latestHex = await rpc(url, 'eth_blockNumber', []);
  const latest = Number.parseInt(latestHex, 16);
  const blockNumber = tx.blockNumber ? Number.parseInt(tx.blockNumber, 16) : null;
  const confirmations = blockNumber === null ? 0 : Math.max(0, latest - blockNumber + 1);
  const state = !receipt ? 'pending' : receipt.status === '0x1' ? 'included_success' : 'included_reverted';
  const block = receipt?.blockNumber ? await rpc(url, 'eth_getBlockByNumber', [receipt.blockNumber, false]) : null;
  const mismatchFields: string[] = [];
  let providerCount = 1;
  let secondaryStatus = 'not_configured';
  if (secondaryUrl !== url) {
    try {
      const secondary = secondaryUrl;
      const [tx2, receipt2] = await Promise.all([
        rpc(secondary, 'eth_getTransactionByHash', [txHash]),
        rpc(secondary, 'eth_getTransactionReceipt', [txHash]),
      ]);
      providerCount = 2;
      secondaryStatus = 'responded';
      if ((tx2?.blockNumber ?? null) !== (tx?.blockNumber ?? null)) mismatchFields.push('blockNumber');
      if ((tx2?.from ?? null) !== (tx?.from ?? null)) mismatchFields.push('from');
      if ((tx2?.to ?? null) !== (tx?.to ?? null)) mismatchFields.push('to');
      if ((tx2?.value ?? null) !== (tx?.value ?? null)) mismatchFields.push('value');
      if ((receipt2?.blockHash ?? null) !== (receipt?.blockHash ?? null)) mismatchFields.push('blockHash');
      if ((receipt2?.status ?? null) !== (receipt?.status ?? null)) mismatchFields.push('receiptStatus');
    } catch {
      secondaryStatus = 'unavailable';
    }
  }
  const corroborationStatus = mismatchFields.length ? 'provider_mismatch' : providerCount === 2 ? 'two_provider_agreement' : secondaryStatus === 'unavailable' ? 'secondary_provider_unavailable' : 'single_provider_observation';
  return {
    chain: 'ethereum' as const,
    transactionHash: txHash,
    state: mismatchFields.length ? 'provider_mismatch' : state,
    confirmationCount: confirmations,
    blockHeight: blockNumber,
    blockHash: receipt?.blockHash ?? null,
    transactionTime: block?.timestamp ? new Date(Number.parseInt(block.timestamp, 16) * 1000).toISOString() : null,
    transactionFacts: { from: tx.from ?? null, to: tx.to ?? null, valueWei: tx.value ?? null, gasUsed: receipt?.gasUsed ?? null, status: receipt?.status ?? null },
    provider: new URL(url).host,
    providerCount,
    verificationLevel: corroborationStatus,
    corroboration: { status: corroborationStatus, providers: [{ name: new URL(url).host, status: 'responded' }, ...(secondaryUrl !== url ? [{ name: new URL(secondaryUrl).host, status: secondaryStatus }] : [])], mismatchFields },
    riskFlags: ['Address and contract risk screening are not performed by this verifier.', 'A successful receipt is not proof that the underlying commercial purpose is legitimate.', ...(mismatchFields.length ? ['Independent providers disagree. Treat this result as unverified until investigated.'] : [])],
    paymentReleaseEligible: false,
  };
}

export async function verifySolana(signature: string) {
  const url = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const secondaryUrl = process.env.SOLANA_RPC_URL_SECONDARY || 'https://solana-rpc.publicnode.com';
  const statusResponse = await rpc(url, 'getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
  const status = statusResponse?.value?.[0];
  if (!status) throw new Error('Signature was not found in the Solana provider transaction history.');
  const transaction = await rpc(url, 'getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]);
  const state = status.err ? 'included_failed' : status.confirmationStatus === 'finalized' ? 'finalized' : status.confirmationStatus === 'confirmed' ? 'confirmed' : 'processed';
  const mismatchFields: string[] = [];
  let providerCount = 1;
  let secondaryStatus = 'not_configured';
  if (secondaryUrl !== url) {
    try {
      const secondary = secondaryUrl;
      const secondStatusResponse = await rpc(secondary, 'getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
      const secondStatus = secondStatusResponse?.value?.[0];
      const secondTx = secondStatus ? await rpc(secondary, 'getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]) : null;
      providerCount = 2;
      secondaryStatus = 'responded';
      if ((secondStatus?.slot ?? null) !== (status.slot ?? null)) mismatchFields.push('slot');
      if (JSON.stringify(secondStatus?.err ?? null) !== JSON.stringify(status.err ?? null)) mismatchFields.push('executionError');
      if ((secondTx?.blockhash ?? null) !== (transaction?.blockhash ?? null)) mismatchFields.push('blockHash');
      if ((secondStatus?.confirmationStatus ?? null) !== (status.confirmationStatus ?? null)) mismatchFields.push('confirmationStatus');
    } catch {
      secondaryStatus = 'unavailable';
    }
  }
  const corroborationStatus = mismatchFields.length ? 'provider_mismatch' : providerCount === 2 ? 'two_provider_agreement' : secondaryStatus === 'unavailable' ? 'secondary_provider_unavailable' : 'single_provider_observation';
  return {
    chain: 'solana' as const,
    transactionHash: signature,
    state: mismatchFields.length ? 'provider_mismatch' : state,
    confirmationCount: typeof status.confirmations === 'number' ? status.confirmations : null,
    blockHeight: status.slot ?? transaction?.slot ?? null,
    blockHash: transaction?.blockhash ?? null,
    transactionTime: transaction?.blockTime ? new Date(Number(transaction.blockTime) * 1000).toISOString() : null,
    transactionFacts: { feeLamports: transaction?.meta?.fee ?? null, error: status.err ?? null, accountKeyCount: transaction?.transaction?.message?.accountKeys?.length ?? null },
    provider: new URL(url).host,
    providerCount,
    verificationLevel: corroborationStatus,
    corroboration: { status: corroborationStatus, providers: [{ name: new URL(url).host, status: 'responded' }, ...(secondaryUrl !== url ? [{ name: new URL(secondaryUrl).host, status: secondaryStatus }] : [])], mismatchFields },
    riskFlags: ['Address and program risk screening are not performed by this verifier.', 'Only finalized status is treated as finalized; processed and confirmed are not final.', ...(mismatchFields.length ? ['Independent providers disagree. Treat this result as unverified until investigated.'] : [])],
    paymentReleaseEligible: false,
  };
}

const inputSchema = {
  bitcoin: /^[0-9a-fA-F]{64}$/,
  ethereum: /^0x[0-9a-fA-F]{64}$/,
  solana: /^[1-9A-HJ-NP-Za-km-z]{80,90}$/,
};

export function createBlockchainVerifierRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();

  router.get('/status', (_req, res) => {
    res.json({
      service: 'Project EVERYTHING Blockchain Verification',
      mode: 'read_only',
      supportedChains: ['bitcoin', 'ethereum', 'solana'],
      paymentReleaseEnabled: false,
      evidenceStorage: 'append_only_database_ledger',
      providers: {
        bitcoin: ['mempool.space', 'Blockstream Esplora'],
        ethereum: [process.env.ETHEREUM_RPC_URL ? new URL(process.env.ETHEREUM_RPC_URL).host : 'ethereum-rpc.publicnode.com', process.env.ETHEREUM_RPC_URL_SECONDARY ? new URL(process.env.ETHEREUM_RPC_URL_SECONDARY).host : 'eth.llamarpc.com (public fallback)'],
        solana: [process.env.SOLANA_RPC_URL ? new URL(process.env.SOLANA_RPC_URL).host : 'api.mainnet-beta.solana.com', process.env.SOLANA_RPC_URL_SECONDARY ? new URL(process.env.SOLANA_RPC_URL_SECONDARY).host : 'solana-rpc.publicnode.com (public fallback)'],
      },
      note: 'Bitcoin is checked against two public explorers. Ethereum and Solana support optional second RPC endpoints via environment variables. Two API providers are corroboration, not owned full-node consensus.',
    });
  });

  const verificationLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many verification requests. Please wait before trying again.' },
  });
  const historyLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many history requests. Please wait before trying again.' },
  });

  router.get('/history', auth, historyLimiter, async (req, res) => {
    const actorUserId = (req as AuthReq).user?.id;
    if (!actorUserId) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const records = await prisma.blockchainVerification.findMany({
        where: { actorUserId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true, chain: true, transactionHash: true, state: true,
          confirmationCount: true, blockHeight: true, blockHash: true,
          provider: true, providerCount: true, verificationLevel: true,
          evidenceDigest: true, observedAt: true, createdAt: true,
        },
      });
      return res.json({ records, limit: 50, retention: 'records remain until managed retention policy is configured' });
    } catch (error) {
      console.error('Blockchain verification history failed', error);
      return res.status(503).json({ error: 'Verification history is temporarily unavailable.' });
    }
  });

  router.post('/verify', auth, verificationLimiter, async (req, res) => {
    const chain = String(req.body?.chain || '').toLowerCase() as Chain;
    const transactionHash = typeof req.body?.transactionHash === 'string' ? req.body.transactionHash.trim() : '';
    if (!Object.prototype.hasOwnProperty.call(inputSchema, chain) || !inputSchema[chain].test(transactionHash)) {
      return res.status(400).json({ error: 'Choose Bitcoin, Ethereum, or Solana and enter a valid transaction ID for that network.' });
    }

    try {
      const observedAt = new Date().toISOString();
      const verification = chain === 'bitcoin'
        ? await verifyBitcoin(transactionHash.toLowerCase())
        : chain === 'ethereum'
          ? await verifyEthereum(transactionHash)
          : await verifySolana(transactionHash);
      const evidence = { ...verification, observedAt };
      const digest = evidenceDigest(evidence);
      const actorUserId = (req as AuthReq).user?.id;
      if (!actorUserId) return res.status(401).json({ error: 'Authentication required.' });
      const record = await prisma.blockchainVerification.create({
        data: {
          actorUserId,
          chain: evidence.chain,
          transactionHash: evidence.transactionHash,
          state: evidence.state,
          confirmationCount: evidence.confirmationCount,
          blockHeight: evidence.blockHeight,
          blockHash: evidence.blockHash,
          provider: evidence.provider,
          providerCount: evidence.providerCount,
          verificationLevel: evidence.verificationLevel,
          evidenceDigest: digest,
          evidencePayload: evidence as any,
          observedAt: new Date(observedAt),
        },
        select: { id: true, createdAt: true },
      });
      return res.json({
        ...evidence,
        evidenceDigest: digest,
        evidenceDigestAlgorithm: 'SHA-256',
        evidenceRecordId: record.id,
        evidenceRecordedAt: record.createdAt.toISOString(),
        disclaimer: 'This is a read-only observation from one or two public RPC/API providers and is now stored in the application evidence ledger. It is not an independent multi-node consensus audit, sanctions clearance, proof of identity, or guarantee of payment. Verify material transactions independently before acting.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to verify this transaction right now.';
      return res.status(502).json({ error: message, retryable: true });
    }
  });

  return router;
}
