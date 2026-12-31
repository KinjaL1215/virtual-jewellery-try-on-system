// Makes a flat ring photo sit on a finger like a solid object.
const make = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const keep = (from, to) => Object.assign(to, { hook: from.hook, hollow: false });

// Bend a band around a cylinder: the sides narrow and curve away. Tall ring heads (flowers) stay as they are.
export function wrap(img) {
  const W = img.width, H = img.height;
  if (H / W > 0.75) return img;
  const turn = 1.15, sag = W * 0.08, out = make(W, H + sag), o = out.getContext('2d');
  const at = x => (Math.sin((2 * x / W - 1) * turn) / Math.sin(turn) + 1) / 2 * W;
  for (let x = 0; x < W; x++) {
    const drop = sag * (Math.cos((2 * x / W - 1) * turn) - Math.cos(turn)) / (1 - Math.cos(turn));
    o.drawImage(img, x, 0, 1, H, at(x), drop, at(x + 1) - at(x) + 0.7, H);
  }
  return keep(img, out);
}
// Shrinking a large photo in one step loses the detail and sparkle, so halve it first.
export function shrink(img, width) {
  let src = img;
  while (src.width > width * 2) {
    const half = make(src.width / 2, src.height / 2), c = half.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(src, 0, 0, half.width, half.height);
    src = keep(img, half);
  }
  return src;
}