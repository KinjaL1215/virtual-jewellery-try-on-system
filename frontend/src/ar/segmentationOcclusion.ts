import type { ImageSegmenter } from "@mediapipe/tasks-vision";

/**
 * Class IDs for MediaPipe selfie_multiclass_256x256:
 * 0 = background, 1 = hair, 2 = body-skin, 3 = face-skin, 4 = clothes, 5 = others
 */
export type OcclusionTargetClass = 1 | 4;

/**
 * Reusable offscreen compositor that takes a rendered Three.js WebGL canvas
 * and applies MediaPipe ImageSegmenter occlusion (e.g. hair over ear or clothes
 * over necklace chain) onto a visible 2D display canvas.
 */
export class SegmentationOcclusionCompositor {
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D | null;
  private imgData: ImageData | null = null;
  private lastSegMs = 0;
  private hasMask = false;

  constructor() {
    this.maskCanvas = document.createElement("canvas");
    this.maskCtx = this.maskCanvas.getContext("2d");
  }

  /**
   * Updates the occlusion mask from `segmenter` (throttled to ~24 Hz to preserve 60fps)
   * and composites `glCanvas` -> `displayCanvas` with `targetClass` punched out.
   */
  composite(
    glCanvas: HTMLCanvasElement,
    displayCanvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    segmenter: ImageSegmenter | null,
    targetClass: OcclusionTargetClass,
    nowMs: number,
    alphaStrength = 0.85
  ): void {
    const w = glCanvas.width;
    const h = glCanvas.height;
    if (w <= 0 || h <= 0) return;

    if (displayCanvas.width !== w || displayCanvas.height !== h) {
      displayCanvas.width = w;
      displayCanvas.height = h;
    }

    const dCtx = displayCanvas.getContext("2d");
    if (!dCtx) return;

    dCtx.clearRect(0, 0, w, h);
    dCtx.globalCompositeOperation = "source-over";
    dCtx.drawImage(glCanvas, 0, 0, w, h);

    if (segmenter && this.maskCtx && nowMs - this.lastSegMs >= 42) {
      this.lastSegMs = nowMs;
      try {
        const result = segmenter.segmentForVideo(video, nowMs);
        const mask = result.categoryMask;
        if (mask) {
          const mw = mask.width;
          const mh = mask.height;
          if (this.maskCanvas.width !== mw || this.maskCanvas.height !== mh) {
            this.maskCanvas.width = mw;
            this.maskCanvas.height = mh;
            this.imgData = this.maskCtx.createImageData(mw, mh);
          }
          const raw = mask.getAsUint8Array();
          const out = this.imgData!.data;
          const alphaByte = Math.round(Math.max(0, Math.min(1, alphaStrength)) * 255);
          for (let i = 0; i < raw.length; i++) {
            const p = i * 4;
            if (raw[i] === targetClass) {
              out[p] = 0;
              out[p + 1] = 0;
              out[p + 2] = 0;
              out[p + 3] = alphaByte;
            } else {
              out[p + 3] = 0;
            }
          }
          this.maskCtx.putImageData(this.imgData!, 0, 0);
          this.hasMask = true;
          mask.close();
        }
      } catch {
        // Keep last valid mask or skip gracefully
      }
    }

    if (this.hasMask) {
      dCtx.save();
      dCtx.globalCompositeOperation = "destination-out";
      dCtx.filter = "blur(1.5px)";
      dCtx.drawImage(this.maskCanvas, 0, 0, w, h);
      dCtx.restore();
    }
  }

  reset(): void {
    this.hasMask = false;
    this.lastSegMs = 0;
  }
}
