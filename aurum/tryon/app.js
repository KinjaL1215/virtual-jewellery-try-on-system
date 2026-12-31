import * as g from './geometry.js';
import { prepare, frontOnly } from './image.js';
import { shrink } from './wear.js';
// Opened on its own: go to the studio, which builds the 3D model first.
if (window.parent === window) location.replace('/');
const V = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const M = 'https://storage.googleapis.com/mediapipe-models';
const $ = id => document.getElementById(id);
const canvas = $('view'), ctx = canvas.getContext('2d'), video = document.createElement('video');
const models = {}, memory = new Map();
let mode = 'ring', source = null, custom = null, vision, lib, busy = false, lastTime = -1;

async function model(kind) {
  lib ??= await import(`${V}/vision_bundle.mjs`);
  vision ??= await lib.FilesetResolver.forVisionTasks(`${V}/wasm`);
  const [Cls, path] = {
    hand: [lib.HandLandmarker, 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
    face: [lib.FaceLandmarker, 'face_landmarker/face_landmarker/float16/1/face_landmarker.task'],
    pose: [lib.PoseLandmarker, 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
  }[kind];
  return models[kind] ??= await Cls.createFromOptions(vision, { baseOptions: { modelAssetPath: `${M}/${path}` }, runningMode: 'VIDEO' });
}
let stamp = 0;
const px = list => list?.map(p => ({ ...p, x: p.x * canvas.width, y: p.y * canvas.height }));
async function detect() {
  const run = async k => (await model(k)).detectForVideo(source, stamp = Math.max(stamp + 1, performance.now()));
  if (mode === 'ring' || mode === 'bracelet') {
    const result = await run('hand'), h = px(result.landmarks[0]);
    if (h) {
      // Which way round the hand is: from the order of the knuckles and which hand it is.
      const cross = (h[5].x - h[0].x) * (h[17].y - h[0].y) - (h[5].y - h[0].y) * (h[17].x - h[0].x);
      palm = (result.handednesses ?? result.handedness)?.[0]?.[0]?.categoryName === (cross > 0 ? 'Left' : 'Right');
    }
    return h ? (mode === 'ring' ? g.ring(h, $('finger').value) : g.bracelet(h)) : [];
  }
  const f = px((await run('face')).faceLandmarks[0]);
  if (!f) return [];
  return mode === 'earrings' ? g.earrings(f) : g.necklace(f, px((await run('pose')).landmarks[0]));
}

function dot(x, y, r, color) {
  const s = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
  s.addColorStop(0, '#fff'); s.addColorStop(0.5, color); s.addColorStop(1, '#333');
  ctx.fillStyle = s; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
}
// Match the jewellery's brightness to the skin around it.
function light(x, y, r) {
  const d = ctx.getImageData(Math.max(0, x - r / 2), Math.max(0, y - r / 2), Math.max(1, r), Math.max(1, r)).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
  return Math.min(1.12, Math.max(0.65, sum / (d.length / 4) / 150));
}
function cast(x, y, r) {
  const n = Math.max(1, Math.round(r)), d = ctx.getImageData(Math.round(x - n / 2), Math.round(y - n / 2), n, n).data, c = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) c[j] += d[i + j];
  const top = Math.max(1, ...c); return c.map(v => Math.round(255 * (0.82 + 0.18 * v / top)));
}
function tinted(img, rgb) {
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, 0);
  if (mode === 'ring') {
    // Darken and fade both sides so the band turns away around the finger.
    const side = (stops, how) => {
      const gradient = x.createLinearGradient(0, 0, c.width, 0);
      stops.forEach(([at, colour]) => gradient.addColorStop(at, colour));
      x.globalCompositeOperation = how; x.fillStyle = gradient; x.fillRect(0, 0, c.width, c.height);
    };
    side([[0, '#000a'], [0.22, '#0000'], [0.78, '#0000'], [1, '#000a']], 'source-atop');
    side([[0, '#0000'], [0.07, '#000'], [0.93, '#000'], [1, '#0000']], 'destination-in');
  }
  c.hook = img.hook; c.hollow = img.hollow; return c;
}
const fronts = new WeakMap();
// For rings, only the part that sits on top of the finger is drawn.
function ringFront(img) {
  if (!fronts.has(img)) {
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const pixels = x.getImageData(0, 0, c.width, c.height), rows = frontOnly(pixels);
    let out = img;
    if (rows) {
      x.putImageData(pixels, 0, 0);
      out = Object.assign(document.createElement('canvas'), { width: c.width, height: rows.h });
      out.getContext('2d').drawImage(c, 0, rows.y, c.width, rows.h, 0, 0, c.width, rows.h);
      out.hollow = false; out.hook = img.hook;
    }
    fronts.set(img, out);
  }
  return fronts.get(img);
}
function drawImagePiece(s) {
  // A large ring head (such as a flower) sits wider than the finger.
  const head = mode !== 'ring' ? 1 : render3d ? 1.25 : custom.height / custom.width > 0.8 ? 1.3 : 1;
  const w = (mode === 'earrings' ? s * 1.6 : s * 1.15) * head, h = w * custom.height / custom.width;
  const piece = shrink(custom, w * 1.5);
  ctx.imageSmoothingQuality = 'high';
  if (mode === 'earrings') ctx.drawImage(custom, -w * custom.hook, 0, w, h);
  else if (mode === 'necklace') ctx.drawImage(custom, -w / 2, -h * 0.25, w, h);
  else if (custom.hollow && $('back').checked) {
    // Show only the front (lower) half, so the band appears to go around.
    const half = custom.height / 2;
    ctx.drawImage(custom, 0, half, custom.width, half, -w / 2, 0, w, h / 2);
  } else {
    const top = Math.round(custom.height * $('cutTop').value), rows = custom.height - top - Math.round(custom.height * $('cutBottom').value);
    const k = piece.height / custom.height;
    ctx.drawImage(piece, 0, top * k, piece.width, rows * k, -w / 2, -h / 2 + h * top / custom.height, w, h * rows / custom.height);
  }
}
function draw(a) {
  const s = a.size * $('scale').value, metal = $('metal').value, gem = $('gem').value;
  const tone = light(a.x, a.y, a.size);
  // For earrings, "sideways" moves both outwards or inwards.
  const side = a.key === 'left' ? -1 : 1;
  ctx.save(); ctx.filter = `brightness(${tone})`;
  ctx.translate(a.x + side * $('dx').value * a.size, a.y + +$('dy').value * a.size); ctx.rotate(a.angle);
  ctx.shadowColor = '#0007'; ctx.shadowBlur = s * 0.08; ctx.shadowOffsetY = s * 0.04; ctx.strokeStyle = metal; ctx.lineCap = 'round';
  const arc = (rx, ry, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI); ctx.stroke(); };
  if (custom) {
    const original = palm && behind && mode === 'ring' ? behind : custom, front = custom;
    custom = original;
    custom = tinted(mode === 'ring' && !render3d && $('back').checked ? ringFront(original) : original, cast(a.x, a.y, a.size));
    if (mode === 'ring') {
      ctx.save(); ctx.shadowColor = 'transparent'; ctx.filter = `blur(${Math.max(1, s * 0.07).toFixed(1)}px)`;
      ctx.strokeStyle = 'rgba(55,20,8,.45)'; ctx.lineWidth = s * 0.14;
      ctx.beginPath(); ctx.moveTo(-s * 0.44, s * 0.1); ctx.quadraticCurveTo(0, s * 0.34, s * 0.44, s * 0.1); ctx.stroke(); ctx.restore();
    }
    ctx.filter = `brightness(${tone}) contrast(1.08)`;
    // wide soft shadow first, then a tight contact shadow where the piece touches skin
    ctx.shadowColor = 'rgba(60,25,10,.35)'; ctx.shadowBlur = s * 0.14; ctx.shadowOffsetY = s * 0.08; drawImagePiece(s);
    ctx.shadowColor = 'rgba(50,20,5,.6)'; ctx.shadowBlur = s * 0.035; ctx.shadowOffsetY = s * 0.015; drawImagePiece(s);
    custom = front;
  } else if (mode === 'ring') {
    // Only the front half is drawn, so the band appears to wrap the finger.
    arc(s / 2, s * 0.18, s * 0.16); dot(0, s * 0.18, s * 0.17, gem);
  } else if (mode === 'bracelet') {
    arc(s / 2, s * 0.16, s * 0.075);
    for (let i = 1; i < 10; i++) { const t = i * Math.PI / 10; dot(Math.cos(t) * s / 2, Math.sin(t) * s * 0.16, s * 0.028, gem); }
  } else if (mode === 'earrings') {
    dot(0, 0, s * 0.18, metal); ctx.lineWidth = s * 0.08;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, s * 0.8); ctx.stroke(); dot(0, s * 1.15, s * 0.38, gem);
  } else {
    arc(s / 2, s * 0.34, s * 0.022); dot(0, s * 0.43, s * 0.09, gem);
  }
  ctx.restore();
}

async function frame() {
  requestAnimationFrame(frame);
  if (!source || busy) return;
  const live = source === video;
  if (live && (video.readyState < 2 || video.currentTime === lastTime)) return;
  busy = true; lastTime = video.currentTime;
  const src = source, m = mode;
  try {
    canvas.width = src.videoWidth || src.naturalWidth; canvas.height = src.videoHeight || src.naturalHeight;
    canvas.classList.toggle('mirror', live);
    const found = await detect();
    if (src === source && m === mode) {
      ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
      for (const a of found) {
        const next = live ? g.smooth(memory.get(a.key), a) : a;
        memory.set(a.key, next); draw(next);
      }
      for (const k of memory.keys()) if (!found.some(a => a.key === k)) memory.delete(k);
      $('status').textContent = found.length ? '' : (m === 'ring' || m === 'bracelet' ? 'Show your whole hand to the camera.' : 'Face the camera with your head and shoulders in view.');
    }
  } catch (e) { $('status').textContent = `Could not load tracking: ${e.message}. Check your connection.`; source = null; }
  busy = false;
}

const stop = () => { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; source = null; memory.clear(); };
const load = file => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('bad image')); i.src = URL.createObjectURL(file); });
$('camera').onclick = async () => {
  stop(); $('status').textContent = 'Starting camera and tracking…';
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
    video.muted = video.playsInline = true; await video.play(); source = video;
  } catch { $('status').textContent = 'Camera unavailable. Allow camera access, or use a photo.'; }
};
$('photo').onchange = async e => { const f = e.target.files[0]; if (f) { stop(); source = await load(f); } };
let render3d = null, behind = null, palm = false;
const turn = () => {
  if (!render3d) return;
  const [x, y, z] = ['rx', 'ry', 'rz'].map(id => +$(id).value);
  custom = render3d(x, y, z);
  behind = mode === 'ring' ? render3d(x, y + 180, z) : null; // seen when the palm faces the camera
};
let photoPiece = null, cut = null;
$('photoTurn').onchange = async () => {
  if (mode !== 'ring' || !photoPiece) return;
  custom = photoPiece = prepare(cut, 'ring', +$('photoTurn').value * Math.PI / 180);
  await chooseStyle();
};
async function chooseStyle() {
  const count = +$('style').value;
  if (!count && !photoPiece) { render3d = behind = null; return; }
  try {
    const { stage } = await import('./model3d.js'), { buildRing, buildPhotoRing } = await import('./ring3d.js');
    if (mode !== 'ring' && mode !== 'bracelet') return;
    render3d = stage(count ? buildRing(count, $('metal').value, $('gem').value) : buildPhotoRing($('back').checked ? ringFront(photoPiece) : photoPiece));
    $('turnRow').hidden = false; turn();
  } catch (e) { custom = photoPiece; render3d = behind = null; $('note').textContent = `3D ring did not load (${e.message}). Run npm install, then npm start.`; }
}
$('style').onchange = chooseStyle;
$('back').onchange = () => { if ((mode === 'ring' || mode === 'bracelet') && photoPiece) chooseStyle(); };
$('metal').onchange = $('gem').onchange = () => { if (+$('style').value) chooseStyle(); };
for (const id of ['rx', 'ry', 'rz']) $(id).oninput = turn;
async function usePiece(f) {
  const m = mode;
  custom = render3d = behind = photoPiece = null; $('turnRow').hidden = true;
  if (!f) return;
  try {
    if (/\.glb$/i.test(f.name)) {
      $('status').textContent = 'Loading 3D model…';
      const { loadModel } = await import('./model3d.js'); // three.js loads only when needed
      const render = await loadModel(f, m);
      if (m !== mode) return;
      render3d = render; $('turnRow').hidden = false;
      $('rx').value = $('ry').value = $('rz').value = 0; turn();
      $('status').textContent = source ? '' : 'Your piece is ready. Start your camera or choose a photo.';
    } else {
      // Jewellery photos are used directly: a clean cut-out looks better than a 3D rebuild.
      $('status').textContent = 'Cutting out your jewellery…'; $('note').textContent = '';
      let img = await load(f);
      try { img = await (await import('./segment.js')).cutAI(img); }
      catch (e) { console.warn(e); $('note').textContent = `AI cut-out did not load (${e.message}). Using the simple cut-out.`; }
      cut = img;
      const piece = prepare(img, m, +$('photoTurn').value * Math.PI / 180);
      if (m !== mode) return;
      custom = photoPiece = piece;
      if (m === 'ring') {
        // Take the centre stone's colour from the photo, for the 3D ring.
        const d = piece.getContext('2d').getImageData(piece.width * 0.46, piece.height * 0.55, Math.max(1, piece.width * 0.08), Math.max(1, piece.height * 0.15)).data;
        const mean = c => { let sum = 0; for (let i = c; i < d.length; i += 4) sum += d[i]; return Math.round(sum / (d.length / 4)).toString(16).padStart(2, '0'); };
        $('gem').value = `#${mean(0)}${mean(1)}${mean(2)}`;
        await chooseStyle();
      }
      if (m === 'bracelet') await chooseStyle(); // bend it round the wrist
      $('status').textContent = source ? '' : 'Your piece is ready. Start your camera or choose a photo.';
    }
  } catch (err) { $('status').textContent = `Could not use that file: ${err.message}.`; }
}
// Any ring design: send the clean cut-out to the AI service (through our server) and wear the 3D model it returns.
$('ai3d').onclick = async () => {
  const note = text => $('note').textContent = text;
  if (mode !== 'ring' || !photoPiece) return note('First upload a ring photo.');
  const piece = photoPiece, call = async (url, options) => {
    const r = await fetch(url, options);
    if (!r.ok) throw new Error((await r.json()).error);
    return r;
  };
  $('ai3d').disabled = true;
  try {
    note('Sending your ring photo…');
    const image = await new Promise(done => piece.toBlob(done, 'image/png'));
    const { task_id } = await (await call('/api/tripo', { method: 'POST', headers: { 'content-type': 'image/png' }, body: image })).json();
    for (let i = 0; ; i++) {
      const task = await (await call(`/api/tripo/${task_id}`)).json();
      if (task.status === 'success') break;
      if (!['queued', 'running'].includes(task.status) || i > 200) throw new Error(`generation ${task.status}`);
      note(`Making 3D model ${task.progress || 0}%`);
      await new Promise(done => setTimeout(done, 3000));
    }
    const glb = await (await call(`/api/tripo/${task_id}/model`)).blob();
    if (photoPiece !== piece) return note('');
    $('style').value = '0';
    await usePiece(new File([glb], 'ai.glb'));
    note('AI 3D ring ready. If it sits the wrong way, use the Tilt, Turn and Spin sliders.');
  } catch (e) { note(`AI 3D failed: ${e.message}`); } finally { $('ai3d').disabled = false; }
};
$('piece').onchange = e => { $('photoTurn').value = 0; usePiece(e.target.files[0]); };
// Called by the Aurum studio page with the model it just built.
window.usePiece = (file, kind) => { document.querySelector(`[data-mode="${kind}"]`).click(); return usePiece(file); };
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => {
  mode = b.dataset.mode; memory.clear(); custom = render3d = behind = photoPiece = null; $('style').value = '0'; $('styleRow').hidden = $('ai3d').hidden = $('turnPhotoRow').hidden = mode !== 'ring'; $('turnRow').hidden = true; $('piece').value = '';
  $('dx').value = $('dy').value = 0; $('scale').value = 1;
  document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('fingerRow').hidden = mode !== 'ring';
  $('backRow').hidden = mode !== 'ring' && mode !== 'bracelet';
};
$('save').onclick = () => { const a = document.createElement('a'); a.download = 'try-on.png'; a.href = canvas.toDataURL(); a.click(); };
frame();