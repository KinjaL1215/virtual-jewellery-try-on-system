// Shopper-friendly Virtual Try-On modal controller.
// Preview shows ONLY the clean uploaded jewellery image.
// My Photo & Live Camera overlay the clean transparent cutout onto the user's hand, ear, or neck.

import * as g from './geometry.js';
import {
  clientCutoutCanvas,
  cropTransparent,
  extractRingFront,
  loadImage,
  makeCanvas,
  shrink,
} from './image-utils.js';
import { fetchProduct, resolveAssetUrl } from './api.js';

const MP_VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MP_MODELS_URL = 'https://storage.googleapis.com/mediapipe-models';

export class ShopperTryOnModal {
  constructor({ notify, formatPrice }) {
    this.notify = notify;
    this.formatPrice = formatPrice;

    this.modal = document.getElementById('tryonModal');
    this.previewHost = document.getElementById('tryonPreviewHost');
    this.previewImg = document.getElementById('tryonPreviewImage');
    this.canvas = document.getElementById('tryonCanvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.hintEl = document.getElementById('tryonHint');
    this.stripEl = document.getElementById('tryonStrip');

    this.prodImg = document.getElementById('tryonProdImg');
    this.prodName = document.getElementById('tryonProdName');
    this.prodPrice = document.getElementById('tryonProdPrice');
    this.prodMeta = document.getElementById('tryonProdMeta');

    this.fingerGroup = document.getElementById('fingerGroup');
    this.fingerSelect = document.getElementById('tryonFinger');
    this.scaleInput = document.getElementById('tryonScale');
    this.scaleVal = document.getElementById('tryonScaleVal');
    this.dxInput = document.getElementById('tryonDx');
    this.dxVal = document.getElementById('tryonDxVal');
    this.dyInput = document.getElementById('tryonDy');
    this.dyVal = document.getElementById('tryonDyVal');

    this.photoInput = document.getElementById('tryonPhotoFile');
    this.btnCamera = document.getElementById('btnTryonCamera');
    this.btnReset = document.getElementById('btnTryonReset');
    this.btnCapture = document.getElementById('btnTryonCapture');
    this.btnClose = document.getElementById('btnCloseTryon');

    this.video = document.createElement('video');
    this.photoImg = null;
    this.products = [];
    this.activeProduct = null;
    this.tryMode = 'preview'; // 'preview' | 'photo' | 'camera'

    this.pieceCanvas = null;

    this.mpLib = null;
    this.mpVision = null;
    this.mpModels = {};
    this.mpFailed = false;
    this.stamp = 0;
    this.memory = new Map();
    this.busyDetect = false;
    this.lastVideoTime = -1;
    this.rafId = null;

    this.manualAnchor = { x: 0.5, y: 0.54, sizeRatio: 0.25 };
    this.detectedAnchors = [];
    this.dragging = false;

    this._bindEvents();
  }

  async open(product, allProducts = []) {
    this.products = allProducts;
    this.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    this._renderStrip(product.id);
    await this.selectProduct(product);
    this._setTryMode(this.photoImg ? 'photo' : 'preview');
  }

  close() {
    this.modal.hidden = true;
    document.body.style.overflow = '';
    this._stopCamera();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  
_renderStrip(activeId) {
  this.stripEl.replaceChildren();

  for (const item of this.products) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'strip-item';

    if (item.id === activeId) {
      btn.classList.add('active');
    }

    const img = document.createElement('img');
    img.alt = '';

    const imageUrl = resolveAssetUrl(item.image_url);
    img.src = imageUrl;

    const details = document.createElement('div');

    const name = document.createElement('div');
    name.className = 'strip-name';
    name.textContent = String(item.name ?? '');

    const price = document.createElement('div');
    price.className = 'strip-price';
    price.textContent = this.formatPrice(item.price);

    details.append(name, price);
    btn.append(img, details);

    btn.addEventListener('click', () => {
      this.selectProduct(item);
    });

    this.stripEl.appendChild(btn);
  }
}


  async selectProduct(product) {
    this.activeProduct = product;
    this.memory.clear();
    this.detectedAnchors = [];

   const uploadedUrl = resolveAssetUrl(product.image_url);

this.prodImg.src = uploadedUrl;
this.previewImg.src = uploadedUrl;
this.previewImg.alt = String(product.name ?? '');

    this.prodName.textContent = product.name;
    this.prodPrice.textContent = this.formatPrice(product.price);
    this.prodMeta.textContent = `${product.metal || 'Gold'} · ${product.weight_g || 0}g`;
    document.getElementById('tryonModalTitle').textContent = product.name;
    document.getElementById('tryonModalSub').textContent = `${product.metal || 'Fine Jewellery'} · Virtual Try-On`;

    const mode = product.category || 'ring';
    this.fingerGroup.hidden = mode !== 'ring';

    this.stripEl.querySelectorAll('.strip-item').forEach((el, i) => {
      el.classList.toggle('active', this.products[i]?.id === product.id);
    });

    let latest = product;
    if (product.model_status !== 'ready') {
      try {
        latest = await fetchProduct(product.id);
        this.activeProduct = latest;
      } catch {
        // Use current object
      }
    }

    await this._prepareCutout(latest);
    this._syncPreviewTransform();
    if (this.tryMode === 'photo' && this.photoImg) {
      this._renderStaticPhoto();
    }
  }

  async _prepareCutout(product) {
    const imgSrc = resolveAssetUrl(product.cutout_url || product.image_url);
    const img = await loadImage(imgSrc);
    let cutCanvas;
    if (product.cutout_url) {
      cutCanvas = makeCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
      cutCanvas.getContext('2d').drawImage(img, 0, 0);
      cutCanvas = cropTransparent(cutCanvas);
    } else {
      cutCanvas = cropTransparent(clientCutoutCanvas(img, true));
    }
    cutCanvas.hook = product.hook_x ?? cutCanvas.hook ?? 0.5;
    cutCanvas.hollow = product.hollow ?? cutCanvas.hollow ?? false;
    // For bracelets, hide the back arch behind the wrist so it wraps naturally.
    // For rings, keep the full ring cutout intact so the stone/crown is never clipped.
    const mode = product.category || 'ring';
    this.pieceCanvas = mode === 'bracelet' ? extractRingFront(cutCanvas) : cutCanvas;
  }

  _setTryMode(mode) {
    this.tryMode = mode;
    document.querySelectorAll('[data-trymode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.trymode === mode);
    });

    if (mode === 'preview') {
      this._stopCamera();
      this.previewHost.hidden = false;
      this.canvas.hidden = true;
      this.canvas.classList.remove('mirror');
      this.hintEl.textContent = 'Uploaded jewellery image · Switch to My Photo or Live Camera to try it on';
      this._syncPreviewTransform();
    } else if (mode === 'photo') {
      this._stopCamera();
      this.previewHost.hidden = true;
      this.canvas.hidden = false;
      this.canvas.classList.remove('mirror');
      this.hintEl.textContent = 'Drag jewellery to adjust position on your photo';
      if (this.photoImg) this._renderStaticPhoto();
      else this._drawPhotoPlaceholder();
    } else {
      this.previewHost.hidden = true;
      this.canvas.hidden = false;
      this.hintEl.textContent = 'Show your hand or face clearly to the camera';
      this._startCamera();
    }
  }

  _syncPreviewTransform() {
    const s = Number(this.scaleInput.value) || 1;
    const dx = (Number(this.dxInput.value) || 0) * 80;
    const dy = (Number(this.dyInput.value) || 0) * 80;
    this.previewImg.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
  }

  _drawPhotoPlaceholder() {
    const w = 1280;
    const h = 720;
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.ctx;
    ctx.fillStyle = '#182226';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.25, h * 0.18, w * 0.5, h * 0.64);
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Upload a Hand, Ear, or Portrait Photo', w / 2, h / 2 - 10);
    ctx.fillStyle = '#9bb0b4';
    ctx.font = '400 17px sans-serif';
    ctx.fillText('Click "Upload Your Hand / Face Photo" on the right panel', w / 2, h / 2 + 26);
  }

  async _handlePhotoUpload(file) {
    if (!file) return;
    try {
      this.photoImg = await loadImage(file);
      const cat = this.activeProduct?.category || 'ring';
      this.manualAnchor = {
        x: 0.5,
        y: cat === 'necklace' ? 0.62 : 0.52,
        sizeRatio: cat === 'necklace' ? 0.36 : 0.24,
      };
      this.detectedAnchors = [];
      this._setTryMode('photo');
      this._renderStaticPhoto();

      try {
        const detectPromise = this._detectOnSource(this.photoImg);
        const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3500));
        const found = await Promise.race([detectPromise, timeoutPromise]);
        if (found.length) {
          this.detectedAnchors = found;
          this._renderStaticPhoto();
          this.notify('Placed automatically! Drag to fine-tune if needed.', 'success');
        }
      } catch {
        // Silent fallback to manual drag
      }
    } catch (err) {
      this.notify(`Could not load photo: ${err.message}`, 'error');
    }
  }

  _stopCamera() {
    if (this.video.srcObject) {
      this.video.srcObject.getTracks().forEach(t => t.stop());
      this.video.srcObject = null;
    }
    this.memory.clear();
  }

  async _startCamera() {
    this._stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      this.video.srcObject = stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.canvas.classList.add('mirror');
      this._startCameraLoop();
    } catch {
      this.notify('Camera unavailable. Upload a photo or view Preview.', 'error');
      this._setTryMode('preview');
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
    const mode = this.activeProduct?.category || 'ring';
    const px = list => list?.map(p => ({ ...p, x: p.x * this.canvas.width, y: p.y * this.canvas.height }));
    const run = async kind => {
      const model = await this._loadMediaPipe(kind);
      this.stamp = Math.max(this.stamp + 1, performance.now());
      return model.detectForVideo(src, this.stamp);
    };

    if (mode === 'ring' || mode === 'bracelet') {
      const res = await run('hand');
      const h = px(res.landmarks?.[0]);
      if (h) {
        return mode === 'ring' ? g.ring(h, this.fingerSelect.value) : g.bracelet(h);
      }
      return [];
    }

    const faceRes = await run('face');
    const f = px(faceRes.faceLandmarks?.[0]);
    if (!f) return [];
    if (mode === 'earrings') return g.earrings(f);
    const poseRes = await run('pose');
    return g.necklace(f, px(poseRes.landmarks?.[0]));
  }

  _activeAnchors() {
    if (this.detectedAnchors.length) return this.detectedAnchors;
    const mode = this.activeProduct?.category || 'ring';
    const minDim = Math.min(this.canvas.width, this.canvas.height);
    if (mode === 'earrings') {
      const cx = this.manualAnchor.x * this.canvas.width;
      const cy = this.manualAnchor.y * this.canvas.height;
      const gap = minDim * 0.14;
      return [
        { key: 'left', x: cx - gap, y: cy, angle: 0, size: minDim * 0.1 },
        { key: 'right', x: cx + gap, y: cy, angle: 0, size: minDim * 0.1 },
      ];
    }
    return [{
      key: mode,
      x: this.manualAnchor.x * this.canvas.width,
      y: this.manualAnchor.y * this.canvas.height,
      angle: 0,
      size: minDim * this.manualAnchor.sizeRatio,
    }];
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
      return Math.min(1.12, Math.max(0.72, sum / (d.length / 4) / 145));
    } catch {
      return 1;
    }
  }

  _drawOverlayPiece(piece, anchor) {
    if (!piece) return;
    const mode = this.activeProduct?.category || 'ring';
    const ctx = this.ctx;
    const scale = Number(this.scaleInput.value) || 1;
    const s = anchor.size * scale;
    const side = anchor.key === 'left' ? -1 : 1;
    const dx = Number(this.dxInput.value) || 0;
    const dy = Number(this.dyInput.value) || 0;
    const tone = this._sampleBrightness(anchor.x, anchor.y, anchor.size);

    ctx.save();
    ctx.translate(anchor.x + side * dx * anchor.size, anchor.y + dy * anchor.size);
    ctx.rotate(anchor.angle || 0);

    const w = mode === 'earrings'
      ? s * 1.55
      : mode === 'necklace'
        ? s * 1.05
        : s * 1.25;
    const h = w * (piece.height / Math.max(1, piece.width));
    const shrunk = shrink(piece, w * 1.5);

    ctx.imageSmoothingQuality = 'high';
    const drawImg = () => {
      if (mode === 'earrings') {
        ctx.drawImage(shrunk, -w * (piece.hook ?? 0.5), 0, w, h);
      } else if (mode === 'necklace') {
        ctx.drawImage(shrunk, -w / 2, -h * 0.12, w, h);
      } else {
        ctx.drawImage(shrunk, -w / 2, -h / 2, w, h);
      }
    };

    ctx.filter = `brightness(${tone}) contrast(1.05)`;
    ctx.shadowColor = 'rgba(25,12,4,.34)';
    ctx.shadowBlur = s * 0.12;
    ctx.shadowOffsetY = s * 0.06;
    drawImg();

    ctx.restore();
  }

  _renderStaticPhoto() {
    if (!this.photoImg || this.tryMode !== 'photo') return;
    this.canvas.width = this.photoImg.naturalWidth || this.photoImg.width;
    this.canvas.height = this.photoImg.naturalHeight || this.photoImg.height;
    this.ctx.drawImage(this.photoImg, 0, 0, this.canvas.width, this.canvas.height);
    for (const anchor of this._activeAnchors()) {
      this._drawOverlayPiece(this.pieceCanvas, anchor);
    }
  }

  _startCameraLoop() {
    if (this.rafId) return;
    const tick = async () => {
      if (this.modal.hidden || this.tryMode !== 'camera') {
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
        for (const a of found) {
          const next = g.smooth(this.memory.get(a.key), a);
          this.memory.set(a.key, next);
          this._drawOverlayPiece(this.pieceCanvas, next);
        }
        for (const k of this.memory.keys()) if (!found.some(a => a.key === k)) this.memory.delete(k);
      } finally {
        this.busyDetect = false;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _bindEvents() {
    this.btnClose.addEventListener('click', () => this.close());
    this.modal.addEventListener('click', e => {
      if (e.target === this.modal) this.close();
    });

    document.querySelectorAll('[data-trymode]').forEach(btn => {
      btn.addEventListener('click', () => this._setTryMode(btn.dataset.trymode));
    });

    this.photoInput.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) this._handlePhotoUpload(f);
      e.target.value = '';
    });

    this.btnCamera.addEventListener('click', () => this._setTryMode('camera'));

    const onSlider = (input, valEl, fmt) => {
      input.addEventListener('input', () => {
        valEl.textContent = fmt(Number(input.value));
        if (this.tryMode === 'preview') this._syncPreviewTransform();
        else if (this.tryMode === 'photo' && this.photoImg) this._renderStaticPhoto();
      });
    };
    onSlider(this.scaleInput, this.scaleVal, v => `${v.toFixed(1)}×`);
    onSlider(this.dxInput, this.dxVal, v => v.toFixed(2));
    onSlider(this.dyInput, this.dyVal, v => v.toFixed(2));

    this.btnReset.addEventListener('click', () => {
      this.scaleInput.value = '1'; this.scaleVal.textContent = '1.0×';
      this.dxInput.value = '0'; this.dxVal.textContent = '0';
      this.dyInput.value = '0'; this.dyVal.textContent = '0';
      this.manualAnchor = { x: 0.5, y: 0.54, sizeRatio: 0.25 };
      this._syncPreviewTransform();
      if (this.tryMode === 'photo' && this.photoImg) this._renderStaticPhoto();
    });

    this.btnCapture.addEventListener('click', () => {
      const dataUrl = this.tryMode === 'preview'
        ? this.previewImg.src
        : this.canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = `aurum-tryon-${this.activeProduct?.id || 'jewellery'}.png`;
      a.href = dataUrl;
      a.click();
      this.notify('Try-on photo saved!', 'success');
    });

    // Drag to reposition on Photo canvas
    let start = null;
    this.canvas.addEventListener('pointerdown', e => {
      if (this.tryMode !== 'photo' || !this.photoImg) return;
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
  }
}
