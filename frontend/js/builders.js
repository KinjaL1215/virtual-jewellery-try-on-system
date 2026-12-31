// Shared Three.js materials and procedural/relief jewellery builders.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clientCutoutCanvas, makeCanvas } from './image-utils.js';

const metalPreset = color => ({ color, metalness: 1, roughness: 0.18, envMapIntensity: 1.25 });
const stonePreset = color => ({
  color,
  metalness: 0,
  roughness: 0.03,
  transmission: 0.65,
  thickness: 0.55,
  ior: 2.2,
  clearcoat: 1,
  clearcoatRoughness: 0.02,
  flatShading: true,
});

export const MATERIAL_PRESETS = {
  gold: metalPreset(0xffc95e),
  silver: metalPreset(0xe8ecf0),
  platinum: { ...metalPreset(0xd6dce4), roughness: 0.14 },
  rose: metalPreset(0xe9a38c),
  diamond: { ...stonePreset(0xffffff), transmission: 0.9, ior: 2.35, dispersion: 4 },
  ruby: stonePreset(0xd6113b),
  sapphire: stonePreset(0x1b4fd6),
  emerald: stonePreset(0x0aa062),
};

export function createMaterial(name) {
  const preset = MATERIAL_PRESETS[name] || MATERIAL_PRESETS.gold;
  return new THREE.MeshPhysicalMaterial({ ...preset, side: THREE.DoubleSide });
}

export function addPart(parent, geometry, materialOrName, name) {
  const mat = typeof materialOrName === 'string' ? createMaterial(materialOrName) : materialOrName;
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const starTexture = (() => {
  const c = makeCanvas(64, 64);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 16);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.35, '#fffbe6cc');
  g.addColorStop(1, '#fff0');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#fff';
  for (const [a, b] of [[30, 1.8], [1.8, 30]]) {
    x.beginPath();
    x.moveTo(32 - a, 32);
    x.lineTo(32, 32 - b);
    x.lineTo(32 + a, 32);
    x.lineTo(32, 32 + b);
    x.fill();
  }
  return new THREE.CanvasTexture(c);
})();

export function brilliantCutGeometry(r) {
  const N = 16;
  const P = [];
  const rows = [
    [0.55, 0.34],
    [0.82, 0.22],
    [1, 0.03],
    [1, -0.03],
    [0.55, -0.38],
    [0.02, -0.72],
  ];
  const v = (k, i) => {
    const a = ((i + (k % 2) / 2) * 2 * Math.PI) / N;
    const [q, y] = rows[k];
    return [Math.sin(a) * q * r, y * r, Math.cos(a) * q * r];
  };
  for (let i = 0; i < N; i++) {
    P.push(0, 0.34 * r, 0, ...v(0, i), ...v(0, i + 1));
    for (let k = 0; k < 5; k++) {
      P.push(...v(k, i), ...v(k + 1, i), ...v(k, i + 1), ...v(k + 1, i), ...v(k + 1, i + 1), ...v(k, i + 1));
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

export function buildProceduralRing({
  stones = 3,
  metalName = 'gold',
  metalHex = null,
  centreColor = 0x1b4fd6,
  sideColor = 0xf2f6ff,
  bandScale = 1,
} = {}) {
  const group = new THREE.Group();
  group.name = 'ProceduralRing';

  const bandProfile = [];
  for (let i = 0; i <= 32; i++) {
    const t = (i / 32) * Math.PI * 2;
    bandProfile.push(new THREE.Vector2((1.0 + 0.095 * Math.cos(t)) * bandScale, 0.195 * Math.sin(t) * bandScale));
  }
  const bandMat = metalHex
    ? new THREE.MeshPhysicalMaterial({ ...metalPreset(metalHex), roughness: 0.12, side: THREE.DoubleSide })
    : createMaterial(metalName);
  bandMat.roughness = 0.12;
  addPart(group, new THREE.LatheGeometry(bandProfile, 128), bandMat, 'Ring band');

  const configs =
    stones === 1
      ? [[0, 0.44, 'Centre stone', metalName]]
      : stones === 5
        ? [
            [0, 0.34, 'Centre stone', metalName],
            [-0.44, 0.27, 'Inner left stone', 'silver'],
            [0.44, 0.27, 'Inner right stone', 'silver'],
            [-0.84, 0.22, 'Outer left stone', 'silver'],
            [0.84, 0.22, 'Outer right stone', 'silver'],
          ]
        : [
            [0, 0.41, 'Centre stone', metalName],
            [-0.64, 0.35, 'Left diamond', 'silver'],
            [0.64, 0.35, 'Right diamond', 'silver'],
          ];

  for (const [angle, radius, name, prongMetal] of configs) {
    const r = radius * bandScale;
    const holder = new THREE.Group();
    holder.name = `${name} setting`;
    holder.position.set(Math.sin(angle) * 1.3 * bandScale, 0, Math.cos(angle) * 1.3 * bandScale);
    holder.rotation.set(Math.PI / 2, angle, 0, 'YXZ');
    group.add(holder);

    const g = brilliantCutGeometry(r);
    const colors = [];
    const base = new THREE.Color(angle === 0 ? centreColor : sideColor);
    if (angle === 0) base.offsetHSL(0, 0.14, 0.04);

    const triCount = g.attributes.position.count / 3;
    for (let i = 0; i < triCount; i++) {
      const hash = Math.abs(Math.sin((i + 1) * 91.7 + angle * 7) * 43758.5) % 1;
      const c = base.clone();
      if (hash < (angle === 0 ? 0.18 : 0.14)) c.multiplyScalar(angle === 0 ? 0.34 : 0.18);
      else if (hash > 0.78) c.lerp(new THREE.Color(1, 1, 1), angle === 0 ? 0.62 : 0.96);
      else c.multiplyScalar(0.5 + hash * 0.72);
      for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const stoneMesh = addPart(
      holder,
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
      name,
    );
    stoneMesh.userData.isGem = true;

    const pMat = metalHex && prongMetal === metalName ? bandMat.clone() : createMaterial(prongMetal);
    for (let i = 0; i < 4; i++) {
      const b = Math.PI / 4 + (i * Math.PI) / 2;
      const px = Math.sin(b) * r * 0.98;
      const pz = Math.cos(b) * r * 0.98;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(px * 0.45, -r * 0.8, pz * 0.45),
        new THREE.Vector3(px * 1.1, -r * 0.4, pz * 1.1),
        new THREE.Vector3(px, r * 0.18, pz),
      );
      addPart(holder, new THREE.TubeGeometry(curve, 16, 0.04 * bandScale, 10), pMat, 'Prong');
      const tip = addPart(holder, new THREE.SphereGeometry(0.058 * bandScale, 16, 12), pMat, 'Prong tip');
      tip.position.set(px * 0.96, r * 0.2, pz * 0.96);
    }

    for (const [q, y] of [[0.78, -0.3], [0.55, -0.62]]) {
      const basket = addPart(
        holder,
        new THREE.TorusGeometry(r * q, 0.032 * bandScale, 12, 48),
        bandMat,
        'Basket',
      );
      basket.rotation.x = Math.PI / 2;
      basket.position.y = r * y;
    }
  }

  group.rotation.x = 0.42;
  return group;
}

// Relief mesh from a jewellery photo (or backend-prepared transparent cutout)
export function buildReliefFromImage(img, {
  neck = false,
  ring = false, // false | true | 'auto'
  removeBg = true,
  maxAnisotropy = 8,
} = {}) {
  const N = 420;
  const k = Math.min(1, N / Math.max(img.width, img.height, 1));
  const w = Math.max(2, Math.floor(img.width * k));
  const h = Math.max(2, Math.floor(img.height * k));

  const work = makeCanvas(w, h);
  const c = work.getContext('2d', { willReadFrequently: true });
  c.drawImage(img, 0, 0, w, h);
  const imgData = c.getImageData(0, 0, w, h);
  const d = imgData.data;

  let alphaPixels = 0;
  const n = w * h;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) alphaPixels++;
  const hasAlpha = alphaPixels > n * 0.01;

  const on = new Uint8Array(n);
  const sat = new Uint8Array(n);
  const lum = new Float32Array(n);
  const dist = new Float32Array(n);

  if (!hasAlpha && removeBg) {
    const cut = clientCutoutCanvas(img, true);
    c.clearRect(0, 0, w, h);
    c.drawImage(cut, 0, 0, w, h);
    const updated = c.getImageData(0, 0, w, h).data;
    d.set(updated);
  }

  for (let i = 0; i < n; i++) {
    const r = d[i * 4];
    const g = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    const a = d[i * 4 + 3];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    lum[i] = (r + g + b) / 765;
    on[i] = hasAlpha || removeBg ? (a > 110 ? 1 : 0) : (Math.hypot(r - d[0], g - d[1], b - d[2]) > 40 ? 1 : 0);
    dist[i] = on[i] ? 1000 : 0;
    sat[i] = on[i] && mx > 60 && (mx - mn) / mx > 0.4 && !(r >= g && g > b && g > r * 0.55) ? 1 : 0;
  }

  if (!on.some(Boolean)) {
    throw new Error('No jewellery object found. Try a plain or transparent background.');
  }

  // Two-pass chamfer distance transform
  for (const s of [1, -1]) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = s > 0 ? i : w - 1 - i;
        const y = s > 0 ? j : h - 1 - j;
        const p = y * w + x;
        if (!on[p]) continue;
        for (const [ax, ay, step] of [[-s, 0, 1], [0, -s, 1], [-s, -s, 1.4], [s, -s, 1.4]]) {
          const u = x + ax;
          const v = y + ay;
          const prev = u >= 0 && v >= 0 && u < w && v < h ? dist[v * w + u] : 0;
          if (prev + step < dist[p]) dist[p] = prev + step;
        }
      }
    }
  }

  const S3 = 3 / N;
  const px = (x, y, z) => [(x - w / 2) * S3, (h / 2 - y) * S3, z];

  // Detect round ring opening when requested
  let ringGeom = null;
  if (ring) {
    const seen = new Uint8Array(n);
    let hole = [];
    for (let i = 0; i < n; i++) {
      if (on[i] || seen[i]) continue;
      const comp = [i];
      seen[i] = 1;
      let touchesEdge = false;
      for (let idx = 0; idx < comp.length; idx++) {
        const p = comp[idx];
        const x = p % w;
        if (!x || x === w - 1 || p < w || p >= n - w) touchesEdge = true;
        for (const q of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w]) {
          if (q >= 0 && q < n && !on[q] && !seen[q]) {
            seen[q] = 1;
            comp.push(q);
          }
        }
      }
      if (!touchesEdge && comp.length > hole.length) hole = comp;
    }

    if (hole.length < n * 0.01) {
      if (ring === 'auto') throw new Error('not a ring');
      throw new Error('Could not find the ring opening. Use a front-facing ring photo or try "Pendant / Relief".');
    }

    let top = h, bot = 0, l = w, rt = 0;
    for (const p of hole) {
      const x = p % w;
      const y = (p / w) | 0;
      if (y < top) top = y;
      if (y > bot) bot = y;
      if (x < l) l = x;
      if (x > rt) rt = x;
    }

    if (ring === 'auto') {
      let a = w, b = 0, cy = h, ey = 0;
      for (let i = 0; i < n; i++) {
        if (!on[i]) continue;
        const x = i % w;
        const y = (i / w) | 0;
        if (x < a) a = x;
        if (x > b) b = x;
        if (y < cy) cy = y;
        if (y > ey) ey = y;
      }
      if (rt - l < (b - a) * 0.52 || ey - cy > (b - a) * 1.1) throw new Error('not a ring');
    }

    const cut = (bot - (bot - top) * 0.12) | 0;
    const mean = [0, 0, 0];
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      const x = i % w;
      const y = (i / w) | 0;
      if (y < cut) {
        mean[0] += d[i * 4];
        mean[1] += d[i * 4 + 1];
        mean[2] += d[i * 4 + 2];
        on[i] = 0;
        dist[i] = 0;
        sat[i] = 0;
      } else {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }

    if (x1 > x0 && y1 > y0) {
      const Ro = ((x1 - x0) / 2) * S3 / 0.97;
      const ri = Math.min(Ro - 0.1, ((rt - l) / 2) * S3);
      ringGeom = {
        Ro,
        ri: Math.max(0.15, ri),
        cx: ((x0 + x1) / 2 - w / 2) * S3,
        cy: (h / 2 - (y0 + y1) / 2) * S3,
        gold: mean[0] > mean[2] * 1.18,
      };
      ringGeom.a = Math.asin(Math.max(0.25, Math.min(0.75, ((y0 + y1) / 2 - top) * S3 / (Ro + ringGeom.ri))));
    }
  }

  const heightAt = (x, y) => {
    let z = 0;
    let l = 0;
    for (const [ax, ay] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const u = x + ax;
      const v = y + ay;
      if (u < 0 || v < 0 || u >= w || v >= h || !on[v * w + u]) return 0;
      z += dist[v * w + u];
      l += lum[v * w + u];
    }
    const base = Math.min(Math.sqrt(z / 4) * 0.025, 0.08) + (l / 4) * 0.038;
    const gemBoost = y >= 0 && y < h && x >= 0 && x < w && sat[y * w + x] ? Math.min(z / 4, 12) * 0.004 : 0;
    return base + gemBoost;
  };

  const F = [];
  const U = [];
  const B = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!on[y * w + x]) continue;
      const q = [[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y]];
      const z = q.map(([qx, qy]) => heightAt(qx, qy));
      for (const j of [0, 1, 2, 0, 2, 3]) {
        F.push(...px(q[j][0], q[j][1], z[j]));
        U.push(q[j][0] / w, 1 - q[j][1] / h);
      }
      for (const j of [0, 2, 1, 0, 3, 2]) {
        B.push(...px(q[j][0], q[j][1], -z[j] * 0.65));
      }
    }
  }

  const out = new THREE.Group();
  out.name = ringGeom ? 'CurvedRing' : 'JewelleryRelief';

  const makeGeo = (pos, uv) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const merged = mergeVertices(g);
    merged.computeVertexNormals();
    return merged;
  };

  // Determine metallic backing tint
  let rSum = 0, bSum = 0;
  for (let i = 0; i < n; i++) {
    if (on[i] && !sat[i]) {
      rSum += d[i * 4];
      bSum += d[i * 4 + 2];
    }
  }

  // Full-resolution photo surface masked to the clean silhouette
  const K = Math.min(1, 2048 / Math.max(img.width, img.height, 1));
  const hi = makeCanvas(img.width * K, img.height * K);
  const hx = hi.getContext('2d');
  hx.drawImage(img, 0, 0, hi.width, hi.height);

  const maskCanvas = makeCanvas(w, h);
  const md = new ImageData(w, h);
  for (let i = 0; i < n; i++) md.data[i * 4 + 3] = on[i] ? 255 : 0;
  maskCanvas.getContext('2d').putImageData(md, 0, 0);
  hx.globalCompositeOperation = 'destination-in';
  hx.drawImage(maskCanvas, 0, 0, hi.width, hi.height);

  const photoTex = new THREE.CanvasTexture(hi);
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = maxAnisotropy;

  const front = addPart(
    out,
    makeGeo(F, U),
    new THREE.MeshBasicMaterial({ map: photoTex, toneMapped: false, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
    'Photo surface',
  );
  front.userData.isPhoto = true;

  addPart(out, makeGeo(B), rSum > bSum * 1.2 ? 'gold' : 'silver', 'Metal back');

  // Subtle twinkling sparkle points on brightest interior highlights (with proper bounds checks)
  const used = new Uint8Array(n);
  const sparkleBuckets = [[], [], []];
  const candidates = [];
  for (let i = 0; i < n; i++) {
    if (on[i] && lum[i] > 0.76 && dist[i] > 2) candidates.push(i);
  }
  candidates.sort((a, b) => lum[b] - lum[a]);
  let count = 0;
  for (const p of candidates) {
    if (count >= 55) break;
    if (used[p]) continue;
    const x = p % w;
    const y = (p / w) | 0;
    for (let dy = -16; dy <= 16; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -16; dx <= 16; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < w) used[ny * w + nx] = 1;
      }
    }
    sparkleBuckets[count % 3].push(...px(x + 0.5, y + 0.5, heightAt(x, y) + 0.032));
    count++;
  }
  sparkleBuckets.forEach((pts, idx) => {
    if (!pts.length) return;
    const sp = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)),
      new THREE.PointsMaterial({
        map: starTexture,
        size: 0.16,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    sp.name = 'Sparkle';
    sp.userData.phase = idx * 2.1;
    sp.raycast = () => {};
    out.add(sp);
  });

  if (neck) {
    out.traverse(o => {
      if (!o.isMesh) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 0.3 * p.getX(i) ** 2);
      o.geometry.computeVertexNormals();
    });
  }

  if (ringGeom) {
    const { Ro, ri, cx, cy, a } = ringGeom;
    const drop = -Ro * Math.sin(a);
    out.traverse(o => {
      if (!o.geometry?.attributes?.position) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) - cx;
        p.setXYZ(i, x, p.getY(i) - cy + drop, Math.sqrt(Math.max(0, Ro * Ro - x * x)) + p.getZ(i) * 1.55);
      }
      p.needsUpdate = true;
      if (o.isMesh) o.geometry.computeVertexNormals();
    });
    const t = Math.max(0.06, (Ro - ri) / 2);
    const lathePts = [];
    for (let i = 0; i <= 32; i++) {
      const q = (i / 32) * Math.PI * 2;
      lathePts.push(new THREE.Vector2(Ro - t + t * 0.8 * Math.cos(q), t * 1.3 * Math.sin(q)));
    }
    const band = addPart(out, new THREE.LatheGeometry(lathePts, 160), ringGeom.gold ? 'gold' : 'silver', 'Ring band');
    band.rotation.x = a;
    band.material.roughness = 0.14;
    out.userData.tilt = a;
  }

  return out;
}

export function assemblePiece(art, type) {
  const root = new THREE.Group();
  const place = (obj, x, y, s, z = 0) => {
    obj.position.set(x, y, z);
    obj.scale.set(s, s, 1);
    root.add(obj);
  };
  const torus = (r, t, name, x = 0, y = 0) => {
    const o = addPart(root, new THREE.TorusGeometry(r, t, 24, 96), 'gold', name);
    o.position.set(x, y, 0);
    return o;
  };

  if (type === 'ringphoto' || type === 'necklace' || type === 'photo') {
    place(art, 0, 0, 1);
  } else if (type === 'bracelet') {
    torus(1.55, 0.1, 'Bracelet band').rotation.x = 1.1;
    place(art, 0, -0.68, 0.36, 1.44);
  } else if (type === 'earrings') {
    const right = art.clone(true);
    right.traverse(o => {
      if (o.isMesh) {
        o.geometry = o.geometry.clone();
        o.material = o.material.clone();
      }
    });
    place(art, -0.88, -0.2, 0.48);
    place(right, 0.88, -0.2, 0.48);
    torus(0.18, 0.028, 'Left hook', -0.88, 0.58);
    torus(0.18, 0.028, 'Right hook', 0.88, 0.58);
  } else {
    place(art, 0, 0, 1);
    const maxY = new THREE.Box3().setFromObject(art).max.y;
    torus(0.17, 0.036, 'Bail', 0, maxY + 0.1);
  }
  return root;
}
