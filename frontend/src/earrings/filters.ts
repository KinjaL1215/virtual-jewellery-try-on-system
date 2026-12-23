/**
 * One-Euro Filter (Casiez, Roussel, Vogel — CHI 2012)
 * Adaptive low-pass filter: rock-solid stability when still, zero-lag response when moving.
 */
export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(minCutoff = 1.4, beta = 0.045, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }

  filter(x: number, dt: number): number {
    if (this.xPrev === null || dt <= 0) {
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }

    const safeDt = Math.min(Math.max(dt, 1 / 240), 0.1);
    const dx = (x - this.xPrev) / safeDt;
    const aD = this.alpha(this.dCutoff, safeDt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = this.alpha(cutoff, safeDt);
    const xHat = a * x + (1 - a) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }
}

export class Vec3OneEuroFilter {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;
  private fz: OneEuroFilter;

  constructor(minCutoff = 1.4, beta = 0.045, dCutoff = 1.0) {
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fz = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }

  filter(x: number, y: number, z: number, dt: number): [number, number, number] {
    return [
      this.fx.filter(x, dt),
      this.fy.filter(y, dt),
      this.fz.filter(z, dt),
    ];
  }
}

/**
 * Angle filter with wrap-around protection around ±π.
 */
export class AngleOneEuroFilter {
  private fSin: OneEuroFilter;
  private fCos: OneEuroFilter;

  constructor(minCutoff = 1.3, beta = 0.05, dCutoff = 1.0) {
    this.fSin = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fCos = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  reset(): void {
    this.fSin.reset();
    this.fCos.reset();
  }

  filter(angle: number, dt: number): number {
    const s = this.fSin.filter(Math.sin(angle), dt);
    const c = this.fCos.filter(Math.cos(angle), dt);
    return Math.atan2(s, c);
  }
}

export interface PendulumState {
  angleZ: number;
  velZ: number;
  angleX: number;
  velX: number;
  prevX: number | null;
  prevY: number | null;
  prevVx: number;
  prevVy: number;
  prevYaw: number | null;
}

export function createPendulumState(): PendulumState {
  return {
    angleZ: 0,
    velZ: 0,
    angleX: 0,
    velX: 0,
    prevX: null,
    prevY: null,
    prevVx: 0,
    prevVy: 0,
    prevYaw: null,
  };
}

export function resetPendulumState(s: PendulumState): void {
  s.angleZ = 0;
  s.velZ = 0;
  s.angleX = 0;
  s.velX = 0;
  s.prevX = null;
  s.prevY = null;
  s.prevVx = 0;
  s.prevVy = 0;
  s.prevYaw = null;
}

/**
 * Updates damped gravity pendulum for an earring hanging straight down in screen space.
 * Coordinates: +X right, +Y up, +Z toward camera (matching Three.js right-handed space).
 * Returns { angleZ, angleX } to apply relative to vertical world-down.
 */
export function stepPendulum(
  state: PendulumState,
  anchorX: number,
  anchorY: number,
  faceWidthPx: number,
  yawRad: number,
  dt: number,
  stiffness: number,
  damping: number,
  swingGain: number,
  maxSwingRad: number
): { angleZ: number; angleX: number } {
  const safeDt = Math.min(Math.max(dt, 1 / 240), 0.045);

  if (state.prevX === null || state.prevY === null || state.prevYaw === null || faceWidthPx <= 1) {
    state.prevX = anchorX;
    state.prevY = anchorY;
    state.prevYaw = yawRad;
    state.prevVx = 0;
    state.prevVy = 0;
    return { angleZ: 0, angleX: 0 };
  }

  // Normalized velocity & acceleration in face-widths/sec
  const vx = (anchorX - state.prevX) / (safeDt * faceWidthPx);
  const vy = (anchorY - state.prevY) / (safeDt * faceWidthPx);
  const ax = Math.max(-35, Math.min(35, (vx - state.prevVx) / safeDt));
  const ay = Math.max(-35, Math.min(35, (vy - state.prevVy) / safeDt));
  const yawVel = Math.max(-8, Math.min(8, (yawRad - state.prevYaw) / safeDt));

  state.prevX = anchorX;
  state.prevY = anchorY;
  state.prevVx = vx;
  state.prevVy = vy;
  state.prevYaw = yawRad;

  // Lateral inertia: accelerating right pushes hanging bottom left (+angleZ tilts bottom right? Check:
  // rotation about +Z by +theta rotates vector (0, -1, 0) to (+sin(theta), -cos(theta), 0)).
  // So accelerating right (+ax) should push bottom LEFT (-angleZ)!
  const driveZ = -ax * swingGain + yawVel * swingGain * 2.2;
  const driveX = -ay * swingGain * 0.45 + Math.abs(yawVel) * swingGain * 1.1;

  const accZ = -stiffness * Math.sin(state.angleZ) - damping * state.velZ + driveZ;
  const accX = -stiffness * 1.15 * Math.sin(state.angleX) - damping * 1.1 * state.velX + driveX;

  state.velZ += accZ * safeDt;
  state.angleZ += state.velZ * safeDt;
  state.velZ *= 0.992;

  state.velX += accX * safeDt;
  state.angleX += state.velX * safeDt;
  state.velX *= 0.99;

  // Clamp to natural anatomical limits
  if (state.angleZ > maxSwingRad) {
    state.angleZ = maxSwingRad;
    state.velZ *= -0.3;
  } else if (state.angleZ < -maxSwingRad) {
    state.angleZ = -maxSwingRad;
    state.velZ *= -0.3;
  }
  const maxX = maxSwingRad * 0.55;
  if (state.angleX > maxX) {
    state.angleX = maxX;
    state.velX *= -0.25;
  } else if (state.angleX < -maxX) {
    state.angleX = -maxX;
    state.velX *= -0.25;
  }

  return { angleZ: state.angleZ, angleX: state.angleX };
}
