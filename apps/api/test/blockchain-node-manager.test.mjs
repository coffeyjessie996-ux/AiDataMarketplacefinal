import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createBlockchainNodeManagerRouter } from '../src/routes/blockchain-node-manager.ts';

const envKeys = ['BITCOIN_RPC_URL', 'BITCOIN_RPC_USER', 'BITCOIN_RPC_PASSWORD', 'ETHEREUM_RPC_URL', 'ETHEREUM_RPC_URL_SECONDARY', 'ETHEREUM_BEACON_API_URL', 'SOLANA_RPC_URL', 'SOLANA_RPC_URL_SECONDARY'];

function saveEnv() {
  return Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
}

function restoreEnv(saved) {
  for (const key of envKeys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

async function startServer(app) {
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

test('node manager reports missing self-managed endpoints without inventing nodes', async t => {
  const saved = saveEnv();
  for (const key of envKeys) delete process.env[key];
  const app = express();
  app.use('/blockchain', createBlockchainNodeManagerRouter((req, _res, next) => { req.user = { id: 'test-user' }; next(); }));
  const server = await startServer(app);
  t.after(() => { restoreEnv(saved); server.close(); });
  const address = server.address();
  const response = await fetch('http://127.0.0.1:' + address.port + '/blockchain/nodes');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.nodes, []);
  assert.deepEqual(data.summary.missingChains, ['bitcoin', 'ethereum', 'solana']);
  assert.match(data.security, /never returned/);
});

test('node manager probes only configured endpoints and never returns RPC credentials', async t => {
  const saved = saveEnv();
  for (const key of envKeys) delete process.env[key];
  let receivedAuthorization = '';
  const mockNode = await startServer(express().use(express.json()).post('/', (req, res) => {
    receivedAuthorization = req.headers.authorization || '';
    assert.equal(req.body.method, 'getblockchaininfo');
    res.json({ result: { chain: 'main', blocks: 900000 }, error: null });
  }));
  const nodeAddress = mockNode.address();
  process.env.BITCOIN_RPC_URL = 'http://127.0.0.1:' + nodeAddress.port + '/';
  process.env.BITCOIN_RPC_USER = 'rpc-user-secret';
  process.env.BITCOIN_RPC_PASSWORD = 'rpc-password-secret';

  const app = express();
  app.use('/blockchain', createBlockchainNodeManagerRouter((req, _res, next) => { req.user = { id: 'test-user' }; next(); }));
  const apiServer = await startServer(app);
  t.after(() => {
    restoreEnv(saved);
    apiServer.close();
    mockNode.close();
  });

  const address = apiServer.address();
  const response = await fetch('http://127.0.0.1:' + address.port + '/blockchain/nodes');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.nodes.length, 1);
  assert.equal(data.nodes[0].status, 'healthy');
  assert.equal(data.nodes[0].endpointHost, '127.0.0.1:' + nodeAddress.port);
  assert.equal(data.nodes[0].ownership, 'configured_endpoint_unverified_operator');
  assert.match(receivedAuthorization, /^Basic /);
  const serialized = JSON.stringify(data);
  assert.equal(serialized.includes('rpc-user-secret'), false);
  assert.equal(serialized.includes('rpc-password-secret'), false);
  assert.equal(serialized.includes('http://127.0.0.1'), false);
});

test('node manager requires an authenticated user', async t => {
  const saved = saveEnv();
  for (const key of envKeys) delete process.env[key];
  const app = express();
  app.use('/blockchain', createBlockchainNodeManagerRouter((_req, res) => res.status(401).json({ error: 'Authentication required.' })));
  const server = await startServer(app);
  t.after(() => { restoreEnv(saved); server.close(); });
  const address = server.address();
  const response = await fetch('http://127.0.0.1:' + address.port + '/blockchain/nodes');
  assert.equal(response.status, 401);
});
