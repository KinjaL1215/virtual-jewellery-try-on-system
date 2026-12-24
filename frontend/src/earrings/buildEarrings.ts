import * as THREE from "three";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";
import { createDiamondSparkle } from "../utils/diamondSparkle";
import { EARRING_CATALOG, type EarringId, type EarringSpec } from "./catalog";

export interface BuiltEarring {
  /** Root placed directly at the earlobe piercing point. Origin (0,0,0) = piercing point. */
  root: THREE.Group;
  /** Top fixture (huggie/hook/stud) that follows ear orientation. */
  fixture: THREE.Group;
  /** Articulated hanging drop that hangs straight down under gravity + damped pendulum swing. */
  drop: THREE.Group;
  /** Optional secondary dangling fringe drops (e.g., evil-eye chandelier bars/charms). */
  secondaryDrops: THREE.Group[];
}

interface SharedMaterials {
  gold: THREE.MeshStandardMaterial;
  goldWarm: THREE.MeshStandardMaterial;
  pearl: THREE.MeshPhysicalMaterial;
  diamond: THREE.MeshPhysicalMaterial;
  emerald: THREE.MeshPhysicalMaterial;
  enamelNavy: THREE.MeshPhysicalMaterial;
  enamelWhite: THREE.MeshPhysicalMaterial;
  enamelBlack: THREE.MeshPhysicalMaterial;
  sapphire: THREE.MeshPhysicalMaterial;
}

let cachedMaterials: SharedMaterials | null = null;

function getMaterials(): SharedMaterials {
  if (cachedMaterials) return cachedMaterials;

  const gold = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f3ca6b"),
    metalness: 0.98,
    roughness: 0.10,
    envMapIntensity: 2.25,
  });

  const goldWarm = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#dfa948"),
    metalness: 0.97,
    roughness: 0.16,
    envMapIntensity: 2.0,
  });

  const pearl = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#faf4ec"),
    metalness: 0.06,
    roughness: 0.14,
    clearcoat: 0.95,
    clearcoatRoughness: 0.12,
    iridescence: 0.65,
    iridescenceIOR: 1.38,
    sheen: 0.45,
    sheenColor: new THREE.Color("#fff3e2"),
    envMapIntensity: 1.45,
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
    envMapIntensity: 3.4,
  });

  const emerald = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#4f7a38"),
    metalness: 0.14,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    specularIntensity: 1.0,
    ior: 1.58,
    emissive: new THREE.Color("#1f3a12"),
    emissiveIntensity: 0.28,
    envMapIntensity: 2.8,
  });

  const enamelNavy = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#0e1f4d"),
    metalness: 0.1,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.8,
  });

  const enamelWhite = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#f7f6f2"),
    metalness: 0.02,
    roughness: 0.14,
    clearcoat: 0.85,
    envMapIntensity: 1.2,
  });

  const enamelBlack = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#09090d"),
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });

  const sapphire = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#295bb8"),
    metalness: 0.15,
    roughness: 0.07,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    emissive: new THREE.Color("#0f2a68"),
    emissiveIntensity: 0.35,
    envMapIntensity: 2.1,
  });

  cachedMaterials = {
    gold,
    goldWarm,
    pearl,
    diamond,
    emerald,
    enamelNavy,
    enamelWhite,
    enamelBlack,
    sapphire,
  };
  return cachedMaterials;
}

/**
 * Generates a high-contrast studio PMREM environment map for lifelike gold, pearl, and gemstone reflections.
 */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  return createJewelryStudioEnvironment(renderer);
}

/** Helper to create a multi-faceted brilliant-cut diamond (crown + pavilion) */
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
  if (radius >= 0.045) {
    const glint = createDiamondSparkle(radius * 2.2, 0.62);
    glint.position.set(radius * 0.24, radius * 0.22, crownH * 1.05);
    g.add(glint);
  }
  return g;
}

/** Helper to create a teardrop shape centered around (0, 0) pointing up */
function createTeardropShape(width: number, height: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = width / 2;
  s.moveTo(0, height * 0.54);
  s.bezierCurveTo(hw * 0.35, height * 0.3, hw * 1.08, -height * 0.05, hw * 0.92, -height * 0.28);
  s.bezierCurveTo(hw * 0.74, -height * 0.52, hw * 0.35, -height * 0.58, 0, -height * 0.58);
  s.bezierCurveTo(-hw * 0.35, -height * 0.58, -hw * 0.74, -height * 0.52, -hw * 0.92, -height * 0.28);
  s.bezierCurveTo(-hw * 1.08, -height * 0.05, -hw * 0.35, height * 0.3, 0, height * 0.54);
  return s;
}

/** Helper to sample points along a teardrop perimeter for pavé halos */
function sampleTeardropPoints(width: number, height: number, count: number): THREE.Vector2[] {
  const shape = createTeardropShape(width, height);
  return shape.getSpacedPoints(count);
}

/**
 * 1. Lumière Pearl Drop Huggies (Exact match to video 00:00 – 00:04.5)
 */
function buildPearlDrop(mats: SharedMaterials): BuiltEarring {
  const root = new THREE.Group();
  const fixture = new THREE.Group();
  const drop = new THREE.Group();

  // Hinged gold huggie hoop wrapping forward/back around earlobe
  const hoopGeo = new THREE.TorusGeometry(0.16, 0.044, 18, 36);
  const hoop = new THREE.Mesh(hoopGeo, mats.gold);
  hoop.rotation.y = Math.PI / 2;
  hoop.position.set(0, -0.05, 0.02);
  fixture.add(hoop);

  // Subtle row of front micro-pavé sparkles along the huggie front edge
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.36;
    const gem = createBrilliantStone(0.024, mats.diamond);
    gem.position.set(0, -0.05 - Math.sin(a) * 0.165, 0.02 + Math.cos(a) * 0.18);
    fixture.add(gem);
  }

  // Hinge pivot right beneath the huggie hoop
  drop.position.set(0, -0.21, 0.025);

  // Connector jump ring + tapered crystal bail
  const jumpRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.016, 12, 24), mats.gold);
  jumpRing.position.set(0, -0.03, 0);
  drop.add(jumpRing);

  const bailGeo = new THREE.CylinderGeometry(0.036, 0.058, 0.14, 14);
  const bail = new THREE.Mesh(bailGeo, mats.gold);
  bail.position.set(0, -0.11, 0);
  drop.add(bail);

  const bailGem = createBrilliantStone(0.042, mats.diamond);
  bailGem.position.set(0, -0.11, 0.048);
  drop.add(bailGem);

  // Pear/teardrop halo gallery frame
  const haloCenterY = -0.45;
  const outerShape = createTeardropShape(0.46, 0.56);
  const innerHole = createTeardropShape(0.32, 0.41);
  outerShape.holes.push(innerHole);

  const frameGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: 28,
  });
  frameGeo.translate(0, 0, -0.04);
  const frame = new THREE.Mesh(frameGeo, mats.gold);
  frame.position.set(0, haloCenterY, 0);
  drop.add(frame);

  // Sparkling pavé halo stones all around the teardrop rim (front & slight back shine)
  const pts = sampleTeardropPoints(0.39, 0.48, 16);
  pts.forEach((p, idx) => {
    if (idx === pts.length - 1) return;
    const stone = createBrilliantStone(0.036, mats.diamond);
    stone.position.set(p.x, haloCenterY + p.y, 0.055);
    drop.add(stone);

    const backRim = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), mats.goldWarm);
    backRim.position.set(p.x, haloCenterY + p.y, -0.048);
    drop.add(backRim);
  });

  // Luminous pearl teardrop cabochon nestled inside the halo
  const pearlGeo = new THREE.SphereGeometry(0.145, 32, 32);
  pearlGeo.scale(0.96, 1.12, 0.86);
  const pearlMesh = new THREE.Mesh(pearlGeo, mats.pearl);
  pearlMesh.position.set(0, haloCenterY - 0.045, 0.01);
  drop.add(pearlMesh);

  // Top gold cap over pearl
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.09, 14), mats.gold);
  cap.position.set(0, haloCenterY + 0.135, 0.008);
  drop.add(cap);

  root.add(fixture);
  root.add(drop);
  return { root, fixture, drop, secondaryDrops: [] };
}

/**
 * 2. Aurelia Evil-Eye Boho Chandeliers (Exact match to video 00:05.0 – 00:09.0)
 */
function buildEvilEyeChandelier(mats: SharedMaterials): BuiltEarring {
  const root = new THREE.Group();
  const fixture = new THREE.Group();
  const drop = new THREE.Group();
  const secondaryDrops: THREE.Group[] = [];

  // Slender sculpted gold fishhook wire passing through earlobe
  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, -0.14),
    new THREE.Vector3(0, 0.13, -0.07),
    new THREE.Vector3(0, 0.14, 0.02),
    new THREE.Vector3(0, 0.02, 0.055),
    new THREE.Vector3(0, -0.14, 0.03),
  ]);
  const hookGeo = new THREE.TubeGeometry(hookCurve, 24, 0.018, 10, false);
  const hook = new THREE.Mesh(hookGeo, mats.gold);
  fixture.add(hook);

  // Small gold bead accent on the hook curve
  const hookBead = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 14), mats.gold);
  hookBead.position.set(0, -0.09, 0.038);
  fixture.add(hookBead);

  // Primary articulated drop pivot right below the hook loop
  drop.position.set(0, -0.16, 0.03);

  // Upper beaded connector ring + small gold wire stem
  const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 12, 20), mats.gold);
  topRing.position.set(0, -0.03, 0);
  drop.add(topRing);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.15, 10), mats.gold);
  stem.position.set(0, -0.12, 0);
  drop.add(stem);

  // Accent gold beads along stem
  for (let i = 0; i < 2; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), mats.gold);
    b.position.set(0, -0.175 - i * 0.055, 0);
    drop.add(b);
  }

  // Ornate teardrop outer gold filigree frame
  const centerY = -0.66;
  const outer = createTeardropShape(0.66, 0.88);
  const hole = createTeardropShape(0.51, 0.7);
  outer.holes.push(hole);

  const outerGeo = new THREE.ExtrudeGeometry(outer, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.015,
    bevelSegments: 3,
    curveSegments: 32,
  });
  outerGeo.translate(0, 0, -0.026);
  const outerFrame = new THREE.Mesh(outerGeo, mats.gold);
  outerFrame.position.set(0, centerY, 0);
  drop.add(outerFrame);

  // Subtle decorative gold milgrain beads along outer teardrop rim
  const beadPts = sampleTeardropPoints(0.63, 0.83, 18);
  beadPts.forEach((p, i) => {
    if (i === beadPts.length - 1 || i % 2 !== 0) return;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), mats.gold);
    b.position.set(p.x, centerY + p.y, 0.018);
    drop.add(b);
  });

  // Inner midnight navy enamel teardrop medallion
  const enamelShape = createTeardropShape(0.49, 0.67);
  const enamelGeo = new THREE.ExtrudeGeometry(enamelShape, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 28,
  });
  enamelGeo.translate(0, 0, -0.022);
  const enamelPlate = new THREE.Mesh(enamelGeo, mats.enamelNavy);
  enamelPlate.position.set(0, centerY - 0.01, 0);
  drop.add(enamelPlate);

  // Iconic Evil-Eye motif sculpted on both front & back faces for realism from all angles
  [-1, 1].forEach((side) => {
    const zBase = side * 0.031;

    // Gold inner almond bezel
    const almondShape = new THREE.Shape();
    almondShape.moveTo(-0.18, 0);
    almondShape.quadraticCurveTo(0, 0.14, 0.18, 0);
    almondShape.quadraticCurveTo(0, -0.14, -0.18, 0);
    const almondGeo = new THREE.ShapeGeometry(almondShape, 20);
    const whiteEye = new THREE.Mesh(almondGeo, mats.enamelWhite);
    whiteEye.position.set(0, centerY - 0.06, zBase + side * 0.002);
    if (side < 0) whiteEye.rotation.y = Math.PI;
    drop.add(whiteEye);

    // Sapphire blue iris
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.072, 24), mats.sapphire);
    iris.position.set(0, centerY - 0.06, zBase + side * 0.006);
    if (side < 0) iris.rotation.y = Math.PI;
    drop.add(iris);

    // Crisp black pupil
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.036, 20), mats.enamelBlack);
    pupil.position.set(0, centerY - 0.06, zBase + side * 0.009);
    if (side < 0) pupil.rotation.y = Math.PI;
    drop.add(pupil);

    // Tiny crystal glint above pupil
    const glint = createBrilliantStone(0.026, mats.diamond);
    glint.position.set(0, centerY + 0.11, zBase + side * 0.008);
    drop.add(glint);

    // Small golden halo dots around top eye curve
    for (let k = -2; k <= 2; k++) {
      const a = (k / 2.2) * 0.85;
      const ray = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), mats.gold);
      ray.position.set(Math.sin(a) * 0.18, centerY + 0.02 + Math.cos(a) * 0.1, zBase + side * 0.004);
      drop.add(ray);
    }
  });

  // Three articulated bottom fringe drops (exact match to video!)
  // Bottom attachment lugs on the teardrop frame
  const lugConfigs = [
    { x: -0.22, y: centerY - 0.42, type: "bar", len: 0.74 },
    { x: 0, y: centerY - 0.49, type: "charm", len: 0.64 },
    { x: 0.22, y: centerY - 0.42, type: "bar", len: 0.74 },
  ] as const;

  lugConfigs.forEach((cfg) => {
    const lug = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.012, 10, 18), mats.gold);
    lug.position.set(cfg.x, cfg.y, 0);
    drop.add(lug);

    const sub = new THREE.Group();
    sub.position.set(cfg.x, cfg.y - 0.025, 0);

    const link = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), mats.gold);
    link.position.set(0, -0.06, 0);
    sub.add(link);

    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), mats.gold);
    bead.position.set(0, -0.12, 0);
    sub.add(bead);

    if (cfg.type === "bar") {
      // Sculpted tapering flat gold bar tassel
      const barGeo = new THREE.CylinderGeometry(0.018, 0.044, cfg.len, 10);
      barGeo.scale(1.0, 1.0, 0.46);
      const bar = new THREE.Mesh(barGeo, mats.gold);
      bar.position.set(0, -0.14 - cfg.len / 2, 0);
      sub.add(bar);

      // Tiny crystal accent near tip
      const tipGem = createBrilliantStone(0.026, mats.diamond);
      tipGem.position.set(0, -0.14 - cfg.len + 0.09, 0.022);
      sub.add(tipGem);
    } else {
      // Center dangling pear-shaped enamel/crystal drop charm
      const charmShape = createTeardropShape(0.24, 0.46);
      const charmGeo = new THREE.ExtrudeGeometry(charmShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.012,
        bevelSegments: 2,
        curveSegments: 24,
      });
      charmGeo.translate(0, 0, -0.018);
      const charm = new THREE.Mesh(charmGeo, mats.gold);
      charm.position.set(0, -0.36, 0);
      sub.add(charm);

      const insetShape = createTeardropShape(0.14, 0.3);
      const insetGeo = new THREE.ExtrudeGeometry(insetShape, {
        depth: 0.048,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.005,
        bevelSegments: 1,
        curveSegments: 18,
      });
      insetGeo.translate(0, 0, -0.024);
      const inset = new THREE.Mesh(insetGeo, mats.enamelNavy);
      inset.position.set(0, -0.38, 0);
      sub.add(inset);

      const centerGem = createBrilliantStone(0.048, mats.diamond);
      centerGem.position.set(0, -0.4, 0.032);
      sub.add(centerGem);

      const centerGemBack = createBrilliantStone(0.048, mats.diamond);
      centerGemBack.position.set(0, -0.4, -0.032);
      sub.add(centerGemBack);
    }

    drop.add(sub);
    secondaryDrops.push(sub);
  });

  root.add(fixture);
  root.add(drop);
  return { root, fixture, drop, secondaryDrops };
}

/**
 * 3. Vermeil Emerald Halo Drops (Matches 3rd circular thumbnail in video)
 */
function buildEmeraldHalo(mats: SharedMaterials): BuiltEarring {
  const root = new THREE.Group();
  const fixture = new THREE.Group();
  const drop = new THREE.Group();

  // Classic curved gold huggie top
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 16, 32), mats.gold);
  hoop.rotation.y = Math.PI / 2;
  hoop.position.set(0, -0.04, 0.02);
  fixture.add(hoop);

  // Little gold stud rosette on front of huggie
  const topGem = createBrilliantStone(0.046, mats.diamond);
  topGem.position.set(0, -0.04, 0.175);
  fixture.add(topGem);

  drop.position.set(0, -0.18, 0.025);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.014, 12, 20), mats.gold);
  ring.position.set(0, -0.025, 0);
  drop.add(ring);

  const centerY = -0.37;
  // Scalloped gold leaf bezel base
  const baseShape = createTeardropShape(0.48, 0.52);
  const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 26,
  });
  baseGeo.translate(0, 0, -0.037);
  const base = new THREE.Mesh(baseGeo, mats.gold);
  base.position.set(0, centerY, 0);
  drop.add(base);

  // Center olive-emerald teardrop gemstone
  const gemShape = createTeardropShape(0.28, 0.34);
  const gemGeo = new THREE.ExtrudeGeometry(gemShape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 20,
  });
  gemGeo.translate(0, 0, -0.02);
  const gem = new THREE.Mesh(gemGeo, mats.emerald);
  gem.position.set(0, centerY - 0.01, 0.01);
  drop.add(gem);

  // Marquise cluster halo of white diamonds around the emerald
  const haloPts = sampleTeardropPoints(0.44, 0.48, 12);
  haloPts.forEach((p, i) => {
    if (i === haloPts.length - 1) return;
    const s = createBrilliantStone(0.044, mats.diamond);
    s.position.set(p.x, centerY + p.y, 0.056);
    drop.add(s);
  });

  // Top gold leaf petals flaring subtly left/right
  [-1, 1].forEach((side) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 14), mats.gold);
    leaf.scale.set(0.55, 1.35, 0.45);
    leaf.rotation.z = side * 0.62;
    leaf.position.set(side * 0.14, centerY + 0.18, 0.01);
    drop.add(leaf);

    const leafGem = createBrilliantStone(0.034, mats.diamond);
    leafGem.position.set(side * 0.14, centerY + 0.18, 0.048);
    drop.add(leafGem);
  });

  root.add(fixture);
  root.add(drop);
  return { root, fixture, drop, secondaryDrops: [] };
}

/**
 * 4. Celeste Solitaire Studs
 */
function buildDiamondSolitaire(mats: SharedMaterials): BuiltEarring {
  const root = new THREE.Group();
  const fixture = new THREE.Group();
  const drop = new THREE.Group();

  // Gold 4-prong basket sitting flush against earlobe
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.12, 16), mats.gold);
  basket.rotation.x = Math.PI / 2;
  basket.position.set(0, -0.02, 0.04);
  fixture.add(basket);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.14, 10), mats.gold);
    prong.position.set(Math.cos(a) * 0.145, -0.02 + Math.sin(a) * 0.145, 0.09);
    prong.rotation.x = Math.PI / 2;
    fixture.add(prong);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), mats.gold);
    tip.position.set(Math.cos(a) * 0.14, -0.02 + Math.sin(a) * 0.14, 0.155);
    fixture.add(tip);
  }

  // Brilliant faceted solitaire crystal
  const stoneGeo = new THREE.OctahedronGeometry(0.165, 2);
  stoneGeo.scale(1, 1, 0.65);
  const stone = new THREE.Mesh(stoneGeo, mats.diamond);
  stone.position.set(0, -0.02, 0.115);
  fixture.add(stone);

  root.add(fixture);
  root.add(drop);
  return { root, fixture, drop, secondaryDrops: [] };
}

/**
 * 5. Soleil Twisted Gold Hoops
 */
function buildTwistedHoop(mats: SharedMaterials): BuiltEarring {
  const root = new THREE.Group();
  const fixture = new THREE.Group();
  const drop = new THREE.Group();

  // Small hinged latch bar at the earlobe
  const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.16, 12), mats.gold);
  clasp.rotation.x = Math.PI / 2;
  clasp.position.set(0, 0, 0);
  fixture.add(clasp);

  drop.position.set(0, 0, 0);

  // Two intertwined gold rope strands forming a sculpted chunky hoop
  const radius = 0.42;
  const turns = 12;
  for (let strand = 0; strand < 2; strand++) {
    const pts: THREE.Vector3[] = [];
    const steps = 120;
    const phase = strand * Math.PI;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const twist = t * turns + phase;
      const tubeR = 0.044;
      const r = radius + Math.cos(twist) * tubeR;
      const x = Math.sin(twist) * tubeR;
      const y = -radius + Math.cos(t) * r;
      const z = Math.sin(t) * r;
      pts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geo = new THREE.TubeGeometry(curve, 128, 0.06, 12, true);
    const mesh = new THREE.Mesh(geo, strand === 0 ? mats.gold : mats.goldWarm);
    drop.add(mesh);
  }

  root.add(fixture);
  root.add(drop);
  return { root, fixture, drop, secondaryDrops: [] };
}

export function buildEarringById(id: EarringId): BuiltEarring {
  const mats = getMaterials();
  switch (id) {
    case "pearl-drop":
      return buildPearlDrop(mats);
    case "evil-eye-chandelier":
      return buildEvilEyeChandelier(mats);
    case "emerald-halo":
      return buildEmeraldHalo(mats);
    case "diamond-solitaire":
      return buildDiamondSolitaire(mats);
    case "twisted-hoop":
      return buildTwistedHoop(mats);
  }
}

/**
 * Renders crisp studio product thumbnails of EACH earring pair directly from the real 3D models.
 * Returns a record mapping earring ID -> PNG data URL.
 */
export function renderEarringThumbnails(
  specs: EarringSpec[] = EARRING_CATALOG
): Record<string, string> {
  const size = 256;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;

  const envTex = createStudioEnvironment(renderer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#ffffff");
  scene.environment = envTex;

  const keyLight = new THREE.DirectionalLight(0xfff7e8, 2.2);
  keyLight.position.set(2.2, 3.2, 4.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xdceaff, 1.4);
  rimLight.position.set(-2.5, 1.5, -2.5);
  scene.add(rimLight);

  const amb = new THREE.AmbientLight(0xffffff, 0.75);
  scene.add(amb);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  camera.position.set(0, 0, 5.2);

  const results: Record<string, string> = {};

  for (const spec of specs) {
    const holder = new THREE.Group();

    const left = buildEarringById(spec.id);
    const right = buildEarringById(spec.id);

    // Slight angled product photography stance so hoops & depth read clearly
    left.root.position.set(-spec.thumbPairGap / 2, 0, 0);
    left.root.rotation.set(0.08, 0.28, -0.04);

    right.root.position.set(spec.thumbPairGap / 2, 0, 0);
    right.root.rotation.set(0.08, -0.28, 0.04);

    holder.add(left.root);
    holder.add(right.root);

    // Frame vertically centered around the actual earring bounding box
    const box = new THREE.Box3().setFromObject(holder);
    const center = new THREE.Vector3();
    const dims = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(dims);
    holder.position.sub(center);

    const maxDim = Math.max(dims.x, dims.y);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.48 * (1 / spec.thumbZoom);
    camera.position.set(0, 0, Math.max(1.8, dist));
    camera.lookAt(0, 0, 0);

    scene.add(holder);
    renderer.render(scene, camera);
    results[spec.id] = renderer.domElement.toDataURL("image/png");
    scene.remove(holder);
  }

  envTex.dispose();
  renderer.dispose();
  return results;
}
