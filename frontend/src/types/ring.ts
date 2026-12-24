export type FingerId = "index" | "middle" | "ring" | "pinky";

export type MetalFinish = "gold" | "rose-gold" | "silver" | "platinum";

export type ProceduralRingDesignId =
  | "solitaire"
  | "classic-band"
  | "halo"
  | "pave";

export type UploadedRingPhotoId =
  | "BWR81"
  | "BWR82"
  | "BWR84"
  | "BWR90"
  | "BWR91";

export type RingDesignId =
  | ProceduralRingDesignId
  | UploadedRingPhotoId
  | "custom";

export type InputMode = "upload" | "camera";

export type DetectionStatusCode =
  | "idle"
  | "loading"
  | "no_hand"
  | "occluded"
  | "blurry"
  | "out_of_frame"
  | "low_confidence"
  | "bad_angle"
  | "ready"
  | "error";

export interface DetectionState {
  code: DetectionStatusCode;
  message: string;
  confidence: number; // 0..1
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface FingerLandmarkSpec {
  id: FingerId;
  label: string;
  shortLabel: string;
  /** MediaPipe landmark indices: [MCP, PIP, DIP, TIP] */
  indices: [number, number, number, number];
  /** Adjacent MCP indices used for anatomical finger-width scaling */
  neighbors: number[];
  /** Typical ratio of proximal finger width to adjacent MCP spacing */
  widthToNeighborRatio: number;
  /** Typical ratio of proximal finger width to wrist-to-middle-MCP palm length */
  widthToPalmRatio: number;
  /** Placement factor along MCP -> PIP (0 = MCP knuckle, 1 = PIP joint) */
  defaultPlacementT: number;
}

/**
 * MediaPipe Hand Landmarker 21-point topology:
 *  0: Wrist
 *  1-4: Thumb (CMC, MCP, IP, TIP)
 *  5-8: Index (MCP, PIP, DIP, TIP)
 *  9-12: Middle (MCP, PIP, DIP, TIP)
 *  13-16: Ring (MCP, PIP, DIP, TIP)
 *  17-20: Pinky (MCP, PIP, DIP, TIP)
 */
export const FINGER_SPECS: Record<FingerId, FingerLandmarkSpec> = {
  index: {
    id: "index",
    label: "Index Finger",
    shortLabel: "Index",
    indices: [5, 6, 7, 8],
    neighbors: [9],
    widthToNeighborRatio: 0.72,
    widthToPalmRatio: 0.215,
    defaultPlacementT: 0.40,
  },
  middle: {
    id: "middle",
    label: "Middle Finger",
    shortLabel: "Middle",
    indices: [9, 10, 11, 12],
    neighbors: [5, 13],
    widthToNeighborRatio: 0.78,
    widthToPalmRatio: 0.222,
    defaultPlacementT: 0.39,
  },
  ring: {
    id: "ring",
    label: "Ring Finger",
    shortLabel: "Ring",
    indices: [13, 14, 15, 16],
    neighbors: [9, 17],
    widthToNeighborRatio: 0.75,
    widthToPalmRatio: 0.205,
    defaultPlacementT: 0.38,
  },
  pinky: {
    id: "pinky",
    label: "Pinky Finger",
    shortLabel: "Pinky",
    indices: [17, 18, 19, 20],
    neighbors: [13],
    widthToNeighborRatio: 0.66,
    widthToPalmRatio: 0.178,
    defaultPlacementT: 0.39,
  },
};

export const FINGER_ORDER: FingerId[] = ["index", "middle", "ring", "pinky"];

export interface MetalFinishSpec {
  id: MetalFinish;
  label: string;
  swatch: string;
  color: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  envMapIntensity: number;
}

export const METAL_FINISHES: Record<MetalFinish, MetalFinishSpec> = {
  gold: {
    id: "gold",
    label: "Gold",
    swatch: "linear-gradient(135deg, #f8e3a1 0%, #d4a63a 55%, #9c6e12 100%)",
    color: 0xe3b857,
    metalness: 0.96,
    roughness: 0.18,
    clearcoat: 0.2,
    envMapIntensity: 1.5,
  },
  "rose-gold": {
    id: "rose-gold",
    label: "Rose Gold",
    swatch: "linear-gradient(135deg, #f6d0c4 0%, #d88f7d 55%, #a15c4e 100%)",
    color: 0xdca08c,
    metalness: 0.95,
    roughness: 0.2,
    clearcoat: 0.2,
    envMapIntensity: 1.45,
  },
  silver: {
    id: "silver",
    label: "Silver",
    swatch: "linear-gradient(135deg, #ffffff 0%, #cfd3d8 55%, #8b9199 100%)",
    color: 0xd9dde2,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.25,
    envMapIntensity: 1.55,
  },
  platinum: {
    id: "platinum",
    label: "Platinum",
    swatch: "linear-gradient(135deg, #f0f2f5 0%, #bfc5cc 50%, #757c85 100%)",
    color: 0xc8cdd4,
    metalness: 0.98,
    roughness: 0.14,
    clearcoat: 0.3,
    envMapIntensity: 1.65,
  },
};

export const METAL_FINISH_ORDER: MetalFinish[] = [
  "gold",
  "rose-gold",
  "silver",
  "platinum",
];

export interface RingDesignSpec {
  id: UploadedRingPhotoId;
  label: string;
  description: string;
  thumbnail: string;
}

export const RING_DESIGNS: RingDesignSpec[] = [
  {
    id: "BWR81",
    label: "BWR81 · Sunburst Halo",
    description: "Floral diamond sunburst halo on a gold band",
    thumbnail: "/jewellery/BWR81.png",
  },
  {
    id: "BWR82",
    label: "BWR82 · Double Heart",
    description: "Twin heart-shaped diamond halos in gold",
    thumbnail: "/jewellery/BWR82.jpeg",
  },
  {
    id: "BWR84",
    label: "BWR84 · Emerald Bezel",
    description: "Bezel-set emerald-cut diamond on cutout band",
    thumbnail: "/jewellery/BWR84.jpeg",
  },
  {
    id: "BWR90",
    label: "BWR90 · Green Blossom",
    description: "5-petal pavé flower with green center diamond",
    thumbnail: "/jewellery/BWR90.png",
  },
  {
    id: "BWR91",
    label: "BWR91 · Wide Pavé Emerald",
    description: "Wide gold band with diagonal pavé & emerald cut",
    thumbnail: "/jewellery/BWR91.png",
  },
];

export function getRingRendererDesignId(id: RingDesignId): RingDesignId {
  return id;
}

export interface FingerMetrics {
  fingerId: FingerId;
  /** Ring center in canvas pixel coordinates */
  centerPx: Point2D;
  /** Unit axis vector along proximal phalanx (MCP -> PIP) in pixel space */
  axisPx: Point2D;
  /** Unit perpendicular vector across the finger width in pixel space */
  normalPx: Point2D;
  /** Estimated finger width in canvas pixels at the ring placement point */
  widthPx: number;
  /** Raw anatomical width estimate before edge refinement (px) */
  anatomicalWidthPx: number;
  /** Whether local edge refinement found crisp finger boundaries */
  edgeRefined: boolean;
  /** Length of the proximal phalanx in pixels */
  proximalLengthPx: number;
  /** Palm reference length (wrist -> middle MCP) in pixels */
  palmLengthPx: number;
  /** Roll angle in radians (in-plane orientation of finger axis, 0 = pointing right, -PI/2 = up) */
  angleRad: number;
  /** Depth tilt sin estimate (-1..1), positive when PIP is closer to camera than MCP */
  tiltZ: number;
  /** True when the back of the hand (dorsal side) faces the camera */
  isBackOfHand: boolean;
  /** MediaPipe handedness label ("Left" | "Right") */
  handedness: string;
  /** Detection confidence score (0..1) */
  confidence: number;
  /** Estimated US ring size (4.0 - 13.0) */
  estimatedRingSizeUS: number;
  /** Estimated inner diameter in mm (relative heuristic) */
  estimatedInnerDiameterMm: number;
  /** All 4 finger landmarks in pixel coordinates [MCP, PIP, DIP, TIP] */
  fingerPointsPx: [Point2D, Point2D, Point2D, Point2D];
  /** Full 21 hand landmarks in pixel coordinates (for debug overlay) */
  allLandmarksPx: Point2D[];
  /** Edge sharpness metric (higher = sharper) */
  sharpness: number;
  /** Width in pixels used for the occlusion cylinder */
  occlusionWidthPx: number;
  /** Normalized scene luminance around the finger (0.45..1.15) for realistic lighting match */
  sceneLuminance: number;
}

export interface RingRenderConfig {
  designId: RingDesignId;
  metalFinish: MetalFinish;
  /** Manual multiplier applied on top of detected finger width (0.7 - 1.35) */
  manualScale: number;
  /** Offset along MCP -> PIP added to default placement factor (-0.15..0.22) */
  positionOffset: number;
}
