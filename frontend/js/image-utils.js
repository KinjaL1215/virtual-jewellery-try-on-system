// Client-side image utilities & resilient offline fallback for background isolation.

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src instanceof Blob ? URL.createObjectURL(src) : src;
  });
}

export function blobToCanvas(blob) {
  return loadImage(blob).then(img => {
    const c = makeCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
    c.getContext('2d').drawImage(img, 0, 0);
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    return c;
  });
}

export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type);
  });
}

export function bounds({ data, width: w, height: h }, from = 0, to = w) {
  let l = w, t = h, r = -1, b = -1;
  for (let y = 0; y < h; y++) {
    for (let x = from; x < to; x++) {
      if (data[(y * w + x) * 4 + 3] > 40) {
        if (x < l) l = x;
        if (x > r) r = x;
        if (y < t) t = y;
        if (y > b) b = y;
      }
    }
  }
  return r < 0 ? null : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}

export function hookX({ data, width: w }, box) {
  let sum = 0, count = 0;
  const endY = box.y + Math.max(1, box.h * 0.04);
  for (let y = box.y; y < endY; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      if (data[(Math.floor(y) * w + x) * 4 + 3] > 40) {
        sum += x;
        count++;
      }
    }
  }
  return count ? (sum / count - box.x) / box.w : 0.5;
}

export function shrink(img, targetWidth) {
  let src = img;
  while (src.width > targetWidth * 2) {
    const half = makeCanvas(src.width / 2, src.height / 2);
    const ctx = half.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, half.width, half.height);
    half.hook = img.hook;
    half.hollow = img.hollow;
    src = half;
  }
  return src;
}

// Fast local background isolation (used if Python backend is unreachable)
export function isolateMask(d, w, h) {
  const n = w * h;
  const L = new Float32Array(n);
  const L2 = new Float32Array(n);
  const sd = new Float32Array(n);

  const box = (v, r) => {
    const W = w + 1;
    const I = new Float64Array(W * (h + 1));
    const o = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      for (let x = 0, s = 0; x < w; x++) {
        s += v[y * w + x];
        I[(y + 1) * W + x + 1] = I[y * W + x + 1] + s;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = Math.max(0, x - r);
        const b = Math.max(0, y - r);
        const c = Math.min(w, x + r + 1);
        const e = Math.min(h, y + r + 1);
        o[y * w + x] = (I[e * W + c] - I[b * W + c] - I[e * W + a] + I[b * W + a]) / ((c - a) * (e - b));
      }
    }
    return o;
  };

  const open = (m, r) => Uint8Array.from(box(Uint8Array.from(box(m, r), v => (v > 0.999 ? 1 : 0)), r), (v, i) => (v > 0.001 && m[i] ? 1 : 0));
  const parts = (m, fn) => {
    const seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!m[i] || seen[i]) continue;
      const c = [i];
      seen[i] = 1;
      for (let k = 0; k < c.length; k++) {
        const p = c[k];
        const x = p % w;
        const neigh = [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w];
        for (const q of neigh) {
          if (q >= 0 && q < n && m[q] && !seen[q]) {
            seen[q] = 1;
            c.push(q);
          }
        }
      }
      fn(c);
    }
  };

  for (let i = 0; i < n; i++) {
    L[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    L2[i] = L[i] * L[i];
  }
  const m1 = box(L, 3);
  const m2 = box(L2, 3);
  for (let i = 0; i < n; i++) sd[i] = Math.sqrt(Math.max(0, m2[i] - m1[i] ** 2));

  const key = i => ((d[i * 4] / 24) | 0) * 121 + ((d[i * 4 + 1] / 24) | 0) * 11 + ((d[i * 4 + 2] / 24) | 0);
  const hist = new Uint32Array(1331);
  const pal = new Uint8Array(1331);
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if ((x < w * 0.18 || x > w * 0.82 || y < h * 0.15 || y > h * 0.85) && sd[i] < 9) {
        hist[key(i)]++;
        total++;
      }
    }
  }
  for (let k = 0; k < 1331; k++) {
    if (total > 0 && hist[k] > total * 0.008) {
      for (const a of [-121, 0, 121]) {
        for (const b of [-11, 0, 11]) {
          for (const c of [-1, 0, 1]) {
            const idx = k + a + b + c;
            if (idx >= 0 && idx < 1331) pal[idx] = 1;
          }
        }
      }
    }
  }

  const like = Uint8Array.from(L, (_, i) => (pal[key(i)] && sd[i] < 22 ? 1 : 0));
  const bg = new Uint8Array(n);
  parts(like, c => {
    if (c.length <= 25) return;
    let l = 0, v = 0, edge = false;
    for (const p of c) {
      l += L[p];
      v += sd[p];
      const x = p % w;
      if (!x || x === w - 1 || p < w || p >= n - w) edge = true;
    }
    if (l / c.length > 215 && !edge && !(c.length > n * 0.01 && v / c.length < 8)) return;
    for (const p of c) bg[p] = 1;
  });

  const fg = open(Uint8Array.from(bg, v => (v ? 0 : 1)), 1);
  const thick = open(fg, 3);
  for (let i = 0; i < n; i++) if (!thick[i] && L[i] < 115) fg[i] = 0;
  const near = box(thick, 9);
  for (let i = 0; i < n; i++) if (near[i] < 0.001) fg[i] = 0;

  const list = [];
  parts(fg, c => list.push(c));
  const max = list.reduce((a, c) => Math.max(a, c.length), 0);
  const out = new Uint8Array(n);
  for (const c of list) {
    if (c.length > max * 0.05 && c.filter(p => thick[p]).length > c.length * 0.25) {
      for (const p of c) out[p] = 1;
    }
  }
  return out;
}

export function clientCutoutCanvas(img, removeBg = true) {
  const k = Math.min(1, 1000 / Math.max(img.width, img.height, 1));
  const c = makeCanvas(img.width * k, img.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (!removeBg) return c;

  const data = ctx.getImageData(0, 0, c.width, c.height);
  const hasAlpha = (() => {
    let cnt = 0;
    for (let i = 3; i < data.data.length; i += 4) if (data.data[i] < 128) cnt++;
    return cnt > c.width * c.height * 0.01;
  })();
  if (hasAlpha) return c;

  const mask = isolateMask(data.data, c.width, c.height);
  if (mask.some(Boolean)) {
    for (let i = 0; i < mask.length; i++) data.data[i * 4 + 3] = mask[i] ? 255 : 0;
    ctx.putImageData(data, 0, 0);
  }
  return c;
}

export function frontOnly({ data, width: w, height: h }) {
  const n = w * h;
  const seen = new Uint8Array(n);
  let hole = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || data[i * 4 + 3] > 40) continue;
    const region = [i];
    let edge = false;
    seen[i] = 1;
    for (let k = 0; k < region.length; k++) {
      const p = region[k];
      const x = p % w;
      if (!x || x === w - 1 || p < w || p >= n - w) edge = true;
      for (const q of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w]) {
        if (q >= 0 && q < n && !seen[q] && data[q * 4 + 3] <= 40) {
          seen[q] = 1;
          region.push(q);
        }
      }
    }
    if (!edge && region.length > hole.length) hole = region;
  }

  const all = bounds({ data, width: w, height: h });
  if (!all) return null;

  const trim = () => {
    const shape = all.h / all.w;
    if (shape < 0.22 || shape > 0.88) return null;
    const side = at => bounds({ data, width: w, height: h }, at, at + 1)?.h ?? 0;
    const sides = (side(Math.round(all.x + all.w * 0.15)) + side(Math.round(all.x + all.w * 0.85))) / 2;
    if (sides < all.h * 0.3) return null;
    for (let x = all.x; x < all.x + all.w; x++) {
      const cut = Math.round(all.y + all.h * (0.24 + 0.18 * Math.sin(Math.PI * (x - all.x) / all.w)));
      for (let y = 0; y < cut; y++) data[(y * w + x) * 4 + 3] = 0;
    }
    const rest = bounds({ data, width: w, height: h });
    return rest && { y: rest.y, h: rest.h };
  };

  if (!hole.length) return trim();
  let sum = 0;
  for (const p of hole) sum += p % w;
  if (Math.abs(sum / hole.length - (all.x + all.w / 2)) > all.w * 0.16) return trim();

  let top = h, bottom = 0;
  for (const p of hole) {
    const y = Math.floor(p / w);
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (hole.length < all.w * all.h * 0.025) return trim();
  const cut = Math.round(bottom - (bottom - top) * 0.2);
  for (let i = 0; i < cut * w; i++) data[i * 4 + 3] = 0;
  const rest = bounds({ data, width: w, height: h });
  return rest && { y: rest.y, h: rest.h };
}

export function extractRingFront(img) {
  const c = makeCanvas(img.width, img.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, c.width, c.height);
  const rows = frontOnly(pixels);
  if (!rows) return img;
  ctx.putImageData(pixels, 0, 0);
  const out = makeCanvas(c.width, rows.h);
  const octx = out.getContext('2d');
  octx.drawImage(c, 0, rows.y, c.width, rows.h, 0, 0, c.width, rows.h);

  // Subtle shading & edge fade on far left/right sides so the band wraps around the wrist/finger
  const sideGrad = octx.createLinearGradient(0, 0, out.width, 0);
  sideGrad.addColorStop(0, 'rgba(0,0,0,0.45)');
  sideGrad.addColorStop(0.16, 'rgba(0,0,0,0)');
  sideGrad.addColorStop(0.84, 'rgba(0,0,0,0)');
  sideGrad.addColorStop(1, 'rgba(0,0,0,0.45)');
  octx.globalCompositeOperation = 'source-atop';
  octx.fillStyle = sideGrad;
  octx.fillRect(0, 0, out.width, out.height);

  const fadeGrad = octx.createLinearGradient(0, 0, out.width, 0);
  fadeGrad.addColorStop(0, 'rgba(0,0,0,0.15)');
  fadeGrad.addColorStop(0.06, 'rgba(0,0,0,1)');
  fadeGrad.addColorStop(0.94, 'rgba(0,0,0,1)');
  fadeGrad.addColorStop(1, 'rgba(0,0,0,0.15)');
  octx.globalCompositeOperation = 'destination-in';
  octx.fillStyle = fadeGrad;
  octx.fillRect(0, 0, out.width, out.height);

  out.hollow = false;
  out.hook = img.hook ?? 0.5;
  return out;
}

export function cropTransparent(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const b = bounds(pixels);
  if (!b) return canvas;
  const out = makeCanvas(b.w, b.h);
  out.getContext('2d').drawImage(canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  const cy = b.y + (b.h >> 1);
  const cx = b.x + (b.w >> 1);
  out.hollow = pixels.data[(cy * canvas.width + cx) * 4 + 3] < 40;
  out.hook = hookX(pixels, b);
  return out;
}

export function rotateCanvas(source, deg) {
  if (!deg) return source;
  const rad = (deg * Math.PI) / 180;
  const size = Math.ceil(Math.hypot(source.width, source.height));
  const out = makeCanvas(size, size);
  const ctx = out.getContext('2d');
  ctx.translate(size / 2, size / 2);
  ctx.rotate(rad);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return cropTransparent(out);
}

export function sampleCentreGemColor(img) {
  const c = makeCanvas(100, 100);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 100, 100);
  const d = ctx.getImageData(0, 0, 100, 100).data;
  const s = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 120) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx > 60 && (mx - mn) / mx > 0.35 && (b > g * 0.95 || g > r * 1.3 || (r > 150 && b > g * 1.15))) {
      s[0] += r; s[1] += g; s[2] += b; n++;
    }
  }
  if (n < 25) return '#7fd4f0';
  return `#${s.map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`;
}
