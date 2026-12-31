// Pure placement math. Inputs are landmarks in PIXELS; outputs {key,x,y,angle,size}.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
// Rotation that turns the drawing's "down" (+y) onto the direction a -> b.
const along = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
export const FINGERS = { thumb: [2, 3], index: [5, 6], middle: [9, 10], ring: [13, 14], little: [17, 18] };

// Neighbouring middle joints are about one finger apart. Spread fingers are capped by the palm width.
function fingerWidth(h, finger, joint) {
  const palm = dist(h[5], h[17]);
  const near = finger === 'thumb' ? [] : [6, 10, 14, 18].filter(i => i !== joint && Math.abs(i - joint) === 4);
  return Math.min(palm * 0.34, ...near.map(i => dist(h[i], h[joint]) || Infinity));
}
export function ring(h, finger = 'ring') {
  const [a, b] = FINGERS[finger];
  const scale = { thumb: 1.2, little: 0.82 }[finger] ?? 1;
  // Drawing "up" points to the fingertip.
  return [{ key: 'ring', ...lerp(h[a], h[b], 0.5), angle: along(h[b], h[a]), size: fingerWidth(h, finger, b) * scale }];
}
export function bracelet(h) {
  const hand = dist(h[0], h[9]);
  const p = lerp(h[0], h[9], -0.18); // slightly down the forearm
  return [{ key: 'bracelet', ...p, angle: along(h[9], h[0]), size: Math.max(dist(h[5], h[17]), hand * 0.6) * 0.95 }];
}
// The face mesh has no ear points, so the lobe is estimated from the jaw edge.
export function earrings(f) {
  const width = dist(f[234], f[454]);
  const sides = [['left', 234, 132, 454], ['right', 454, 361, 234]];
  return sides.flatMap(([key, top, low, other]) => {
    // Hide the ear that has turned away from the camera.
    if (dist(f[1], f[top]) < dist(f[1], f[other]) * 0.55) return [];
    const p = lerp(f[top], f[low], 0.7);
    const out = lerp(f[other], f[top], 1.035);
    return [{ key, x: p.x + out.x - f[top].x, y: p.y, angle: 0, size: width * 0.13 }];
  });
}
// pose (optional): 11 and 12 are the shoulders.
export function necklace(f, pose) {
  const chin = f[152], width = dist(f[234], f[454]), height = dist(f[10], chin);
  let p = { x: chin.x, y: chin.y + height * 0.32 }, angle = 0;
  const l = pose?.[11], r = pose?.[12];
  if (l && r && (l.visibility ?? 1) > 0.5 && (r.visibility ?? 1) > 0.5) {
    const mid = lerp(l, r, 0.5);
    if (mid.y > chin.y) p = { x: lerp(chin, mid, 0.5).x, y: chin.y + (mid.y - chin.y) * 0.7 };
    angle = Math.atan2(l.y - r.y, l.x - r.x);
  }
  return [{ key: 'neck', ...p, angle, size: width * 0.72 }];
}
// Exponential smoothing to reduce jitter.
export function smooth(prev, next, k = 0.45) {
  if (!prev) return next;
  const turn = Math.atan2(Math.sin(next.angle - prev.angle), Math.cos(next.angle - prev.angle));
  const mix = n => prev[n] + (next[n] - prev[n]) * k;
  return { ...next, x: mix('x'), y: mix('y'), size: mix('size'), angle: prev.angle + turn * k };
}