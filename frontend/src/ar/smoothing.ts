import { AngleOneEuroFilter, OneEuroFilter } from "../utils/oneEuroFilter";

export interface JewelleryTransform {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
}

export function lerp(
  previous: number | null | undefined,
  current: number,
  factor = 0.35
): number {
  if (previous == null) return current;
  return previous + (current - previous) * factor;
}

export function smoothTransform(
  previous: JewelleryTransform | null | undefined,
  current: JewelleryTransform | null | undefined,
  factor = 0.35
): JewelleryTransform | null {
  if (!current) return null;
  if (!previous) return { ...current };

  return {
    x: lerp(previous.x, current.x, factor),
    y: lerp(previous.y, current.y, factor),
    width: lerp(previous.width, current.width, factor),
    height: lerp(previous.height, current.height, factor),
    rotation: lerp(previous.rotation, current.rotation, factor),
    opacity: lerp(previous.opacity, current.opacity, factor),
  };
}

/**
 * Adaptive One-Euro smoother for 2D/screen-space jewellery transforms.
 * Eliminates micro-jitter when still while snapping cleanly on fast movement.
 */
export class TransformOneEuroSmoother {
  private fx = new OneEuroFilter(1.35, 0.045, 1.0);
  private fy = new OneEuroFilter(1.35, 0.045, 1.0);
  private fw = new OneEuroFilter(1.15, 0.035, 1.0);
  private fh = new OneEuroFilter(1.15, 0.035, 1.0);
  private fRot = new AngleOneEuroFilter(1.3, 0.05, 1.0);
  private lastX: number | null = null;
  private lastY: number | null = null;

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fw.reset();
    this.fh.reset();
    this.fRot.reset();
    this.lastX = null;
    this.lastY = null;
  }

  filter(
    current: JewelleryTransform | null | undefined,
    dt: number
  ): JewelleryTransform | null {
    if (!current) {
      this.reset();
      return null;
    }

    // Snap immediately if target jumped > 35% of screen/jewellery width (re-acquired face)
    if (this.lastX !== null && this.lastY !== null) {
      const jump = Math.hypot(current.x - this.lastX, current.y - this.lastY);
      if (jump > Math.max(120, current.width * 1.8)) {
        this.reset();
      }
    }

    const x = this.fx.filter(current.x, dt);
    const y = this.fy.filter(current.y, dt);
    this.lastX = x;
    this.lastY = y;

    return {
      x,
      y,
      width: this.fw.filter(current.width, dt),
      height: this.fh.filter(current.height, dt),
      rotation: this.fRot.filter(current.rotation, dt),
      opacity: current.opacity,
    };
  }
}
