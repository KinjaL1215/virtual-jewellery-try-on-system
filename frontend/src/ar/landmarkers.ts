import {
  FaceLandmarker,
  FilesetResolver,
  ImageSegmenter,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

const LOCAL_WASM = "/mediapipe/wasm";
const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const SEGMENTER_MULTICLASS_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";
const SEGMENTER_FALLBACK_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

/**
 * Shared singleton MediaPipe Tasks Vision manager for FaceLandmarker,
 * PoseLandmarker, and ImageSegmenter. Avoids redundant WASM/model downloads
 * when switching between Earring, Necklace, and Ring views.
 */
class VisionLandmarkerService {
  private visionPromise: Promise<
    Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
  > | null = null;

  private faceLandmarker: FaceLandmarker | null = null;
  private faceInitPromise: Promise<FaceLandmarker> | null = null;

  private poseLandmarker: PoseLandmarker | null = null;
  private poseInitPromise: Promise<PoseLandmarker | null> | null = null;

  private segmenter: ImageSegmenter | null = null;
  private segmenterInitPromise: Promise<ImageSegmenter | null> | null = null;

  private async getVision() {
    if (!this.visionPromise) {
      this.visionPromise = FilesetResolver.forVisionTasks(LOCAL_WASM)
        .catch(() => FilesetResolver.forVisionTasks(WASM_CDN))
        .catch((err) => {
          this.visionPromise = null;
          throw err;
        });
    }
    return this.visionPromise;
  }

  async getFaceLandmarker(): Promise<FaceLandmarker> {
    if (this.faceLandmarker) return this.faceLandmarker;
    if (this.faceInitPromise) return this.faceInitPromise;

    this.faceInitPromise = (async () => {
      const vision = await this.getVision();
      const base = {
        runningMode: "VIDEO" as const,
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      try {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          ...base,
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "GPU" },
        });
      } catch {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          ...base,
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "CPU" },
        });
      }
      return this.faceLandmarker;
    })();

    try {
      return await this.faceInitPromise;
    } finally {
      this.faceInitPromise = null;
    }
  }

  async getPoseLandmarker(): Promise<PoseLandmarker | null> {
    if (this.poseLandmarker) return this.poseLandmarker;
    if (this.poseInitPromise) return this.poseInitPromise;

    this.poseInitPromise = (async () => {
      try {
        const vision = await this.getVision();
        const base = {
          runningMode: "VIDEO" as const,
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        };
        try {
          this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            ...base,
            baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "GPU" },
          });
        } catch {
          this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            ...base,
            baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "CPU" },
          });
        }
        return this.poseLandmarker;
      } catch {
        return null;
      }
    })();

    try {
      return await this.poseInitPromise;
    } finally {
      this.poseInitPromise = null;
    }
  }

  /**
   * Selfie multiclass ImageSegmenter (0=bg, 1=hair, 2=body-skin, 3=face-skin, 4=clothes, 5=others)
   * for hair-over-ear and collar-over-chain occlusion. Falls back to binary selfie_segmenter,
   * or returns null gracefully if offline.
   */
  async getImageSegmenter(): Promise<ImageSegmenter | null> {
    if (this.segmenter) return this.segmenter;
    if (this.segmenterInitPromise) return this.segmenterInitPromise;

    this.segmenterInitPromise = (async () => {
      try {
        const vision = await this.getVision();
        const opts = {
          runningMode: "VIDEO" as const,
          outputCategoryMask: true,
          outputConfidenceMasks: false,
        };
        const urls = [SEGMENTER_MULTICLASS_URL, SEGMENTER_FALLBACK_URL];
        for (const modelAssetPath of urls) {
          for (const delegate of ["GPU", "CPU"] as const) {
            try {
              this.segmenter = await ImageSegmenter.createFromOptions(vision, {
                ...opts,
                baseOptions: { modelAssetPath, delegate },
              });
              return this.segmenter;
            } catch {
              // Try next delegate or fallback model
            }
          }
        }
        return null;
      } catch {
        return null;
      }
    })();

    try {
      return await this.segmenterInitPromise;
    } finally {
      this.segmenterInitPromise = null;
    }
  }
}

export const visionLandmarkerService = new VisionLandmarkerService();

export async function createARFaceLandmarker(): Promise<FaceLandmarker> {
  return visionLandmarkerService.getFaceLandmarker();
}

export async function createARPoseLandmarker(): Promise<PoseLandmarker | null> {
  return visionLandmarkerService.getPoseLandmarker();
}
