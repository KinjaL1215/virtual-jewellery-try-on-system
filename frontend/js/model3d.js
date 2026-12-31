// Offscreen Three.js stage that renders a 3D model or curved ring to a transparent canvas at any angle.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bounds, hookX, makeCanvas } from './image-utils.js';

const SIZE = 768;
let renderer = null;
let environment = null;

function ensureRenderer() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
}

export async function loadModelStage(source, mode) {
  ensureRenderer();
  const buf = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  const model = gltf.scene;
  model.traverse(o => {
    if (o.material?.isMeshBasicMaterial) o.material.toneMapped = false;
  });

  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(center);

  const holder = new THREE.Group().add(model);
  const band = mode === 'ring' || mode === 'bracelet';
  if (band && size.z <= size.x && size.z <= size.y) holder.rotation.x = -Math.PI / 2;
  else if (band && size.x <= size.y) holder.rotation.z = Math.PI / 2;

  const fitted = new THREE.Group().add(holder);
  const across = Math.max(0.001, band ? Math.max(size.x, size.y, size.z) : Math.max(size.x, size.y));
  fitted.scale.setScalar(1 / across);
  return { render: createStage(fitted, band), object: fitted.clone(true) };
}

export function createStage(fitted, band = true) {
  ensureRenderer();
  const pivot = new THREE.Group().add(fitted);
  const scene = new THREE.Scene().add(pivot);
  scene.environment = environment;

  const key = new THREE.DirectionalLight(0xfff4e0, 1.4);
  key.position.set(2, 3, 4);
  scene.add(key);

  const camera = new THREE.OrthographicCamera(-0.55, 0.55, 0.55, -0.55, 0.1, 10);
  camera.position.z = 3;

  if (band) {
    // Depth-only invisible cylinder simulating finger/wrist so the back half of the band is occluded.
    const skin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.365, 0.365, 2.2, 48, 1, true),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }),
    );
    skin.renderOrder = -1;
    scene.add(skin);
  }

  return (x = 0, y = 0, z = 0) => {
    pivot.rotation.set(
      THREE.MathUtils.degToRad(x + (band ? 20 : 0)),
      THREE.MathUtils.degToRad(y),
      THREE.MathUtils.degToRad(z),
    );
    renderer.render(scene, camera);

    const out = makeCanvas(SIZE, SIZE);
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(renderer.domElement, 0, 0);
    out.hook = 0.5;
    out.hollow = false;
    if (band) return out;

    const pixels = ctx.getImageData(0, 0, SIZE, SIZE);
    const b = bounds(pixels);
    if (!b) return out;
    const cut = makeCanvas(b.w, b.h);
    cut.getContext('2d').drawImage(out, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    cut.hook = hookX(pixels, b);
    cut.hollow = false;
    return cut;
  };
}
