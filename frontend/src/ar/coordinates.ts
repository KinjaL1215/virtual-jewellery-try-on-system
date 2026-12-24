export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z?: number;
}

export interface VirtualCanvas {
  width: number;
  height: number;
}

export function landmarkToCanvas(
  landmark: NormalizedLandmark | undefined,
  canvas: VirtualCanvas | null,
  mirrored = true
): Point2D | null {
  if (!landmark || !canvas) return null;

  return {
    x: (mirrored ? 1 - landmark.x : landmark.x) * canvas.width,
    y: landmark.y * canvas.height,
  };
}

export function distance(a: Point2D | null, b: Point2D | null): number {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function angle(a: Point2D | null, b: Point2D | null): number {
  if (!a || !b) return 0;
  return Math.atan2(b.y - a.y, b.x - a.x);
}
