import * as THREE from "three";

let cachedSparkleTex: THREE.CanvasTexture | null = null;

/**
 * Generates a crisp 4-point photographic starlight glint texture
 * matching real diamond specular flares in studio jewelry photography.
 */
export function getDiamondSparkleTexture(): THREE.CanvasTexture {
  if (cachedSparkleTex) return cachedSparkleTex;

  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const c = size / 2;

    // Soft radial core glow
    const core = ctx.createRadialGradient(c, c, 0, c, c, c * 0.48);
    core.addColorStop(0, "rgba(255, 255, 255, 1.0)");
    core.addColorStop(0.22, "rgba(235, 245, 255, 0.72)");
    core.addColorStop(0.55, "rgba(200, 225, 255, 0.16)");
    core.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);

    // Sharp 4-point star flare
    const drawRay = (angle: number, length: number, width: number) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(angle);
      const grad = ctx.createLinearGradient(-length, 0, length, 0);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.42, "rgba(245,250,255,0.45)");
      grad.addColorStop(0.5, "rgba(255,255,255,0.98)");
      grad.addColorStop(0.58, "rgba(245,250,255,0.45)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, length, width, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawRay(0, c * 0.94, 2.1);
    drawRay(Math.PI / 2, c * 0.94, 2.1);
    drawRay(Math.PI / 4, c * 0.42, 1.1);
    drawRay(-Math.PI / 4, c * 0.42, 1.1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSparkleTex = tex;
  return tex;
}

/**
 * Creates an additive 4-point diamond sparkle sprite for a gemstone facet.
 */
export function createDiamondSparkle(
  scale: number,
  opacity = 0.85
): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getDiamondSparkleTexture(),
    color: 0xffffff,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale, scale, 1);
  sprite.renderOrder = 4;
  return sprite;
}
