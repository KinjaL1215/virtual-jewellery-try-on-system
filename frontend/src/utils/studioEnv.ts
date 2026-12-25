import * as THREE from "three";

/**
 * Generates a procedural High-Dynamic-Range (HDR) Equirectangular studio map
 * using Float32 luminance values (up to 12.0 on specular softboxes, 0.015 on
 * contrast baffles) and converts it via PMREMGenerator.
 *
 * Self-contained (zero external HDR downloads or licensing issues) and produces
 * rich dark-to-bright metallic gradients on gold, platinum, and faceted gems.
 */
export function createJewelryStudioEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);

  // Softbox & accent definitions in (u, v) equirectangular space
  const lights = [
    // Overhead warm-white key softbox
    { u: 0.5, v: 0.82, ru: 0.22, rv: 0.11, r: 9.5, g: 9.0, b: 8.2 },
    // Left cool fill strip
    { u: 0.22, v: 0.58, ru: 0.06, rv: 0.24, r: 4.8, g: 5.5, b: 7.2 },
    // Right warm accent strip
    { u: 0.78, v: 0.58, ru: 0.06, rv: 0.24, r: 7.2, g: 6.4, b: 5.2 },
    // Crisp specular pinpoint glint (top-front-right)
    { u: 0.62, v: 0.74, ru: 0.035, rv: 0.035, r: 12.0, g: 11.6, b: 10.8 },
    // Secondary pinpoint glint (top-left)
    { u: 0.36, v: 0.7, ru: 0.03, rv: 0.03, r: 9.0, g: 9.5, b: 11.0 },
    // Back rim kicker
    { u: 0.04, v: 0.66, ru: 0.1, rv: 0.14, r: 6.5, g: 6.3, b: 6.0 },
  ];

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1); // 0 = bottom (-Y), 1 = top (+Y)
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);

      // Studio gradient base: dark floor bounce -> neutral mid -> soft ceiling
      let r = v < 0.42 ? 0.05 + v * 0.18 : 0.12 + (v - 0.42) * 0.42;
      let g = v < 0.42 ? 0.045 + v * 0.16 : 0.12 + (v - 0.42) * 0.4;
      let b = v < 0.42 ? 0.04 + v * 0.14 : 0.13 + (v - 0.42) * 0.42;

      // Dark contrast baffles near horizon so gold & silver show crisp dark edges
      const baffleBand = Math.exp(-Math.pow((v - 0.38) / 0.09, 2));
      const baffleFade = 1.0 - 0.72 * baffleBand;
      r *= baffleFade;
      g *= baffleFade;
      b *= baffleFade;

      // Accumulate HDR softboxes with wrap-around in U
      for (const l of lights) {
        let du = Math.abs(u - l.u);
        if (du > 0.5) du = 1.0 - du;
        const dv = v - l.v;
        const d2 = (du * du) / (l.ru * l.ru) + (dv * dv) / (l.rv * l.rv);
        if (d2 < 9.0) {
          const w = Math.exp(-d2 * 1.4);
          r += l.r * w;
          g += l.g * w;
          b += l.b * w;
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const hdrTex = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(hdrTex).texture;

  hdrTex.dispose();
  pmrem.dispose();

  return envTex;
}

export interface PBRJewelleryMaterials {
  gold: THREE.MeshPhysicalMaterial;
  goldWarm: THREE.MeshPhysicalMaterial;
  roseGold: THREE.MeshPhysicalMaterial;
  silver: THREE.MeshPhysicalMaterial;
  platinum: THREE.MeshPhysicalMaterial;
  diamond: THREE.MeshPhysicalMaterial;
  ruby: THREE.MeshPhysicalMaterial;
  emerald: THREE.MeshPhysicalMaterial;
  sapphire: THREE.MeshPhysicalMaterial;
  pearl: THREE.MeshPhysicalMaterial;
}

export function createPBRJewelleryMaterials(): PBRJewelleryMaterials {
  return {
    gold: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xe6be62),
      metalness: 1.0,
      roughness: 0.13,
      clearcoat: 0.2,
      clearcoatRoughness: 0.08,
      reflectivity: 1.0,
      envMapIntensity: 1.65,
    }),
    goldWarm: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd2a142),
      metalness: 1.0,
      roughness: 0.2,
      clearcoat: 0.15,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.5,
    }),
    roseGold: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xdea18d),
      metalness: 1.0,
      roughness: 0.15,
      clearcoat: 0.2,
      clearcoatRoughness: 0.09,
      envMapIntensity: 1.55,
    }),
    silver: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xe2e6eb),
      metalness: 1.0,
      roughness: 0.12,
      clearcoat: 0.25,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.7,
    }),
    platinum: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xcfd4dc),
      metalness: 1.0,
      roughness: 0.11,
      clearcoat: 0.3,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.75,
    }),
    diamond: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      metalness: 0.02,
      roughness: 0.015,
      transmission: 0.92,
      ior: 2.417,
      dispersion: 0.044,
      thickness: 0.9,
      specularIntensity: 1.0,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      attenuationColor: new THREE.Color(0xf4f8ff),
      attenuationDistance: 1.6,
      envMapIntensity: 2.25,
    }),
    ruby: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xc81d3d),
      metalness: 0.04,
      roughness: 0.04,
      transmission: 0.72,
      ior: 1.77,
      dispersion: 0.018,
      thickness: 0.7,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      attenuationColor: new THREE.Color(0x9e0b27),
      attenuationDistance: 0.8,
      envMapIntensity: 1.9,
    }),
    emerald: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x1f7a44),
      metalness: 0.04,
      roughness: 0.05,
      transmission: 0.74,
      ior: 1.58,
      dispersion: 0.016,
      thickness: 0.7,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      attenuationColor: new THREE.Color(0x0f4d28),
      attenuationDistance: 0.75,
      envMapIntensity: 1.9,
    }),
    sapphire: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x2152b8),
      metalness: 0.04,
      roughness: 0.04,
      transmission: 0.76,
      ior: 1.77,
      dispersion: 0.02,
      thickness: 0.7,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      attenuationColor: new THREE.Color(0x0f2d75),
      attenuationDistance: 0.8,
      envMapIntensity: 1.95,
    }),
    pearl: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xfaf4ec),
      metalness: 0.04,
      roughness: 0.14,
      clearcoat: 0.95,
      clearcoatRoughness: 0.1,
      iridescence: 0.72,
      iridescenceIOR: 1.38,
      sheen: 0.45,
      sheenColor: new THREE.Color(0xfff3e2),
      envMapIntensity: 1.45,
    }),
  };
}
