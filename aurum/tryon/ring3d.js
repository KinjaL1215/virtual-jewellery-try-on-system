// A real 3D ring: a round metal band with claw-set stones on the front only.
import * as THREE from 'three';

export function buildRing(count, metal, centre) {
  const ring = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: metal, metalness: 1, roughness: 0.16, side: THREE.DoubleSide });
  const white = new THREE.MeshStandardMaterial({ color: '#d8dce2', metalness: 1, roughness: 0.15 });
  const profile = [[0.385, -0.05], [0.415, -0.06], [0.425, -0.045], [0.425, 0.045], [0.415, 0.06], [0.385, 0.05], [0.378, 0], [0.385, -0.05]];
  ring.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 96), gold));

  const size = count === 1 ? 0.14 : count === 3 ? 0.105 : 0.07;
  // Brilliant cut: pointed base, wide girdle, flat table.
  const cut = new THREE.LatheGeometry([[0, -0.6], [1, 0], [0.96, 0.08], [0.58, 0.42], [0, 0.42]].map(([x, y]) => new THREE.Vector2(x * size, y * size)), 12).toNonIndexed();
  cut.computeVertexNormals();
  // Facets get alternating shades so the stone sparkles as it turns.
  const shade = colour => {
    const g = cut.clone(), c = new THREE.Color(colour), values = [];
    for (let i = 0; i < g.attributes.position.count; i++) { const k = [1.35, 0.7, 1, 0.55, 1.15][Math.floor(i / 3) % 5]; values.push(c.r * k, c.g * k, c.b * k); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.03, envMapIntensity: 2.2 }));
  };
  const step = size * 2.05 / 0.46;
  for (let i = 0; i < count; i++) {
    const middle = i === (count - 1) / 2, angle = (i - (count - 1) / 2) * step;
    const head = new THREE.Group(), stone = shade(middle ? centre : '#eef2f8');
    stone.rotation.x = Math.PI / 2;
    head.add(stone, new THREE.Mesh(new THREE.TorusGeometry(size * 0.72, size * 0.13, 8, 32), gold));
    head.children[1].position.z = -size * 0.28;
    for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const claw = new THREE.Mesh(new THREE.SphereGeometry(size * 0.17, 16, 12), middle ? gold : white);
      claw.position.set(x * size * 0.68, y * size * 0.68, size * 0.2);
      head.add(claw);
    }
    head.position.set(Math.sin(angle) * 0.46, 0, Math.cos(angle) * 0.46);
    head.rotation.y = angle;
    ring.add(head);
  }
  return ring;
}

// Any design: the photo is bent round the finger, given thickness, and closed with a plain band at the back.
export function buildPhotoRing(photo) {
  const ring = new THREE.Group(), aspect = photo.height / photo.width;
  const turn = aspect > 0.75 ? 0.75 : 1.35, radius = 0.47, width = 2 * radius * Math.sin(turn), height = width * aspect;
  const texture = new THREE.CanvasTexture(photo);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // Darker copies just underneath make the side wall seen at an angle.
  for (let layer = 0; layer < 7; layer++) {
    const r = radius - (6 - layer) * 0.007, g = new THREE.PlaneGeometry(1, height, 80, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // The sine keeps the front view identical to the photo.
      const a = Math.asin((p.getX(i) * 2) * Math.sin(turn));
      p.setXYZ(i, r * Math.sin(a), p.getY(i), r * Math.cos(a));
    }
    const shade = layer === 6 ? 1 : 0.3 + layer * 0.07;
    ring.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5, color: new THREE.Color().setScalar(shade), toneMapped: false })));
  }
  // The back band takes the metal colour from the darker-to-middle tones of the photo.
  const d = photo.getContext('2d').getImageData(0, 0, photo.width, photo.height).data, tones = [];
  for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) tones.push([d[i], d[i + 1], d[i + 2]]);
  // Stones and highlights are pale, so a gold ring is judged by its coloured pixels.
  const warm = tones.filter(([r, g, b]) => r > g && g > b && g > r * 0.68 && r - b > r * 0.3);
  const picked = warm.length > tones.length * 0.12 ? warm : tones;
  picked.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  const metal = picked[Math.floor(picked.length * 0.6)] ?? [220, 180, 90];
  const half = Math.min(0.065, height * 0.22);
  const profile = [[0.39, -half], [0.43, -half], [0.44, 0], [0.43, half], [0.39, half], [0.39, -half]].map(p => new THREE.Vector2(...p));
  const band = new THREE.LatheGeometry(profile, 72, turn - 0.1, Math.PI * 2 - 2 * turn + 0.2);
  ring.add(new THREE.Mesh(band, new THREE.MeshStandardMaterial({ color: new THREE.Color(`rgb(${metal})`), metalness: 1, roughness: 0.2, side: THREE.DoubleSide })));
  return ring;
}