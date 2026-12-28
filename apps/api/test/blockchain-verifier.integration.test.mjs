import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createBlockchainVerifierRouter } from '../src/routes/blockchain-verifier.ts';

const originalFetch = globalThis.fetch;
const txid = 'a'.repeat(64);
const ethHash = '0x' + 'b'.repeat(64);
const solSignature = '5'.repeat(87);

function json(data) {
  return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
}

async function withApi(t, fetchMock) {
  globalThis.fetch = (input, init) => {
    const target = typeof input === 'string' ? input : input.url;
    if (target.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
    return fetchMock(input, init);
  };
  const savedEnv = { ...process.env };
  delete process.env.ETHEREUM_RPC_URL;
  delete process.env.ETHEREUM_RPC_URL_SECONDARY;
  delete process.env.SOLANA_RPC_URL;
  delete process.env.SOLANA_RPC_URL_SECONDARY;

  const records = [];
  const prisma = {
    blockchainVerification: {
      create: async ({ data }) => {
        records.push(data);
        return { id: 'evidence-test-id', createdAt: new Date('2026-12-27T00:00:00.000Z') };
      },
      findMany: async () => records.map((record, index) => ({
        id: 'evidence-test-' + index,
        chain: record.chain,
        transactionHash: record.transactionHash,
        state: record.state,
        confirmationCount: record.confirmationCount,
        blockHeight: record.blockHeight,
        blockHash: record.blockHash,
        provider: record.provider,
        providerCount: record.providerCount,
        verificationLevel: record.verificationLevel,
        evidenceDigest: record.evidenceDigest,
        observedAt: record.observedAt,
        createdAt: new Date('2026-12-27T00:00:00.000Z'),
      })),
    },
  };

  const app = express();
  app.use(express.json());
  const auth = (req, _res, next) => { req.user = { id: 'test-user-1' }; next(); };
  app.use('/blockchain', createBlockchainVerifierRouter(prisma, auth));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  const address = server.address();
  const base = 'http://127.0.0.1:' + address.port + '/blockchain';
  t.after(async () => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    server.close();
    await once(server, 'close').catch(() => {});
  });
  return { base, records };
}

test('Bitcoin verification compares both explorers and persists retrievable evidence', async t => {
  const mock = async url => {
    assert.match(String(url), /^https:\/\/(mempool\.space|blockstream\.info)\/api\//);
    const isBlockstream = String(url).includes('blockstream.info');
    if (String(url).endsWith('/blocks/tip/height')) return json(900);
    if (String(url).endsWith('/status')) return json({ confirmed: true, block_height: 890, block_hash: 'c'.repeat(64), block_time: 1798400000 });
    return json({ txid, fee: 120, vin: [{}], vout: [{ value: 5000 }, { value: 7000 }] });
  };
  const { base, records } = await withApi(t, mock);
  const response = await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'bitcoin', transactionHash: txid }) });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.state, 'included');
  assert.equal(result.providerCount, 2);
  assert.equal(result.verificationLevel, 'two_provider_agreement');
  assert.equal(result.paymentReleaseEligible, false);
  assert.equal(records.length, 1);
  assert.equal(records[0].actorUserId, 'test-user-1');
  assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/);
  const history = await (await fetch(base + '/history')).json();
  assert.equal(history.records.length, 1);
  assert.equal(history.records[0].transactionHash, txid);
});

test('Bitcoin provider disagreement is flagged and never releases payment', async t => {
  const mock = async url => {
    assert.match(String(url), /^https:\/\/(mempool\.space|blockstream\.info)\/api\//);
    const blockstream = String(url).includes('blockstream.info');
    if (String(url).endsWith('/blocks/tip/height')) return json(900);
    if (String(url).endsWith('/status')) return json({ confirmed: true, block_height: blockstream ? 889 : 890, block_hash: (blockstream ? 'd' : 'c').repeat(64) });
    return json({ txid, fee: 120, vin: [{}], vout: [{ value: 5000 }] });
  };
  const { base } = await withApi(t, mock);
  const result = await (await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'bitcoin', transactionHash: txid }) })).json();
  assert.equal(result.state, 'provider_mismatch', JSON.stringify(result));
  assert.equal(result.verificationLevel, 'provider_mismatch');
  assert.equal(result.paymentReleaseEligible, false);
});

test('Ethereum RPC observations are normalized and saved', async t => {
  const mock = async (_url, init) => {
    const body = JSON.parse(init.body);
    const values = {
      eth_getTransactionByHash: { hash: ethHash, blockNumber: '0x64', from: '0xfrom', to: '0xto', value: '0x10' },
      eth_getTransactionReceipt: { blockNumber: '0x64', blockHash: 'e'.repeat(64), status: '0x1', gasUsed: '0x5208' },
      eth_blockNumber: '0x6e',
      eth_getBlockByNumber: { timestamp: '0x69500000' },
    };
    return json({ jsonrpc: '2.0', id: 1, result: values[body.method] });
  };
  const { base, records } = await withApi(t, mock);
  const response = await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'ethereum', transactionHash: ethHash }) });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.state, 'included_success', JSON.stringify(result));
  assert.equal(result.confirmationCount, 11);
  assert.equal(result.providerCount, 2);
  assert.equal(result.verificationLevel, 'two_provider_agreement');
  assert.equal(records[0].chain, 'ethereum');
});

test('Solana signature status is normalized and saved', async t => {
  const mock = async (_url, init) => {
    const body = JSON.parse(init.body);
    const result = body.method === 'getSignatureStatuses'
      ? { value: [{ slot: 123, confirmations: null, confirmationStatus: 'finalized', err: null }] }
      : { slot: 123, blockTime: 1798400000, blockhash: 'sol-block', meta: { fee: 5000 }, transaction: { message: { accountKeys: ['one', 'two'] } } };
    return json({ jsonrpc: '2.0', id: 1, result });
  };
  const { base, records } = await withApi(t, mock);
  const response = await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'solana', transactionHash: solSignature }) });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.state, 'finalized', JSON.stringify(result));
  assert.equal(result.blockHeight, 123);
  assert.equal(result.providerCount, 2);
  assert.equal(result.verificationLevel, 'two_provider_agreement');
  assert.equal(records[0].chain, 'solana');
});

test('invalid transaction identifiers are rejected before provider access', async t => {
  let calls = 0;
  const { base } = await withApi(t, async () => { calls++; throw new Error('must not call provider'); });
  const response = await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'bitcoin', transactionHash: 'not-a-hash' }) });
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});


test('verification endpoint rate limits repeated requests per client', async t => {
  const { base } = await withApi(t, async () => {
    throw new Error('invalid identifiers must not reach providers');
  });
  const sendInvalid = () => fetch(base + '/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chain: 'bitcoin', transactionHash: 'invalid' }),
  });
  for (let index = 0; index < 10; index++) {
    const response = await sendInvalid();
    assert.equal(response.status, 400);
  }
  const limited = await sendInvalid();
  assert.equal(limited.status, 429);
  const body = await limited.json();
  assert.match(body.error, /Too many verification requests/);
});


test('Ethereum secondary RPC disagreement is surfaced as unverified', async t => {
  const mock = async (url, init) => {
    const body = JSON.parse(init.body);
    const secondary = String(url).includes('eth.llamarpc.com');
    const values = {
      eth_getTransactionByHash: { hash: ethHash, blockNumber: secondary ? '0x65' : '0x64', from: '0xfrom', to: '0xto', value: '0x10' },
      eth_getTransactionReceipt: { blockNumber: secondary ? '0x65' : '0x64', blockHash: (secondary ? 'f' : 'e').repeat(64), status: '0x1', gasUsed: '0x5208' },
      eth_blockNumber: '0x70',
      eth_getBlockByNumber: { timestamp: '0x69500000' },
    };
    return json({ jsonrpc: '2.0', id: 1, result: values[body.method] });
  };
  const { base } = await withApi(t, mock);
  const result = await (await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'ethereum', transactionHash: ethHash }) })).json();
  assert.equal(result.state, 'provider_mismatch');
  assert.equal(result.paymentReleaseEligible, false);
});

test('Solana secondary RPC disagreement is surfaced as unverified', async t => {
  const mock = async (url, init) => {
    const body = JSON.parse(init.body);
    const secondary = String(url).includes('solana-rpc.publicnode.com');
    const result = body.method === 'getSignatureStatuses'
      ? { value: [{ slot: secondary ? 124 : 123, confirmations: null, confirmationStatus: 'finalized', err: null }] }
      : { slot: secondary ? 124 : 123, blockTime: 1798400000, blockhash: secondary ? 'other-block' : 'sol-block', meta: { fee: 5000 }, transaction: { message: { accountKeys: ['one', 'two'] } } };
    return json({ jsonrpc: '2.0', id: 1, result });
  };
  const { base } = await withApi(t, mock);
  const result = await (await fetch(base + '/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chain: 'solana', transactionHash: solSignature }) })).json();
  assert.equal(result.state, 'provider_mismatch');
  assert.equal(result.paymentReleaseEligible, false);
});
