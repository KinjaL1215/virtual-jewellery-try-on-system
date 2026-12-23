import {
  FaceLandmarker,
  FilesetResolver,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import * as THREE from "three";

const LOCAL_WASM = "/mediapipe/wasm";
const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export interface EarPoseData {
  /** Whether a face is currently detected */
  detected: boolean;
  /** Raw landmarks (468+ points) for updating the 3D face occluder mesh */
  landmarks: NormalizedLandmark[];
  /** Subject's RIGHT ear (appears on left side of unmirrored raw frame, right side of mirrored view) */
  rightEar: { x: number; y: number; z: number };
  /** Subject's LEFT ear (appears on right side of unmirrored raw frame, left side of mirrored view) */
  leftEar: { x: number; y: number; z: number };
  /** Approximate face width in video pixels */
  faceWidthPx: number;
  /** Head orientation Euler angles in radians (computed from head orthonormal basis) */
  yaw: number;   // + = turning toward raw frame right (mirrored left)
  pitch: number; // + = looking up
  roll: number;  // + = head tilted CCW in raw frame
  /** Head local orthonormal axes in Three.js video-pixel space (+X right, +Y up, +Z toward camera) */
  rightVec: THREE.Vector3;
  upVec: THREE.Vector3;
  forwardVec: THREE.Vector3;
}

/**
 * Reconstructs clean triangle indices from MediaPipe's FACE_LANDMARKS_TESSELATION edge list.
 * Runs once (~1ms) to build a watertight real-time 3D face occluder mesh.
 */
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
      const vNeighbors = adj.get(v);
      if (!vNeighbors) continue;
      for (let j = i + 1; j < arr.length; j++) {
        const w = arr[j];
        if (w <= v) continue;
        if (vNeighbors.has(w)) {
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

// Outer cheek/ear contour vertex indices pulled slightly inward on the occluder
// so near-ear earrings never clip when facing forward, while far-ear earrings
// cleanly disappear behind the cheek/jaw when the head rotates!
const EAR_RIM_VERTICES = new Set([
  234, 127, 162, 21, 54, 103, 93, 132, 58, 172,
  454, 356, 389, 251, 284, 332, 323, 361, 288, 397,
]);

/**
 * Real-time invisible 3D face occluder mesh (colorWrite: false, depthWrite: true).
 * Placed in front of far-side earrings automatically when the user turns their head.
 */
export class FaceOccluderMesh {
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
    const triIndices = buildTessellationTriangles();
    this.geometry.setIndex(triIndices);

    const material = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, material);
    // Render occluder BEFORE earrings so WebGL depth buffer clips far earring seamlessly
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

    // Slight face center reference for subtle lateral tightening near ear rim
    const nose = landmarks[1];
    const noseX = (nose.x - 0.5) * width;
    const zPushBack = -faceWidthPx * 0.045;

    for (let i = 0; i < this.vertexCount; i++) {
      const lm = landmarks[i];
      let px = (lm.x - 0.5) * width;
      const py = -(lm.y - 0.5) * height;
      // Convert MediaPipe z (negative = closer to camera) to Three.js z (+ = closer to camera)
      let pz = -lm.z * width + zPushBack;

      if (EAR_RIM_VERTICES.has(i)) {
        // Pull ear-edge rim subtly inward & deeper so forward-facing earrings sit cleanly outside cheek
        px = px * 0.94 + noseX * 0.06;
        pz -= faceWidthPx * 0.055;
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

export async function createFaceLandmarker(): Promise<FaceLandmarker> {
  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks(LOCAL_WASM);
  } catch {
    vision = await FilesetResolver.forVisionTasks(WASM_CDN);
  }

  const options = {
    baseOptions: {
      modelAssetPath: FACE_MODEL_URL,
      delegate: "GPU" as const,
    },
    runningMode: "VIDEO" as const,
    numFaces: 1,
    outputFacialTransformationMatrixes: false,
    outputFaceBlendshapes: false,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };

  try {
    return await FaceLandmarker.createFromOptions(vision, options);
  } catch {
    // Graceful fallback to CPU delegate on headless/unsupported GPUs
    return await FaceLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: {
        ...options.baseOptions,
        delegate: "CPU" as const,
      },
    });
  }
}

/**
 * Converts a MediaPipe normalized landmark into pixel-aligned Three.js right-handed space:
 * center = (0,0), +X right, +Y up, +Z toward camera.
 */
function lmToVec3(
  lm: NormalizedLandmark,
  width: number,
  height: number
): THREE.Vector3 {
  return new THREE.Vector3(
    (lm.x - 0.5) * width,
    -(lm.y - 0.5) * height,
    -lm.z * width
  );
}

/**
 * Extracts stable 3D ear-lobe piercing points + orthonormal head basis from MediaPipe landmarks.
 */
export function extractEarPose(
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
  outwardOffsetRatio = 0.012,
  dropOffsetRatio = -0.008
): EarPoseData | null {
  if (!landmarks || landmarks.length < 468) {
    return null;
  }

  // Key anatomical anchors
  const pLeftCheekEdge = lmToVec3(landmarks[234], width, height); // Subject RIGHT ear tragion
  const pRightCheekEdge = lmToVec3(landmarks[454], width, height); // Subject LEFT ear tragion
  const pForehead = lmToVec3(landmarks[10], width, height);
  const pChin = lmToVec3(landmarks[152], width, height);
  const pEyeOuterR = lmToVec3(landmarks[33], width, height); // Subject right eye outer corner
  const pEyeOuterL = lmToVec3(landmarks[263], width, height); // Subject left eye outer corner

  // Lower ear/jaw attachment points for accurate earlobe piercing placement
  const pRightLobeRef = lmToVec3(landmarks[132], width, height);
  const pRightLobeLower = lmToVec3(landmarks[172], width, height);
  const pRightJawMid = lmToVec3(landmarks[58], width, height);

  const pLeftLobeRef = lmToVec3(landmarks[361], width, height);
  const pLeftLobeLower = lmToVec3(landmarks[397], width, height);
  const pLeftJawMid = lmToVec3(landmarks[288], width, height);

  // Orthonormal head-local basis vectors
  // rightVec points from subject's right ear (234) toward subject's left ear (454)
  const rightVec = new THREE.Vector3().subVectors(pRightCheekEdge, pLeftCheekEdge);
  const interEarDist = rightVec.length();
  if (interEarDist < 12) return null;
  rightVec.normalize();

  // Compute robust face scale that doesn't shrink dramatically during head yaw turn!
  const eyeDist = pEyeOuterL.distanceTo(pEyeOuterR);
  const faceHeight = pForehead.distanceTo(pChin);
  const faceWidthPx = Math.max(interEarDist, faceHeight * 0.84, eyeDist * 2.15);

  const rawUp = new THREE.Vector3().subVectors(pForehead, pChin).normalize();
  // forwardVec = rightVec × rawUp (points straight out of the nose toward camera)
  const forwardVec = new THREE.Vector3().crossVectors(rightVec, rawUp).normalize();
  // Re-orthogonalize upVec
  const upVec = new THREE.Vector3().crossVectors(forwardVec, rightVec).normalize();

  // Extract Euler angles matching Three.js right-handed rotation conventions:
  // R_y(yaw) * (0,0,1) = (sin(yaw), 0, cos(yaw))  => follow forwardVec.x
  // R_x(pitch) * (0,0,1) = (0, -sin(pitch), cos(pitch)) => follow forwardVec.y
  // R_z(roll) * (1,0,0) = (cos(roll), sin(roll), 0) => follow rightVec.y
  const yaw = Math.atan2(forwardVec.x, forwardVec.z);
  const pitch = -Math.atan2(forwardVec.y, forwardVec.z);
  const roll = Math.atan2(rightVec.y, rightVec.x);

  // Subject RIGHT ear lobe piercing point (raw frame left side, landmark 234/132/58 area)
  // Blend between 234 (tragion), 132 (lower ear edge), and slight jaw reference 58/172
  const rightEarVec = new THREE.Vector3()
    .copy(pRightLobeRef)
    .multiplyScalar(0.58)
    .addScaledVector(pLeftCheekEdge, 0.24)
    .addScaledVector(pRightJawMid, 0.12)
    .addScaledVector(pRightLobeLower, 0.06);

  // Offset anatomically to exact earlobe piercing tip:
  // slightly outward (-rightVec), slightly backward (-forwardVec), tiny vertical tweak
  rightEarVec
    .addScaledVector(rightVec, -(0.068 + outwardOffsetRatio) * faceWidthPx)
    .addScaledVector(upVec, -(0.01 + dropOffsetRatio) * faceWidthPx)
    .addScaledVector(forwardVec, -0.042 * faceWidthPx);

  // Subject LEFT ear lobe piercing point (raw frame right side, landmark 454/361/288 area)
  const leftEarVec = new THREE.Vector3()
    .copy(pLeftLobeRef)
    .multiplyScalar(0.58)
    .addScaledVector(pRightCheekEdge, 0.24)
    .addScaledVector(pLeftJawMid, 0.12)
    .addScaledVector(pLeftLobeLower, 0.06);

  leftEarVec
    .addScaledVector(rightVec, (0.068 + outwardOffsetRatio) * faceWidthPx)
    .addScaledVector(upVec, -(0.01 + dropOffsetRatio) * faceWidthPx)
    .addScaledVector(forwardVec, -0.042 * faceWidthPx);

  return {
    detected: true,
    landmarks,
    rightEar: { x: rightEarVec.x, y: rightEarVec.y, z: rightEarVec.z },
    leftEar: { x: leftEarVec.x, y: leftEarVec.y, z: leftEarVec.z },
    faceWidthPx,
    yaw,
    pitch,
    roll,
    rightVec,
    upVec,
    forwardVec,
  };
}
