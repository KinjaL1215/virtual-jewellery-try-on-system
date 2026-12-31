// Renders a GLB to a transparent canvas that app.js draws like any other jewellery image.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bounds, hookX } from './image.js';

const SIZE = 768;
let renderer, environment;

function setup() {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Metal looks black without something to reflect.
  environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
}

export async function loadModel(file, mode) {
  if (!renderer) setup();
  const gltf = await new GLTFLoader().parseAsync(await file.arrayBuffer(), '');
  const model = gltf.scene;
  // Aurum's photo surfaces already have their final colours.
  model.traverse(o => { if (o.material?.isMeshBasicMaterial) o.material.toneMapped = false; });
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.position.sub(box.getCenter(new THREE.Vector3()));
  const holder = new THREE.Group().add(model);
  const band = mode === 'ring' || mode === 'bracelet';
  // A band is thinnest along its hole: point that axis along the finger or wrist (Y).
  if (band && size.z <= size.x && size.z <= size.y) holder.rotation.x = -Math.PI / 2;
  else if (band && size.x <= size.y) holder.rotation.z = Math.PI / 2;
  const fitted = new THREE.Group().add(holder);
  const across = band ? [size.x, size.y, size.z].sort((a, b) => b - a)[0] : Math.max(size.x, size.y);
  fitted.scale.setScalar(1 / across);
  return stage(fitted, band);
}

// Puts a model on the stage and returns a function that renders it at any angle.
export function stage(fitted, band = true) {
  if (!renderer) setup();
  const pivot = new THREE.Group().add(fitted);
  const scene = new THREE.Scene().add(pivot);
  scene.environment = environment;
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
  camera.position.z = 3;
  if (band) {
    // Invisible finger/wrist: writes depth only, so it hides the back of the band.
    const skin = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 2, 48, 1, true), new THREE.MeshBasicMaterial({ colorWrite: false }));
    skin.renderOrder = -1;
    scene.add(skin);
  }

  return (x, y, z) => {
    pivot.rotation.set(THREE.MathUtils.degToRad(x + (band ? 20 : 0)), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = out.height = SIZE;
    const c = out.getContext('2d', { willReadFrequently: true });
    c.drawImage(renderer.domElement, 0, 0);
    out.hook = 0.5;
    if (band) return out; // keep centred on the finger or wrist
    const pixels = c.getImageData(0, 0, SIZE, SIZE), b = bounds(pixels);
    if (!b) return out;
    const cut = document.createElement('canvas');
    cut.width = b.w; cut.height = b.h;
    cut.getContext('2d').drawImage(out, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    cut.hook = hookX(pixels, b);
    return cut;
  };
}