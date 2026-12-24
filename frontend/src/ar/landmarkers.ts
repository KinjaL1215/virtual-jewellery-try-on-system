import {
  FaceLandmarker,
  FilesetResolver,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

const LOCAL_WASM = "/mediapipe/wasm";
const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker/float16/1/pose_landmarker.task";

async function loadVision() {
  try {
    return await FilesetResolver.forVisionTasks(LOCAL_WASM);
  } catch {
    return await FilesetResolver.forVisionTasks(WASM_CDN);
  }
}

export async function createARFaceLandmarker(): Promise<FaceLandmarker> {
  const vision = await loadVision();
  const base = {
    runningMode: "VIDEO" as const,
    numFaces: 2,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };

  try {
    return await FaceLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "GPU" },
    });
  } catch {
    return await FaceLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "CPU" },
    });
  }
}

export async function createARPoseLandmarker(): Promise<PoseLandmarker> {
  const vision = await loadVision();
  const base = {
    runningMode: "VIDEO" as const,
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  };

  try {
    return await PoseLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "GPU" },
    });
  } catch {
    return await PoseLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "CPU" },
    });
  }
}
