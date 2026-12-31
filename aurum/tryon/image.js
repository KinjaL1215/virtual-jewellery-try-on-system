// Turns an uploaded photo's pixels into a clean cut-out. Pure functions, so they can be tested.
export function removeBackground({ data, width: w, height: h }, tolerance = 36) {
  const n = w * h;
  let clear = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 250) clear++;
  if (clear > n * 0.02) return; // already transparent

  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const bg = [0, 1, 2].map(c => border.map(i => data[i * 4 + c]).sort((a, b) => a - b)[border.length >> 1]);
  const diff = i => Math.hypot(...bg.map((v, c) => data[i * 4 + c] - v));
  const seen = new Uint8Array(n), edge = new Uint8Array(border.length ? n : 0);
  const flood = seed => {
    if (seen[seed] || diff(seed) > tolerance) return [];
    const region = [seed];
    seen[seed] = 1;
    for (let k = 0; k < region.length; k++) {
      const i = region[k], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || seen[j]) continue;
        if (diff(j) <= tolerance) { seen[j] = 1; region.push(j); } else edge[j] = 1;
      }
    }
    return region;
  };
  const erase = region => region.forEach(i => data[i * 4 + 3] = 0);
  border.forEach(i => erase(flood(i)));
  // Large enclosed gaps (inside rings and chains). Small ones may be highlights or stones.
  for (let i = 0; i < n; i++) { const r = flood(i); if (r.length > n * 0.005) erase(r); }
  // Soften the outline.
  for (let i = 0; i < n; i++) if (edge[i] && data[i * 4 + 3]) data[i * 4 + 3] = Math.min(255, 255 * diff(i) / (tolerance * 2));
}

export function bounds({ data, width: w, height: h }, from = 0, to = w) {
  let l = w, t = h, r = -1, b = -1;
  for (let y = 0; y < h; y++) for (let x = from; x < to; x++) if (data[(y * w + x) * 4 + 3] > 40) {
    l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
  }
  return r < 0 ? null : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}

// Two earrings side by side: keep only the first.
export function firstOfPair(img) {
  const all = bounds(img);
  if (!all) return null;
  const used = x => !!bounds(img, x, x + 1);
  for (let x = all.x + Math.floor(all.w * 0.25); x < all.x + all.w * 0.75; x++) {
    if (!used(x)) return bounds(img, all.x, x);
  }
  if (all.w < all.h * 0.8) return all; // a single tall earring
  let thin = 0, least = Infinity;
  for (let x = all.x + Math.floor(all.w * 0.35); x < all.x + all.w * 0.65; x++) {
    let count = 0;
    for (let y = all.y; y < all.y + all.h; y++) if (img.data[(y * img.width + x) * 4 + 3] > 40) count++;
    if (count < least) { least = count; thin = x; }
  }
  return least < all.h * 0.12 ? bounds(img, all.x, thin) : all;
}

// Where the hook is: the middle of the topmost pixels.
export function hookX({ data, width: w }, box) {
  let sum = 0, count = 0;
  for (let y = box.y; y < box.y + Math.max(1, box.h * 0.04); y++)
    for (let x = box.x; x < box.x + box.w; x++) if (data[(Math.floor(y) * w + x) * 4 + 3] > 40) { sum += x; count++; }
  return count ? (sum / count - box.x) / box.w : 0.5;
}

function rotated(source, angle) {
  const size = Math.ceil(Math.hypot(source.width, source.height));
  const out = Object.assign(document.createElement('canvas'), { width: size, height: size }), c = out.getContext('2d');
  c.translate(size / 2, size / 2); c.rotate(angle);
  c.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

export function prepare(source, mode, extraTurn = 0) {
  const k = Math.min(1, 800 / Math.max(source.width, source.height));
  const work = document.createElement('canvas');
  work.width = Math.round(source.width * k); work.height = Math.round(source.height * k);
  const c = work.getContext('2d', { willReadFrequently: true });
  c.drawImage(source, 0, 0, work.width, work.height);
  const pixels = c.getImageData(0, 0, work.width, work.height);
  removeBackground(pixels);
  if (mode === 'ring' || mode === 'bracelet') cleanRing(pixels);
  const box = mode === 'earrings' ? firstOfPair(pixels) : bounds(pixels);
  if (!box) throw new Error('no jewellery found in that image');
  c.putImageData(pixels, 0, 0);
  if ((mode === 'ring' || mode === 'bracelet') && extraTurn !== null) {
    const angle = straightenAngle(pixels) + extraTurn;
    if (Math.abs(angle) > 0.07) return prepare(rotated(work, angle), mode, null); // null: already turned
  }
  const out = document.createElement('canvas');
  out.width = box.w; out.height = box.h;
  out.getContext('2d').drawImage(work, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  // A see-through middle means a whole ring or bangle.
  out.hollow = pixels.data[((box.y + (box.h >> 1)) * work.width + box.x + (box.w >> 1)) * 4 + 3] < 40;
  out.hook = hookX(pixels, box);
  return out;
}

// Rings: cut away the back of the band. Finds the enclosed opening and clears everything above its lower edge.
// Returns the rows that still hold jewellery, or null when there is no opening.
export function frontOnly({ data, width: w, height: h }) {
  const n = w * h, seen = new Uint8Array(n);
  let hole = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || data[i * 4 + 3] > 40) continue;
    const region = [i];
    let edge = false;
    seen[i] = 1;
    for (let k = 0; k < region.length; k++) {
      const p = region[k], x = p % w;
      if (!x || x === w - 1 || p < w || p >= n - w) edge = true;
      for (const q of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w])
        if (q >= 0 && q < n && !seen[q] && data[q * 4 + 3] <= 40) { seen[q] = 1; region.push(q); }
    }
    if (!edge && region.length > hole.length) hole = region;
  }
  const all = bounds({ data, width: w, height: h });
  if (!all) return null;
  // No clear opening (photo taken at an angle): trim the back band along a curve.
  const trim = () => {
    const shape = all.h / all.w;
    if (shape < 0.4 || shape > 0.85) return null;
    const side = at => bounds({ data, width: w, height: h }, at, at + 1)?.h ?? 0;
    const sides = (side(Math.round(all.x + all.w * 0.15)) + side(Math.round(all.x + all.w * 0.85))) / 2;
    if (sides < all.h * 0.35) return null; // thin shoulders: the tall part is the head, keep it
    for (let x = all.x; x < all.x + all.w; x++) {
      const cut = Math.round(all.y + all.h * (0.18 + 0.15 * Math.sin(Math.PI * (x - all.x) / all.w)));
      for (let y = 0; y < cut; y++) data[(y * w + x) * 4 + 3] = 0;
    }
    const rest = bounds({ data, width: w, height: h });
    return rest && { y: rest.y, h: rest.h };
  };
  if (!hole.length) return trim();
  // A gap off to one side is a gap in the shoulder, not the finger opening.
  let sum = 0;
  for (const p of hole) sum += p % w;
  if (Math.abs(sum / hole.length - (all.x + all.w / 2)) > all.w * 0.12) return null;
  let top = h, bottom = 0;
  for (const p of hole) { const y = Math.floor(p / w); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  // a small gap (between stones or in a chain) is not the finger opening
  if (hole.length < all.w * all.h * 0.05) return trim();
  const cut = Math.round(bottom - (bottom - top) * 0.25);
  for (let i = 0; i < cut * w; i++) data[i * 4 + 3] = 0;
  const rest = bounds({ data, width: w, height: h });
  return rest && { y: rest.y, h: rest.h };
}

// Product screenshots often have a box, bar or reflection left over. Peel off a leftover box, then keep the biggest piece.
export function cleanRing(img, tolerance = 36) {
  const { data, width: w, height: h } = img, solid = i => data[i * 4 + 3] > 40;
  const keepLargest = () => {
    const seen = new Uint8Array(w * h);
    let best = [];
    const rest = [];
    for (let i = 0; i < w * h; i++) {
      if (seen[i] || !solid(i)) continue;
      const region = [i];
      seen[i] = 1;
      for (let k = 0; k < region.length; k++) {
        const p = region[k], x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
          if (q >= 0 && q < w * h && !seen[q] && solid(q)) { seen[q] = 1; region.push(q); }
      }
      rest.push(region);
      if (region.length > best.length) best = region;
    }
    for (const r of rest) if (r !== best) for (const i of r) data[i * 4 + 3] = 0;
  };
  keepLargest();
  for (let pass = 0; pass < 1; pass++) {
    const b = bounds(img);
    if (!b) return;
    const rim = [];
    for (let x = b.x; x < b.x + b.w; x++) rim.push(b.y * w + x, (b.y + b.h - 1) * w + x);
    for (let y = b.y; y < b.y + b.h; y++) rim.push(y * w + b.x, y * w + b.x + b.w - 1);
    const on = rim.filter(solid);
    if (on.length < rim.length * 0.6) break; // the outline is irregular: no box left
    const bg = [0, 1, 2].map(c => on.map(i => data[i * 4 + c]).sort((a, z) => a - z)[on.length >> 1]);
    const like = i => solid(i) && Math.hypot(...bg.map((v, c) => data[i * 4 + c] - v)) <= tolerance;
    const queue = on.filter(like);
    for (const i of queue) data[i * 4 + 3] = 0;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k], x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && like(j)) { data[j * 4 + 3] = 0; queue.push(j); }
    }
  }
  keepLargest();
}

// How far (radians) to turn a ring photo so that it sits level, with its head towards the bottom.
export function straightenAngle({ data, width: w, height: h }) {
  const n = w * h, solid = i => data[i * 4 + 3] > 40, seen = new Uint8Array(n);
  let m = 0, mx = 0, my = 0, hole = [];
  for (let i = 0; i < n; i++) if (solid(i)) { m++; mx += i % w; my += i / w | 0; }
  if (!m) return 0;
  mx /= m; my /= m;
  for (let i = 0; i < n; i++) {
    if (seen[i] || solid(i)) continue;
    const region = [i];
    let open = false;
    seen[i] = 1;
    for (let k = 0; k < region.length; k++) {
      const p = region[k], x = p % w;
      if (!x || x === w - 1 || p < w || p >= n - w) open = true;
      for (const q of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w])
        if (q >= 0 && q < n && !seen[q] && !solid(q)) { seen[q] = 1; region.push(q); }
    }
    if (!open && region.length > hole.length) hole = region;
  }
  if (hole.length > m * 0.15) {
    // The head is the heavy side of the ring, seen from the middle of the opening.
    let hx = 0, hy = 0;
    for (const p of hole) { hx += p % w; hy += p / w | 0; }
    const dx = mx - hx / hole.length, dy = my - hy / hole.length;
    if (Math.hypot(dx, dy) < Math.sqrt(m) * 0.08) return 0;
    const turn = Math.PI / 2 - Math.atan2(dy, dx);
    return Math.atan2(Math.sin(turn), Math.cos(turn));
  }
  // No opening: level the long axis, if the photo is only slightly tilted.
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < n; i++) if (solid(i)) { const x = i % w - mx, y = (i / w | 0) - my; xx += x * x; yy += y * y; xy += x * y; }
  const axis = 0.5 * Math.atan2(2 * xy, xx - yy), spread = Math.hypot(xx - yy, 2 * xy) / (xx + yy);
  return spread > 0.35 || (spread > 0.2 && Math.abs(axis) < 0.7) ? -axis : 0;
}