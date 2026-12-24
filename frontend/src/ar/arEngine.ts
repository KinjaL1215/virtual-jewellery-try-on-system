import {
  angle,
  distance,
  landmarkToCanvas,
  type NormalizedLandmark,
  type VirtualCanvas,
} from "./coordinates";
import type { JewelleryTransform } from "./smoothing";
import type { ARJewelleryItem } from "./jewelleryCatalog";

// MediaPipe Face Mesh landmarks
// In mirrored selfie view:
// Landmark 454 & 361 are on the screen-left (person's anatomical left ear)
// Landmark 234 & 132 are on the screen-right (person's anatomical right ear)
const SCREEN_LEFT_EAR_TRAGUS = 454;
const SCREEN_LEFT_EAR_LOBE = 361;

const SCREEN_RIGHT_EAR_TRAGUS = 234;
const SCREEN_RIGHT_EAR_LOBE = 132;

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

export function getHeadRollAngle(
  landmarks: NormalizedLandmark[],
  canvas: VirtualCanvas | null
): number {
  if (!landmarks?.length || !canvas) return 0;
  const left =
    landmarks[SCREEN_LEFT_EAR_TRAGUS] || landmarks[SCREEN_LEFT_EAR_LOBE];
  const right =
    landmarks[SCREEN_RIGHT_EAR_TRAGUS] || landmarks[SCREEN_RIGHT_EAR_LOBE];
  if (!left || !right) return 0;

  const l = landmarkToCanvas(left, canvas, true);
  const r = landmarkToCanvas(right, canvas, true);
  if (!l || !r) return 0;

  // Horizontal tilt of the head from screen-left to screen-right (0 is level)
  return angle(l, r);
}

export function calculateEarringTransform(
  landmarks: NormalizedLandmark[],
  side: "left" | "right",
  jewellery: Partial<ARJewelleryItem>,
  canvas: VirtualCanvas | null
): JewelleryTransform | null {
  if (!landmarks?.length || !canvas) return null;

  const isLeft = side === "left";
  const earLobe = isLeft
    ? landmarks[SCREEN_LEFT_EAR_LOBE] || landmarks[SCREEN_LEFT_EAR_TRAGUS]
    : landmarks[SCREEN_RIGHT_EAR_LOBE] || landmarks[SCREEN_RIGHT_EAR_TRAGUS];

  const leftTragus = landmarks[SCREEN_LEFT_EAR_TRAGUS];
  const rightTragus = landmarks[SCREEN_RIGHT_EAR_TRAGUS];

  if (!earLobe || !leftTragus || !rightTragus) return null;

  const anchor = landmarkToCanvas(earLobe, canvas, true);
  const leftPoint = landmarkToCanvas(leftTragus, canvas, true);
  const rightPoint = landmarkToCanvas(rightTragus, canvas, true);
  if (!anchor || !leftPoint || !rightPoint) return null;

  const faceWidth = distance(leftPoint, rightPoint);
  if (!faceWidth) return null;

  const scale = jewellery.scale || 1;
  const width = faceWidth * 0.19 * scale;
  const height = width * 1.35;

  // Direction: move screen-left outward (-1, left) and screen-right outward (+1, right)
  const direction = isLeft ? -1 : 1;
  const xOffset = direction * faceWidth * 0.055 + (jewellery.offset_x || 0);
  const yOffset = height * 0.22 + (jewellery.offset_y || 0);

  // Common head roll angle for both ears so neither flips upside down
  const headRotation = jewellery.rotation_enabled
    ? getHeadRollAngle(landmarks, canvas)
    : 0;

  return {
    x: anchor.x + xOffset,
    y: anchor.y + yOffset,
    width,
    height,
    rotation: headRotation,
    opacity: 1,
  };
}

export function calculateNecklaceTransform(
  faceLandmarks: NormalizedLandmark[],
  poseLandmarks: NormalizedLandmark[][],
  jewellery: Partial<ARJewelleryItem>,
  canvas: VirtualCanvas | null
): JewelleryTransform | null {
  if (!canvas) return null;

  // 1. Primary: Use Face landmarks (chin 152 + jaw/cheeks) so close-up selfies work reliably
  if (faceLandmarks?.length) {
    const chin = faceLandmarks[152]; // Chin tip
    const forehead = faceLandmarks[10]; // Top of head
    const leftCheek = faceLandmarks[SCREEN_LEFT_EAR_TRAGUS]; // 454
    const rightCheek = faceLandmarks[SCREEN_RIGHT_EAR_TRAGUS]; // 234

    if (chin && leftCheek && rightCheek) {
      const chinPoint = landmarkToCanvas(chin, canvas, true);
      const lPoint = landmarkToCanvas(leftCheek, canvas, true);
      const rPoint = landmarkToCanvas(rightCheek, canvas, true);
      const foreheadPoint = forehead
        ? landmarkToCanvas(forehead, canvas, true)
        : null;

      if (chinPoint && lPoint && rPoint) {
        const faceWidth = distance(lPoint, rPoint);
        const faceHeight = foreheadPoint
          ? distance(foreheadPoint, chinPoint)
          : faceWidth * 1.3;

        if (faceWidth > 0) {
          const headRotation = jewellery.rotation_enabled
            ? getHeadRollAngle(faceLandmarks, canvas)
            : 0;

          const scale = jewellery.scale || 1;
          const width = faceWidth * 1.15 * scale;
          const height = width * 0.9;

          // Anchor the necklace comfortably at the throat/collarbone level
          const neckTopY = chinPoint.y + faceHeight * 0.06;
          const centerX = chinPoint.x + (jewellery.offset_x || 0);
          const centerY = neckTopY + height * 0.42 + (jewellery.offset_y || 0);

          return {
            x: centerX,
            y: centerY,
            width,
            height,
            rotation: headRotation,
            opacity: 1,
          };
        }
      }
    }
  }

  // 2. Secondary fallback: Use Pose landmarks if body tracking is active and shoulders are visible
  if (poseLandmarks?.length) {
    const pose = poseLandmarks[0];
    const leftShoulder = pose?.[LEFT_SHOULDER];
    const rightShoulder = pose?.[RIGHT_SHOULDER];

    if (leftShoulder && rightShoulder) {
      const l = landmarkToCanvas(leftShoulder, canvas, true);
      const r = landmarkToCanvas(rightShoulder, canvas, true);
      const shoulderWidth = distance(l, r);

      if (shoulderWidth && l && r) {
        const center = {
          x: (l.x + r.x) / 2 + (jewellery.offset_x || 0),
          y: (l.y + r.y) / 2 + (jewellery.offset_y || 0),
        };

        const width = shoulderWidth * 0.75 * (jewellery.scale || 1);
        const height = width * 0.75;

        return {
          x: center.x,
          y: center.y,
          width,
          height,
          rotation: jewellery.rotation_enabled ? angle(l, r) : 0,
          opacity: 1,
        };
      }
    }
  }

  return null;
}

export function calculateJewelleryTransforms({
  category,
  faceLandmarks,
  poseLandmarks,
  jewellery,
  canvas,
}: {
  category: "earrings" | "necklaces";
  faceLandmarks: NormalizedLandmark[];
  poseLandmarks: NormalizedLandmark[][];
  jewellery: Partial<ARJewelleryItem>;
  canvas: VirtualCanvas | null;
}): Record<string, JewelleryTransform | null> {
  if (category === "earrings") {
    return {
      left: calculateEarringTransform(
        faceLandmarks,
        "left",
        jewellery,
        canvas
      ),
      right: calculateEarringTransform(
        faceLandmarks,
        "right",
        jewellery,
        canvas
      ),
    };
  }

  if (category === "necklaces") {
    return {
      necklace: calculateNecklaceTransform(
        faceLandmarks,
        poseLandmarks,
        jewellery,
        canvas
      ),
    };
  }

  return {};
}

/**
 * Compute the visible region of the video when objectFit="cover" is applied.
 */
export function getCoverMapping(
  videoNativeW: number,
  videoNativeH: number,
  displayW: number,
  displayH: number
) {
  if (!videoNativeW || !videoNativeH || !displayW || !displayH) {
    return { scaleX: displayW, scaleY: displayH, offsetX: 0, offsetY: 0 };
  }

  const nativeAR = videoNativeW / videoNativeH;
  const displayAR = displayW / displayH;

  let renderW: number;
  let renderH: number;
  if (nativeAR > displayAR) {
    renderH = displayH;
    renderW = displayH * nativeAR;
  } else {
    renderW = displayW;
    renderH = displayW / nativeAR;
  }

  const offsetX = (displayW - renderW) / 2;
  const offsetY = (displayH - renderH) / 2;

  return {
    scaleX: renderW,
    scaleY: renderH,
    offsetX,
    offsetY,
  };
}

export function drawARAsset(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  transform: JewelleryTransform | null | undefined,
  mirror = false
): void {
  if (!image || !image.complete || image.naturalWidth === 0 || !transform || transform.opacity <= 0) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = transform.opacity;
  ctx.translate(transform.x, transform.y);

  if (mirror) {
    ctx.scale(-1, 1);
    ctx.rotate(-(transform.rotation || 0));
  } else {
    ctx.rotate(transform.rotation || 0);
  }

  ctx.drawImage(
    image,
    -transform.width / 2,
    -transform.height / 2,
    transform.width,
    transform.height
  );

  ctx.restore();
}
