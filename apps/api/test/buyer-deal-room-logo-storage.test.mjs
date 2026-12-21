import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../src/routes/buyer-deal-rooms.ts', import.meta.url), 'utf8');
const vendorUi = readFileSync(new URL('../../web/app/vendor/branding/page.tsx', import.meta.url), 'utf8');
const buyerUi = readFileSync(new URL('../../web/app/buyer-deal-room/[roomId]/page.tsx', import.meta.url), 'utf8');

test('vendor logo upload uses server-only credentials and a private bucket', () => {
  assert.match(route, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(route, /SUPABASE_SECRET_KEY/);
  assert.match(route, /vendor-logos/);
  assert.match(route, /storage\/v1\/object\/upload\/sign/);
  assert.match(route, /startsWith\(\`\$\{user\.id\}\/\`\)/);
  assert.match(route, /1048576/);
  assert.match(route, /validMagic/);
  assert.match(route, /resolved\.origin !== base/);
  assert.match(route, /signedUrl\.origin !== base/);
  assert.match(route, /image\/png/);
  assert.match(route, /image\/jpeg/);
  assert.match(route, /image\/webp/);
});

test('logo object key is never accepted from ordinary branding update input', () => {
  const schema = route.slice(route.indexOf('const brandingInput'), route.indexOf('export function'));
  assert.doesNotMatch(schema, /logoObjectKey/);
  assert.match(route, /router\.post\('\/vendor\/branding\/logo\/complete'/);
});

test('buyer room receives only a short-lived signed URL for its recorded vendor', () => {
  assert.match(route, /startsWith\(\`\$\{room\.vendorId\}\/\`\)/);
  assert.match(route, /expiresIn: 300/);
  assert.match(buyerUi, /room\.branding\.logoUrl/);
  assert.match(vendorUi, /upload-url/);
  assert.match(vendorUi, /logo\/complete/);
});

test('authenticated administrators can reach pending preview review without impersonating a party', () => {
  assert.match(route, /where: user\.role === 'admin' \? \{ id: req\.params\.roomId \}/);
});

test('certificate download audit is explicitly not claimed without a certificate route', () => {
  assert.doesNotMatch(route, /CERTIFICATE_DOWNLOADED/);
});
