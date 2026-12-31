// 3D Jewellery Studio controller: image upload, Python U2-Net cutout, interactive Three.js editing & export.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  buildGlbViaBackend,
  cutoutViaBackend,
  prepareViaBackend,
  runTripoReconstruction,
} from './api.js';
import {
  addPart,
  assemblePiece,
  buildProceduralRing,
  buildReliefFromImage,
  createMaterial,
} from './builders.js';
import {
  blobToCanvas,
  canvasToBlob,
  clientCutoutCanvas,
  loadImage,
} from './image-utils.js';

const LIGHT_PRESETS = {
  atelier: { bg: 'radial-gradient(ellipse at 50% 42%, #241e18 0%, #0e1013 60%, #07080a 100%)', key: 0xfff0d4, rim: 0x9ec4ff, warm: 0xffc778, exposure: 1.08 },
  daylight: { bg: 'radial-gradient(ellipse at 50% 42%, #2a343d 0%, #151c22 60%, #0b1014 100%)', key: 0xffffff, rim: 0xdbeafe, warm: 0xe5e7eb, exposure: 1.15 },
  obsidian: { bg: 'radial-gradient(ellipse at 50% 42%, #192028 0%, #090c10 62%, #040507 100%)', key: 0xf4f7ff, rim: 0x7dd3fc, warm: 0xd8b468, exposure: 1.12 },
  rose: { bg: 'radial-gradient(ellipse at 50% 42%, #2d1e22 0%, #130d10 62%, #080607 100%)', key: 0xffe4e6, rim: 0xfbcfe8, warm: 0xfdba74, exposure: 1.08 },
};

const PRESET_DEFS = {
  solitaire: { title: 'Solitaire Diamond Ring', stones: 1, metal: 'platinum', gem: 0xeaf4ff },
  trilogy: { title: 'Royal Trilogy Ring', stones: 3, metal: 'gold', gem: 0x1b4fd6 },
  ruby: { title: 'Crimson Ruby Trilogy', stones: 3, metal: 'rose', gem: 0xd0103a },
  emerald: { title: 'Emerald Eternity Band', stones: 5, metal: 'gold', gem: 0x0a9a5c },
};

export class StudioController {
  constructor({ ui, onSendToTryOn, notify, setBusy }) {
    this.ui = ui;
    this.onSendToTryOn = onSendToTryOn;
    this.notify = notify;
    this.setBusy = setBusy;

    this.backendState = { online: false, u2net_available: false, tripo_configured: false };
    this.currentFile = null;
    this.cutoutBlob = null;
    this.cutoutCanvas = null;
    this.currentMode = 'ring';
    this.selected = null;
    this.trash = [];
    this.autoRotate = true;
    this.isCustomPhoto = false;
    this.currentTitle = 'Royal Trilogy Ring';

    this._initScene();
    this._bindEvents();
    this.loadPreset('trilogy', true);
  }

  _initScene() {
    const stage = this.ui.stage;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    stage.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.camera.position.set(0.4, 1.55, 7.6);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Multi-point studio jewellery lighting
    this.hemiLight = new THREE.HemisphereLight(0xfff8ef, 0x1e293b, 0.65);
    this.keyLight = new THREE.DirectionalLight(0xfff0d4, 2.2);
    this.keyLight.position.set(4, 6, 5);
    this.keyLight.castShadow = true;
    this.rimLight = new THREE.DirectionalLight(0x9ec4ff, 1.1);
    this.rimLight.position.set(-5, 3, -4);
    this.warmLight = new THREE.PointLight(0xffc778, 1.1, 18);
    this.warmLight.position.set(-2.5, -1.5, 4);
    this.scene.add(this.hemiLight, this.keyLight, this.rimLight, this.warmLight);

    // Subtle reflective pedestal floor accent
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 96),
      new THREE.MeshStandardMaterial({ color: 0x0f1419, roughness: 0.35, metalness: 0.55, transparent: true, opacity: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.15;
    floor.receiveShadow = true;
    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(2.52, 2.57, 96),
      new THREE.MeshBasicMaterial({ color: 0xd8b468, transparent: true, opacity: 0.32, side: THREE.DoubleSide }),
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -2.14;
    this.scene.add(floor, floorRing);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.6;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 16;

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.addEventListener('dragging-changed', e => {
      this.controls.enabled = !e.value;
    });
    this.scene.add(this.gizmo.getHelper());

    this.model = new THREE.Group();
    this.scene.add(this.model);

    this._applyLighting('atelier');
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(stage);
    this.resize();

    let pointerDown = null;
    this.renderer.domElement.addEventListener('pointerdown', e => {
      pointerDown = [e.clientX, e.clientY];
      if (this.autoRotate) {
        this.controls.autoRotate = false;
      }
    });
    this.renderer.domElement.addEventListener('pointerup', e => {
      if (pointerDown && Math.hypot(e.clientX - pointerDown[0], e.clientY - pointerDown[1]) < 4 && !this.gizmo.axis) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(
          new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2),
          this.camera,
        );
        const hit = ray.intersectObject(this.model, true).find(i => i.object.isMesh);
        this.selectPart(hit?.object || null);
      }
      pointerDown = null;
    });

    this._loop = t => {
      this.rafId = requestAnimationFrame(this._loop);
      this.controls.update();
      this.model.traverse(o => {
        if (o.isPoints && o.material?.opacity !== undefined) {
          o.material.opacity = Math.max(0, Math.sin(t / 350 + (o.userData.phase || 0))) ** 2;
        }
      });
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(this._loop);
  }

  setBackendState(state) {
    this.backendState = state;
  }

  resize() {
    const w = this.ui.stage.clientWidth || 1;
    const h = this.ui.stage.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _say(msg) {
    this.ui.msg.textContent = msg;
  }

  _updateStats() {
    let meshes = 0;
    let tris = 0;
    this.model.traverse(o => {
      if (o.isMesh && o.geometry) {
        meshes++;
        const idx = o.geometry.index;
        tris += idx ? idx.count / 3 : (o.geometry.attributes.position?.count || 0) / 3;
      }
    });
    this.ui.pieceTitle.textContent = this.currentTitle;
    this.ui.pieceStats.textContent = `${meshes} parts · ${Math.round(tris).toLocaleString()} tris`;
  }

  _resetModel() {
    this.selectPart(null);
    this.scene.remove(this.model);
    this.model = new THREE.Group();
    this.scene.add(this.model);
    this.trash = [];
  }

  selectPart(mesh) {
    this.selected = mesh;
    if (mesh) {
      this.gizmo.attach(mesh);
      this.ui.selLabel.textContent = mesh.name || 'Jewellery part';
      this.ui.selLabel.classList.add('selected');
      this.ui.roughness.value = mesh.material?.roughness ?? 0.2;
      this.ui.roughnessVal.textContent = Number(this.ui.roughness.value).toFixed(2);
      this.ui.depth.value = Math.min(3, Math.max(0.3, mesh.scale.z || 1));
      this.ui.depthVal.textContent = Number(this.ui.depth.value).toFixed(2);
    } else {
      this.gizmo.detach();
      this.ui.selLabel.textContent = 'Click any part in the 3D view to edit.';
      this.ui.selLabel.classList.remove('selected');
    }
  }

  _applyLighting(name) {
    const p = LIGHT_PRESETS[name] || LIGHT_PRESETS.atelier;
    this.ui.stage.style.background = p.bg;
    this.keyLight.color.setHex(p.key);
    this.rimLight.color.setHex(p.rim);
    this.warmLight.color.setHex(p.warm);
    this.renderer.toneMappingExposure = p.exposure;
    document.querySelectorAll('[data-light]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.light === name);
    });
  }

  resetCamera() {
    this.camera.position.set(0.4, 1.55, 7.6);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  loadPreset(key, silent = false) {
    const def = PRESET_DEFS[key];
    if (!def) return;
    this._resetModel();
    const ring = buildProceduralRing({
      stones: def.stones,
      metalName: def.metal,
      centreColor: def.gem,
      bandScale: 1.08,
    });
    this.model.add(ring);
    this.currentMode = 'ring';
    this.currentTitle = def.title;
    this.isCustomPhoto = false;
    this.currentFile = null;
    this.cutoutBlob = null;
    this.cutoutCanvas = null;
    this.ui.previewCard.hidden = true;
    this.ui.fileInput.value = '';
    this._updateStats();
    this.resetCamera();
    this._say(`Loaded ${def.title}. Drag to orbit 360°, click parts to customize, or upload your own jewellery image.`);
    if (!silent) this.notify(`Loaded ${def.title}`, 'info');
  }

  async handleFile(file) {
    if (!file) return;
    if (/\.glb$/i.test(file.name)) {
      this.setBusy(true, 'Loading GLB Model', file.name);
      try {
        await this.loadGlbBuffer(await file.arrayBuffer(), file.name);
        this.currentFile = file;
        this.isCustomPhoto = false;
        this.notify('3D GLB model loaded successfully.', 'success');
      } catch (err) {
        this.notify(`Could not load GLB: ${err.message}`, 'error');
      } finally {
        this.setBusy(false);
      }
      return;
    }

    this.currentFile = file;
    this.ui.previewName.textContent = file.name;
    this.ui.previewCard.hidden = false;
    await this.rebuildFromFile(file);
  }

  async rebuildFromFile(file = this.currentFile) {
    if (!file) {
      const t = this.ui.typeSelect.value;
      if (t === 'ring') {
        this.loadPreset('trilogy');
      }
      return;
    }

    const requested = this.ui.typeSelect.value;
    const removeBg = this.ui.removeBg.checked;
    this.setBusy(true, 'Building 3D Jewellery', removeBg ? 'Running AI background removal…' : 'Generating 3D relief mesh…');

    try {
      let cutoutCanvas;
      let methodLabel = 'client-local';

      if (removeBg && this.backendState.online) {
        try {
          const res = await prepareViaBackend(file, {
            mode: requested === 'auto' ? 'photo' : requested,
            useAI: true,
            removeBg: true,
          });
          this.cutoutBlob = res.blob;
          cutoutCanvas = await blobToCanvas(res.blob);
          methodLabel = res.method;
        } catch (err) {
          console.warn('Backend cutout failed, using browser fallback:', err);
          const rawImg = await loadImage(file);
          cutoutCanvas = clientCutoutCanvas(rawImg, true);
          this.cutoutBlob = await canvasToBlob(cutoutCanvas);
          methodLabel = 'browser-fallback';
        }
      } else {
        const rawImg = await loadImage(file);
        cutoutCanvas = clientCutoutCanvas(rawImg, removeBg);
        this.cutoutBlob = await canvasToBlob(cutoutCanvas);
        methodLabel = removeBg ? 'browser-isolate' : 'original';
      }

      this.cutoutCanvas = cutoutCanvas;
      this.ui.previewImg.src = cutoutCanvas.toDataURL('image/png');
      this.ui.previewSub.textContent = `Cutout: ${methodLabel}`;

      if (requested === 'ring') {
        const gemHex = await this._detectGemColor(cutoutCanvas);
        this._resetModel();
        const ring = buildProceduralRing({
          stones: 3,
          metalName: 'gold',
          centreColor: gemHex,
          bandScale: 1.08,
        });
        this.model.add(ring);
        this.currentMode = 'ring';
        this.currentTitle = 'Custom 3-Stone Ring';
        this.isCustomPhoto = false;
      } else {
        let art = null;
        let kind = requested;
        const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

        if (requested === 'auto') {
          try {
            art = buildReliefFromImage(cutoutCanvas, { neck: false, ring: 'auto', removeBg: false, maxAnisotropy: maxAniso });
            kind = 'ringphoto';
          } catch {
            kind = 'pendant';
          }
        }

        if (!art) {
          try {
            art = buildReliefFromImage(cutoutCanvas, {
              neck: kind === 'necklace',
              ring: kind === 'ringphoto',
              removeBg: false,
              maxAnisotropy: maxAniso,
            });
          } catch (err) {
            if (kind === 'ringphoto') {
              art = buildReliefFromImage(cutoutCanvas, { neck: false, ring: false, removeBg: false, maxAnisotropy: maxAniso });
              kind = 'photo';
              this.notify('Could not detect ring opening — built sculpted 3D relief instead.', 'info');
            } else {
              throw err;
            }
          }
        }

        this._resetModel();
        const assembled = assemblePiece(art, kind);
        this.model.add(assembled);
        this.isCustomPhoto = true;
        this.currentMode =
          kind === 'ringphoto' ? 'ring' :
          kind === 'earrings' ? 'earrings' :
          kind === 'bracelet' ? 'bracelet' :
          'necklace';
        this.currentTitle = `${file.name.replace(/\.[^.]+$/, '')} (${kind})`;
      }

      this._updateStats();
      this.resetCamera();
      const summary = `Built 3D ${this.currentMode} via ${methodLabel}. Drag to orbit 360°, or click "Try This Piece On in 3D".`;
      this._say(summary);
      this.notify(`3D ${this.currentMode} ready!`, 'success');
    } catch (err) {
      this._say(err.message);
      this.notify(err.message, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  async _detectGemColor(canvas) {
    const c = document.createElement('canvas');
    c.width = c.height = 100;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(canvas, 0, 0, 100, 100);
    const d = x.getImageData(0, 0, 100, 100).data;
    const s = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 120) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b);
      if (mx > 60 && (mx - Math.min(r, g, b)) / mx > 0.35 && (b > g * 0.95 || g > r * 1.3)) {
        s[0] += r; s[1] += g; s[2] += b; n++;
      }
    }
    if (n < 25) return 0xe0f2ff;
    return new THREE.Color().setRGB(s[0] / n / 255, s[1] / n / 255, s[2] / n / 255, THREE.SRGBColorSpace).getHex();
  }

  async loadGlbBuffer(buffer, title = 'Imported 3D Model') {
    const gltf = await new GLTFLoader().parseAsync(buffer, '');
    this._resetModel();
    this.model.add(gltf.scene);

    const box = new THREE.Box3().setFromObject(gltf.scene);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(0.001, size.x, size.y, size.z);
    const k = 2.6 / maxDim;
    gltf.scene.scale.setScalar(k);
    gltf.scene.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);

    let idx = 0;
    gltf.scene.traverse(o => {
      if (o.isMesh) {
        if (!o.name) o.name = `Mesh Part ${++idx}`;
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.currentTitle = title;
    this._updateStats();
    this.resetCamera();
    this._say(`Loaded ${title}. Drag to orbit or click parts to customize.`);
  }

  async exportModel(kind) {
    const p = this.model.position.clone();
    const q = this.model.quaternion.clone();
    const s = this.model.scale.clone();
    this.model.position.set(0, 0, 0);
    this.model.quaternion.identity();
    this.model.scale.setScalar(1);
    this.model.updateMatrixWorld(true);

    const hiddenFx = [];
    this.model.traverse(o => {
      if (o.isPoints && o.parent) hiddenFx.push([o, o.parent]);
    });
    hiddenFx.forEach(([o]) => o.removeFromParent());

    try {
      if (kind === 'obj') return new OBJExporter().parse(this.model);
      return await new GLTFExporter().parseAsync(this.model, { binary: kind === 'glb' });
    } finally {
      hiddenFx.forEach(([o, par]) => par.add(o));
      this.model.position.copy(p);
      this.model.quaternion.copy(q);
      this.model.scale.copy(s);
    }
  }

  getTryOnPackage() {
    const clone = this.model.clone(true);
    // Reset showcase/photo tilt on nested ring objects so the band wraps horizontally around a finger
    clone.traverse(o => {
      if (o.name === 'ProceduralRing') o.rotation.x = 0;
      if (o.userData?.tilt) o.rotation.x = -o.userData.tilt;
    });

    return {
      mode: this.currentMode,
      object3d: clone,
      file: this.currentFile,
      cutoutBlob: this.cutoutBlob,
      cutoutCanvas: this.cutoutCanvas,
      isCustomPhoto: this.isCustomPhoto,
      title: this.currentTitle,
    };
  }

  _bindEvents() {
    const { ui } = this;

    ui.fileInput.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) this.handleFile(f);
    });

    ui.clearFile.addEventListener('click', () => {
      this.loadPreset('trilogy');
    });

    ui.typeSelect.addEventListener('change', () => {
      if (this.currentFile && !/\.glb$/i.test(this.currentFile.name)) {
        this.rebuildFromFile(this.currentFile);
      }
    });

    ui.removeBg.addEventListener('change', () => {
      if (this.currentFile && !/\.glb$/i.test(this.currentFile.name)) {
        this.rebuildFromFile(this.currentFile);
      }
    });

    // Drag and drop on both dropzone and 3D stage
    const wireDrop = (el, onFile) => {
      ['dragenter', 'dragover'].forEach(evt => el.addEventListener(evt, e => {
        e.preventDefault();
        el.classList.add('dragover');
        if (el === ui.stage) ui.dropOverlay.hidden = false;
      }));
      ['dragleave', 'drop'].forEach(evt => el.addEventListener(evt, e => {
        e.preventDefault();
        el.classList.remove('dragover');
        if (el === ui.stage) ui.dropOverlay.hidden = true;
      }));
      el.addEventListener('drop', e => {
        const f = e.dataTransfer?.files?.[0];
        if (f) onFile(f);
      });
    };
    wireDrop(ui.dropzone, f => this.handleFile(f));
    wireDrop(ui.stage, f => this.handleFile(f));

    // Presets
    document.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => this.loadPreset(btn.dataset.preset));
    });

    // Cutout PNG download
    ui.btnCutout.addEventListener('click', async () => {
      if (!this.currentFile) return this.notify('Upload a jewellery image first.', 'info');
      try {
        let blob = this.cutoutBlob;
        if (!blob && this.backendState.online) {
          blob = (await cutoutViaBackend(this.currentFile, true)).blob;
        }
        if (!blob) {
          const img = await loadImage(this.currentFile);
          blob = await canvasToBlob(clientCutoutCanvas(img, true));
        }
        this._downloadBlob(blob, 'aurum-cutout.png');
        this.notify('Downloaded clean transparent cutout PNG.', 'success');
      } catch (err) {
        this.notify(err.message, 'error');
      }
    });

    // Server-side Python GLB generation
    ui.btnPythonGlb.addEventListener('click', async () => {
      if (!this.currentFile || /\.glb$/i.test(this.currentFile.name)) {
        return this.notify('Upload a jewellery image (PNG/JPG/WebP) first.', 'info');
      }
      if (!this.backendState.online) {
        return this.notify('Python backend is offline. Start it with: python run.py', 'error');
      }
      this.setBusy(true, 'Generating Python 3D GLB', 'Building relief mesh with SciPy & Trimesh…');
      try {
        const mode = ui.typeSelect.value === 'auto' ? 'pendant' : ui.typeSelect.value;
        const glb = await buildGlbViaBackend(this.currentFile, {
          mode,
          thickness: Number(ui.depth.value) || 1.0,
          useAI: ui.removeBg.checked,
        });
        await this.loadGlbBuffer(glb, `Python 3D (${mode})`);
        this._downloadBlob(new Blob([glb], { type: 'model/gltf-binary' }), `aurum-${mode}.glb`);
        this.notify('Python backend generated and loaded GLB model!', 'success');
      } catch (err) {
        this.notify(`Python GLB failed: ${err.message}`, 'error');
      } finally {
        this.setBusy(false);
      }
    });

    // Tripo AI cloud reconstruction
    ui.btnTripo.addEventListener('click', async () => {
      if (!this.currentFile || /\.glb$/i.test(this.currentFile.name)) {
        return this.notify('Upload a jewellery image first.', 'info');
      }
      if (!this.backendState.online) {
        return this.notify('Python backend is offline.', 'error');
      }
      this.setBusy(true, 'Tripo AI 3D', 'Uploading cutout to Tripo…');
      try {
        const blob = this.cutoutBlob || this.currentFile;
        const glb = await runTripoReconstruction(blob, pct => {
          this.setBusy(true, 'Tripo AI 3D', `Reconstructing 3D model… ${pct}%`);
        });
        await this.loadGlbBuffer(glb, 'Tripo AI 3D Model');
        this.notify('Tripo AI 3D model ready!', 'success');
      } catch (err) {
        this.notify(err.message, 'error');
        this._say(err.message);
      } finally {
        this.setBusy(false);
      }
    });

    // Lighting presets
    document.querySelectorAll('[data-light]').forEach(btn => {
      btn.addEventListener('click', () => this._applyLighting(btn.dataset.light));
    });

    // Turntable & camera
    ui.btnAutoRotate.addEventListener('click', () => {
      this.autoRotate = !this.autoRotate;
      this.controls.autoRotate = this.autoRotate;
      ui.btnAutoRotate.classList.toggle('active', this.autoRotate);
      ui.btnAutoRotate.setAttribute('aria-pressed', String(this.autoRotate));
    });
    ui.btnResetCam.addEventListener('click', () => this.resetCamera());
    ui.btnSnap.addEventListener('click', () => {
      this.renderer.render(this.scene, this.camera);
      const a = document.createElement('a');
      a.download = 'aurum-studio-snapshot.png';
      a.href = this.renderer.domElement.toDataURL('image/png');
      a.click();
      this.notify('Studio snapshot saved.', 'success');
    });

    // Part editor
    document.querySelectorAll('[data-mat]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!this.selected) return this.notify('Click a 3D part first to change its material.', 'info');
        const mat = createMaterial(btn.dataset.mat);
        this.selected.material = mat;
        this.ui.roughness.value = mat.roughness;
        this.ui.roughnessVal.textContent = mat.roughness.toFixed(2);
        document.querySelectorAll('[data-mat]').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    ui.roughness.addEventListener('input', e => {
      const v = Number(e.target.value);
      ui.roughnessVal.textContent = v.toFixed(2);
      if (this.selected?.material) this.selected.material.roughness = v;
    });

    ui.depth.addEventListener('input', e => {
      const v = Number(e.target.value);
      ui.depthVal.textContent = v.toFixed(2);
      if (this.selected) this.selected.scale.z = v;
    });

    document.querySelectorAll('[data-gizmo]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.gizmo.setMode(btn.dataset.gizmo);
        document.querySelectorAll('[data-gizmo]').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    ui.btnSmooth.addEventListener('click', () => {
      if (!this.selected) return this.notify('Select a part to smooth.', 'info');
      let g = this.selected.geometry.clone();
      if (!g.index) g = mergeVertices(g);
      const p = g.attributes.position;
      const idx = g.index.array;
      const sum = new Float32Array(p.count * 3);
      const count = new Uint32Array(p.count);
      for (let i = 0; i < idx.length; i += 3) {
        for (let j = 0; j < 3; j++) {
          const a = idx[i + j];
          const b = idx[i + (j + 1) % 3];
          count[a]++; sum[a * 3] += p.getX(b); sum[a * 3 + 1] += p.getY(b); sum[a * 3 + 2] += p.getZ(b);
          count[b]++; sum[b * 3] += p.getX(a); sum[b * 3 + 1] += p.getY(a); sum[b * 3 + 2] += p.getZ(a);
        }
      }
      for (let i = 0; i < p.count; i++) {
        if (count[i]) {
          p.setXYZ(
            i,
            (p.getX(i) + sum[i * 3] / count[i]) / 2,
            (p.getY(i) + sum[i * 3 + 1] / count[i]) / 2,
            (p.getZ(i) + sum[i * 3 + 2] / count[i]) / 2,
          );
        }
      }
      g.computeVertexNormals();
      this.selected.geometry = g;
      this.notify('Mesh smoothed.', 'info');
    });

    ui.btnAddGem.addEventListener('click', () => {
      const gem = addPart(this.model, new THREE.OctahedronGeometry(0.18, 1), 'diamond', 'Added Gemstone');
      gem.position.set(0, 0.25, 0.65);
      this.selectPart(gem);
      this._updateStats();
    });

    ui.btnDuplicate.addEventListener('click', () => {
      if (!this.selected) return;
      const copy = this.selected.clone();
      copy.geometry = copy.geometry.clone();
      copy.material = copy.material.clone();
      copy.position.x += 0.35;
      this.selected.parent.add(copy);
      this.selectPart(copy);
      this._updateStats();
    });

    ui.btnDelete.addEventListener('click', () => {
      if (!this.selected) return;
      this.trash.push([this.selected, this.selected.parent]);
      this.selected.removeFromParent();
      this.selectPart(null);
      this._updateStats();
    });

    ui.btnUndo.addEventListener('click', () => {
      const last = this.trash.pop();
      if (last) {
        last[1].add(last[0]);
        this.selectPart(last[0]);
        this._updateStats();
      }
    });

    // Exports
    document.querySelectorAll('[data-export]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!this.model.children.length) return this.notify('Create a model first.', 'info');
        const kind = btn.dataset.export;
        try {
          const data = await this.exportModel(kind);
          const blob = new Blob([kind === 'gltf' ? JSON.stringify(data) : data]);
          this._downloadBlob(blob, `aurum-jewellery.${kind}`);
          this.notify(`Exported ${kind.toUpperCase()} model.`, 'success');
        } catch (err) {
          this.notify(`Export failed: ${err.message}`, 'error');
        }
      });
    });

    // Send to Try-On
    ui.btnSendToTryon.addEventListener('click', () => {
      this.onSendToTryOn(this.getTryOnPackage());
    });
  }

  _downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}
