// AI cut-out for jewellery photos (U2-Net small model, Apache-2.0), run in the browser.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/';
const S = 320;
let session;

export function toInput(rgba) {
  const out = new Float32Array(3 * S * S), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  let max = 1;
  for (let i = 0; i < rgba.length; i += 4) max = Math.max(max, rgba[i], rgba[i + 1], rgba[i + 2]);
  for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) out[c * S * S + i] = (rgba[i * 4 + c] / max - mean[c]) / std[c];
  return out;
}
// Model scores to alpha. Faint areas (shadows, soft reflections) are dropped.
export function toAlpha(scores) {
  let lo = Infinity, hi = -Infinity;
  for (const v of scores) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return Uint8ClampedArray.from(scores, v => ((v - lo) / (hi - lo || 1) - 0.35) / 0.4 * 255);
}
// On a plain backdrop, clear the backdrop still showing through the ring's opening.
export function punchHole({ data, width: w, height: h }, original) {
  const rim = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1);
  const bg = [0, 1, 2].map(c => rim.map(i => original[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1]);
  const near = (i, t) => Math.hypot(original[i * 4] - bg[0], original[i * 4 + 1] - bg[1], original[i * 4 + 2] - bg[2]) <= t;
  if (rim.filter(i => near(i, 18)).length < rim.length * 0.9) return; // not a plain backdrop
  let solid = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 40) solid++;
  const seen = new Uint8Array(w * h), like = i => data[i * 4 + 3] > 40 && near(i, 14);
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !like(i)) continue;
    const region = [i];
    seen[i] = 1;
    for (let k = 0; k < region.length; k++) {
      const p = region[k], x = p % w;
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < w * h && !seen[q] && like(q)) { seen[q] = 1; region.push(q); }
    }
    if (region.length > solid * 0.02) for (const p of region) data[p * 4 + 3] = 0;
  }
}

export async function cutAI(img) {
  const ort = await import(`${ORT}ort.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  session ??= await ort.InferenceSession.create(new URL('./models/u2netp.onnx', import.meta.url).href);
  const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const out = make(Math.round(img.width * k), Math.round(img.height * k)), o = out.getContext('2d', { willReadFrequently: true });
  o.drawImage(img, 0, 0, out.width, out.height);
  const pixels = o.getImageData(0, 0, out.width, out.height);
  if (pixels.data.some((v, i) => i % 4 === 3 && v < 128)) return img; // already cut out
  const small = make(S, S).getContext('2d', { willReadFrequently: true });
  // Shrink in halves: one big jump aliases, and the model then keeps reflections.
  let src = out;
  while (src.width > S * 2 || src.height > S * 2) {
    const half = make(Math.max(S, src.width >> 1), Math.max(S, src.height >> 1));
    half.getContext('2d').drawImage(src, 0, 0, half.width, half.height);
    src = half;
  }
  small.imageSmoothingQuality = 'high';
  small.drawImage(src, 0, 0, S, S);
  const input = new ort.Tensor('float32', toInput(small.getImageData(0, 0, S, S).data), [1, 3, S, S]);
  const result = await session.run({ [session.inputNames[0]]: input });
  const alpha = toAlpha(result[session.outputNames[0]].data);
  const mask = make(S, S).getContext('2d'), m = mask.createImageData(S, S);
  alpha.forEach((v, i) => m.data[i * 4 + 3] = v);
  mask.putImageData(m, 0, 0);
  o.globalCompositeOperation = 'destination-in';
  o.drawImage(mask.canvas, 0, 0, out.width, out.height);
  const cut = o.getImageData(0, 0, out.width, out.height);
  punchHole(cut, pixels.data);
  o.putImageData(cut, 0, 0);
  return out;
}