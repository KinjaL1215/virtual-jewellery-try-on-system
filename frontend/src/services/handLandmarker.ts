import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";

/**
 * Serve the WASM bundle locally from public/mediapipe/wasm (copied from
 * node_modules/@mediapipe/tasks-vision/wasm) so it never hits CDN 404 or
 * MIME-type errors, and use the official float16 Hand Landmarker model.
 */
const WASM_LOCAL_URL = "/mediapipe/wasm";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

type RunningMode = "IMAGE" | "VIDEO";

export class HandLandmarkerService {
  private landmarker: HandLandmarker | null = null;
  private currentMode: RunningMode | null = null;
  private visionPromise: Promise<
    Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
  > | null = null;
  private initPromise: Promise<HandLandmarker> | null = null;

  private async getVision() {
    if (!this.visionPromise) {
      this.visionPromise = FilesetResolver.forVisionTasks(WASM_LOCAL_URL).catch(
        (err) => {
          this.visionPromise = null;
          throw err;
        }
      );
    }
    return this.visionPromise;
  }

  async ensureReady(mode: RunningMode): Promise<HandLandmarker> {
    if (this.landmarker && this.currentMode === mode) {
      return this.landmarker;
    }

    if (this.initPromise) {
      await this.initPromise;
      if (this.landmarker && this.currentMode === mode) {
        return this.landmarker;
      }
    }

    this.initPromise = (async () => {
      const vision = await this.getVision();

      // If already created in a different mode, switch mode instead of recreating when possible.
      if (this.landmarker && this.currentMode !== mode) {
        try {
          await this.landmarker.setOptions({ runningMode: mode });
          this.currentMode = mode;
          return this.landmarker;
        } catch {
          this.landmarker.close();
          this.landmarker = null;
          this.currentMode = null;
        }
      }

      const commonOptions = {
        runningMode: mode,
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };

      // Try GPU delegate first for real-time speed; fall back to CPU automatically.
      try {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: "GPU",
          },
          ...commonOptions,
        });
      } catch {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: "CPU",
          },
          ...commonOptions,
        });
      }

      this.currentMode = mode;
      return this.landmarker;
    })();

    try {
      return await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async detectImage(
    source: HTMLImageElement | HTMLCanvasElement | ImageBitmap
  ): Promise<HandLandmarkerResult> {
    const landmarker = await this.ensureReady("IMAGE");
    return landmarker.detect(source);
  }

  detectVideo(
    video: HTMLVideoElement,
    timestampMs: number
  ): HandLandmarkerResult | null {
    if (!this.landmarker || this.currentMode !== "VIDEO") {
      return null;
    }
    return this.landmarker.detectForVideo(video, timestampMs);
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.currentMode = null;
    this.initPromise = null;
  }
}

export const handLandmarkerService = new HandLandmarkerService();
