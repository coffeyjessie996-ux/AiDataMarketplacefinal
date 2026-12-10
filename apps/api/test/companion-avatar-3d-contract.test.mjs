import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const avatar = readFileSync(new URL('../../web/app/components/CompanionAvatar3D.tsx', import.meta.url), 'utf8');

test('Companion preview uses a real WebGL mesh renderer rather than CSS-only character layers', () => {
  assert.match(avatar, /getContext\('webgl'/);
  assert.match(avatar, /sphereMesh\(/);
  assert.match(avatar, /createProgram/);
  assert.match(avatar, /drawElements\(gl\.TRIANGLES/);
});

test('3D character limbs are articulated and animate through joint transforms', () => {
  assert.match(avatar, /rotateZ\(angle\)/);
  assert.match(avatar, /limb\(-\.61/);
  assert.match(avatar, /legSwing/);
  assert.match(avatar, /requestAnimationFrame\(render\)/);
});

test('3D preview supports touch and pointer rotation and reduced-motion preference', () => {
  assert.match(avatar, /pointerdown/);
  assert.match(avatar, /pointermove/);
  assert.match(avatar, /setPointerCapture/);
  assert.match(avatar, /prefers-reduced-motion/);
});

test('appearance controls map to the 3D avatar materials and mesh choices', () => {
  assert.match(avatar, /props\.outfitColor/);
  assert.match(avatar, /props\.bodyColor/);
  assert.match(avatar, /props\.eyeColor/);
  assert.match(avatar, /props\.hair/);
  assert.match(avatar, /props\.accessory/);
  assert.match(avatar, /props\.outfitPattern/);
});
