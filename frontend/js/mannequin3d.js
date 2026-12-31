// Interactive sculpted 3D anatomical display mannequins (finger/hand, wrist, neck bust, ear)
// so users can immediately inspect and rotate their uploaded jewellery in true 3D try-on space.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export class MannequinTryOnView {
  constructor(hostEl) {
    this.host = hostEl;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
    this.camera.position.set(0.3, 0.85, 5.2);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced studio lighting so skin tones look sculpted and jewellery shines cleanly
    const hemi = new THREE.HemisphereLight(0xfff5ea, 0x222a33, 0.6);
    const key = new THREE.DirectionalLight(0xfff2dc, 1.55);
    key.position.set(3.5, 5, 4.5);
    key.castShadow = true;
    const rim = new THREE.DirectionalLight(0xb2d4ff, 0.8);
    rim.position.set(-4, 2.5, -3);
    const warm = new THREE.PointLight(0xffcf87, 0.65, 14);
    warm.position.set(-2, -1, 3);
    this.scene.add(hemi, key, rim, warm);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.9;
    this.controls.maxDistance = 11;

    this.mannequinGroup = new THREE.Group();
    this.pieceAnchor = new THREE.Group();
    this.scene.add(this.mannequinGroup, this.pieceAnchor);

    // Subtle luxury pedestal ring
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.35, 0.08, 64),
      new THREE.MeshStandardMaterial({ color: 0x161d22, roughness: 0.45, metalness: 0.4 }),
    );
    ped.position.y = -2.0;
    ped.receiveShadow = true;
    const pedTrim = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.018, 12, 96),
      new THREE.MeshStandardMaterial({ color: 0xd8b468, metalness: 0.95, roughness: 0.25 }),
    );
    pedTrim.rotation.x = Math.PI / 2;
    pedTrim.position.y = -1.96;
    this.scene.add(ped, pedTrim);

    this.mode = 'ring';
    this.pieceOffset = { scale: 1, dx: 0, dy: 0, rx: 0, ry: 0, rz: 0 };
    this.currentPiece = null;
    this.active = false;
    this.rafId = null;

    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: 0xbf957b,
      roughness: 0.7,
      metalness: 0.0,
      envMapIntensity: 0.45,
      sheen: 0.25,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(0xf0ccb4),
    });

    this.velvetMat = new THREE.MeshStandardMaterial({
      color: 0x151b21,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });

    this._buildMannequin('ring');
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.host);
    this.resize();
  }

  _clearGroup(g) {
    while (g.children.length) {
      const child = g.children[0];
      g.remove(child);
    }
  }

  _buildMannequin(mode) {
    this._clearGroup(this.mannequinGroup);
    this.mode = mode;

    if (mode === 'ring') {
      // Build sleek sculptural satin mannequin hand with ring finger centred cleanly at X=0
      const palm = new THREE.Mesh(new THREE.SphereGeometry(1.12, 56, 40), this.skinMat);
      palm.scale.set(1.06, 0.96, 0.42);
      palm.position.set(-0.04, -1.62, 0);
      palm.castShadow = true;
      palm.receiveShadow = true;
      this.mannequinGroup.add(palm);

      const addFinger = (x, yBottom, length, rBottom, rTop, tiltZ = 0) => {
        const grp = new THREE.Group();
        grp.position.set(x, yBottom, 0);
        grp.rotation.z = tiltZ;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, length, 56), this.skinMat);
        shaft.position.y = length / 2;
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        const tip = new THREE.Mesh(new THREE.SphereGeometry(rTop, 40, 28), this.skinMat);
        tip.position.y = length;
        grp.add(shaft, tip);
        this.mannequinGroup.add(grp);
      };

      // Ring finger centered at X=0 so the 3D ring sits visibly above the palm knuckle
      addFinger(0, -0.92, 2.22, 0.30, 0.25, 0);
      addFinger(-0.74, -0.92, 2.48, 0.28, 0.23, 0.05);
      addFinger(0.71, -0.96, 1.78, 0.25, 0.20, -0.1);

      this.pieceAnchor.position.set(0, 0.2, 0);
      this.camera.position.set(0.5, 0.9, 5.9);
      this.controls.target.set(-0.04, 0.15, 0);
      this.baseScale = 1.0;
    } else if (mode === 'bracelet') {
      // Sculpted forearm/wrist column lying tilted for dramatic bangle presentation
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.72, 3.6, 56), this.skinMat);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = 0.2;
      arm.position.set(0, -0.1, 0);
      arm.scale.set(0.78, 1, 1);
      arm.castShadow = true;
      arm.receiveShadow = true;
      const capL = new THREE.Mesh(new THREE.SphereGeometry(0.58, 32, 24), this.skinMat);
      capL.scale.set(0.78, 1, 1);
      capL.position.set(1.78, -0.1, -0.35);
      this.mannequinGroup.add(arm, capL);

      this.pieceAnchor.position.set(0, -0.1, 0);
      this.camera.position.set(0.4, 0.9, 4.6);
      this.controls.target.set(0, -0.1, 0);
      this.baseScale = 1.6;
    } else if (mode === 'necklace') {
      // Classic jewellery atelier bust display stand (obsidian velvet + subtle gold collar curve)
      const neckPts = [
        new THREE.Vector2(0.01, -1.7),
        new THREE.Vector2(1.45, -1.55),
        new THREE.Vector2(1.38, -0.85),
        new THREE.Vector2(0.95, -0.22),
        new THREE.Vector2(0.54, 0.35),
        new THREE.Vector2(0.49, 1.05),
        new THREE.Vector2(0.46, 1.38),
        new THREE.Vector2(0.01, 1.44),
      ];
      const bust = new THREE.Mesh(new THREE.LatheGeometry(neckPts, 72), this.velvetMat);
      bust.scale.set(1.18, 1, 0.62);
      bust.position.y = -0.2;
      bust.castShadow = true;
      bust.receiveShadow = true;
      this.mannequinGroup.add(bust);

      this.pieceAnchor.position.set(0, -0.18, 0.72);
      this.camera.position.set(0, 0.2, 6.2);
      this.controls.target.set(0, -0.15, 0);
      this.baseScale = 1.05;
    } else {
      // Sculpted minimalist display card/ear stand for earrings pair
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 2.2, 0.14),
        this.velvetMat,
      );
      card.position.set(0, -0.15, -0.28);
      card.castShadow = true;
      card.receiveShadow = true;
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(2.68, 2.28, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xd8b468, metalness: 0.9, roughness: 0.28 }),
      );
      frame.position.set(0, -0.15, -0.32);

      // Subtle glowing ear-stud pins
      for (const x of [-0.62, 0.62]) {
        const pin = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 16, 12),
          new THREE.MeshStandardMaterial({ color: 0xd8b468, metalness: 1, roughness: 0.2 }),
        );
        pin.position.set(x, 0.5, -0.18);
        this.mannequinGroup.add(pin);
      }
      this.mannequinGroup.add(frame, card);

      this.pieceAnchor.position.set(0, 0.05, 0.06);
      this.camera.position.set(0, 0.2, 4.3);
      this.controls.target.set(0, 0, 0);
      this.baseScale = 1.0;
    }

    this.controls.update();
  }

  setMode(mode) {
    if (this.mode !== mode) {
      this._buildMannequin(mode);
      this._applyTransform();
    }
  }

  setPiece(object3d) {
    this._clearGroup(this.pieceAnchor);
    this.currentPiece = null;
    if (!object3d) return;

    const clone = object3d.clone(true);
    // Normalize scale & center onto anchor
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    clone.position.sub(center);

    const wrapper = new THREE.Group().add(clone);
    const maxDim = Math.max(0.001, size.x, size.y, size.z);

    if (this.mode === 'ring') {
      // Scale ring generously so its inner bore cleanly hugs the sculpted ring finger
      const innerFit = Math.max(0.001, Math.min(size.x, size.z) || maxDim);
      const fitScale = 0.86 / Math.max(maxDim, innerFit);
      wrapper.scale.setScalar(fitScale);
      wrapper.rotation.x = 0.14;
    } else if (this.mode === 'bracelet') {
      wrapper.scale.setScalar(1.55 / maxDim);
      wrapper.rotation.z = Math.PI / 2;
    } else if (this.mode === 'necklace') {
      wrapper.scale.setScalar(1.8 / maxDim);
    } else {
      wrapper.scale.setScalar(1.9 / maxDim);
    }

    this.currentPiece = wrapper;
    this.pieceAnchor.add(wrapper);
    this._applyTransform();
  }

  setTransform(t) {
    this.pieceOffset = { ...this.pieceOffset, ...t };
    this._applyTransform();
  }

  _applyTransform() {
    if (!this.currentPiece) return;
    const { scale, dx, dy, rx, ry, rz } = this.pieceOffset;
    const base =
      this.mode === 'ring' ? [0, 0.2, 0] :
      this.mode === 'bracelet' ? [0, -0.1, 0] :
      this.mode === 'necklace' ? [0, -0.18, 0.72] :
      [0, 0.05, 0.06];

    this.pieceAnchor.position.set(base[0] + dx * 0.65, base[1] + dy * 0.65, base[2]);
    this.pieceAnchor.scale.setScalar(scale);
    this.pieceAnchor.rotation.set(
      THREE.MathUtils.degToRad(rx),
      THREE.MathUtils.degToRad(ry),
      THREE.MathUtils.degToRad(rz),
    );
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
      if (this.currentPiece) {
        this.currentPiece.traverse(o => {
          if (o.isPoints && o.material?.opacity !== undefined) {
            o.material.opacity = Math.max(0.15, Math.sin(t / 350 + (o.userData.phase || 0)) ** 2);
          }
        });
      }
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
