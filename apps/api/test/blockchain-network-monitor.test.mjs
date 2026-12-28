import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createBlockchainNodeManagerRouter } from '../src/routes/blockchain-node-manager.ts';

const originalFetch = globalThis.fetch;
const savedEnv = { ...process.env };
const response = (body, status = 200) => new Response(body, { status });

test('network monitor records independent tips and flags provider disagreement', async t => {
  delete process.env.ETHEREUM_RPC_URL;
  delete process.env.ETHEREUM_RPC_URL_SECONDARY;
  delete process.env.SOLANA_RPC_URL;
  delete process.env.SOLANA_RPC_URL_SECONDARY;
  const inserted = [];
  const prisma = {
    blockchainNodeObservation: {
      findFirst: async () => null,
      findMany: async () => inserted.map((item, index) => ({ id: String(index), ...item, observedAt: new Date() })),
      create: async ({ data }) => { inserted.push(data); return data; },
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
    if (url.endsWith('/blocks/tip/height')) return response(url.includes('mempool.space') ? '900' : '901');
    if (url.includes('/block-height/')) return response((url.includes('mempool.space') ? 'a' : 'b').repeat(64));
    const body = JSON.parse(init.body);
    if (body.method === 'eth_getBlockByNumber') return response(JSON.stringify({ result: { number: '0x64', hash: '0x' + 'c'.repeat(64), parentHash: '0x' + 'd'.repeat(64) } }));
    if (body.method === 'getSlot') return response(JSON.stringify({ result: 123 }));
    if (body.method === 'getBlock') return response(JSON.stringify({ result: { blockhash: 'sol-finalized-hash' } }));
    throw new Error('Unexpected RPC method');
  };
  const app = express();
  const auth = (req, _res, next) => { req.user = { id: 'admin-1' }; next(); };
  app.use('/blockchain', createBlockchainNodeManagerRouter(auth, prisma));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    server.close();
    await once(server, 'close').catch(() => {});
  });
  const res = await fetch(base + '/blockchain/network/monitor');
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.paymentReleaseEligible, false);
  assert.equal(data.chains.find(c => c.chain === 'bitcoin').status, 'provider_disagreement');
  assert.equal(data.chains.find(c => c.chain === 'ethereum').status, 'providers_agree_on_tip');
  assert.equal(data.chains.find(c => c.chain === 'solana').status, 'providers_agree_on_tip');
  assert.equal(inserted.length, 6);
  assert.equal(data.recentEvents.length, 6);
  assert.ok(data.observations.some(o => o.provider === 'Ethereum secondary RPC'));
  assert.ok(data.observations.some(o => o.provider === 'Solana secondary RPC'));
  assert.equal(inserted.find(item => item.provider === 'mempool.space').chain, 'bitcoin');
});

test('network monitor flags a same-height block replacement', async t => {
  delete process.env.ETHEREUM_RPC_URL;
  delete process.env.ETHEREUM_RPC_URL_SECONDARY;
  delete process.env.SOLANA_RPC_URL;
  delete process.env.SOLANA_RPC_URL_SECONDARY;
  const inserted = [];
  const prisma = {
    blockchainNodeObservation: {
      findFirst: async ({ where }) => where.provider === 'mempool.space' ? { blockHeight: BigInt(900), blockHash: 'f'.repeat(64) } : null,
      findMany: async () => inserted.map((item, index) => ({ id: String(index), ...item, observedAt: new Date() })),
      create: async ({ data }) => { inserted.push(data); return data; },
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
    if (url.endsWith('/blocks/tip/height')) return response('900');
    if (url.includes('/block-height/')) return response('a'.repeat(64));
    const body = JSON.parse(init.body);
    if (body.method === 'eth_getBlockByNumber') return response(JSON.stringify({ result: { number: '0x64', hash: '0x' + 'c'.repeat(64), parentHash: '0x' + 'd'.repeat(64) } }));
    if (body.method === 'getSlot') return response(JSON.stringify({ result: 123 }));
    if (body.method === 'getBlock') return response(JSON.stringify({ result: { blockhash: 'sol-finalized-hash' } }));
    throw new Error('Unexpected RPC method');
  };
  const app = express();
  const auth = (req, _res, next) => { req.user = { id: 'admin-1' }; next(); };
  app.use('/blockchain', createBlockchainNodeManagerRouter(auth, prisma));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    server.close();
    await once(server, 'close').catch(() => {});
  });
  const data = await (await fetch(base + '/blockchain/network/monitor')).json();
  assert.equal(data.observations.find(o => o.provider === 'mempool.space').eventType, 'POSSIBLE_TIP_REPLACEMENT');
  assert.equal(inserted.find(o => o.provider === 'mempool.space').eventType, 'POSSIBLE_TIP_REPLACEMENT');
  assert.equal(data.recentEvents.find(o => o.provider === 'mempool.space').eventType, 'POSSIBLE_TIP_REPLACEMENT');
});


test('network monitor reports database history outages separately from live provider availability', async t => {
  delete process.env.ETHEREUM_RPC_URL;
  delete process.env.ETHEREUM_RPC_URL_SECONDARY;
  delete process.env.SOLANA_RPC_URL;
  delete process.env.SOLANA_RPC_URL_SECONDARY;
  const prisma = {
    blockchainNodeObservation: {
      findFirst: async () => { throw new Error('database unavailable'); },
      findMany: async () => { throw new Error('database unavailable'); },
      create: async () => { throw new Error('database unavailable'); },
    },
  };
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
    if (url.endsWith('/blocks/tip/height')) return response('900');
    if (url.includes('/block-height/')) return response('a'.repeat(64));
    const body = JSON.parse(init.body);
    if (body.method === 'eth_getBlockByNumber') return response(JSON.stringify({ result: { number: '0x64', hash: '0x' + 'c'.repeat(64), parentHash: '0x' + 'd'.repeat(64) } }));
    if (body.method === 'getSlot') return response(JSON.stringify({ result: 123 }));
    if (body.method === 'getBlock') return response(JSON.stringify({ result: { blockhash: 'sol-finalized-hash' } }));
    throw new Error('Unexpected RPC method');
  };
  const app = express();
  const auth = (req, _res, next) => { req.user = { id: 'admin-1' }; next(); };
  app.use('/blockchain', createBlockchainNodeManagerRouter(auth, prisma));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    server.close();
    await once(server, 'close').catch(() => {});
  });
  const res = await fetch(base + '/blockchain/network/monitor');
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.chains.find(c => c.chain === 'bitcoin').status, 'providers_agree_on_tip');
  assert.equal(data.observations.find(o => o.provider === 'Blockstream Esplora').status, 'observed');
  assert.equal(data.observations.find(o => o.provider === 'mempool.space').status, 'observed');
  assert.equal(data.observations.find(o => o.provider === 'mempool.space').persistenceStatus, 'unavailable');
  assert.equal(data.historyStatus, 'unavailable');
  assert.equal(data.evidencePersistence, 'degraded');
  assert.deepEqual(data.recentEvents, []);
  assert.equal(data.paymentReleaseEligible, false);
});
