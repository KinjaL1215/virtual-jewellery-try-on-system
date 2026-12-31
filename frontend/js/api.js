// API client for the Aurum Python FastAPI backend.
// Supports same-origin serving (http://127.0.0.1:8000) and custom ?api=http://host:port overrides.

const params = new URLSearchParams(window.location.search);
const API_BASE = (window.AURUM_API_BASE || params.get('api') || '').replace(/\/$/, '');

const url = path => `${API_BASE}${path}`;

async function parseError(resp) {
  try {
    const data = await resp.json();
    return data.error || data.detail || `Server error (${resp.status})`;
  } catch {
    return `Server error (${resp.status})`;
  }
}

export async function checkHealth() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const resp = await fetch(url('/api/health'), { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return { online: false };
    const data = await resp.json();
    return { online: true, ...data };
  } catch {
    return { online: false };
  }
}

export async function fetchProducts({ category = 'all', metal = 'all', q = '', sort = 'featured' } = {}) {
  const qs = new URLSearchParams();
  if (category && category !== 'all') qs.set('category', category);
  if (metal && metal !== 'all') qs.set('metal', metal);
  if (q && q.trim()) qs.set('q', q.trim());
  if (sort) qs.set('sort', sort);
  const resp = await fetch(url(`/api/products?${qs.toString()}`));
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.json();
}

export async function fetchProduct(id) {
  const resp = await fetch(url(`/api/products/${encodeURIComponent(id)}`));
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.json();
}

export async function createProduct(formData) {
  const resp = await fetch(url('/api/products'), {
    method: 'POST',
    body: formData,
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.json();
}

export async function deleteProduct(id) {
  const resp = await fetch(url(`/api/products/${encodeURIComponent(id)}`), {
    method: 'DELETE',
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.json();
}

export async function reprocessProduct(id) {
  const resp = await fetch(url(`/api/products/${encodeURIComponent(id)}/reprocess`), {
    method: 'POST',
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.json();
}

export function resolveAssetUrl(path) {
  if (typeof path !== 'string' || !path.trim()) {
    return '';
  }

  const value = path.trim();

  // Reject unsafe characters and URL schemes.
  if (/[\u0000-\u001F\u007F]/.test(value)) {
    return '';
  }

  if (/^(javascript|data|blob|file|vbscript):/i.test(value)) {
    return '';
  }

  // Reject protocol-relative URLs and backslash-based URL tricks.
  if (value.startsWith('//') || value.includes('\\')) {
    return '';
  }

  try {
    const base = new URL(API_BASE || window.location.origin);
    const resolved = new URL(value, base);

    // Only HTTP and HTTPS are permitted.
    if (!['http:', 'https:'].includes(resolved.protocol)) {
      return '';
    }

    // Only allow the configured API origin or current website origin.
    const allowedOrigins = new Set([
      base.origin,
      window.location.origin
    ]);

    if (!allowedOrigins.has(resolved.origin)) {
      return '';
    }

    return resolved.href;
  } catch {
    return '';
  }
}

export async function cutoutViaBackend(file, useAI = true) {
  const form = new FormData();
  form.append('file', file);
  const resp = await fetch(url(`/api/cutout?use_ai=${useAI ? 'true' : 'false'}`), {
    method: 'POST',
    body: form,
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  const blob = await resp.blob();
  return {
    blob,
    method: resp.headers.get('X-Cutout-Method') || 'unknown',
    ringDetected: resp.headers.get('X-Ring-Detected') === 'true',
    metalColor: resp.headers.get('X-Metal-Color') || '#e0b84c',
    gemColor: resp.headers.get('X-Gem-Color') || '#7fd4f0',
  };
}

export async function prepareViaBackend(file, {
  mode = 'photo',
  useAI = true,
  removeBg = true,
  extraTurnDeg = 0,
  trimFrontOnly = false,
} = {}) {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', mode);
  form.append('use_ai', String(useAI));
  form.append('remove_bg', String(removeBg));
  form.append('extra_turn_deg', String(extraTurnDeg));
  form.append('trim_front_only', String(trimFrontOnly));

  const resp = await fetch(url('/api/prepare'), { method: 'POST', body: form });
  if (!resp.ok) throw new Error(await parseError(resp));
  const blob = await resp.blob();
  return {
    blob,
    method: resp.headers.get('X-Cutout-Method') || 'unknown',
    ringDetected: resp.headers.get('X-Ring-Detected') === 'true',
    hollow: resp.headers.get('X-Hollow') === 'true',
    hookX: parseFloat(resp.headers.get('X-Hook-X') || '0.5') || 0.5,
    rotatedDeg: parseFloat(resp.headers.get('X-Rotated-Deg') || '0') || 0,
    metalColor: resp.headers.get('X-Metal-Color') || '#e0b84c',
    gemColor: resp.headers.get('X-Gem-Color') || '#7fd4f0',
  };
}

export async function buildGlbViaBackend(file, {
  mode = 'pendant',
  thickness = 1.0,
  useAI = true,
} = {}) {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', mode);
  form.append('thickness', String(thickness));
  form.append('use_ai', String(useAI));

  const resp = await fetch(url('/api/build-3d'), { method: 'POST', body: form });
  if (!resp.ok) throw new Error(await parseError(resp));
  return await resp.arrayBuffer();
}

export async function runTripoReconstruction(imageBlob, onProgress = () => {}) {
  const createResp = await fetch(url('/api/tripo'), {
    method: 'POST',
    headers: { 'Content-Type': imageBlob.type || 'image/png' },
    body: imageBlob,
  });
  if (!createResp.ok) throw new Error(await parseError(createResp));
  const { task_id: taskId } = await createResp.json();
  if (!taskId) throw new Error('Backend did not return a Tripo task ID.');

  for (let i = 0; i < 200; i++) {
    const statusResp = await fetch(url(`/api/tripo/${taskId}`));
    if (!statusResp.ok) throw new Error(await parseError(statusResp));
    const task = await statusResp.json();
    if (task.status === 'success') break;
    if (!['queued', 'running'].includes(task.status)) {
      throw new Error(`Tripo generation ${task.status}`);
    }
    onProgress(task.progress || 0);
    await new Promise(resolve => setTimeout(resolve, 2800));
  }

  const modelResp = await fetch(url(`/api/tripo/${taskId}/model`));
  if (!modelResp.ok) throw new Error(await parseError(modelResp));
  return await modelResp.arrayBuffer();
}
