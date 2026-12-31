// Application bootstrap: links top navigation, backend health, 3D Studio, and Virtual Try-On.
import { checkHealth } from './api.js';
import { StudioController } from './studio.js';
import { TryOnController } from './tryon.js';

const $ = id => document.getElementById(id);

const toastContainer = $('toastContainer');
function notify(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  const icon = kind === 'success' ? '✓' : kind === 'error' ? '!' : '✦';
  el.innerHTML = `<strong style="color:${kind === 'error' ? '#f87171' : kind === 'success' ? '#34d399' : '#d8b468'}">${icon}</strong><span></span>`;
  el.lastElementChild.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function setBusy(on, title = 'Processing…', sub = '') {
  const overlay = $('busyOverlay');
  overlay.hidden = !on;
  if (on) {
    $('busyTitle').textContent = title;
    $('busySub').textContent = sub;
  }
}

let activeTab = 'studio';
let studio;
let tryon;

function switchTab(target) {
  activeTab = target;
  const isStudio = target === 'studio';
  $('tabStudio').setAttribute('aria-selected', String(isStudio));
  $('tabTryon').setAttribute('aria-selected', String(!isStudio));
  $('viewStudio').hidden = !isStudio;
  $('viewTryon').hidden = isStudio;
  $('topCta').textContent = isStudio ? 'Try On in 3D →' : '← Back to Studio';

  if (isStudio) {
    tryon.deactivate();
    studio.resize();
  } else {
    tryon.activate();
  }
}

function sendCurrentToTryOn(pkg) {
  switchTab('tryon');
  tryon.applyStudioPackage(pkg || studio.getTryOnPackage());
}

studio = new StudioController({
  ui: {
    stage: $('studioStage'),
    dropzone: $('studioDropzone'),
    dropOverlay: $('studioDropOverlay'),
    fileInput: $('studioFile'),
    previewCard: $('studioPreviewCard'),
    previewImg: $('studioPreviewImg'),
    previewName: $('studioPreviewName'),
    previewSub: $('studioPreviewSub'),
    clearFile: $('studioClearFile'),
    typeSelect: $('studioType'),
    removeBg: $('studioRemoveBg'),
    btnCutout: $('btnCutoutDownload'),
    btnPythonGlb: $('btnPythonGlb'),
    btnTripo: $('btnTripoAi'),
    msg: $('studioMsg'),
    pieceTitle: $('studioPieceTitle'),
    pieceStats: $('studioPieceStats'),
    btnAutoRotate: $('btnAutoRotate'),
    btnResetCam: $('btnResetCam'),
    btnSnap: $('btnStudioSnap'),
    selLabel: $('selLabel'),
    roughness: $('roughnessRange'),
    roughnessVal: $('roughnessVal'),
    depth: $('depthRange'),
    depthVal: $('depthVal'),
    btnSmooth: $('btnSmooth'),
    btnAddGem: $('btnAddGem'),
    btnDuplicate: $('btnDuplicate'),
    btnUndo: $('btnUndo'),
    btnDelete: $('btnDelete'),
    btnSendToTryon: $('btnSendToTryon'),
  },
  onSendToTryOn: sendCurrentToTryOn,
  notify,
  setBusy,
});

tryon = new TryOnController({
  ui: {
    host3d: $('tryon3dHost'),
    canvas: $('tryonCanvas'),
    modeLabel: $('tryonModeLabel'),
    sourceLabel: $('tryonSourceLabel'),
    hintText: $('tryonHintText'),
    banner: $('tryonBanner'),
    pieceDrop: $('tryonPieceDrop'),
    pieceFile: $('tryonPieceFile'),
    photoInput: $('tryonPhotoInput'),
    btnStartCamera: $('btnStartCamera'),
    btnSyncStudio: $('btnUseStudioPiece'),
    ringOptions: $('tryonRingOptions'),
    ringStyle: $('tryonRingStyle'),
    finger: $('tryonFinger'),
    metal: $('tryonMetal'),
    gem: $('tryonGem'),
    photoTurn: $('tryonPhotoTurn'),
    photoTurnVal: $('tryonPhotoTurnVal'),
    backWrap: $('tryonBackWrap'),
    hideBack: $('tryonHideBack'),
    scale: $('tryonScale'),
    scaleVal: $('tryonScaleVal'),
    dx: $('tryonDx'),
    dxVal: $('tryonDxVal'),
    dy: $('tryonDy'),
    dyVal: $('tryonDyVal'),
    rx: $('tryonRx'),
    rxVal: $('tryonRxVal'),
    ry: $('tryonRy'),
    ryVal: $('tryonRyVal'),
    rz: $('tryonRz'),
    rzVal: $('tryonRzVal'),
    trimWrap: $('tryonTrimWrap'),
    cutTop: $('tryonCutTop'),
    cutBottom: $('tryonCutBottom'),
    btnResetFit: $('btnResetTryonFit'),
    btnTripo: $('btnTryonTripo'),
    btnSave: $('btnTryonSave'),
    btnCapture: $('btnTryonCapture'),
    btnBack: $('btnTryonBack'),
  },
  notify,
  setBusy,
  onBackToStudio: () => switchTab('studio'),
  getStudioPackage: () => studio.getTryOnPackage(),
});

// Pre-sync the default Trilogy Ring onto the mannequin view
tryon.applyStudioPackage(studio.getTryOnPackage());

$('tabStudio').addEventListener('click', () => switchTab('studio'));
$('tabTryon').addEventListener('click', () => sendCurrentToTryOn(studio.getTryOnPackage()));
$('topCta').addEventListener('click', () => {
  if (activeTab === 'studio') sendCurrentToTryOn(studio.getTryOnPackage());
  else switchTab('studio');
});

// Probe Python FastAPI backend
(async () => {
  const status = await checkHealth();
  const pill = $('backendStatus');
  const label = $('backendStatusText');
  studio.setBackendState(status);
  tryon.setBackendState(status);
  if (status.online) {
    pill.classList.remove('offline');
    pill.classList.add('online');
    const aiTag = status.u2net_available ? 'U2-Net AI' : 'Heuristic';
    label.textContent = `Python API · ${aiTag}`;
    pill.title = `Connected to FastAPI backend (${aiTag}${status.tripo_configured ? ' + Tripo AI' : ''})`;
  } else {
    pill.classList.remove('online');
    pill.classList.add('offline');
    label.textContent = 'Offline Mode (Browser)';
    pill.title = 'Python backend not detected — running with browser fallback.';
  }
})();
