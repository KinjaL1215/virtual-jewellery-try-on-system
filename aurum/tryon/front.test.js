import test from 'node:test';
import assert from 'node:assert';
import { frontOnly, cleanRing, bounds } from './image.js';

test('removes the back of a band and keeps the front', () => {
  const width = 20, height = 20, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 2; y < 18; y++) for (let x = 2; x < 18; x++) if (y < 4 || y > 13 || x < 4 || x > 15) data[(y * width + x) * 4 + 3] = 255;
  const rows = frontOnly({ data, width, height });
  assert.equal(data[(2 * width + 10) * 4 + 3], 0);
  assert.equal(data[(16 * width + 10) * 4 + 3], 255);
  assert.ok(rows.y >= 10);
});

test('drops a leftover box and a stray bar around a ring', () => {
  const width = 60, height = 60, data = new Uint8ClampedArray(width * height * 4);
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...c, 255], (y * width + x) * 4); };
  fill(5, 2, 55, 6, [0, 0, 0]);
  fill(10, 15, 50, 55, [220, 180, 150]);
  fill(22, 28, 38, 42, [190, 140, 20]);
  const img = { data, width, height };
  cleanRing(img);
  assert.deepEqual(bounds(img), { x: 22, y: 28, w: 16, h: 14 });
});