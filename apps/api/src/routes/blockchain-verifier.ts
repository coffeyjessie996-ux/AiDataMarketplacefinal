import express from 'express';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

type Chain = 'bitcoin' | 'ethereum' | 'solana';

const RPC_TIMEOUT_MS = 12000;

async function readJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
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

function evidenceDigest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function verifyBitcoin(txid: string) {
  const base = 'https://mempool.space/api';
  const tx = await readJson(base + '/tx/' + txid);
  const status = await readJson(base + '/tx/' + txid + '/status');
  const tip = await readJson(base + '/blocks/tip/height');
  const confirmed = status.confirmed === true && Number.isInteger(status.block_height);
  const confirmations = confirmed ? Math.max(0, Number(tip) - Number(status.block_height) + 1) : 0;
  const totalOutputSats = Array.isArray(tx.vout) ? tx.vout.reduce((sum: number, output: any) => sum + Number(output.value || 0), 0) : 0;
  const result = {
    chain: 'bitcoin' as const,
    transactionHash: txid,
    state: confirmed ? 'included' : 'pending',
    confirmationCount: confirmations,
    blockHeight: confirmed ? Number(status.block_height) : null,
    blockHash: confirmed ? tx.status?.block_hash ?? null : null,
    transactionTime: confirmed && tx.status?.block_time ? new Date(Number(tx.status.block_time) * 1000).toISOString() : null,
    transactionFacts: { inputCount: Array.isArray(tx.vin) ? tx.vin.length : null, outputCount: Array.isArray(tx.vout) ? tx.vout.length : null, totalOutputSatoshis: totalOutputSats, feeSatoshis: Number.isFinite(tx.fee) ? tx.fee : null },
    provider: 'mempool.space public API',
    providerCount: 1,
    verificationLevel: 'single_provider_observation',
    riskFlags: ['Address and sanctions screening are not performed by this verifier.', 'Confirmation depth is reported; no universal Bitcoin finality threshold is asserted.'],
    paymentReleaseEligible: false,
  };
  return result;
}

async function verifyEthereum(txHash: string) {
  const url = process.env.ETHEREUM_RPC_URL || 'https://ethereum-rpc.publicnode.com';
  const tx = await rpc(url, 'eth_getTransactionByHash', [txHash]);
  if (!tx) throw new Error('Transaction hash was not found by the Ethereum provider.');
  const receipt = await rpc(url, 'eth_getTransactionReceipt', [txHash]);
  const latestHex = await rpc(url, 'eth_blockNumber', []);
  const latest = Number.parseInt(latestHex, 16);
  const blockNumber = tx.blockNumber ? Number.parseInt(tx.blockNumber, 16) : null;
  const confirmations = blockNumber === null ? 0 : Math.max(0, latest - blockNumber + 1);
  const state = !receipt ? 'pending' : receipt.status === '0x1' ? 'included_success' : 'included_reverted';
  const block = receipt?.blockNumber ? await rpc(url, 'eth_getBlockByNumber', [receipt.blockNumber, false]) : null;
  const result = {
    chain: 'ethereum' as const,
    transactionHash: txHash,
    state,
    confirmationCount: confirmations,
    blockHeight: blockNumber,
    blockHash: receipt?.blockHash ?? null,
    transactionTime: block?.timestamp ? new Date(Number.parseInt(block.timestamp, 16) * 1000).toISOString() : null,
    transactionFacts: {
      from: tx.from ?? null,
      to: tx.to ?? null,
      valueWei: tx.value ?? null,
      gasUsed: receipt?.gasUsed ?? null,
      status: receipt?.status ?? null,
    },
    provider: new URL(url).host,
    providerCount: 1,
    verificationLevel: 'single_provider_observation',
    riskFlags: ['Address and contract risk screening are not performed by this verifier.', 'A successful receipt is not proof that the underlying commercial purpose is legitimate.'],
    paymentReleaseEligible: false,
  };
  return result;
}

async function verifySolana(signature: string) {
  const url = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const statusResponse = await rpc(url, 'getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
  const status = statusResponse?.value?.[0];
  if (!status) throw new Error('Signature was not found in the Solana provider transaction history.');
  const transaction = await rpc(url, 'getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]);
  const state = status.err ? 'included_failed' : status.confirmationStatus === 'finalized' ? 'finalized' : status.confirmationStatus === 'confirmed' ? 'confirmed' : 'processed';
  const result = {
    chain: 'solana' as const,
    transactionHash: signature,
    state,
    confirmationCount: typeof status.confirmations === 'number' ? status.confirmations : null,
    blockHeight: status.slot ?? transaction?.slot ?? null,
    blockHash: transaction?.blockhash ?? null,
    transactionTime: transaction?.blockTime ? new Date(Number(transaction.blockTime) * 1000).toISOString() : null,
    transactionFacts: { feeLamports: transaction?.meta?.fee ?? null, error: status.err ?? null, accountKeyCount: transaction?.transaction?.message?.accountKeys?.length ?? null },
    provider: new URL(url).host,
    providerCount: 1,
    verificationLevel: 'single_provider_observation',
    riskFlags: ['Address and program risk screening are not performed by this verifier.', 'Only finalized status is treated as finalized; processed and confirmed are not final.'],
    paymentReleaseEligible: false,
  };
  return result;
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
        bitcoin: 'mempool.space public API',
        ethereum: process.env.ETHEREUM_RPC_URL ? 'configured Ethereum RPC' : 'ethereum-rpc.publicnode.com',
        solana: process.env.SOLANA_RPC_URL ? 'configured Solana RPC' : 'api.mainnet-beta.solana.com',
      },
      note: 'Each successful verification is stored in an append-only application ledger. This initial version still observes one provider per network; configure independent providers before relying on multi-node corroboration.',
    });
  });

  router.get('/history', auth, async (req, res) => {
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

  router.post('/verify', auth, async (req, res) => {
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
        disclaimer: 'This is a read-only observation from one public RPC/API provider and is now stored in the application evidence ledger. It is not an independent multi-node consensus audit, sanctions clearance, proof of identity, or guarantee of payment. Verify material transactions independently before acting.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to verify this transaction right now.';
      return res.status(502).json({ error: message, retryable: true });
    }
  });

  return router;
}
