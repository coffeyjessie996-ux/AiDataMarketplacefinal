import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../../web/app/page.tsx', import.meta.url), 'utf8');

test('public storefront explains an empty general catalog and links to the live weather pilot', () => {
  assert.match(page, /datasets\.length === 0/);
  assert.match(page, /No general marketplace datasets are currently available/);
  assert.match(page, /href="\/weather-pilot"/);
  assert.match(page, /General dataset checkout is currently disabled/);
});

test('public storefront has one primary browse action in the hero', () => {
  const hero = page.slice(page.indexOf('<div className="hero-grid">'), page.indexOf('<section id="automation"'));
  assert.equal((hero.match(/Browse datasets/g) || []).length, 1);
});
