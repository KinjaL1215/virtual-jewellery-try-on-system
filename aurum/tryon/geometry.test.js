import test from 'node:test';
import assert from 'node:assert';
import * as g from './geometry.js';
const pts = (n, set) => Object.assign(Array.from({ length: n }, () => ({ x: 0, y: 0 })), set);
const P = (x, y) => ({ x, y });
const hand = pts(21, { 0: P(100, 300), 5: P(70, 200), 9: P(100, 200), 13: P(120, 200), 14: P(120, 160), 17: P(150, 205) });
const face = pts(468, { 1: P(200, 200), 10: P(200, 100), 152: P(200, 300), 234: P(120, 190), 454: P(280, 190), 132: P(130, 250), 361: P(270, 250) });

test('ring sits between the knuckle joints, upright', () => {
  const [r] = g.ring(hand, 'ring');
  assert.deepStrictEqual([r.x, r.y], [120, 180]);
  assert.ok(Math.abs(r.angle) < 1e-9);
});
test('bracelet sits below the wrist', () => assert.ok(g.bracelet(hand)[0].y > 300));
test('earrings sit outside the jaw, one per ear', () => {
  const [l, r] = g.earrings(face);
  assert.ok(l.x < 130 && r.x > 270 && l.y > 190);
});
test('turned head hides the far earring', () => {
  const turned = pts(468, { ...face, 1: P(135, 200) });
  assert.deepStrictEqual(g.earrings(turned).map(a => a.key), ['right']);
});
test('necklace is below the chin, with or without shoulders', () => {
  assert.ok(g.necklace(face)[0].y > 300);
  const pose = pts(33, { 11: P(330, 400), 12: P(70, 400) });
  const [n] = g.necklace(face, pose);
  assert.ok(n.y > 300 && n.y < 400 && Math.abs(n.angle) < 1e-9);
});
test('smoothing moves part of the way', () => {
  const a = { x: 0, y: 0, size: 1, angle: 0 };
  assert.strictEqual(g.smooth(a, { ...a, x: 10 }, 0.5).x, 5);
});