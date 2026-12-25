import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import * as THREE from "three";
import { AR_NECKLACES, type ARJewelleryItem } from "./jewelleryCatalog";
import { createDiamondSparkle } from "../utils/diamondSparkle";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";
import {
  AngleOneEuroFilter,
  OneEuroFilter,
  Vec3OneEuroFilter,
} from "../utils/oneEuroFilter";

/**
 * Creates a gently curved 3D collarbone/neck drape geometry so high-resolution
 * studio necklace textures wrap naturally around the neck and upper chest.
 */
function createCurvedDrapeGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 24, 16);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    const zCurve = -0.26 * (nx * nx) + 0.06 * (1 - ny) * (1 - nx * nx);
    pos.setZ(i, zCurve);
  }
  geo.computeVertexNormals();
  return geo;
}

export class Necklace3DRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private envTex: THREE.Texture;
  private texLoader = new THREE.TextureLoader();
  private textures = new Map<number, THREE.Texture>();
  private neckOccluder: THREE.Mesh;
  private anchorGroup: THREE.Group;
  private necklaceMesh: THREE.Mesh;
  private necklaceMaterial: THREE.MeshStandardMaterial;
  private sparkles: THREE.Sprite[] = [];
  private posFilter = new Vec3OneEuroFilter(1.25, 0.04, 1.0);
  private scaleFilter = new OneEuroFilter(1.1, 0.03, 1.0);
  private yawFilter = new AngleOneEuroFilter(1.2, 0.045, 1.0);
  private rollFilter = new AngleOneEuroFilter(1.3, 0.045, 1.0);
  private width = 1;
  private height = 1;
  private currentItem: ARJewelleryItem = AR_NECKLACES[0];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x000000, 0);

    this.envTex = createJewelryStudioEnvironment(this.renderer);
    this.scene = new THREE.Scene();
    this.scene.environment = this.envTex;

    this.camera = new THREE.OrthographicCamera(-320, 320, 240, -240, 1, 3000);
    this.camera.position.set(0, 0, 1200);
    this.camera.lookAt(0, 0, 0);

    const key = new THREE.DirectionalLight(0xfffaf2, 0.85);
    key.position.set(180, 420, 900);
    this.scene.add(key);

    const amb = new THREE.AmbientLight(0xffffff, 0.92);
    this.scene.add(amb);

    this.anchorGroup = new THREE.Group();
    this.anchorGroup.visible = false;
    this.scene.add(this.anchorGroup);

    // Invisible neck cylinder placed cleanly behind the front collarbone
    const occGeo = new THREE.CylinderGeometry(0.3, 0.35, 1.0, 24);
    const occMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    this.neckOccluder = new THREE.Mesh(occGeo, occMat);
    this.neckOccluder.position.set(0, 0.28, -0.78);
    this.neckOccluder.renderOrder = -1;
    this.anchorGroup.add(this.neckOccluder);

    this.necklaceMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.05,
      metalness: 0.08,
      roughness: 0.42,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });

    const drapeGeo = createCurvedDrapeGeometry(1.0, 1.0);
    this.necklaceMesh = new THREE.Mesh(drapeGeo, this.necklaceMaterial);
    this.necklaceMesh.renderOrder = 1;
    this.anchorGroup.add(this.necklaceMesh);

    // Subtle photographic diamond glints along the collar curve
    const glintCoords: Array<[number, number, number]> = [
      [0, -0.22, 0.14],
      [-0.22, -0.1, 0.1],
      [0.22, -0.1, 0.1],
    ];
    for (const [gx, gy, gz] of glintCoords) {
      const sp = createDiamondSparkle(0.11, 0.48);
      sp.position.set(gx, gy, gz);
      this.anchorGroup.add(sp);
      this.sparkles.push(sp);
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const item of AR_NECKLACES) {
      const tex = this.texLoader.load(item.ar_asset_url, (loaded) => {
        loaded.needsUpdate = true;
        if (this.currentItem.id === item.id) {
          this.applyTexture(loaded);
        }
      });
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, maxAniso);
      this.textures.set(item.id, tex);
    }

    this.setNecklaceId(AR_NECKLACES[0].id);
  }

  private applyTexture(tex: THREE.Texture): void {
    this.necklaceMaterial.map = tex;
    this.necklaceMaterial.needsUpdate = true;
    const img = tex.image as { width?: number; height?: number } | undefined;
    if (img?.width && img?.height) {
      const aspect = img.height / img.width;
      this.necklaceMesh.scale.set(1.0, aspect, 1.0);
    }
  }

  setNecklaceId(id: number): void {
    const found = AR_NECKLACES.find((n) => n.id === id) || AR_NECKLACES[0];
    this.currentItem = found;
    const tex = this.textures.get(found.id);
    if (tex) {
      this.applyTexture(tex);
    }
  }

  resetTracking(): void {
    this.posFilter.reset();
    this.scaleFilter.reset();
    this.yawFilter.reset();
    this.rollFilter.reset();
    this.anchorGroup.visible = false;
    this.renderer.clear(true, true, true);
  }

  resize(w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    if (this.width === w && this.height === h) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.left = -w / 2;
    this.camera.right = w / 2;
    this.camera.top = h / 2;
    this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
  }

  updateAndRender(
    faceLandmarks: NormalizedLandmark[] | undefined,
    poseLandmarks: NormalizedLandmark[][] | undefined,
    videoWidth: number,
    videoHeight: number,
    dt: number,
    nowMs = 0,
    scaleMultiplier = 1.0
  ): void {
    this.resize(videoWidth, videoHeight);

    const toVec3 = (lm: NormalizedLandmark) =>
      new THREE.Vector3(
        (lm.x - 0.5) * videoWidth,
        -(lm.y - 0.5) * videoHeight,
        -lm.z * videoWidth
      );

    let rawX: number | null = null;
    let rawY: number | null = null;
    let rawZ = 0;
    let rawScale = 0;
    let rawYaw = 0;
    let rawRoll = 0;

    const pose = poseLandmarks?.[0];
    const hasShoulders =
      pose &&
      pose[11] &&
      pose[12] &&
      (pose[11].visibility ?? 1) > 0.35 &&
      (pose[12].visibility ?? 1) > 0.35;

    if (faceLandmarks && faceLandmarks.length >= 468) {
      const pChin = toVec3(faceLandmarks[152]);
      const pForehead = toVec3(faceLandmarks[10]);
      const pRight = toVec3(faceLandmarks[234]);
      const pLeft = toVec3(faceLandmarks[454]);

      const rightVec = new THREE.Vector3().subVectors(pLeft, pRight);
      const faceW = rightVec.length();
      const faceH = pForehead.distanceTo(pChin);
      if (faceW > 12) {
        rightVec.normalize();
        const upVec = new THREE.Vector3().subVectors(pForehead, pChin).normalize();
        const fwdVec = new THREE.Vector3().crossVectors(rightVec, upVec).normalize();

        rawYaw = Math.atan2(fwdVec.x, fwdVec.z) * 0.55;
        rawRoll = Math.atan2(rightVec.y, rightVec.x);

        if (hasShoulders) {
          const sL = toVec3(pose[11]);
          const sR = toVec3(pose[12]);
          const shoulderMidX = (sL.x + sR.x) / 2;
          const shoulderW = Math.hypot(sL.x - sR.x, sL.y - sR.y);
          rawX = pChin.x * 0.72 + shoulderMidX * 0.28;
          rawY = pChin.y - faceH * 0.26;
          rawZ = pChin.z;
          rawScale = Math.max(faceW * 1.1, shoulderW * 0.44);
        } else {
          rawX = pChin.x;
          rawY = pChin.y - faceH * 0.28;
          rawZ = pChin.z;
          rawScale = faceW * 1.12;
        }
      }
    } else if (hasShoulders) {
      const sL = toVec3(pose[11]);
      const sR = toVec3(pose[12]);
      const shoulderW = Math.hypot(sL.x - sR.x, sL.y - sR.y);
      if (shoulderW > 20) {
        rawX = (sL.x + sR.x) / 2;
        rawY = (sL.y + sR.y) / 2 + shoulderW * 0.04;
        rawZ = 0;
        rawScale = shoulderW * 0.5;
        rawRoll = Math.atan2(sL.y - sR.y, sL.x - sR.x);
      }
    }

    if (rawX === null || rawY === null || rawScale <= 1) {
      this.resetTracking();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const itemScale = this.currentItem.scale || 1.0;
    const offsetY = (this.currentItem.offset_y || 0) * (rawScale / 180);
    const [sx, sy, sz] = this.posFilter.filter(rawX, rawY - offsetY, rawZ, dt);
    const sScale = this.scaleFilter.filter(rawScale, dt) * itemScale * scaleMultiplier;
    const sYaw = this.yawFilter.filter(rawYaw, dt);
    const sRoll = this.rollFilter.filter(rawRoll, dt);

    this.anchorGroup.visible = true;
    this.anchorGroup.position.set(sx, sy, sz);
    this.anchorGroup.scale.setScalar(sScale);
    this.anchorGroup.rotation.set(0.06, sYaw, sRoll);

    const t = nowMs * 0.003;
    this.sparkles.forEach((sp, i) => {
      const pulse = 0.25 + 0.35 * Math.max(0, Math.sin(t + i * 2.1 + sYaw * 4));
      (sp.material as THREE.SpriteMaterial).opacity = pulse;
    });

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.neckOccluder.geometry.dispose();
    (this.neckOccluder.material as THREE.Material).dispose();
    this.necklaceMesh.geometry.dispose();
    this.necklaceMaterial.dispose();
    this.sparkles.forEach((sp) => (sp.material as THREE.Material).dispose());
    this.textures.forEach((t) => t.dispose());
    this.textures.clear();
    this.envTex.dispose();
    this.renderer.dispose();
  }
}
