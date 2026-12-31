// Interactive 360° Three.js Jewellery Viewer for the Preview tab.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export class Jewellery3DViewer {
  constructor(hostEl) {
    this.host = hostEl;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
    this.camera.position.set(0.35, 0.85, 4.4);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xfff8ef, 0x1b242a, 0.65);
    const key = new THREE.DirectionalLight(0xfff3de, 2.1);
    key.position.set(3.5, 5, 4.5);
    key.castShadow = true;
    const rim = new THREE.DirectionalLight(0xa5d8ff, 1.0);
    rim.position.set(-4, 3, -3);
    const warm = new THREE.PointLight(0xffcf87, 0.9, 14);
    warm.position.set(-2, -1.5, 3);
    this.scene.add(hemi, key, rim, warm);

    // Subtle luxury pedestal disc so depth & 3D rotation are immediately felt
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.7, 72),
      new THREE.MeshStandardMaterial({ color: 0x141b1f, roughness: 0.4, metalness: 0.5, transparent: true, opacity: 0.55 }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -1.45;
    disc.receiveShadow = true;
    const ringTrim = new THREE.Mesh(
      new THREE.RingGeometry(1.66, 1.7, 72),
      new THREE.MeshBasicMaterial({ color: 0xd8b468, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    ringTrim.rotation.x = -Math.PI / 2;
    ringTrim.position.y = -1.44;
    this.scene.add(disc, ringTrim);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.65;
    this.controls.minDistance = 1.8;
    this.controls.maxDistance = 10;

    this.renderer.domElement.addEventListener('pointerdown', () => {
      this.controls.autoRotate = false;
    });

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.active = false;
    this.rafId = null;

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.host);
    this.resize();
  }

  clear() {
    while (this.pivot.children.length) {
      this.pivot.remove(this.pivot.children[0]);
    }
  }

  async setFromGlbBuffer(buffer) {
    const gltf = await new GLTFLoader().parseAsync(buffer, '');
    this.setObject(gltf.scene);
  }

  setObject(obj) {
    this.clear();
    if (!obj) return;
    const clone = obj.clone(true);
    clone.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material?.isMeshBasicMaterial) o.material.toneMapped = false;
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(0.001, size.x, size.y, size.z);
    const scale = 2.0 / maxDim;
    clone.scale.multiplyScalar(scale);

    const box2 = new THREE.Box3().setFromObject(clone);
    const center = box2.getCenter(new THREE.Vector3());
    clone.position.sub(center);

    this.pivot.add(clone);
    this.camera.position.set(0.35, 0.85, 4.4);
    this.controls.target.set(0, 0, 0);
    this.controls.autoRotate = true;
    this.controls.update();
  }

  setViewOffset({ scale = 1, dx = 0, dy = 0, rx = 0, ry = 0 } = {}) {
    this.pivot.scale.setScalar(scale);
    this.pivot.position.set(dx * 0.8, dy * 0.8, 0);
    this.pivot.rotation.set(THREE.MathUtils.degToRad(rx), THREE.MathUtils.degToRad(ry), 0);
  }

  captureDataURL() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.active) return;
    this.active = true;
    const loop = t => {
      if (!this.active) return;
      this.rafId = requestAnimationFrame(loop);
      this.controls.update();
      this.pivot.traverse(o => {
        if (o.isPoints && o.material?.opacity !== undefined) {
          o.material.opacity = Math.max(0.15, Math.sin(t / 350 + (o.userData.phase || 0)) ** 2);
        }
      });
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.active = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
