import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createBlockchainNodeManagerRouter } from '../src/routes/blockchain-node-manager.ts';

test('node manager reports missing self-managed endpoints without inventing nodes', async t => {
  const keys = ['BITCOIN_RPC_URL', 'BITCOIN_RPC_USER', 'BITCOIN_RPC_PASSWORD', 'ETHEREUM_RPC_URL', 'ETHEREUM_RPC_URL_SECONDARY', 'ETHEREUM_BEACON_API_URL', 'SOLANA_RPC_URL', 'SOLANA_RPC_URL_SECONDARY'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  const app = express();
  app.use('/blockchain', createBlockchainNodeManagerRouter((req, _res, next) => { req.user = { id: 'test-user' }; next(); }));
  const server = createServer(app);
  server.listen(0);
  await once(server, 'listening');
  t.after(async () => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    server.close();
    await once(server, 'close').catch(() => {});
  });
  const address = server.address();
  const response = await fetch('http://127.0.0.1:' + address.port + '/blockchain/nodes');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.nodes, []);
  assert.deepEqual(data.summary.missingChains, ['bitcoin', 'ethereum', 'solana']);
  assert.match(data.security, /never returned/);
});
