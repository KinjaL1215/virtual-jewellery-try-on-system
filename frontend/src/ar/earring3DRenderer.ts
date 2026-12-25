import { FaceLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import * as THREE from "three";
import { AR_EARRINGS, type ARJewelleryItem } from "./jewelleryCatalog";
import { createDiamondSparkle } from "../utils/diamondSparkle";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";
import {
  AngleOneEuroFilter,
  createPendulumState,
  OneEuroFilter,
  resetPendulumState,
  stepPendulum,
  Vec3OneEuroFilter,
  type PendulumState,
} from "../utils/oneEuroFilter";

const EAR_RIM_VERTICES = new Set([
  234, 127, 162, 21, 54, 103, 93, 132, 58, 172,
  454, 356, 389, 251, 284, 332, 323, 361, 288, 397,
]);

function buildTessellationTriangles(): number[] {
  const edges = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  const adj = new Map<number, Set<number>>();
  for (const e of edges) {
    if (!adj.has(e.start)) adj.set(e.start, new Set());
    if (!adj.has(e.end)) adj.set(e.end, new Set());
    adj.get(e.start)!.add(e.end);
    adj.get(e.end)!.add(e.start);
  }
  const seen = new Set<string>();
  const indices: number[] = [];
  for (const [u, neighbors] of adj.entries()) {
    const arr = Array.from(neighbors);
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v <= u) continue;
      const vN = adj.get(v);
      if (!vN) continue;
      for (let j = i + 1; j < arr.length; j++) {
        const w = arr[j];
        if (w <= v) continue;
        if (vN.has(w)) {
          const key = `${u}_${v}_${w}`;
          if (!seen.has(key)) {
            seen.add(key);
            indices.push(u, v, w);
          }
        }
      }
    }
  }
  return indices;
}

class FaceOccluderMesh {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly vertexCount = 468;

  constructor() {
    this.geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.vertexCount * 3);
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3)
    );
    this.geometry.setIndex(buildTessellationTriangles());

    const mat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update(
    landmarks: NormalizedLandmark[],
    width: number,
    height: number,
    faceWidthPx: number
  ): void {
    if (!landmarks || landmarks.length < this.vertexCount) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const nose = landmarks[1];
    const noseX = (nose.x - 0.5) * width;
    const zPushBack = -faceWidthPx * 0.085;

    for (let i = 0; i < this.vertexCount; i++) {
      const lm = landmarks[i];
      let px = (lm.x - 0.5) * width;
      const py = -(lm.y - 0.5) * height;
      let pz = -lm.z * width + zPushBack;
      if (EAR_RIM_VERTICES.has(i)) {
        px = px * 0.92 + noseX * 0.08;
        pz -= faceWidthPx * 0.075;
      }
      const o = i * 3;
      this.positions[o] = px;
      this.positions[o + 1] = py;
      this.positions[o + 2] = pz;
    }
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface EarRig {
  group: THREE.Group;
  drop: THREE.Group;
  dropMesh: THREE.Mesh;
  sparkle: THREE.Sprite;
  flipSign: number;
  posFilter: Vec3OneEuroFilter;
  pendulum: PendulumState;
}

export class Earring3DRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private envTex: THREE.Texture;
  private texLoader = new THREE.TextureLoader();
  private textures = new Map<number, THREE.Texture>();
  private dropMaterial: THREE.MeshStandardMaterial;
  private occluder: FaceOccluderMesh;
  private leftRig: EarRig;
  private rightRig: EarRig;
  private faceWidthFilter = new OneEuroFilter(1.2, 0.04, 1.0);
  private yawFilter = new AngleOneEuroFilter(1.25, 0.05, 1.0);
  private pitchFilter = new AngleOneEuroFilter(1.25, 0.05, 1.0);
  private rollFilter = new AngleOneEuroFilter(1.4, 0.055, 1.0);
  private width = 1;
  private height = 1;
  private currentItem: ARJewelleryItem = AR_EARRINGS[0];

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

    this.occluder = new FaceOccluderMesh();
    this.scene.add(this.occluder.mesh);

    this.dropMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.05,
      metalness: 0.08,
      roughness: 0.42,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const item of AR_EARRINGS) {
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

    const createRig = (flipX: boolean): EarRig => {
      const group = new THREE.Group();
      group.visible = false;

      const drop = new THREE.Group();
      drop.position.set(0, 0.08, 0.02);

      const dropGeo = new THREE.PlaneGeometry(1.0, 1.0, 8, 8);
      const pos = dropGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, -0.12 * (x * x));
      }
      dropGeo.computeVertexNormals();

      const dropMesh = new THREE.Mesh(dropGeo, this.dropMaterial);
      dropMesh.position.set(0, -0.45, 0);
      dropMesh.renderOrder = 1;
      drop.add(dropMesh);

      const sparkle = createDiamondSparkle(0.24, 0.55);
      sparkle.position.set(0, -0.22, 0.08);
      drop.add(sparkle);

      group.add(drop);
      this.scene.add(group);

      return {
        group,
        drop,
        dropMesh,
        sparkle,
        flipSign: flipX ? -1 : 1,
        posFilter: new Vec3OneEuroFilter(1.5, 0.05, 1.0),
        pendulum: createPendulumState(),
      };
    };

    this.rightRig = createRig(true);
    this.leftRig = createRig(false);

    this.setEarringId(AR_EARRINGS[0].id);
  }

  private applyTexture(tex: THREE.Texture): void {
    this.dropMaterial.map = tex;
    this.dropMaterial.needsUpdate = true;
    const img = tex.image as { width?: number; height?: number } | undefined;
    const aspect = img?.width && img?.height ? img.height / img.width : 1.35;
    const clampedAspect = Math.min(Math.max(aspect, 0.8), 2.1);

    for (const rig of [this.leftRig, this.rightRig]) {
      rig.dropMesh.scale.set(rig.flipSign, clampedAspect, 1.0);
      rig.dropMesh.position.set(0, -clampedAspect * 0.44, 0);
    }
  }

  setEarringId(id: number): void {
    const found = AR_EARRINGS.find((e) => e.id === id) || AR_EARRINGS[0];
    this.currentItem = found;
    const tex = this.textures.get(found.id);
    if (tex) {
      this.applyTexture(tex);
    }
    resetPendulumState(this.leftRig.pendulum);
    resetPendulumState(this.rightRig.pendulum);
  }

  resetTracking(): void {
    this.faceWidthFilter.reset();
    this.yawFilter.reset();
    this.pitchFilter.reset();
    this.rollFilter.reset();
    this.leftRig.posFilter.reset();
    this.rightRig.posFilter.reset();
    this.leftRig.group.visible = false;
    this.rightRig.group.visible = false;
    resetPendulumState(this.leftRig.pendulum);
    resetPendulumState(this.rightRig.pendulum);
    this.occluder.mesh.visible = false;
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
    landmarks: NormalizedLandmark[] | undefined,
    videoWidth: number,
    videoHeight: number,
    dt: number,
    nowMs: number,
    scaleMultiplier = 1.0
  ): void {
    this.resize(videoWidth, videoHeight);

    if (!landmarks || landmarks.length < 468) {
      this.resetTracking();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const toVec3 = (lm: NormalizedLandmark) =>
      new THREE.Vector3(
        (lm.x - 0.5) * videoWidth,
        -(lm.y - 0.5) * videoHeight,
        -lm.z * videoWidth
      );

    const pRightTragus = toVec3(landmarks[234]);
    const pLeftTragus = toVec3(landmarks[454]);
    const pForehead = toVec3(landmarks[10]);
    const pChin = toVec3(landmarks[152]);
    const pEyeR = toVec3(landmarks[33]);
    const pEyeL = toVec3(landmarks[263]);

    const rightVec = new THREE.Vector3().subVectors(pLeftTragus, pRightTragus);
    const interEar = rightVec.length();
    if (interEar < 12) return;
    rightVec.normalize();

    const eyeDist = pEyeL.distanceTo(pEyeR);
    const faceH = pForehead.distanceTo(pChin);
    const rawFaceW = Math.max(interEar, faceH * 0.84, eyeDist * 2.15);
    const faceW = this.faceWidthFilter.filter(rawFaceW, dt);

    const rawUp = new THREE.Vector3().subVectors(pForehead, pChin).normalize();
    const forwardVec = new THREE.Vector3().crossVectors(rightVec, rawUp).normalize();

    const yaw = this.yawFilter.filter(Math.atan2(forwardVec.x, forwardVec.z), dt);
    const pitch = this.pitchFilter.filter(-Math.atan2(forwardVec.y, forwardVec.z), dt);
    this.rollFilter.filter(Math.atan2(rightVec.y, rightVec.x), dt);

    this.occluder.update(landmarks, videoWidth, videoHeight, faceW);

    const pRightLobe = toVec3(landmarks[132]);
    const pRightJaw = toVec3(landmarks[58]);
    const rightEarPos = new THREE.Vector3()
      .copy(pRightLobe)
      .multiplyScalar(0.62)
      .addScaledVector(pRightTragus, 0.24)
      .addScaledVector(pRightJaw, 0.14)
      .addScaledVector(rightVec, -0.07 * faceW)
      .addScaledVector(forwardVec, 0.025 * faceW);

    const pLeftLobe = toVec3(landmarks[361]);
    const pLeftJaw = toVec3(landmarks[288]);
    const leftEarPos = new THREE.Vector3()
      .copy(pLeftLobe)
      .multiplyScalar(0.62)
      .addScaledVector(pLeftTragus, 0.24)
      .addScaledVector(pLeftJaw, 0.14)
      .addScaledVector(rightVec, 0.07 * faceW)
      .addScaledVector(forwardVec, 0.025 * faceW);

    const [rx, ry, rz] = this.rightRig.posFilter.filter(
      rightEarPos.x,
      rightEarPos.y,
      rightEarPos.z,
      dt
    );
    const [lx, ly, lz] = this.leftRig.posFilter.filter(
      leftEarPos.x,
      leftEarPos.y,
      leftEarPos.z,
      dt
    );

    const itemScale = this.currentItem.scale || 1.0;
    const earringScale = faceW * 0.19 * itemScale * scaleMultiplier;

    const applyRig = (
      rig: EarRig,
      x: number,
      y: number,
      z: number,
      sideSign: number,
      visible: boolean
    ) => {
      rig.group.visible = visible;
      if (!visible) return;
      rig.group.position.set(x, y, z);
      rig.group.scale.setScalar(earringScale);

      const swing = stepPendulum(
        rig.pendulum,
        x,
        y,
        faceW,
        yaw,
        dt,
        34,
        4.6,
        0.052,
        0.55
      );
      rig.drop.rotation.set(
        pitch * 0.14 + swing.angleX,
        yaw * 0.72 + sideSign * 0.08,
        swing.angleZ
      );

      const glint =
        0.2 + 0.45 * Math.max(0, Math.sin(nowMs * 0.004 + sideSign + yaw * 5));
      (rig.sparkle.material as THREE.SpriteMaterial).opacity = glint;
    };

    applyRig(this.rightRig, rx, ry, rz, -1, yaw > -1.02);
    applyRig(this.leftRig, lx, ly, lz, 1, yaw < 1.02);

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.occluder.dispose();
    this.leftRig.dropMesh.geometry.dispose();
    this.rightRig.dropMesh.geometry.dispose();
    (this.leftRig.sparkle.material as THREE.Material).dispose();
    (this.rightRig.sparkle.material as THREE.Material).dispose();
    this.dropMaterial.dispose();
    this.textures.forEach((t) => t.dispose());
    this.textures.clear();
    this.envTex.dispose();
    this.renderer.dispose();
  }
}
