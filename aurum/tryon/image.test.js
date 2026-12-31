import test from 'node:test';
import assert from 'node:assert';
import { removeBackground, bounds, firstOfPair } from './image.js';
const make = (w, h, dark) => {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dark(x, y)) data.set([150, 110, 20, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
};
const alpha = (i, x, y) => i.data[(y * i.width + x) * 4 + 3];

test('removes white around and inside a ring', () => {
  const img = make(60, 60, (x, y) => { const d = Math.hypot(x - 30, y - 30); return d > 12 && d < 20; });
  removeBackground(img);
  assert.strictEqual(alpha(img, 0, 0), 0);
  assert.strictEqual(alpha(img, 30, 30), 0);
  assert.ok(alpha(img, 30, 14) > 0);
  assert.ok(bounds(img).w < 42);
});
test('keeps one earring of a pair', () => {
  const img = make(60, 30, (x, y) => y > 5 && y < 25 && ((x > 5 && x < 20) || (x > 40 && x < 55)));
  removeBackground(img);
  assert.strictEqual(firstOfPair(img).w, 14);
});

test('splits a pair of earrings that touch', () => {
  const img = make(60, 30, (x, y) => y > 5 && y < 25 && ((x > 5 && x < 30) || (x > 30 && x < 55)) || (y === 6 && x === 30));
  removeBackground(img);
  assert.strictEqual(firstOfPair(img).w, 24);
});