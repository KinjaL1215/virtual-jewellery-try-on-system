import * as THREE from "three";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";
import { createDiamondSparkle } from "../utils/diamondSparkle";
import {
  NECKLACE_CATALOG,
  type NecklaceId,
  type NecklaceSpec,
} from "./catalog";

export interface BuiltNecklace {
  root: THREE.Group;
}

interface NecklaceMaterials {
  gold: THREE.MeshStandardMaterial;
  platinum: THREE.MeshStandardMaterial;
  diamond: THREE.MeshPhysicalMaterial;
  emerald: THREE.MeshPhysicalMaterial;
  pearl: THREE.MeshPhysicalMaterial;
}

let cachedMats: NecklaceMaterials | null = null;

function getMaterials(): NecklaceMaterials {
  if (cachedMats) return cachedMats;

  const gold = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f3ca6b"),
    metalness: 0.98,
    roughness: 0.10,
    envMapIntensity: 2.25,
  });

  const platinum = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eef2f8"),
    metalness: 0.98,
    roughness: 0.09,
    envMapIntensity: 2.35,
  });

  const diamond = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#f7fbff"),
    metalness: 0.16,
    roughness: 0.015,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    reflectivity: 1.0,
    specularIntensity: 1.0,
    ior: 2.417,
    iridescence: 0.65,
    iridescenceIOR: 1.8,
    flatShading: true,
    emissive: new THREE.Color("#d0e4ff"),
    emissiveIntensity: 0.2,
    envMapIntensity: 3.5,
  });

  const emerald = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#2e7d47"),
    metalness: 0.14,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    specularIntensity: 1.0,
    ior: 1.58,
    flatShading: true,
    emissive: new THREE.Color("#10361b"),
    emissiveIntensity: 0.28,
    envMapIntensity: 2.9,
  });

  const pearl = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#faf4ec"),
    metalness: 0.06,
    roughness: 0.13,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
    iridescence: 0.68,
    iridescenceIOR: 1.38,
    sheen: 0.45,
    sheenColor: new THREE.Color("#fff3e2"),
    envMapIntensity: 1.55,
  });

  cachedMats = { gold, platinum, diamond, emerald, pearl };
  return cachedMats;
}

function createBrilliantStone(radius: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const crownH = radius * 0.36;
  const tableR = radius * 0.56;
  const pavilionH = radius * 0.85;

  const crownGeo = new THREE.CylinderGeometry(tableR, radius, crownH, 8, 1);
  crownGeo.rotateX(Math.PI / 2);
  crownGeo.translate(0, 0, crownH * 0.5);
  const crown = new THREE.Mesh(crownGeo, mat);

  const pavGeo = new THREE.ConeGeometry(radius, pavilionH, 8, 1);
  pavGeo.rotateX(-Math.PI / 2);
  pavGeo.translate(0, 0, -pavilionH * 0.5);
  const pav = new THREE.Mesh(pavGeo, mat);

  g.add(crown, pav);
  if (radius >= 0.03) {
    const glint = createDiamondSparkle(radius * 2.4, 0.72);
    glint.position.set(radius * 0.2, radius * 0.2, crownH * 1.1);
    g.add(glint);
  }
  return g;
}

/**
 * Computes a 3D parabolic-elliptical chain curve that wraps around the neck
 * (front drops down to y = -dropDepth, back curves around z = -neckRadius).
 */
function createChainCurve(
  rx = 0.52,
  rz = 0.48,
  dropY = 0.42
): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    // t=0 is front center (+Z), t=PI is back of neck (-Z)
    const x = Math.sin(t) * rx;
    const z = Math.cos(t) * rz - 0.14;
    const frontFactor = (Math.cos(t) + 1) * 0.5; // 1 at front, 0 at back
    const y = -Math.pow(frontFactor, 1.35) * dropY + 0.12;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return new THREE.CatmullRomCurve3(pts, true);
}

function buildChainTube(
  curve: THREE.CatmullRomCurve3,
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const geo = new THREE.TubeGeometry(curve, 96, radius, 12, true);
  return new THREE.Mesh(geo, mat);
}

function buildSolitairePendant(): BuiltNecklace {
  const m = getMaterials();
  const root = new THREE.Group();

  const curve = createChainCurve(0.5, 0.46, 0.42);
  root.add(buildChainTube(curve, 0.011, m.gold));

  const frontPt = curve.getPoint(0);
  const pendant = new THREE.Group();
  pendant.position.copy(frontPt);

  // Sculpted bail
  const bail = new THREE.Mesh(
    new THREE.TorusGeometry(0.028, 0.008, 12, 24),
    m.gold
  );
  bail.rotation.y = Math.PI / 2;
  bail.position.y = -0.02;
  pendant.add(bail);

  // 4-prong basket + brilliant diamond
  const stoneGroup = new THREE.Group();
  stoneGroup.position.set(0, -0.088, 0.012);
  const basket = new THREE.Mesh(
    new THREE.TorusGeometry(0.056, 0.009, 10, 24),
    m.gold
  );
  stoneGroup.add(basket);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const prong = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.009, 0.045, 8),
      m.gold
    );
    prong.rotation.x = Math.PI / 2;
    prong.position.set(Math.cos(a) * 0.056, Math.sin(a) * 0.056, 0.01);
    stoneGroup.add(prong);
  }

  stoneGroup.add(createBrilliantStone(0.058, m.diamond));
  pendant.add(stoneGroup);
  root.add(pendant);

  return { root };
}

function buildEmeraldHaloNecklace(): BuiltNecklace {
  const m = getMaterials();
  const root = new THREE.Group();

  const curve = createChainCurve(0.51, 0.46, 0.4);
  root.add(buildChainTube(curve, 0.012, m.gold));

  const frontPt = curve.getPoint(0);
  const pendant = new THREE.Group();
  pendant.position.copy(frontPt);

  const bail = new THREE.Mesh(
    new THREE.TorusGeometry(0.03, 0.009, 12, 24),
    m.gold
  );
  bail.rotation.y = Math.PI / 2;
  bail.position.y = -0.02;
  pendant.add(bail);

  const drop = new THREE.Group();
  drop.position.set(0, -0.115, 0.015);

  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.072, 0.011, 14, 32),
    m.gold
  );
  bezel.scale.set(0.84, 1.18, 1);
  drop.add(bezel);

  const centerGem = createBrilliantStone(0.062, m.emerald);
  centerGem.scale.set(0.84, 1.18, 0.9);
  drop.add(centerGem);

  const haloCount = 16;
  for (let i = 0; i < haloCount; i++) {
    const a = (i / haloCount) * Math.PI * 2;
    const accent = createBrilliantStone(0.016, m.diamond);
    accent.position.set(
      Math.cos(a) * 0.078 * 0.84,
      Math.sin(a) * 0.078 * 1.18,
      0.01
    );
    drop.add(accent);
  }

  pendant.add(drop);
  root.add(pendant);
  return { root };
}

function buildPearlStrand(): BuiltNecklace {
  const m = getMaterials();
  const root = new THREE.Group();

  const curve = createChainCurve(0.49, 0.45, 0.34);
  const pearlCount = 34;
  for (let i = 0; i < pearlCount; i++) {
    const t = i / pearlCount;
    const pt = curve.getPointAt(t);
    const frontFactor = (Math.cos(t * Math.PI * 2) + 1) * 0.5;
    const radius = 0.025 + frontFactor * 0.016;
    const pearl = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 20, 16),
      m.pearl
    );
    pearl.position.copy(pt);
    root.add(pearl);
  }

  // Gold clasp at the back
  const clasp = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 14, 12),
    m.gold
  );
  clasp.position.copy(curve.getPointAt(0.5));
  root.add(clasp);

  return { root };
}

function buildTennisCollar(): BuiltNecklace {
  const m = getMaterials();
  const root = new THREE.Group();

  const curve = createChainCurve(0.5, 0.46, 0.35);
  root.add(buildChainTube(curve, 0.01, m.platinum));

  const stoneCount = 42;
  for (let i = 0; i < stoneCount; i++) {
    const t = i / stoneCount;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t);
    const frontFactor = (Math.cos(t * Math.PI * 2) + 1) * 0.5;
    const r = 0.018 + frontFactor * 0.015;

    const link = new THREE.Group();
    link.position.copy(pt);
    // Point stone outward from center of neck
    const outward = new THREE.Vector3(pt.x, 0, pt.z + 0.14).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      outward
    );
    link.quaternion.copy(q);

    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.96, r * 0.18, 8, 16),
      m.platinum
    );
    link.add(bezel);
    link.add(createBrilliantStone(r, m.diamond));
    void tangent;
    root.add(link);
  }

  return { root };
}

/**
 * Builds a curved 2.5D studio-lit relief mesh from /jewellery/jwe1.webp
 * with automatic near-white/light background keying so it blends cleanly on webcam.
 */
function buildHeritageKundan(): BuiltNecklace {
  const root = new THREE.Group();

  // Curved cylindrical arc so the 2.5D necklace wraps naturally around the collarbone
  const geo = new THREE.CylinderGeometry(
    0.55,
    0.55,
    0.66,
    36,
    1,
    true,
    -Math.PI * 0.34,
    Math.PI * 0.68
  );
  geo.translate(0, -0.25, -0.18);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.12,
    roughness: 0.32,
    metalness: 0.45,
    envMapIntensity: 1.4,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  root.add(mesh);

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = "/jewellery/drive/BWP14.png";
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || 512;
    c.height = img.naturalHeight || 512;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const frame = ctx.getImageData(0, 0, c.width, c.height);
    const d = frame.data;
    // Key out bright studio white/grey backdrop if image lacks alpha
    let hasTransparency = false;
    for (let i = 3; i < d.length; i += 64) {
      if (d[i] < 245) {
        hasTransparency = true;
        break;
      }
    }
    if (!hasTransparency) {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum > 232 && sat < 24) {
          d[i + 3] = 0;
        } else if (lum > 212 && sat < 22) {
          d[i + 3] = Math.round(((232 - lum) / 20) * 255);
        }
      }
      ctx.putImageData(frame, 0, 0);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    mat.map = tex;
    mat.needsUpdate = true;
  };

  return { root };
}

export function buildNecklaceById(id: NecklaceId): BuiltNecklace {
  switch (id) {
    case "diamond-solitaire-pendant":
      return buildSolitairePendant();
    case "emerald-halo-necklace":
      return buildEmeraldHaloNecklace();
    case "pearl-strand":
      return buildPearlStrand();
    case "tennis-collar":
      return buildTennisCollar();
    case "heritage-kundan":
      return buildHeritageKundan();
  }
}

/**
 * Renders circular studio-lit 3D thumbnails for every necklace in the carousel.
 */
export function renderNecklaceThumbnails(
  specs: NecklaceSpec[] = NECKLACE_CATALOG
): Record<string, string> {
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(size, size, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;

  const scene = new THREE.Scene();
  const envTex = createJewelryStudioEnvironment(renderer);
  scene.environment = envTex;

  const key = new THREE.DirectionalLight(0xfff5e4, 2.4);
  key.position.set(2, 4, 5);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xeaf1ff, 1.4);
  fill.position.set(-3, 1, 4);
  scene.add(fill);

  scene.add(new THREE.AmbientLight(0xffffff, 0.7));

  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  cam.position.set(0, 0.05, 2.15);
  cam.lookAt(0, -0.1, 0);

  const out: Record<string, string> = {};

  for (const spec of specs) {
    if (spec.id === "heritage-kundan") {
      out[spec.id] = "/jewellery/drive/BWP14.png";
      continue;
    }
    const built = buildNecklaceById(spec.id);
    const holder = new THREE.Group();
    holder.add(built.root);
    holder.position.set(0, spec.thumbOffsetY, 0);
    holder.rotation.set(0.28, 0.18, 0);
    holder.scale.setScalar(spec.thumbZoom);
    scene.add(holder);

    renderer.clear();
    renderer.render(scene, cam);
    out[spec.id] = canvas.toDataURL("image/png");
    scene.remove(holder);
  }

  envTex.dispose();
  renderer.dispose();
  return out;
}
