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
