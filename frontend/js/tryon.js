// Virtual Try-On controller uniting:
// 1. 3D Mannequin Preview (instant interactive 3D try-on with zero webcam/photo needed)
// 2. Your Photo AR / Manual Mode (drag, resize, rotate 3D piece with depth occlusion over any photo)
// 3. Live Camera AR Mode (MediaPipe Hand / Face / Pose tracking with smoothing & contact shadows)

import * as g from './geometry.js';
import {
  blobToCanvas,
  canvasToBlob,
  clientCutoutCanvas,
  cropTransparent,
  extractRingFront,
  loadImage,
  makeCanvas,
  rotateCanvas,
  sampleCentreGemColor,
  shrink,
} from './image-utils.js';
import { prepareViaBackend, runTripoReconstruction } from './api.js';
import { createStage, loadModelStage } from './model3d.js';
import { buildPhotoRing, buildRing } from './ring3d.js';
import { MannequinTryOnView } from './mannequin3d.js';

const MP_VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MP_MODELS_URL = 'https://storage.googleapis.com/mediapipe-models';

export class TryOnController {
  constructor({ ui, notify, setBusy, onBackToStudio, getStudioPackage }) {
    this.ui = ui;
    this.notify = notify;
    this.setBusy = setBusy;
    this.onBackToStudio = onBackToStudio;
    this.getStudioPackage = getStudioPackage;

    this.backendState = { online: false };
    this.mode = 'ring';
    this.sourceMode = 'mannequin'; // 'mannequin' | 'photo' | 'camera'
    this.activeView = false;

    this.canvas = ui.canvas;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.video = document.createElement('video');
    this.photoImg = null;

    this.mpLib = null;
    this.mpVision = null;
    this.mpModels = {};
    this.mpFailed = false;
    this.stamp = 0;
    this.memory = new Map();
    this.busyDetect = false;
    this.lastVideoTime = -1;
    this.palmFacing = false;
    this.rafId = null;

    // Uploaded jewellery state
    this.baseCutout = null;     // unrotated transparent cutout canvas
    this.preparedPiece = null;  // rotated/cropped canvas for current mode
    this.render3d = null;       // (rx, ry, rz) => transparent canvas
    this.drawnPiece = null;     // current angle rendered canvas
    this.behindPiece = null;    // 180deg Y rotated canvas for palm-facing rings
    this.studioObject3d = null; // 3D mesh from Studio for mannequin view
    this.activeGlb = false;

    // Manual drag placement in Photo mode (normalized 0..1)
    this.manualAnchor = { x: 0.5, y: 0.55, sizeRatio: 0.28 };
    this.detectedAnchors = [];
    this.dragging = false;

    this.mannequin = new MannequinTryOnView(ui.host3d);
    this._bindEvents();
    this._syncModeUI();
  }

  setBackendState(state) {
    this.backendState = state;
  }

  activate() {
    this.activeView = true;
    if (this.sourceMode === 'mannequin') {
      this.ui.host3d.hidden = false;
      this.canvas.hidden = true;
      this.mannequin.resize();
      this.mannequin.start();
    } else {
      this.ui.host3d.hidden = true;
      this.canvas.hidden = false;
      this.mannequin.stop();
      this._start2DLoop();
    }
  }

  deactivate() {
    this.activeView = false;
    this.mannequin.stop();
    this._stopCameraStream();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  async applyStudioPackage(pkg) {
    if (!pkg) return;
    this.mode = pkg.mode || 'ring';
    this._syncModeUI();
    this.mannequin.setMode(this.mode);
    this.studioObject3d = pkg.object3d || null;

    if (pkg.isCustomPhoto && pkg.cutoutCanvas) {
      this.baseCutout = cropTransparent(pkg.cutoutCanvas);
      this.ui.photoTurn.value = 0;
      this.ui.photoTurnVal.textContent = '0°';
      this.ui.ringStyle.value = '0';
      if (this.mode === 'ring' && pkg.object3d) {
        // Use the crisp full 3D curved ring straight from Studio (smooth metallic LatheGeometry band!)
        this.render3d = createStage(pkg.object3d.clone(true), true);
        this.mannequin.setPiece(pkg.object3d);
        this._updateAngleRender();
      } else {
        await this._rebuildFromCutout();
      }
    } else if (pkg.object3d) {
      this.activeGlb = false;
      this.baseCutout = null;
      this.preparedPiece = null;
      this.render3d = createStage(pkg.object3d.clone(true), this.mode === 'ring' || this.mode === 'bracelet');
      this.mannequin.setPiece(pkg.object3d);
      this._updateAngleRender();
    }

    if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    this._syncMannequinTransform();
    this._setBanner(`Loaded "${pkg.title}" in ${this.mode} mode.`);
  }

  async _handlePieceUpload(file) {
    if (!file) return;
    this.setBusy(true, 'Preparing Jewellery', `Loading ${file.name}…`);
    try {
      if (/\.glb$/i.test(file.name)) {
        const { render, object } = await loadModelStage(file, this.mode);
        this.render3d = render;
        this.studioObject3d = object;
        this.activeGlb = true;
        this.baseCutout = null;
        this.preparedPiece = null;
        this.mannequin.setPiece(object);
        this._resetAngles();
        this._updateAngleRender();
        this.notify('3D GLB loaded into Virtual Try-On!', 'success');
      } else {
        this.activeGlb = false;
        let canvas;
        if (this.backendState.online) {
          try {
            const res = await prepareViaBackend(file, {
              mode: this.mode,
              useAI: true,
              removeBg: true,
            });
            canvas = await blobToCanvas(res.blob);
            canvas.hollow = res.hollow;
            canvas.hook = res.hookX;
            if (res.gemColor) this.ui.gem.value = res.gemColor;
            if (res.metalColor) this.ui.metal.value = res.metalColor;
          } catch (err) {
            console.warn('Backend prepare failed, using browser fallback:', err);
            canvas = cropTransparent(clientCutoutCanvas(await loadImage(file), true));
          }
        } else {
          canvas = cropTransparent(clientCutoutCanvas(await loadImage(file), true));
        }

        this.baseCutout = canvas;
        this.ui.photoTurn.value = 0;
        this.ui.photoTurnVal.textContent = '0°';
        if (this.mode === 'ring') {
          this.ui.gem.value = sampleCentreGemColor(canvas);
          this.ui.ringStyle.value = '0';
        }
        await this._rebuildFromCutout();
        this.notify('Jewellery cutout ready for 3D try-on!', 'success');
      }

      if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    } catch (err) {
      this.notify(`Could not load jewellery: ${err.message}`, 'error');
    } finally {
      this.setBusy(false);
    }
  }

  async _rebuildFromCutout() {
    if (!this.baseCutout && Number(this.ui.ringStyle.value) === 0) return;

    const ringStyle = Number(this.ui.ringStyle.value);
    const turnDeg = Number(this.ui.photoTurn.value) || 0;
    const hideBack = this.ui.hideBack.checked;

    if (this.mode === 'ring' && ringStyle > 0) {
      const ringObj = buildRing(ringStyle, this.ui.metal.value, this.ui.gem.value);
      this.render3d = createStage(ringObj.clone(true), true);
      this.mannequin.setPiece(ringObj);
      this._updateAngleRender();
      return;
    }

    if (!this.baseCutout) return;
    const rotated = rotateCanvas(this.baseCutout, turnDeg);
    rotated.hook = this.baseCutout.hook ?? 0.5;
    rotated.hollow = this.baseCutout.hollow ?? false;
    this.preparedPiece = rotated;

    if (this.mode === 'ring' || this.mode === 'bracelet') {
      const front = hideBack ? extractRingFront(rotated) : rotated;
      const ringObj = buildPhotoRing(front);
      this.render3d = createStage(ringObj.clone(true), true);
      this.mannequin.setPiece(ringObj);
      this._updateAngleRender();
    } else {
      // Flat relief-like plane for earrings/necklace on mannequin + clean cutout for 2D AR
      this.render3d = null;
      this.drawnPiece = rotated;
      this.behindPiece = null;
      const flatObj = await this._make3DCard(rotated, this.mode);
      this.mannequin.setPiece(flatObj);
    }
  }

  async _make3DCard(canvas, mode) {
    const THREE = await import('three');
    const group = new THREE.Group();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const aspect = canvas.height / Math.max(1, canvas.width);
    const w = 1.6;
    const h = w * aspect;
    const geo = new THREE.PlaneGeometry(w, h, mode === 'necklace' ? 32 : 2, 2);
    if (mode === 'necklace') {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, -0.18 * p.getX(i) ** 2 + 0.08);
      geo.computeVertexNormals();
    }
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, toneMapped: false });
    if (mode === 'earrings') {
      const left = new THREE.Mesh(geo, mat);
      left.position.x = -0.62;
      left.scale.setScalar(0.56);
      const right = left.clone();
      right.position.x = 0.62;
      group.add(left, right);
    } else {
      group.add(new THREE.Mesh(geo, mat));
    }
    return group;
  }

  _updateAngleRender() {
    if (!this.render3d) return;
    const rx = Number(this.ui.rx.value) || 0;
    const ry = Number(this.ui.ry.value) || 0;
    const rz = Number(this.ui.rz.value) || 0;
    this.drawnPiece = this.render3d(rx, ry, rz);
    this.behindPiece = this.mode === 'ring' ? this.render3d(rx, ry + 180, rz) : null;
  }

  _syncMannequinTransform() {
    this.mannequin.setTransform({
      scale: Number(this.ui.scale.value) || 1,
      dx: Number(this.ui.dx.value) || 0,
      dy: Number(this.ui.dy.value) || 0,
      rx: Number(this.ui.rx.value) || 0,
      ry: Number(this.ui.ry.value) || 0,
      rz: Number(this.ui.rz.value) || 0,
    });
  }

  _resetAngles() {
    this.ui.rx.value = 0; this.ui.rxVal.textContent = '0°';
    this.ui.ry.value = 0; this.ui.ryVal.textContent = '0°';
    this.ui.rz.value = 0; this.ui.rzVal.textContent = '0°';
    this.ui.dx.value = 0; this.ui.dxVal.textContent = '0.00';
    this.ui.dy.value = 0; this.ui.dyVal.textContent = '0.00';
    this.ui.scale.value = 1; this.ui.scaleVal.textContent = '1.00×';
    this._syncMannequinTransform();
    this._updateAngleRender();
  }

  _syncModeUI() {
    const labels = {
      ring: 'Ring Try-On',
      earrings: 'Earrings Try-On',
      necklace: 'Necklace Try-On',
      bracelet: 'Bracelet Try-On',
    };
    this.ui.modeLabel.textContent = labels[this.mode] || 'Try-On';
    this.ui.ringOptions.hidden = this.mode !== 'ring';
    this.ui.backWrap.hidden = this.mode !== 'ring' && this.mode !== 'bracelet';
    this.ui.trimWrap.hidden = this.mode !== 'ring' && this.mode !== 'bracelet';
    document.querySelectorAll('#tryonCategory [data-mode]').forEach(btn => {
      const on = btn.dataset.mode === this.mode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  _setSourceMode(srcMode) {
    this.sourceMode = srcMode;
    document.querySelectorAll('[data-source]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.source === srcMode);
    });

    if (srcMode === 'mannequin') {
      this._stopCameraStream();
      this.ui.host3d.hidden = false;
      this.canvas.hidden = true;
      this.canvas.classList.remove('mirror');
      this.ui.sourceLabel.textContent = '3D Interactive Display Preview';
      this.ui.hintText.textContent = 'Drag to orbit in 3D · Scroll to zoom';
      this.mannequin.resize();
      if (this.activeView) this.mannequin.start();
    } else if (srcMode === 'photo') {
      this._stopCameraStream();
      this.mannequin.stop();
      this.ui.host3d.hidden = true;
      this.canvas.hidden = false;
      this.canvas.classList.remove('mirror');
      this.ui.sourceLabel.textContent = 'Photo AR Try-On';
      this.ui.hintText.textContent = 'Drag piece to reposition · Use sliders for 3D tilt';
      if (this.photoImg) {
        this._renderStaticPhoto();
      } else {
        this._drawPhotoGuidePlaceholder();
      }
    } else {
      this.mannequin.stop();
      this.ui.host3d.hidden = true;
      this.canvas.hidden = false;
      this.ui.sourceLabel.textContent = 'Live Camera AR';
      this.ui.hintText.textContent = 'Show your hand or face clearly to camera';
      this._startCamera();
    }
  }

  _setBanner(text) {
    if (!text) {
      this.ui.banner.hidden = true;
      return;
    }
    this.ui.banner.textContent = text;
    this.ui.banner.hidden = false;
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => {
      this.ui.banner.hidden = true;
    }, 3500);
  }

  _stopCameraStream() {
    if (this.video.srcObject) {
      this.video.srcObject.getTracks().forEach(t => t.stop());
      this.video.srcObject = null;
    }
    this.memory.clear();
  }

  async _startCamera() {
    this._stopCameraStream();
    this._setBanner('Starting camera & MediaPipe tracking…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      this.video.srcObject = stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.canvas.classList.add('mirror');
      this._start2DLoop();
      this._setBanner('');
    } catch {
      this._setBanner('Camera unavailable — upload a body photo or use 3D Preview.');
      this.notify('Camera unavailable. Allow permissions or upload a photo.', 'error');
      this._setSourceMode('mannequin');
    }
  }

  async _loadMediaPipe(kind) {
    if (this.mpFailed) throw new Error('Tracking unavailable offline');
    try {
      if (!this.mpLib) this.mpLib = await import(`${MP_VISION_URL}/vision_bundle.mjs`);
      if (!this.mpVision) this.mpVision = await this.mpLib.FilesetResolver.forVisionTasks(`${MP_VISION_URL}/wasm`);
      const cfg = {
        hand: [this.mpLib.HandLandmarker, 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
        face: [this.mpLib.FaceLandmarker, 'face_landmarker/face_landmarker/float16/1/face_landmarker.task'],
        pose: [this.mpLib.PoseLandmarker, 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
      }[kind];
      if (!this.mpModels[kind]) {
        this.mpModels[kind] = await cfg[0].createFromOptions(this.mpVision, {
          baseOptions: { modelAssetPath: `${MP_MODELS_URL}/${cfg[1]}` },
          runningMode: 'VIDEO',
        });
      }
      return this.mpModels[kind];
    } catch (err) {
      this.mpFailed = true;
      throw err;
    }
  }

  async _detectOnSource(src) {
    const px = list => list?.map(p => ({ ...p, x: p.x * this.canvas.width, y: p.y * this.canvas.height }));
    const run = async kind => {
      const model = await this._loadMediaPipe(kind);
      this.stamp = Math.max(this.stamp + 1, performance.now());
      return model.detectForVideo(src, this.stamp);
    };

    if (this.mode === 'ring' || this.mode === 'bracelet') {
      const res = await run('hand');
      const h = px(res.landmarks?.[0]);
      if (h) {
        const cross = (h[5].x - h[0].x) * (h[17].y - h[0].y) - (h[5].y - h[0].y) * (h[17].x - h[0].x);
        const handName = (res.handednesses ?? res.handedness)?.[0]?.[0]?.categoryName;
        this.palmFacing = handName === (cross > 0 ? 'Left' : 'Right');
        return this.mode === 'ring' ? g.ring(h, this.ui.finger.value) : g.bracelet(h);
      }
      return [];
    }

    const faceRes = await run('face');
    const f = px(faceRes.faceLandmarks?.[0]);
    if (!f) return [];
    if (this.mode === 'earrings') return g.earrings(f);
    const poseRes = await run('pose');
    return g.necklace(f, px(poseRes.landmarks?.[0]));
  }

  _drawPhotoGuidePlaceholder() {
    const w = 1280, h = 720;
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.ctx;
    const grad = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.65);
    grad.addColorStop(0, '#1f2830');
    grad.addColorStop(1, '#090d10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(216, 180, 104, 0.35)';
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.25, h * 0.18, w * 0.5, h * 0.64);
    ctx.setLineDash([]);
    ctx.fillStyle = '#f0d797';
    ctx.font = '600 32px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Upload a Hand, Ear, or Portrait Photo', w / 2, h / 2 - 12);
    ctx.fillStyle = '#98a4ab';
    ctx.font = '400 18px sans-serif';
    ctx.fillText('Or switch to "3D Preview" to try on interactively right away.', w / 2, h / 2 + 26);
  }

  async _handlePhotoUpload(file) {
    if (!file) return;
    try {
      this.photoImg = await loadImage(file);
      this.manualAnchor = { x: 0.5, y: this.mode === 'necklace' ? 0.62 : 0.52, sizeRatio: this.mode === 'necklace' ? 0.36 : 0.24 };
      this.detectedAnchors = [];
      this._setSourceMode('photo');

      this.canvas.width = this.photoImg.naturalWidth || this.photoImg.width;
      this.canvas.height = this.photoImg.naturalHeight || this.photoImg.height;
      // Draw immediately so the jewellery is visible right away (never waits on CDN tracking)
      this._renderStaticPhoto();

      // Attempt automatic MediaPipe detection on the uploaded photo with a fast timeout fallback
      try {
        const detectPromise = this._detectOnSource(this.photoImg);
        const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3500));
        const found = await Promise.race([detectPromise, timeoutPromise]);
        if (found.length) {
          this.detectedAnchors = found;
          this._renderStaticPhoto();
          this.notify('Auto-detected placement! Fine-tune by dragging or using sliders.', 'success');
        } else {
          this._setBanner('Drag the jewellery into place and adjust size/3D angle.');
        }
      } catch {
        this._setBanner('Manual placement active: drag jewellery into place on your photo.');
      }
    } catch (err) {
      this.notify(`Could not load photo: ${err.message}`, 'error');
    }
  }

  _sampleBrightness(x, y, size) {
    try {
      const r = Math.max(4, Math.round(size));
      const sx = Math.max(0, Math.min(this.canvas.width - 1, Math.round(x - r / 2)));
      const sy = Math.max(0, Math.min(this.canvas.height - 1, Math.round(y - r / 2)));
      const sw = Math.max(1, Math.min(this.canvas.width - sx, r));
      const sh = Math.max(1, Math.min(this.canvas.height - sy, r));
      const d = this.ctx.getImageData(sx, sy, sw, sh).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
      return Math.min(1.12, Math.max(0.68, sum / (d.length / 4) / 145));
    } catch {
      return 1;
    }
  }

  _drawOverlayPiece(piece, anchor) {
    if (!piece) return;
    const ctx = this.ctx;
    const scale = Number(this.ui.scale.value) || 1;
    const s = anchor.size * scale;
    const side = anchor.key === 'left' ? -1 : 1;
    const dx = Number(this.ui.dx.value) || 0;
    const dy = Number(this.ui.dy.value) || 0;
    const tone = this._sampleBrightness(anchor.x, anchor.y, anchor.size);

    ctx.save();
    ctx.translate(anchor.x + side * dx * anchor.size, anchor.y + dy * anchor.size);
    ctx.rotate(anchor.angle || 0);

    const head = this.mode !== 'ring' ? 1 : this.render3d ? 1.25 : piece.height / Math.max(1, piece.width) > 0.8 ? 1.3 : 1;
    const w = (this.mode === 'earrings' ? s * 1.6 : s * 1.15) * head;
    const h = w * (piece.height / Math.max(1, piece.width));
    const shrunk = shrink(piece, w * 1.5);

    ctx.imageSmoothingQuality = 'high';
    if (this.mode === 'ring') {
      ctx.save();
      ctx.filter = `blur(${Math.max(1, s * 0.06).toFixed(1)}px)`;
      ctx.strokeStyle = 'rgba(40,18,8,.42)';
      ctx.lineWidth = s * 0.13;
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.08);
      ctx.quadraticCurveTo(0, s * 0.3, s * 0.42, s * 0.08);
      ctx.stroke();
      ctx.restore();
    }

    const drawImg = () => {
      if (this.mode === 'earrings') {
        ctx.drawImage(piece, -w * (piece.hook ?? 0.5), 0, w, h);
      } else if (this.mode === 'necklace') {
        ctx.drawImage(piece, -w / 2, -h * 0.25, w, h);
      } else if (piece.hollow && this.ui.hideBack.checked) {
        const half = piece.height / 2;
        ctx.drawImage(piece, 0, half, piece.width, half, -w / 2, 0, w, h / 2);
      } else {
        const cutTop = Number(this.ui.cutTop.value) || 0;
        const cutBot = Number(this.ui.cutBottom.value) || 0;
        const top = Math.round(piece.height * cutTop);
        const rows = Math.max(1, piece.height - top - Math.round(piece.height * cutBot));
        const k = shrunk.height / Math.max(1, piece.height);
        ctx.drawImage(shrunk, 0, top * k, shrunk.width, rows * k, -w / 2, -h / 2 + (h * top) / Math.max(1, piece.height), w, (h * rows) / Math.max(1, piece.height));
      }
    };

    ctx.filter = `brightness(${tone}) contrast(1.06)`;
    ctx.shadowColor = 'rgba(35,16,6,.36)';
    ctx.shadowBlur = s * 0.14;
    ctx.shadowOffsetY = s * 0.07;
    drawImg();
    ctx.shadowColor = 'rgba(35,16,6,.55)';
    ctx.shadowBlur = s * 0.035;
    ctx.shadowOffsetY = s * 0.015;
    drawImg();

    ctx.restore();
  }

  _activeAnchors() {
    if (this.detectedAnchors.length) return this.detectedAnchors;
    const minDim = Math.min(this.canvas.width, this.canvas.height);
    if (this.mode === 'earrings') {
      const cx = this.manualAnchor.x * this.canvas.width;
      const cy = this.manualAnchor.y * this.canvas.height;
      const gap = minDim * 0.14;
      return [
        { key: 'left', x: cx - gap, y: cy, angle: 0, size: minDim * 0.1 },
        { key: 'right', x: cx + gap, y: cy, angle: 0, size: minDim * 0.1 },
      ];
    }
    return [{
      key: this.mode,
      x: this.manualAnchor.x * this.canvas.width,
      y: this.manualAnchor.y * this.canvas.height,
      angle: 0,
      size: minDim * this.manualAnchor.sizeRatio,
    }];
  }

  _renderStaticPhoto() {
    if (!this.photoImg || this.sourceMode !== 'photo') return;
    this.canvas.width = this.photoImg.naturalWidth || this.photoImg.width;
    this.canvas.height = this.photoImg.naturalHeight || this.photoImg.height;
    this.ctx.drawImage(this.photoImg, 0, 0, this.canvas.width, this.canvas.height);
    const piece = this.drawnPiece || this.preparedPiece || this.baseCutout;
    for (const anchor of this._activeAnchors()) {
      this._drawOverlayPiece(piece, anchor);
    }
  }

  _start2DLoop() {
    if (this.rafId) return;
    const tick = async () => {
      if (!this.activeView || this.sourceMode !== 'camera') {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
      if (!this.video.srcObject || this.busyDetect || this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return;
      this.busyDetect = true;
      this.lastVideoTime = this.video.currentTime;
      try {
        this.canvas.width = this.video.videoWidth;
        this.canvas.height = this.video.videoHeight;
        let found = [];
        try {
          found = await this._detectOnSource(this.video);
        } catch {
          found = this._activeAnchors();
        }
        this.ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
        const piece = this.palmFacing && this.behindPiece && this.mode === 'ring' ? this.behindPiece : (this.drawnPiece || this.preparedPiece || this.baseCutout);
        for (const a of found) {
          const next = g.smooth(this.memory.get(a.key), a);
          this.memory.set(a.key, next);
          this._drawOverlayPiece(piece, next);
        }
        for (const k of this.memory.keys()) if (!found.some(a => a.key === k)) this.memory.delete(k);
        this._setBanner(found.length ? '' : (this.mode === 'ring' || this.mode === 'bracelet' ? 'Show your whole hand to the camera.' : 'Face the camera with shoulders visible.'));
      } finally {
        this.busyDetect = false;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  capturePNG() {
    const dataUrl = this.sourceMode === 'mannequin'
      ? this.mannequin.captureDataURL()
      : this.canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.download = `aurum-tryon-${this.mode}.png`;
    a.href = dataUrl;
    a.click();
    this.notify('Try-on snapshot saved!', 'success');
  }

  _bindEvents() {
    const { ui } = this;

    document.querySelectorAll('#tryonCategory [data-mode]').forEach(btn => {
      btn.addEventListener('click', async () => {
        this.mode = btn.dataset.mode;
        this.memory.clear();
        this.detectedAnchors = [];
        this._syncModeUI();
        this.mannequin.setMode(this.mode);
        if (this.baseCutout || Number(ui.ringStyle.value) > 0) {
          await this._rebuildFromCutout();
        } else if (this.studioObject3d) {
          this.render3d = createStage(this.studioObject3d.clone(true), this.mode === 'ring' || this.mode === 'bracelet');
          this.mannequin.setPiece(this.studioObject3d);
          this._updateAngleRender();
        }
        if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
      });
    });

    document.querySelectorAll('[data-source]').forEach(btn => {
      btn.addEventListener('click', () => this._setSourceMode(btn.dataset.source));
    });

    ui.btnStartCamera.addEventListener('click', () => this._setSourceMode('camera'));
    ui.photoInput.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) this._handlePhotoUpload(f);
      e.target.value = '';
    });

    ui.pieceFile.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) this._handlePieceUpload(f);
      e.target.value = '';
    });

    ['dragenter', 'dragover'].forEach(evt => ui.pieceDrop.addEventListener(evt, e => {
      e.preventDefault();
      ui.pieceDrop.classList.add('dragover');
    }));
    ['dragleave', 'drop'].forEach(evt => ui.pieceDrop.addEventListener(evt, e => {
      e.preventDefault();
      ui.pieceDrop.classList.remove('dragover');
    }));
    ui.pieceDrop.addEventListener('drop', e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) this._handlePieceUpload(f);
    });

    ui.btnSyncStudio.addEventListener('click', () => {
      const pkg = this.getStudioPackage();
      this.applyStudioPackage(pkg);
      this.notify('Synced current 3D Studio model.', 'info');
    });

    ui.ringStyle.addEventListener('change', async () => {
      await this._rebuildFromCutout();
      if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    });
    ui.metal.addEventListener('input', () => {
      if (Number(ui.ringStyle.value) > 0) this._rebuildFromCutout().then(() => this._renderStaticPhoto());
    });
    ui.gem.addEventListener('input', () => {
      if (Number(ui.ringStyle.value) > 0) this._rebuildFromCutout().then(() => this._renderStaticPhoto());
    });
    ui.hideBack.addEventListener('change', async () => {
      await this._rebuildFromCutout();
      if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    });
    ui.photoTurn.addEventListener('input', async () => {
      ui.photoTurnVal.textContent = `${ui.photoTurn.value}°`;
      await this._rebuildFromCutout();
      if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    });

    const wireFitSlider = (input, valEl, fmt) => {
      input.addEventListener('input', () => {
        valEl.textContent = fmt(Number(input.value));
        this._syncMannequinTransform();
        this._updateAngleRender();
        if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
      });
    };
    wireFitSlider(ui.scale, ui.scaleVal, v => `${v.toFixed(2)}×`);
    wireFitSlider(ui.dx, ui.dxVal, v => v.toFixed(2));
    wireFitSlider(ui.dy, ui.dyVal, v => v.toFixed(2));
    wireFitSlider(ui.rx, ui.rxVal, v => `${v}°`);
    wireFitSlider(ui.ry, ui.ryVal, v => `${v}°`);
    wireFitSlider(ui.rz, ui.rzVal, v => `${v}°`);

    ui.cutTop.addEventListener('input', () => this._renderStaticPhoto());
    ui.cutBottom.addEventListener('input', () => this._renderStaticPhoto());
    ui.btnResetFit.addEventListener('click', () => {
      this._resetAngles();
      if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    });

    // Drag to reposition piece directly on Photo canvas
    let start = null;
    this.canvas.addEventListener('pointerdown', e => {
      if (this.sourceMode !== 'photo' || !this.photoImg) return;
      this.dragging = true;
      start = { x: e.clientX, y: e.clientY, ax: this.manualAnchor.x, ay: this.manualAnchor.y };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      if (!this.dragging || !start) return;
      const rect = this.canvas.getBoundingClientRect();
      this.detectedAnchors = [];
      this.manualAnchor.x = Math.max(0.05, Math.min(0.95, start.ax + (e.clientX - start.x) / rect.width));
      this.manualAnchor.y = Math.max(0.05, Math.min(0.95, start.ay + (e.clientY - start.y) / rect.height));
      this._renderStaticPhoto();
    });
    this.canvas.addEventListener('pointerup', () => {
      this.dragging = false;
      start = null;
    });

    // Tripo AI inside Try-On
    ui.btnTripo.addEventListener('click', async () => {
      if (!this.baseCutout) return this.notify('Upload a jewellery photo first.', 'info');
      if (!this.backendState.online) return this.notify('Python backend is offline.', 'error');
      this.setBusy(true, 'Tripo AI 3D', 'Uploading cutout…');
      try {
        const blob = await canvasToBlob(this.baseCutout);
        const glb = await runTripoReconstruction(blob, pct => {
          this.setBusy(true, 'Tripo AI 3D', `Reconstructing 3D model… ${pct}%`);
        });
        const { render, object } = await loadModelStage(glb, this.mode);
        this.render3d = render;
        this.studioObject3d = object;
        this.mannequin.setPiece(object);
        this.activeGlb = true;
        this._resetAngles();
        this._updateAngleRender();
        if (this.sourceMode === 'photo' && this.photoImg) this._renderStaticPhoto();
        this.notify('AI 3D model ready in Virtual Try-On!', 'success');
      } catch (err) {
        this.notify(err.message, 'error');
      } finally {
        this.setBusy(false);
      }
    });

    ui.btnSave.addEventListener('click', () => this.capturePNG());
    ui.btnCapture.addEventListener('click', () => this.capturePNG());
    ui.btnBack.addEventListener('click', () => this.onBackToStudio());
  }
}
