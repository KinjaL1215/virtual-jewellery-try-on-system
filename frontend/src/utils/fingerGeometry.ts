import type { HandLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";
import {
  FINGER_SPECS,
  type DetectionState,
  type FingerId,
  type FingerMetrics,
  type Point2D,
} from "../types/ring";
import { AngleOneEuroFilter, OneEuroFilter } from "./oneEuroFilter";

export interface FingerAnalysisResult {
  detection: DetectionState;
  metrics: FingerMetrics | null;
}

export interface AnalyzeOptions {
  fingerId: FingerId;
  width: number;
  height: number;
  /** Offset added to default proximal phalanx placement ratio (MCP->PIP) */
  positionOffset?: number;
  /** When true, mirrors X coordinates (used for front-facing selfie camera) */
  mirrored?: boolean;
  /** Optional 2D context containing the current image/frame for blur & edge refinement */
  analysisCtx?: CanvasRenderingContext2D | null;
  /** Slightly relax blur threshold for compressed real-time video streams */
  isVideo?: boolean;
}

/**
 * Standard US ring size chart mapping inner diameter (mm) -> US size.
 */
const US_RING_DIAMETERS: Array<[number, number]> = [
  [4.0, 14.9],
  [5.0, 15.7],
  [6.0, 16.5],
  [7.0, 17.3],
  [8.0, 18.1],
  [9.0, 18.9],
  [10.0, 19.8],
  [11.0, 20.6],
  [12.0, 21.4],
  [13.0, 22.2],
];

function diameterMmToUsSize(diameterMm: number): number {
  if (diameterMm <= US_RING_DIAMETERS[0][1]) return US_RING_DIAMETERS[0][0];
  for (let i = 1; i < US_RING_DIAMETERS.length; i++) {
    const [s0, d0] = US_RING_DIAMETERS[i - 1];
    const [s1, d1] = US_RING_DIAMETERS[i];
    if (diameterMm <= d1) {
      const t = (diameterMm - d0) / (d1 - d0);
      return Number((s0 + t * (s1 - s0)).toFixed(1));
    }
  }
  return US_RING_DIAMETERS[US_RING_DIAMETERS.length - 1][0];
}

function toPx(lm: NormalizedLandmark, w: number, h: number, mirrored: boolean): Point2D {
  return {
    x: (mirrored ? 1 - lm.x : lm.x) * w,
    y: lm.y * h,
  };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Estimates whether the image region around the selected finger is sharp enough
 * using normalized Laplacian variance (completely background-independent),
 * and returns average luminance (0..255) for adaptive ring lighting.
 */
function measureRegionSharpnessAndLuma(
  ctx: CanvasRenderingContext2D,
  center: Point2D,
  radiusPx: number,
  w: number,
  h: number
): { sharpness: number; luma: number } {
  const half = clamp(Math.round(radiusPx), 16, 48);
  const x0 = clamp(Math.round(center.x - half), 0, Math.max(0, w - 1));
  const y0 = clamp(Math.round(center.y - half), 0, Math.max(0, h - 1));
  const rw = clamp(half * 2, 1, w - x0);
  const rh = clamp(half * 2, 1, h - y0);
  if (rw < 12 || rh < 12) return { sharpness: 100, luma: 145 };

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(x0, y0, rw, rh).data;
  } catch {
    return { sharpness: 100, luma: 145 };
  }

  // Convert to grayscale and sample discrete Laplacian on inner pixels
  const gray = new Float32Array(rw * rh);
  let lumaSum = 0;
  for (let i = 0; i < rw * rh; i++) {
    const p = i * 4;
    const g = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = g;
    lumaSum += g;
  }

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < rh - 1; y++) {
    const row = y * rw;
    for (let x = 1; x < rw - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - rw] +
        gray[idx + rw] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  const luma = lumaSum / (rw * rh);
  if (count === 0) return { sharpness: 100, luma };
  const mean = sum / count;
  return { sharpness: sumSq / count - mean * mean, luma };
}

/**
 * Background-independent local boundary refinement.
 *
 * Samples RGB color-difference gradients strictly perpendicular to the detected
 * finger shaft around the ring center. Because it looks for the strongest
 * local color discontinuity symmetric around the finger centerline within a tight
 * anatomical window [0.72 * estHalf, 1.32 * estHalf], it works equally well on
 * white, black, colorful, indoor, or outdoor backgrounds.
 */
function refineFingerWidthByEdges(
  ctx: CanvasRenderingContext2D,
  center: Point2D,
  axis: Point2D,
  normal: Point2D,
  estimatedWidthPx: number,
  maxAllowedHalfWidthPx: number,
  w: number,
  h: number
): { widthPx: number; refined: boolean } {
  const estHalf = estimatedWidthPx * 0.5;
  const minHalf = Math.max(4, estHalf * 0.72);
  const maxHalf = Math.min(maxAllowedHalfWidthPx, estHalf * 1.32);

  if (maxHalf - minHalf < 3) {
    return { widthPx: estimatedWidthPx, refined: false };
  }

  const scanOffsets = [-estimatedWidthPx * 0.18, 0, estimatedWidthPx * 0.18];
  const leftEdges: number[] = [];
  const rightEdges: number[] = [];

  let frameData: Uint8ClampedArray;
  // Crop bounding box around the scan region for fast pixel access.
  const pad = Math.ceil(maxHalf + estimatedWidthPx * 0.35 + 4);
  const bx0 = clamp(Math.floor(center.x - pad), 0, Math.max(0, w - 1));
  const by0 = clamp(Math.floor(center.y - pad), 0, Math.max(0, h - 1));
  const bx1 = clamp(Math.ceil(center.x + pad), 0, w);
  const by1 = clamp(Math.ceil(center.y + pad), 0, h);
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  if (bw < 8 || bh < 8) return { widthPx: estimatedWidthPx, refined: false };

  try {
    frameData = ctx.getImageData(bx0, by0, bw, bh).data;
  } catch {
    return { widthPx: estimatedWidthPx, refined: false };
  }

  const sampleRGB = (px: number, py: number): [number, number, number] | null => {
    const ix = Math.round(px) - bx0;
    const iy = Math.round(py) - by0;
    if (ix < 0 || ix >= bw || iy < 0 || iy >= bh) return null;
    const idx = (iy * bw + ix) * 4;
    return [frameData[idx], frameData[idx + 1], frameData[idx + 2]];
  };

  for (const along of scanOffsets) {
    const ox = center.x + axis.x * along;
    const oy = center.y + axis.y * along;

    // Sample the reference skin tone near the finger centerline
    const skin = sampleRGB(ox, oy);
    if (!skin) continue;

    const findSideEdge = (dir: 1 | -1): { d: number; strength: number } | null => {
      let bestDist = 0;
      let bestScore = 0;
      const step = 1;
      for (let d = minHalf; d <= maxHalf; d += step) {
        const inner = sampleRGB(ox + normal.x * dir * (d - 1.5), oy + normal.y * dir * (d - 1.5));
        const outer = sampleRGB(ox + normal.x * dir * (d + 1.5), oy + normal.y * dir * (d + 1.5));
        if (!inner || !outer) break;

        // Edge gradient magnitude (color difference between inside & outside)
        const grad = Math.hypot(
          outer[0] - inner[0],
          outer[1] - inner[1],
          outer[2] - inner[2]
        );

        // Distance from finger skin color (stronger when stepping off the finger)
        const skinDiff = Math.hypot(
          outer[0] - skin[0],
          outer[1] - skin[1],
          outer[2] - skin[2]
        );

        // Mild preference toward the anatomical estimate to avoid snapping onto background objects
        const prior = 1 - Math.abs(d - estHalf) / (estHalf * 0.9);
        const score = (grad * 0.72 + skinDiff * 0.28) * clamp(prior, 0.45, 1.0);

        if (score > bestScore) {
          bestScore = score;
          bestDist = d;
        }
      }

      if (bestScore < 16) return null;
      return { d: bestDist, strength: bestScore };
    };

    const left = findSideEdge(-1);
    const right = findSideEdge(1);
    if (left && right) {
      // Reject strongly asymmetric hits (usually caused by adjacent shadows or objects)
      const ratio = Math.min(left.d, right.d) / Math.max(left.d, right.d);
      if (ratio >= 0.65) {
        leftEdges.push(left.d);
        rightEdges.push(right.d);
      }
    }
  }

  if (leftEdges.length === 0 || rightEdges.length === 0) {
    return { widthPx: estimatedWidthPx, refined: false };
  }

  leftEdges.sort((a, b) => a - b);
  rightEdges.sort((a, b) => a - b);
  const medLeft = leftEdges[Math.floor(leftEdges.length / 2)];
  const medRight = rightEdges[Math.floor(rightEdges.length / 2)];
  const refinedWidth = medLeft + medRight;

  // Blend conservatively with anatomical estimate for stability
  const blended = lerp(estimatedWidthPx, refinedWidth, 0.48);
  return {
    widthPx: clamp(blended, estimatedWidthPx * 0.78, estimatedWidthPx * 1.24),
    refined: true,
  };
}

/**
 * Computes whether the back of the hand (dorsal side) or palm side faces the camera
 * using the 3D cross product of (Wrist -> Index MCP) and (Wrist -> Pinky MCP),
 * accounting for handedness and camera mirroring.
 */
function detectBackOfHand(
  lm: NormalizedLandmark[],
  handednessLabel: string,
  mirrored: boolean
): boolean {
  const wrist = lm[0];
  const indexMcp = lm[5];
  const pinkyMcp = lm[17];

  const v1 = {
    x: indexMcp.x - wrist.x,
    y: indexMcp.y - wrist.y,
    z: indexMcp.z - wrist.z,
  };
  const v2 = {
    x: pinkyMcp.x - wrist.x,
    y: pinkyMcp.y - wrist.y,
    z: pinkyMcp.z - wrist.z,
  };

  // Z component of cross product determines winding order in image space
  const crossZ = v1.x * v2.y - v1.y * v2.x;
  const isRightHand = handednessLabel.toLowerCase().includes("right");
  let isBack = isRightHand ? crossZ < 0 : crossZ > 0;
  if (mirrored) isBack = !isBack;
  return isBack;
}

/**
 * Main analyzer: validates the selected finger and calculates ring placement geometry.
 * Never returns metrics if the finger is missing, occluded, blurry, or out of frame.
 */
export function analyzeSelectedFinger(
  result: HandLandmarkerResult | null,
  options: AnalyzeOptions
): FingerAnalysisResult {
  const {
    fingerId,
    width,
    height,
    positionOffset = 0,
    mirrored = false,
    analysisCtx = null,
    isVideo = false,
  } = options;

  if (!result || !result.landmarks || result.landmarks.length === 0) {
    return {
      detection: {
        code: "no_hand",
        message:
          "No hand detected. Place your hand clearly in view with fingers slightly separated.",
        confidence: 0,
      },
      metrics: null,
    };
  }

  const lm = result.landmarks[0];
  const worldLm = result.worldLandmarks?.[0] ?? null;
  const handednessScore = result.handednesses?.[0]?.[0]?.score ?? 0.85;
  const handednessLabel =
    result.handednesses?.[0]?.[0]?.categoryName ?? "Right";

  if (handednessScore < 0.45) {
    return {
      detection: {
        code: "low_confidence",
        message:
          "Hand detection confidence is low. Please try a clearer image with better lighting.",
        confidence: handednessScore,
      },
      metrics: null,
    };
  }

  const spec = FINGER_SPECS[fingerId];
  const [mcpIdx, pipIdx, dipIdx, tipIdx] = spec.indices;

  const allLandmarksPx = lm.map((p) => toPx(p, width, height, mirrored));
  const fingerPointsPx: [Point2D, Point2D, Point2D, Point2D] = [
    allLandmarksPx[mcpIdx],
    allLandmarksPx[pipIdx],
    allLandmarksPx[dipIdx],
    allLandmarksPx[tipIdx],
  ];

  const [mcpPx, pipPx] = fingerPointsPx;
  const wristPx = allLandmarksPx[0];
  const middleMcpPx = allLandmarksPx[9];

  // 1. Out-of-frame check on MCP and PIP (critical ring zone)
  const marginX = width * 0.025;
  const marginY = height * 0.025;
  const criticalPoints = [mcpPx, pipPx];
  for (const pt of criticalPoints) {
    if (
      pt.x < marginX ||
      pt.x > width - marginX ||
      pt.y < marginY ||
      pt.y > height - marginY
    ) {
      return {
        detection: {
          code: "out_of_frame",
          message: `Your ${spec.label.toLowerCase()} is too close to the edge. Center your hand in the frame.`,
          confidence: handednessScore * 0.5,
        },
        metrics: null,
      };
    }
  }

  // 2. Palm reference scale & proximal phalanx geometry
  const palmLengthPx = dist(wristPx, middleMcpPx);
  if (palmLengthPx < Math.min(width, height) * 0.09) {
    return {
      detection: {
        code: "low_confidence",
        message:
          "Your hand is too far from the camera. Move closer or upload a higher-resolution photo.",
        confidence: handednessScore * 0.4,
      },
      metrics: null,
    };
  }

  const proximalVec = { x: pipPx.x - mcpPx.x, y: pipPx.y - mcpPx.y };
  const proximalLengthPx = Math.hypot(proximalVec.x, proximalVec.y);

  // Check for severe foreshortening (finger pointing straight into camera / curled fist)
  if (proximalLengthPx < palmLengthPx * 0.14) {
    return {
      detection: {
        code: "bad_angle",
        message: `Your ${spec.label.toLowerCase()} is curled or pointing at the camera. Extend your fingers flat for accurate ring placement.`,
        confidence: handednessScore * 0.55,
      },
      metrics: null,
    };
  }

  // 3. Edge-on hand rejection: when the hand is rotated ~75-90 deg sideways,
  // palm plane cross-product collapses and ring projection becomes unstable.
  const vPalm1 = { x: allLandmarksPx[5].x - wristPx.x, y: allLandmarksPx[5].y - wristPx.y };
  const vPalm2 = { x: allLandmarksPx[17].x - wristPx.x, y: allLandmarksPx[17].y - wristPx.y };
  const palmAreaRatio =
    Math.abs(vPalm1.x * vPalm2.y - vPalm1.y * vPalm2.x) /
    (Math.max(1, Math.hypot(vPalm1.x, vPalm1.y) * Math.hypot(vPalm2.x, vPalm2.y)));
  if (palmAreaRatio < 0.14) {
    return {
      detection: {
        code: "bad_angle",
        message: "Your hand is turned edge-on. Rotate your hand slightly toward the camera.",
        confidence: handednessScore * 0.5,
      },
      metrics: null,
    };
  }

  // 4. Occlusion / overlapping adjacent fingers check
  let minNeighborMcpDist = Infinity;
  let neighborWeightedWidthSum = 0;
  let neighborWeightCount = 0;

  for (const nIdx of spec.neighbors) {
    const nMcp = allLandmarksPx[nIdx];
    const dMcp = dist(mcpPx, nMcp);
    if (dMcp < minNeighborMcpDist) minNeighborMcpDist = dMcp;

    // If neighbor PIP is almost directly on top of our PIP, fingers are overlapping
    const nPip = allLandmarksPx[nIdx + 1];
    const dPip = dist(pipPx, nPip);
    if (dPip < palmLengthPx * 0.08 && Math.abs(lm[pipIdx].z - lm[nIdx + 1].z) > 0.04) {
      return {
        detection: {
          code: "occluded",
          message: `Your ${spec.label.toLowerCase()} appears occluded by another finger. Spread your fingers slightly apart.`,
          confidence: handednessScore * 0.5,
        },
        metrics: null,
      };
    }

    neighborWeightedWidthSum += dMcp * spec.widthToNeighborRatio;
    neighborWeightCount++;
  }

  if (minNeighborMcpDist < palmLengthPx * 0.11) {
    return {
      detection: {
        code: "occluded",
        message: `Your ${spec.label.toLowerCase()} is not clearly separated. Please show your hand more openly.`,
        confidence: handednessScore * 0.45,
      },
      metrics: null,
    };
  }

  // Unit axis along proximal phalanx (MCP -> PIP) and perpendicular across shaft
  const axisPx: Point2D = {
    x: proximalVec.x / proximalLengthPx,
    y: proximalVec.y / proximalLengthPx,
  };
  const normalPx: Point2D = {
    x: -axisPx.y,
    y: axisPx.x,
  };

  // Ring center near base of selected finger
  const placementT = clamp(spec.defaultPlacementT + positionOffset, 0.18, 0.62);
  const centerPx: Point2D = {
    x: mcpPx.x + proximalVec.x * placementT,
    y: mcpPx.y + proximalVec.y * placementT,
  };

  // 4. Anatomically grounded finger width estimate
  const palmWidthEst = palmLengthPx * spec.widthToPalmRatio;
  const neighborWidthEst =
    neighborWeightCount > 0
      ? neighborWeightedWidthSum / neighborWeightCount
      : palmWidthEst;

  // Blend palm-based and neighbor-MCP-based estimates for robustness across hand rotations
  const anatomicalWidthPx = lerp(palmWidthEst, neighborWidthEst, 0.55);

  // 5. Optional blur check & background-independent edge refinement on the finger ROI
  let sharpness = 120;
  let sceneLuminance = 0.96;
  let widthPx = anatomicalWidthPx;
  let edgeRefined = false;

  if (analysisCtx) {
    const roiStats = measureRegionSharpnessAndLuma(
      analysisCtx,
      centerPx,
      anatomicalWidthPx * 1.15,
      width,
      height
    );
    sharpness = roiStats.sharpness;
    // Map skin/scene luma (typically 60..210) -> gentle ring brightness multiplier (0.76..1.05)
    sceneLuminance = clamp(0.68 + (roiStats.luma / 220) * 0.37, 0.74, 1.05);

    const blurThreshold = isVideo ? 16 : 26;
    if (sharpness < blurThreshold) {
      return {
        detection: {
          code: "blurry",
          message: `Your ${spec.label.toLowerCase()} looks blurry. Hold your hand steady or upload a sharper image.`,
          confidence: handednessScore * 0.45,
        },
        metrics: null,
      };
    }

    const maxAllowedHalf = Math.max(
      anatomicalWidthPx * 0.65,
      minNeighborMcpDist * 0.58
    );
    const refined = refineFingerWidthByEdges(
      analysisCtx,
      centerPx,
      axisPx,
      normalPx,
      anatomicalWidthPx,
      maxAllowedHalf,
      width,
      height
    );
    widthPx = refined.widthPx;
    edgeRefined = refined.refined;
  }

  // 6. 3D orientation & tilt estimation
  let tiltZ = 0;
  if (worldLm) {
    const wMcp = worldLm[mcpIdx];
    const wPip = worldLm[pipIdx];
    const dz = wMcp.z - wPip.z; // positive when PIP is closer to camera than MCP
    const dLen = Math.hypot(wPip.x - wMcp.x, wPip.y - wMcp.y, wPip.z - wMcp.z);
    if (dLen > 1e-5) tiltZ = clamp(dz / dLen, -0.85, 0.85);
  } else {
    const dz = lm[mcpIdx].z - lm[pipIdx].z;
    tiltZ = clamp(dz * 4.5, -0.75, 0.75);
  }

  const angleRad = Math.atan2(axisPx.y, axisPx.x);
  const isBackOfHand = detectBackOfHand(lm, handednessLabel, mirrored);

  // 7. Relative estimated US ring size (calibrated assuming ~88mm average palm length)
  const avgPalmLengthMm = 88;
  const fingerWidthMm = (widthPx / palmLengthPx) * avgPalmLengthMm;
  // Inner diameter approximates ~93% of soft-tissue finger width under light fit
  const estimatedInnerDiameterMm = clamp(fingerWidthMm * 0.93, 14.2, 23.0);
  const estimatedRingSizeUS = diameterMmToUsSize(estimatedInnerDiameterMm);

  const confidence = clamp(
    handednessScore * (edgeRefined ? 1.0 : 0.92),
    0,
    0.99
  );

  return {
    detection: {
      code: "ready",
      message: `${spec.label} detected${edgeRefined ? " (boundaries refined)" : ""}.`,
      confidence,
    },
    metrics: {
      fingerId,
      centerPx,
      axisPx,
      normalPx,
      widthPx,
      anatomicalWidthPx,
      edgeRefined,
      proximalLengthPx,
      palmLengthPx,
      angleRad,
      tiltZ,
      isBackOfHand,
      handedness: handednessLabel,
      confidence,
      estimatedRingSizeUS,
      estimatedInnerDiameterMm: Number(estimatedInnerDiameterMm.toFixed(1)),
      fingerPointsPx,
      allLandmarksPx,
      sharpness,
      // Slight inset on occluder cylinder prevents z-fighting while keeping the ring wrapped tightly
      occlusionWidthPx: widthPx * 0.97,
      sceneLuminance,
    },
  };
}

/**
 * Smooths FingerMetrics across live video frames using adaptive One-Euro Filters
 * to eliminate landmark jitter while snapping immediately on finger change or rapid jumps.
 */
export class FingerMetricsSmoother {
  private prev: FingerMetrics | null = null;
  private lastTs = 0;
  private fCenterX = new OneEuroFilter(2.8, 0.08, 1.0);
  private fCenterY = new OneEuroFilter(2.8, 0.08, 1.0);

  private fWidth = new OneEuroFilter(1.05, 0.03, 1.0);
  private fOccWidth = new OneEuroFilter(1.05, 0.03, 1.0);

  private fAngle = new AngleOneEuroFilter(2.5, 0.08, 1.0);
  private fTilt = new OneEuroFilter(1.8, 0.06, 1.0);

  reset(): void {
    this.prev = null;
    this.lastTs = 0;
    this.fCenterX.reset();
    this.fCenterY.reset();
    this.fWidth.reset();
    this.fOccWidth.reset();
    this.fAngle.reset();
    this.fTilt.reset();
  }

  smooth(next: FingerMetrics, _alpha = 0.34): FingerMetrics {
    const now = performance.now();
    const dt =
      this.lastTs > 0
        ? clamp((now - this.lastTs) / 1000, 1 / 120, 0.06)
        : 1 / 60;
    this.lastTs = now;

    if (!this.prev || this.prev.fingerId !== next.fingerId) {
      this.reset();
      this.lastTs = now;
      this.prev = next;
      this.fCenterX.filter(next.centerPx.x, dt);
      this.fCenterY.filter(next.centerPx.y, dt);
      this.fWidth.filter(next.widthPx, dt);
      this.fOccWidth.filter(next.occlusionWidthPx, dt);
      this.fAngle.filter(next.angleRad, dt);
      this.fTilt.filter(next.tiltZ, dt);
      return next;
    }

    const jump = dist(this.prev.centerPx, next.centerPx);
    if (jump > next.palmLengthPx * 0.45) {
      this.reset();
      this.lastTs = now;
      this.prev = next;
      return next;
    }

    const angleRad = this.fAngle.filter(next.angleRad, dt);
    const axisPx = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const normalPx = { x: -axisPx.y, y: axisPx.x };

    const smoothed: FingerMetrics = {
      ...next,
      centerPx: {
        x: this.fCenterX.filter(next.centerPx.x, dt),
        y: this.fCenterY.filter(next.centerPx.y, dt),
      },
      axisPx,
      normalPx,
      widthPx: this.fWidth.filter(next.widthPx, dt),
      occlusionWidthPx: this.fOccWidth.filter(next.occlusionWidthPx, dt),
      angleRad,
      tiltZ: this.fTilt.filter(next.tiltZ, dt),
    };

    this.prev = smoothed;
    return smoothed;
  }
}
