import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  METAL_FINISHES,
  type FingerMetrics,
  type MetalFinish,
  type RingDesignId,
} from "../types/ring";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";

export interface RingUpdateParams {
  metrics: FingerMetrics;
  viewportWidth: number;
  viewportHeight: number;
  manualScale: number;
}

/**
 * Three.js 3D Ring Renderer with realistic PBR lighting, metallic materials,
 * GLB/GLTF model loading, and depth-based finger-ring occlusion.
 *
 * Coordinate convention:
 * - Orthographic camera mapped 1:1 to canvas pixels (origin at center, +X right, +Y up).
 * - Ring local space:
 *     - Cylinder hole axis (finger axis) = local +Y
 *     - Center gemstone / front crown faces local +Z
 *     - Inner radius = 1.0 unit (scaled directly to detected finger half-width)
 */
export class RingRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private envTex: THREE.Texture;
  private rootGroup: THREE.Group;
  private ringAnchor: THREE.Group;
  private occluderMesh: THREE.Mesh;
  private contactShadowGroup: THREE.Group;
  private currentRingModel: THREE.Group | null = null;
  private customRingTemplate: THREE.Group | null = null;
  private metalMaterial: THREE.MeshPhysicalMaterial;
  private gemMaterial: THREE.MeshPhysicalMaterial;
  private accentGemMaterial: THREE.MeshPhysicalMaterial;
  private yellowGemMaterial: THREE.MeshPhysicalMaterial;
  private pinkGemMaterial: THREE.MeshPhysicalMaterial;
  private whiteProngMaterial: THREE.MeshPhysicalMaterial;
  private currentDesignId: RingDesignId = "BWR81";
  private currentFinish: MetalFinish = "gold";
  private width = 1;
  private height = 1;
  private gltfLoader = new GLTFLoader();
  private textureLoader = new THREE.TextureLoader();
  private photoTextures = new Map<string, THREE.Texture>();
  private activePhotoMat: THREE.MeshBasicMaterial | null = null;
  private activeSheenMat: THREE.MeshBasicMaterial | null = null;
  private activeSheenTex: THREE.CanvasTexture | null = null;
  private activeSparkles: Array<{
    sprite: THREE.Sprite;
    baseScale: number;
    phase: number;
    speed: number;
  }> = [];
  private sparkleTexture: THREE.CanvasTexture | null = null;
  private onAssetLoaded?: () => void;

  constructor(canvas: HTMLCanvasElement, onAssetLoaded?: () => void) {
    this.onAssetLoaded = onAssetLoaded;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true, // Needed for PNG snapshot export
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, true);

    this.scene = new THREE.Scene();

    // Procedural HDRI studio environment for crisp metallic & gemstone reflections
    this.envTex = createJewelryStudioEnvironment(this.renderer);
    this.scene.environment = this.envTex;

    // Orthographic camera matching pixel space so 3D ring aligns precisely with 2D landmarks
    this.camera = new THREE.OrthographicCamera(-320, 320, 240, -240, -2000, 2000);
    this.camera.position.set(0, 0, 800);
    this.camera.lookAt(0, 0, 0);

    this.setupLights();

    // Shared PBR materials
    this.metalMaterial = this.createMetalMaterial(this.currentFinish);
    this.gemMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.02,
      roughness: 0.015,
      transmission: 0.92,
      ior: 2.417, // Diamond refractive index
      dispersion: 0.044,
      thickness: 0.9,
      specularIntensity: 1.0,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.25,
      attenuationColor: new THREE.Color(0xf4f8ff),
      attenuationDistance: 1.6,
    });
    this.accentGemMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.03,
      roughness: 0.03,
      transmission: 0.86,
      ior: 2.417,
      dispersion: 0.036,
      thickness: 0.45,
      specularIntensity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.1,
    });
    // Fancy canary yellow radiant diamond (matches image.png)
    this.yellowGemMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xf7e06d,
      metalness: 0.12,
      roughness: 0.03,
      transmission: 0.72,
      ior: 2.417,
      thickness: 1.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.5,
      attenuationColor: new THREE.Color(0xe6be2e),
      attenuationDistance: 0.9,
      emissive: new THREE.Color(0x524008),
      emissiveIntensity: 0.28,
    });
    // Fancy peach/pink radiant diamond (matches image copy.png)
    this.pinkGemMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xf7a48e,
      metalness: 0.12,
      roughness: 0.03,
      transmission: 0.74,
      ior: 2.417,
      thickness: 1.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.5,
      attenuationColor: new THREE.Color(0xe3725b),
      attenuationDistance: 0.95,
      emissive: new THREE.Color(0x592218),
      emissiveIntensity: 0.26,
    });
    // White-gold / platinum prong material for white side diamonds
    this.whiteProngMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xdce0e5,
      metalness: 0.96,
      roughness: 0.15,
      clearcoat: 0.25,
      envMapIntensity: 1.6,
    });

    this.rootGroup = new THREE.Group();
    this.rootGroup.visible = false;
    this.scene.add(this.rootGroup);

    // Depth-writing invisible cylinder matching the finger.
    // Rendered first (renderOrder = 0) so the back half of the ring is occluded by the finger.
    const occluderGeo = new THREE.CylinderGeometry(1.0, 1.0, 6.2, 48, 1, false);
    const occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    this.occluderMesh = new THREE.Mesh(occluderGeo, occluderMat);
    this.occluderMesh.renderOrder = 0;
    this.rootGroup.add(this.occluderMesh);

    // Subtle soft dark contact band under the ring to ground it against the skin
    this.contactShadowGroup = this.createContactShadow();
    this.contactShadowGroup.renderOrder = 1;
    this.rootGroup.add(this.contactShadowGroup);

    // Ring anchor rotates around the finger and renders after occluder
    this.ringAnchor = new THREE.Group();
    this.ringAnchor.renderOrder = 2;
    this.rootGroup.add(this.ringAnchor);

    this.setDesign(this.currentDesignId);
  }

  private setupLights(): void {
    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.2);
    keyLight.position.set(220, 320, 500);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdce8ff, 1.0);
    fillLight.position.set(-280, -120, 380);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.25);
    rimLight.position.set(0, 220, -280);
    this.scene.add(rimLight);
  }

  private createMetalMaterial(finish: MetalFinish): THREE.MeshPhysicalMaterial {
    const spec = METAL_FINISHES[finish];
    return new THREE.MeshPhysicalMaterial({
      color: spec.color,
      metalness: spec.metalness,
      roughness: spec.roughness,
      clearcoat: spec.clearcoat,
      clearcoatRoughness: 0.08,
      envMapIntensity: spec.envMapIntensity,
    });
  }

  private createContactShadow(): THREE.Group {
    const group = new THREE.Group();
    // Use a softly feathered vertical gradient so there are NEVER hard dark edges on the skin
    const gradCanvas = document.createElement("canvas");
    gradCanvas.width = 4;
    gradCanvas.height = 64;
    const gctx = gradCanvas.getContext("2d");
    if (gctx) {
      const grad = gctx.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0.0, "rgba(0,0,0,0)");
      grad.addColorStop(0.28, "rgba(26,14,8,0.10)");
      grad.addColorStop(0.5, "rgba(26,14,8,0.16)");
      grad.addColorStop(0.72, "rgba(26,14,8,0.10)");
      grad.addColorStop(1.0, "rgba(0,0,0,0)");
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 4, 64);
    }
    const shadowTex = new THREE.CanvasTexture(gradCanvas);
    const shadowGeo = new THREE.CylinderGeometry(1.012, 1.012, 0.48, 48, 1, true);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(shadowGeo, shadowMat);
    mesh.renderOrder = 1;
    group.add(mesh);
    return group;
  }

  /**
   * Builds a smooth comfort-fit ring shank with inner radius = 1.0 along the Y axis.
   */
  private buildComfortBand(
    bandHalfHeight: number,
    thickness: number,
    segments = 72
  ): THREE.Mesh {
    const innerR = 1.015;
    const outerR = innerR + thickness;

    // 2D cross-section profile revolved around Y axis
    const pts: THREE.Vector2[] = [];
    const profileSteps = 16;
    for (let i = 0; i <= profileSteps; i++) {
      const t = (i / profileSteps) * Math.PI * 2;
      // Slightly flattened inner wall (comfort fit) + domed outer face
      const rNorm = Math.cos(t);
      const yNorm = Math.sin(t);
      const r =
        rNorm >= 0
          ? innerR + thickness * 0.42 + thickness * 0.58 * rNorm
          : innerR + thickness * 0.42 + thickness * 0.42 * rNorm;
      const y = yNorm * bandHalfHeight;
      pts.push(new THREE.Vector2(r, y));
    }

    const geo = new THREE.LatheGeometry(pts, segments);
    const mesh = new THREE.Mesh(geo, this.metalMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    void outerR;
    return mesh;
  }

  /**
   * Builds a multi-faceted brilliant-cut gemstone pointing along +Y.
   */

  /**
   * Builds a faceted brilliant-cut gemstone with a table, crown,
   * girdle, pavilion and culet.
   */
  private buildBrilliantDiamond(
    radius: number,
    material: THREE.Material = this.gemMaterial
  ): THREE.Group {
    const group = new THREE.Group();

    const segments = 16;
    const tableSegments = 8;

    const crownHeight = radius * 0.34;
    const pavilionHeight = radius * 0.82;
    const tableRadius = radius * 0.52;
    const lowerRadius = radius * 0.38;

    const positions: number[] = [];

    const addTriangle = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      c: THREE.Vector3
    ) => {
      positions.push(
        a.x, a.y, a.z,
        b.x, b.y, b.z,
        c.x, c.y, c.z
      );
    };

    const makeRing = (
      r: number,
      y: number,
      count: number,
      offset = 0
    ): THREE.Vector3[] => {
      return Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + offset;
        return new THREE.Vector3(
          Math.cos(angle) * r,
          y,
          Math.sin(angle) * r
        );
      });
    };

    // Diamond geometry rings
    const girdle = makeRing(radius, 0, segments);
    const table = makeRing(
      tableRadius,
      crownHeight,
      tableSegments
    );
    const lowerGirdle = makeRing(
      lowerRadius,
      -radius * 0.35,
      tableSegments,
      Math.PI / 8
    );

    const tableCenter = new THREE.Vector3(0, crownHeight, 0);
    const culet = new THREE.Vector3(0, -pavilionHeight, 0);

    // Flat table facets
    for (let i = 0; i < tableSegments; i++) {
      addTriangle(
        tableCenter,
        table[i],
        table[(i + 1) % tableSegments]
      );
    }

    // Crown facets
    for (let i = 0; i < tableSegments; i++) {
      const j = i * 2;
      const next = (j + 1) % segments;
      const nextNext = (j + 2) % segments;

      addTriangle(table[i], girdle[j], girdle[next]);
      addTriangle(
        table[i],
        girdle[next],
        table[(i + 1) % tableSegments]
      );
      addTriangle(
        table[(i + 1) % tableSegments],
        girdle[next],
        girdle[nextNext]
      );
    }

    // Pavilion facets
    for (let i = 0; i < tableSegments; i++) {
      const j = i * 2;
      const next = (j + 1) % segments;
      const nextNext = (j + 2) % segments;

      const lower = lowerGirdle[i];
      const lowerNext = lowerGirdle[(i + 1) % tableSegments];

      addTriangle(girdle[j], lower, girdle[next]);
      addTriangle(girdle[next], lower, lowerNext);
      addTriangle(girdle[next], lowerNext, girdle[nextNext]);

      addTriangle(lower, culet, lowerNext);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    geometry.computeVertexNormals();

    const diamond = new THREE.Mesh(geometry, material);
    diamond.renderOrder = 3;
    diamond.castShadow = true;

    group.add(diamond);

    return group;
  }

  /**
   * Builds a 6-prong basket setting facing +Z at outer ring surface.
   */
  private buildProngSetting(gemRadius: number, prongCount = 6): THREE.Group {
    const setting = new THREE.Group();

    const baseGeo = new THREE.TorusGeometry(gemRadius * 0.72, gemRadius * 0.14, 12, 24);
    baseGeo.rotateX(Math.PI / 2);
    const base = new THREE.Mesh(baseGeo, this.metalMaterial);
    base.position.y = -gemRadius * 0.25;
    base.renderOrder = 2;
    setting.add(base);

    const prongGeo = new THREE.CylinderGeometry(
      gemRadius * 0.1,
      gemRadius * 0.13,
      gemRadius * 1.15,
      10
    );

    for (let i = 0; i < prongCount; i++) {
      const a = (i / prongCount) * Math.PI * 2;
      const prong = new THREE.Mesh(prongGeo, this.metalMaterial);
      const r = gemRadius * 0.92;
      prong.position.set(
        Math.cos(a) * r,
        gemRadius * 0.08,
        Math.sin(a) * r
      );
      prong.lookAt(0, gemRadius * 0.85, 0);
      prong.rotateX(Math.PI / 2);
      prong.renderOrder = 2;
      setting.add(prong);

      // Tiny claw tip
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(gemRadius * 0.11, 10, 10),
        this.metalMaterial
      );
      tip.position.set(
        Math.cos(a) * gemRadius * 0.84,
        gemRadius * 0.36,
        Math.sin(a) * gemRadius * 0.84
      );
      tip.renderOrder = 3;
      setting.add(tip);
    }

    return setting;
  }

  /**
   * Builds a rectangular radiant-cut diamond with chamfered corners pointing along +Z.
   */
  private buildRadiantDiamond(
    width: number,
    height: number,
    depth: number,
    material: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const hw = width * 0.5;
    const hh = height * 0.5;
    const c = Math.min(width, height) * 0.16; // chamfered radiant corners

    const shape = new THREE.Shape();
    shape.moveTo(-hw + c, -hh);
    shape.lineTo(hw - c, -hh);
    shape.lineTo(hw, -hh + c);
    shape.lineTo(hw, hh - c);
    shape.lineTo(hw - c, hh);
    shape.lineTo(-hw + c, hh);
    shape.lineTo(-hw, hh - c);
    shape.lineTo(-hw, -hh + c);
    shape.closePath();

    const crownGeo = new THREE.ExtrudeGeometry(shape, {
      depth: depth * 0.42,
      bevelEnabled: true,
      bevelThickness: depth * 0.16,
      bevelSize: width * 0.08,
      bevelSegments: 2,
    });
    crownGeo.center();
    const crown = new THREE.Mesh(crownGeo, material);
    crown.position.z = depth * 0.12;
    crown.renderOrder = 3;
    g.add(crown);

    // Internal crushed-ice radiant sparkle layer
    const innerGeo = new THREE.BoxGeometry(width * 0.72, height * 0.74, depth * 0.25);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(innerGeo, flashMat);
    inner.position.z = depth * 0.16;
    inner.rotation.z = Math.PI / 4;
    inner.scale.set(0.65, 0.95, 1);
    inner.renderOrder = 4;
    g.add(inner);

    // 4 claw prongs gripping the radiant corners
    const prongGeo = new THREE.SphereGeometry(Math.min(width, height) * 0.11, 12, 12);
    const cornerOffsets: Array<[number, number]> = [
      [-hw * 0.88, -hh * 0.86],
      [hw * 0.88, -hh * 0.86],
      [hw * 0.88, hh * 0.86],
      [-hw * 0.88, hh * 0.86],
    ];
    for (const [cx, cy] of cornerOffsets) {
      const claw = new THREE.Mesh(prongGeo, this.metalMaterial);
      claw.scale.set(0.95, 1.35, 1.25);
      claw.position.set(cx, cy, depth * 0.28);
      claw.renderOrder = 4;
      g.add(claw);
    }

    return g;
  }

  /**
   * Builds a pear-shaped / teardrop diamond pointing along +X (mirror for -X).
   */
  private buildPearDiamond(
    length: number,
    width: number,
    depth: number,
    direction: 1 | -1,
    material: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const shape = new THREE.Shape();
    const hw = width * 0.5;
    // Rounded belly near 0, pointed tip at direction * length
    shape.moveTo(0, hw);
    shape.bezierCurveTo(
      direction * length * 0.42,
      hw * 0.98,
      direction * length * 0.78,
      hw * 0.34,
      direction * length,
      0
    );
    shape.bezierCurveTo(
      direction * length * 0.78,
      -hw * 0.34,
      direction * length * 0.42,
      -hw * 0.98,
      0,
      -hw
    );
    shape.bezierCurveTo(
      -direction * length * 0.28,
      -hw * 0.82,
      -direction * length * 0.28,
      hw * 0.82,
      0,
      hw
    );

    const pearGeo = new THREE.ExtrudeGeometry(shape, {
      depth: depth * 0.38,
      bevelEnabled: true,
      bevelThickness: depth * 0.14,
      bevelSize: width * 0.07,
      bevelSegments: 2,
    });
    pearGeo.translate(-direction * length * 0.32, 0, -depth * 0.19);
    const mesh = new THREE.Mesh(pearGeo, material);
    mesh.renderOrder = 3;
    g.add(mesh);

    // Subtle sparkle glint
    const glint = new THREE.Mesh(
      new THREE.OctahedronGeometry(width * 0.24, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glint.position.set(direction * length * 0.08, 0, depth * 0.26);
    glint.renderOrder = 4;
    g.add(glint);

    // Gold tip claw cap at the pointed end of the pear
    const tipCap = new THREE.Mesh(
      new THREE.SphereGeometry(width * 0.095, 10, 10),
      this.metalMaterial
    );
    tipCap.position.set(direction * length * 0.68, 0, depth * 0.16);
    tipCap.renderOrder = 4;
    g.add(tipCap);

    return g;
  }

  private getSparkleTexture(): THREE.CanvasTexture {
    if (this.sparkleTexture) return this.sparkleTexture;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    if (ctx) {
      const cx = 64;
      const cy = 64;
      // Soft radial diamond glow
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 52);
      glow.addColorStop(0, "rgba(255, 255, 255, 1)");
      glow.addColorStop(0.18, "rgba(255, 252, 240, 0.85)");
      glow.addColorStop(0.45, "rgba(230, 242, 255, 0.25)");
      glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 128, 128);

      // Sharp 4-point star rays for authentic diamond fire
      ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
      for (const angle of [0, Math.PI / 2]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, -60);
        ctx.quadraticCurveTo(4, -4, 60, 0);
        ctx.quadraticCurveTo(4, 4, 0, 60);
        ctx.quadraticCurveTo(-4, 4, -60, 0);
        ctx.quadraticCurveTo(-4, -4, 0, -60);
        ctx.fill();
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.sparkleTexture = tex;
    return tex;
  }

  private createSheenTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 256, 64);
      grad.addColorStop(0.0, "rgba(255,255,255,0)");
      grad.addColorStop(0.38, "rgba(255,255,255,0)");
      grad.addColorStop(0.5, "rgba(255,252,240,0.22)");
      grad.addColorStop(0.62, "rgba(255,255,255,0)");
      grad.addColorStop(1.0, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  /**
   * Builds a photorealistic curved crown mesh from a transparent studio ring PNG,
   * paired with a real 3D metal band that wraps around the occluded finger cylinder.
   */
  private buildPhotoCrownDesign(
    imageUrl: string,
    aspectRatio: number,
    arcSpanRad: number,
    crownRadius: number,
    bandHalfHeight: number,
    bandThickness: number
  ): THREE.Group {
    const group = new THREE.Group();
    this.activeSparkles = [];
    this.activeSheenMat = null;

    // Real 3D comfort-fit band that curves behind the finger occluder
    group.add(this.buildComfortBand(bandHalfHeight, bandThickness));

    // Gently curved cylindrical arc on the front (+Z) of the band holding the real photo cutout
    const arcWidth = crownRadius * arcSpanRad;
    const crownHeight = arcWidth / aspectRatio;
    const thetaStart = -arcSpanRad * 0.5;
    const shellGeo = new THREE.CylinderGeometry(
      crownRadius,
      crownRadius,
      crownHeight,
      40,
      1,
      true,
      thetaStart,
      arcSpanRad
    );
    // Notice CylinderGeometry puts theta=0 at +Z, which matches our front-crown convention!

    let texture = this.photoTextures.get(imageUrl);
    if (!texture) {
      texture = this.textureLoader.load(imageUrl, () => {
        if (this.onAssetLoaded) this.onAssetLoaded();
      });
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      this.photoTextures.set(imageUrl, texture);
    }

    // Soft shape-matched shadow using the ring cutout's own alpha channel (zero rectangular box!)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: texture,
      color: 0x24140a,
      transparent: true,
      opacity: 0.12,
      alphaTest: 0.1,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const shadowShell = new THREE.Mesh(shellGeo.clone(), shadowMat);
    shadowShell.scale.set(0.985, 0.99, 0.985);
    shadowShell.position.y = -0.025;
    shadowShell.renderOrder = 3;
    group.add(shadowShell);

    // toneMapped: false keeps the exact studio photo colors, brilliance, and sparkle
    const photoMat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.06,
      toneMapped: false,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    this.activePhotoMat = photoMat;
    const photoMesh = new THREE.Mesh(shellGeo, photoMat);
    photoMesh.renderOrder = 4;
    group.add(photoMesh);

    // Masked specular sheen sweep masked by the ring's alpha so light glides across diamonds & gold
    if (!this.activeSheenTex) {
      this.activeSheenTex = this.createSheenTexture();
    }
    const sheenMat = new THREE.MeshBasicMaterial({
      map: this.activeSheenTex,
      alphaMap: texture,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.FrontSide,
    });
    this.activeSheenMat = sheenMat;
    const sheenMesh = new THREE.Mesh(shellGeo.clone(), sheenMat);
    sheenMesh.scale.setScalar(1.003);
    sheenMesh.renderOrder = 5;
    group.add(sheenMesh);

    // 4-point diamond star glints over the crown gemstones that twinkle with movement
    const sparkleTex = this.getSparkleTexture();
    const sparkleSpots: Array<[number, number, number, number, number]> = [
      [0, crownHeight * 0.06, crownRadius + 0.04, 0.44, 0.0],
      [-arcWidth * 0.22, crownHeight * 0.14, crownRadius * 0.97, 0.30, 1.4],
      [arcWidth * 0.24, -crownHeight * 0.08, crownRadius * 0.97, 0.32, 2.7],
      [-arcWidth * 0.08, -crownHeight * 0.18, crownRadius + 0.02, 0.26, 4.1],
    ];
    for (const [sx, sy, sz, baseScale, phase] of sparkleSpots) {
      const sMat = new THREE.SpriteMaterial({
        map: sparkleTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.position.set(sx, sy, sz);
      sprite.scale.setScalar(baseScale);
      sprite.renderOrder = 6;
      group.add(sprite);
      this.activeSparkles.push({
        sprite,
        baseScale,
        phase,
        speed: 0.0032 + phase * 0.0004,
      });
    }

    return group;
  }

  private buildProceduralDesign(designId: Exclude<RingDesignId, "custom">): THREE.Group {
    const group = new THREE.Group();
    this.activePhotoMat = null;
    this.activeSheenMat = null;
    this.activeSparkles = [];

    if (designId === "BWR81") {
      return this.buildPhotoCrownDesign(
        "/jewellery/BWR81_crown.png",
        198 / 207,
        1.68,
        1.18,
        0.145,
        0.155
      );
    }

    if (designId === "BWR82") {
      return this.buildPhotoCrownDesign(
        "/jewellery/BWR82_crown.png",
        316 / 170,
        1.92,
        1.17,
        0.145,
        0.155
      );
    }

    if (designId === "BWR84") {
      return this.buildPhotoCrownDesign(
        "/jewellery/BWR84_crown.png",
        221 / 104,
        2.58,
        1.15,
        0.185,
        0.165
      );
    }

    if (designId === "BWR90") {
      return this.buildPhotoCrownDesign(
        "/jewellery/BWR90_crown.png",
        607 / 596,
        1.78,
        1.18,
        0.145,
        0.155
      );
    }

    if (designId === "BWR91") {
      return this.buildPhotoCrownDesign(
        "/jewellery/BWR91_crown.png",
        564 / 279,
        2.68,
        1.15,
        0.24,
        0.175
      );
    }

    if (designId === "classic-band") {
      group.add(this.buildComfortBand(0.24, 0.19));
      return group;
    }

    if (designId === "solitaire") {
      group.add(this.buildComfortBand(0.17, 0.16));

      // Place crown facing +Z (top of finger when looking at back of hand)
      const head = new THREE.Group();
      const gemRadius = 0.36;
      head.position.set(0, 0, 1.32);
      head.rotateX(Math.PI / 2);

      head.add(this.buildProngSetting(gemRadius, 6));
      head.add(this.buildBrilliantDiamond(gemRadius));
      group.add(head);

      // Subtle cathedral shoulders connecting shank to basket
      for (const side of [-1, 1]) {
        const shoulder = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.16, 0.24),
          this.metalMaterial
        );
        shoulder.position.set(side * 0.29, 0, 1.13);
        shoulder.rotation.y = side * 0.48;
        shoulder.renderOrder = 2;
        group.add(shoulder);
      }
      return group;
    }

    if (designId === "halo") {
      group.add(this.buildComfortBand(0.15, 0.15));

      const head = new THREE.Group();
      const centerR = 0.28;
      head.position.set(0, 0, 1.30);
      head.rotateX(Math.PI / 2);

      head.add(this.buildProngSetting(centerR, 4));
      head.add(this.buildBrilliantDiamond(centerR));

      // Halo plate + 12 micro accent diamonds
      const haloPlate = new THREE.Mesh(
        new THREE.TorusGeometry(0.41, 0.065, 12, 32),
        this.metalMaterial
      );
      haloPlate.rotateX(Math.PI / 2);
      haloPlate.position.y = -0.02;
      haloPlate.renderOrder = 2;
      head.add(haloPlate);

      const accentCount = 12;
      for (let i = 0; i < accentCount; i++) {
        const a = (i / accentCount) * Math.PI * 2;
        const accent = this.buildBrilliantDiamond(0.08, this.accentGemMaterial);
        accent.position.set(Math.cos(a) * 0.41, 0.04, Math.sin(a) * 0.41);
        head.add(accent);
      }

      group.add(head);
      return group;
    }

    // Pavé half-eternity band
    group.add(this.buildComfortBand(0.22, 0.18));
    const stoneCount = 11;
    const arcSpan = Math.PI * 0.96;
    for (let i = 0; i < stoneCount; i++) {
      const t = (i / (stoneCount - 1)) - 0.5;
      const theta = t * arcSpan; // 0 = +Z front center
      const stone = this.buildBrilliantDiamond(0.105, this.accentGemMaterial);
      const r = 1.18;
      stone.position.set(Math.sin(theta) * r, 0, Math.cos(theta) * r);
      stone.lookAt(Math.sin(theta) * (r + 1), 0, Math.cos(theta) * (r + 1));
      stone.rotateX(Math.PI / 2);
      group.add(stone);
    }

    return group;
  }

  private replaceRingModel(model: THREE.Group): void {
    if (this.currentRingModel) {
      this.ringAnchor.remove(this.currentRingModel);
    }
    this.currentRingModel = model;
    this.ringAnchor.add(model);
  }

  setDesign(designId: RingDesignId): void {
    this.currentDesignId = designId;
    if (designId === "custom" && this.customRingTemplate) {
      this.replaceRingModel(this.customRingTemplate.clone(true));
      this.applyMetalFinish(this.currentFinish);
      return;
    }
    const safeId = designId === "custom" ? "solitaire" : designId;
    this.replaceRingModel(this.buildProceduralDesign(safeId));
    this.applyMetalFinish(this.currentFinish);
  }

  setMetalFinish(finish: MetalFinish): void {
    this.currentFinish = finish;
    this.applyMetalFinish(finish);
  }

  private applyMetalFinish(finish: MetalFinish): void {
    const spec = METAL_FINISHES[finish];
    this.metalMaterial.color.setHex(spec.color);
    this.metalMaterial.metalness = spec.metalness;
    this.metalMaterial.roughness = spec.roughness;
    this.metalMaterial.clearcoat = spec.clearcoat;
    this.metalMaterial.envMapIntensity = spec.envMapIntensity;
    this.metalMaterial.needsUpdate = true;

    // Also update metallic meshes inside a custom GLB/GLTF ring if loaded
    if (this.currentDesignId === "custom" && this.currentRingModel) {
      this.currentRingModel.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mat = child.material;
          if (
            mat instanceof THREE.MeshStandardMaterial &&
            mat.metalness > 0.45 &&
            !(mat instanceof THREE.MeshPhysicalMaterial && mat.transmission > 0)
          ) {
            mat.color.setHex(spec.color);
            mat.metalness = spec.metalness;
            mat.roughness = Math.min(mat.roughness, spec.roughness + 0.08);
            mat.envMapIntensity = spec.envMapIntensity;
            mat.needsUpdate = true;
          }
        }
      });
    }
  }

  /**
   * Loads a user-provided .glb or .gltf ring file, auto-centers it, normalizes
   * its outer radius to fit our unit finger cylinder, and renders it.
   */
  async loadCustomGLTF(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        this.gltfLoader.load(
          url,
          (data) => resolve(data),
          undefined,
          (err) => reject(err)
        );
      });

      const container = new THREE.Group();
      const raw = gltf.scene;

      // Normalize bounding box so the ring wraps cleanly around a unit-radius finger
      const box = new THREE.Box3().setFromObject(raw);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      // Assume average ring outer diameter ~ 1.24 * inner diameter (radius 1.0 -> diameter 2.48)
      const scaleFactor = 2.48 / maxDim;

      raw.position.sub(center);
      raw.scale.setScalar(scaleFactor);

      // Ensure proper render ordering so finger occlusion still applies
      raw.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.renderOrder = 2;
        }
      });

      container.add(raw);
      this.customRingTemplate = container;
      this.setDesign("custom");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;

    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, true);
    this.camera.left = -width / 2;
    this.camera.right = width / 2;
    this.camera.top = height / 2;
    this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix();
  }

  hide(): void {
    this.rootGroup.visible = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, true);
  }

  updateAndRender(params: RingUpdateParams): void {
    const { metrics, viewportWidth, viewportHeight, manualScale } = params;
    this.resize(viewportWidth, viewportHeight);

    // Map 2D pixel coords (origin top-left, +Y down) -> Three.js ortho coords (center, +Y up)
    const x3 = metrics.centerPx.x - viewportWidth / 2;
    const y3 = viewportHeight / 2 - metrics.centerPx.y;

    // Finger radius in pixels (with user's manual fallback scale applied)
    const fingerHalfWidth = (metrics.widthPx * 0.5) * manualScale;
    const occluderHalfWidth = (metrics.occlusionWidthPx * 0.5) * manualScale;

    this.rootGroup.visible = true;
    this.rootGroup.position.set(x3, y3, 0);

    // Align local +Y axis with the detected finger axis (MCP -> PIP) in screen space
    const axisDir = new THREE.Vector3(
      metrics.axisPx.x,
      -metrics.axisPx.y,
      metrics.tiltZ
    ).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      axisDir
    );
    this.rootGroup.quaternion.copy(q);

    // Scale occluder cylinder tightly to detected finger width and span the proximal phalanx
    const occluderHeight = Math.max(metrics.proximalLengthPx * 1.15, fingerHalfWidth * 5.0);
    this.occluderMesh.scale.set(
      occluderHalfWidth,
      occluderHeight / 6.2,
      occluderHalfWidth
    );

    // Contact shadow hugging the skin inside the ring
    this.contactShadowGroup.scale.set(
      fingerHalfWidth * 1.005,
      fingerHalfWidth * 1.0,
      fingerHalfWidth * 1.005
    );

    // Scale ring model to wrap tightly around the detected finger radius
    this.ringAnchor.scale.setScalar(fingerHalfWidth);

    // Rotate crown to back of hand when dorsal side faces camera, or hide behind when palm faces camera
    this.ringAnchor.rotation.set(0, metrics.isBackOfHand ? 0 : Math.PI, 0);

    // Keep diamonds bright & crisp while gently harmonizing with scene lighting
    const luma = metrics.sceneLuminance ?? 0.96;
    const brilliance = Math.min(1.15, Math.max(0.98, luma * 1.1));
    this.renderer.toneMappingExposure = 1.08 + luma * 0.18;
    if (this.activePhotoMat) {
      this.activePhotoMat.color.setRGB(brilliance, brilliance, brilliance);
    }

    // Animate specular sheen sweep & diamond star glints with time + hand angle
    const t = performance.now();
    const angleInfluence = metrics.angleRad * 0.6 + metrics.tiltZ * 1.4;
    if (this.activeSheenTex) {
      this.activeSheenTex.offset.x =
        (Math.sin(t * 0.0014 + angleInfluence) * 0.35 + 0.5) % 1;
    }
    if (this.activeSheenMat) {
      this.activeSheenMat.opacity = metrics.isBackOfHand ? 0.72 : 0.25;
    }
    for (const s of this.activeSparkles) {
      const pulse = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase + angleInfluence * 2.0);
      const sharpTwinkle = Math.pow(pulse, 2.2);
      s.sprite.scale.setScalar(s.baseScale * (0.45 + 0.85 * sharpTwinkle));
      (s.sprite.material as THREE.SpriteMaterial).opacity = metrics.isBackOfHand
        ? 0.22 + 0.75 * sharpTwinkle
        : 0.0;
      (s.sprite.material as THREE.SpriteMaterial).rotation =
        angleInfluence * 0.5 + t * 0.0005;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.envTex.dispose();
    this.occluderMesh.geometry.dispose();
    (this.occluderMesh.material as THREE.Material).dispose();
    this.metalMaterial.dispose();
    this.gemMaterial.dispose();
    this.accentGemMaterial.dispose();
    this.yellowGemMaterial.dispose();
    this.pinkGemMaterial.dispose();
    this.whiteProngMaterial.dispose();
    this.sparkleTexture?.dispose();
    this.activeSheenTex?.dispose();
    this.photoTextures.forEach((t) => t.dispose());
    this.photoTextures.clear();
    this.renderer.dispose();
  }
}
