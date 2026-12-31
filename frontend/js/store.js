// Candere-style Jewellery Storefront + Admin Catalog Uploader.
// Background 3D model generation runs silently on the Python backend and never clutters the shopper UI.

import {
  createProduct,
  deleteProduct,
  fetchProducts,
  reprocessProduct,
  resolveAssetUrl,
} from './api.js';
import { ShopperTryOnModal } from './tryon_modal.js';

const toastContainer = document.getElementById('toastContainer');
function notify(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function formatINR(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

const state = {
  allProducts: [],
  category: 'all',
  metal: 'all',
  weightRange: 'all',
  query: '',
  sort: 'featured',
  wishlistOnly: false,
  wishlist: new Set(JSON.parse(localStorage.getItem('aurum_wishlist') || '[]')),
};

const gridEl = document.getElementById('productGrid');
const countEl = document.getElementById('catalogCount');
const wishCountEl = document.getElementById('wishCount');
const searchInput = document.getElementById('searchInput');
const sortSelect = document.getElementById('sortSelect');
const btnWishlistFilter = document.getElementById('btnWishlistFilter');

const tryOnModal = new ShopperTryOnModal({ notify, formatPrice: formatINR });

// Admin Modal elements
const adminModal = document.getElementById('adminModal');
const adminForm = document.getElementById('adminUploadForm');
const adminImageInput = document.getElementById('adminImageInput');
const adminPreviewImg = document.getElementById('adminPreviewImg');
const adminDropzone = document.getElementById('adminDropzone');
const adminDropText = document.getElementById('adminDropText');
const adminListEl = document.getElementById('adminList');
const adminCountEl = document.getElementById('adminCount');
let adminPollTimer = null;

function saveWishlist() {
  localStorage.setItem('aurum_wishlist', JSON.stringify([...state.wishlist]));
  wishCountEl.textContent = String(state.wishlist.size);
}
saveWishlist();

function matchesWeight(weight, range) {
  if (range === 'all') return true;
  const w = Number(weight || 0);
  if (range === '1-2') return w >= 1 && w < 2;
  if (range === '2-3') return w >= 2 && w < 3;
  if (range === '3-4') return w >= 3 && w < 4;
  if (range === '4-5') return w >= 4 && w < 5;
  if (range === '5-10') return w >= 5 && w <= 10;
  return true;
}

function updateFilterCounts() {
  const items = state.allProducts;
  for (const range of ['1-2', '2-3', '3-4', '4-5', '5-10']) {
    const el = document.querySelector(`[data-wcount="${range}"]`);
    if (el) el.textContent = String(items.filter(it => matchesWeight(it.weight_g, range)).length);
  }
  const allEl = document.querySelector('[data-ccount="all"]');
  if (allEl) allEl.textContent = String(items.length);
  for (const cat of ['ring', 'necklace', 'earrings', 'bracelet']) {
    const el = document.querySelector(`[data-ccount="${cat}"]`);
    if (el) el.textContent = String(items.filter(it => it.category === cat).length);
  }
}

function filteredProducts() {
  let items = [...state.allProducts];
  if (state.wishlistOnly) {
    items = items.filter(it => state.wishlist.has(it.id));
  }
  if (state.category !== 'all') {
    items = items.filter(it => it.category === state.category);
  }
  if (state.metal !== 'all') {
    items = items.filter(it => (it.metal || '').toLowerCase() === state.metal.toLowerCase());
  }
  if (state.weightRange !== 'all') {
    items = items.filter(it => matchesWeight(it.weight_g, state.weightRange));
  }
  if (state.query.trim()) {
    const q = state.query.trim().toLowerCase();
    items = items.filter(it =>
      (it.name || '').toLowerCase().includes(q) ||
      (it.category || '').toLowerCase().includes(q) ||
      (it.metal || '').toLowerCase().includes(q),
    );
  }
  if (state.sort === 'price_asc') items.sort((a, b) => a.price - b.price);
  else if (state.sort === 'price_desc') items.sort((a, b) => b.price - a.price);
  else if (state.sort === 'newest') items.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  return items;
}

function renderCatalog() {
  const items = filteredProducts();
  countEl.textContent = `Showing ${items.length} of ${state.allProducts.length} designs`;
  gridEl.innerHTML = '';

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = `
      <h3>No jewellery matches your selection</h3>
      <p>Try clearing filters or upload a new design from Admin Upload.</p>
    `;
    gridEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const saved = state.wishlist.has(item.id);
    const card = document.createElement('article');
    card.className = 'product-card';

    const ratingBlock = item.reviews > 0
      ? `<span class="rating-pill">${Number(item.rating || 5).toFixed(0)} <span class="star">★</span> (${item.reviews})</span>`
      : '';

    card.innerHTML = `
      <div class="card-media">
        <span class="card-badge"></span>
        <button class="wish-btn ${saved ? 'saved' : ''}" type="button" aria-label="Save to wishlist">${saved ? '♥' : '♡'}</button>
        <img src="${resolveAssetUrl(item.image_url)}" alt="" loading="lazy">
        <button class="tryon-float-btn" type="button">✦ Try On</button>
      </div>
      <div class="card-body">
        <div class="price-row">
          <div class="price-group">
            <span class="price-now">${formatINR(item.price)}</span>
            ${item.original_price > item.price ? `<span class="price-old">${formatINR(item.original_price)}</span>` : ''}
          </div>
          ${ratingBlock}
        </div>
        <div class="offer-line"></div>
        <div class="product-name"></div>
        <div class="card-meta">
          <span class="delivery-text"></span>
          <button class="card-tryon-link" type="button">Try On →</button>
        </div>
      </div>
    `;

    card.querySelector('.card-badge').textContent = item.badge || 'SHIPS WITHIN 48 HOURS';
    card.querySelector('img').alt = item.name;
    card.querySelector('.offer-line').textContent = item.discount_text || '100% OFF ON MAKING CHARGES';
    const nameEl = card.querySelector('.product-name');
    nameEl.textContent = item.name;
    nameEl.title = item.name;
    card.querySelector('.delivery-text').textContent = item.delivery_text || `${item.metal} · ${item.weight_g}g`;

    const openTryOn = () => tryOnModal.open(item, state.allProducts);
    card.querySelector('.card-media').addEventListener('click', e => {
      if (e.target.closest('.wish-btn')) return;
      openTryOn();
    });
    card.querySelector('.card-tryon-link').addEventListener('click', openTryOn);

    const wishBtn = card.querySelector('.wish-btn');
    wishBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (state.wishlist.has(item.id)) state.wishlist.delete(item.id);
      else state.wishlist.add(item.id);
      saveWishlist();
      renderCatalog();
    });

    gridEl.appendChild(card);
  }
}

async function loadCatalog() {
  try {
    const data = await fetchProducts();
    state.allProducts = data.products || [];
    updateFilterCounts();
    renderCatalog();
    if (!adminModal.hidden) renderAdminList();
  } catch (err) {
    countEl.textContent = 'Could not connect to Python server';
    notify(`API error: ${err.message}`, 'error');
  }
}

// ---------- Admin Modal (Upload & Silent Background Task Status) ----------

function openAdminModal() {
  adminModal.hidden = false;
  document.body.style.overflow = 'hidden';
  renderAdminList();
  startAdminPolling();
}

function closeAdminModal() {
  adminModal.hidden = true;
  document.body.style.overflow = '';
  stopAdminPolling();
}

function startAdminPolling() {
  stopAdminPolling();
  adminPollTimer = setInterval(async () => {
    const hasPending = state.allProducts.some(it => it.model_status === 'queued' || it.model_status === 'processing');
    if (hasPending && !adminModal.hidden) {
      await loadCatalog();
    }
  }, 2500);
}

function stopAdminPolling() {
  if (adminPollTimer) {
    clearInterval(adminPollTimer);
    adminPollTimer = null;
  }
}

function renderAdminList() {
  adminCountEl.textContent = String(state.allProducts.length);
  adminListEl.innerHTML = '';

  for (const item of state.allProducts) {
    const status = item.model_status || 'queued';
    const statusLabel = status === 'ready'
      ? '3D Ready'
      : status === 'failed'
        ? 'Needs Retry'
        : 'Preparing 3D…';

    const row = document.createElement('div');
    row.className = 'admin-item';
    row.innerHTML = `
      <img src="${resolveAssetUrl(item.image_url)}" alt="">
      <div style="min-width:0">
        <div class="admin-item-name"></div>
        <div class="admin-item-meta">
          <span>${formatINR(item.price)}</span>
          <span>· ${item.category}</span>
          <span>· ${item.weight_g}g</span>
          <span class="status-tag ${status}">${statusLabel}</span>
        </div>
      </div>
      <div class="admin-actions">
        ${status === 'failed' ? '<button type="button" class="btn-xs btn-retry">Retry</button>' : ''}
        <button type="button" class="btn-xs btn-try">Try On</button>
        <button type="button" class="btn-xs btn-danger-xs btn-del">Delete</button>
      </div>
    `;
    row.querySelector('.admin-item-name').textContent = item.name;

    const retryBtn = row.querySelector('.btn-retry');
    if (retryBtn) {
      retryBtn.addEventListener('click', async () => {
        await reprocessProduct(item.id);
        notify('Re-queued background 3D preparation.', 'info');
        await loadCatalog();
      });
    }

    row.querySelector('.btn-try').addEventListener('click', () => {
      closeAdminModal();
      tryOnModal.open(item, state.allProducts);
    });

    row.querySelector('.btn-del').addEventListener('click', async () => {
      try {
        await deleteProduct(item.id);
        notify('Removed from catalog.', 'info');
        await loadCatalog();
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    adminListEl.appendChild(row);
  }
}

function previewAdminFile(file) {
  if (!file) {
    adminPreviewImg.hidden = true;
    adminDropText.hidden = false;
    return;
  }
  adminPreviewImg.src = URL.createObjectURL(file);
  adminPreviewImg.hidden = false;
  adminDropText.hidden = true;
}

adminImageInput.addEventListener('change', e => {
  previewAdminFile(e.target.files?.[0]);
});

['dragenter', 'dragover'].forEach(evt => {
  adminDropzone.addEventListener(evt, e => {
    e.preventDefault();
    adminDropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach(evt => {
  adminDropzone.addEventListener(evt, e => {
    e.preventDefault();
    adminDropzone.classList.remove('dragover');
  });
});
adminDropzone.addEventListener('drop', e => {
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    adminImageInput.files = dt.files;
    previewAdminFile(file);
  }
});

adminForm.addEventListener('submit', async e => {
  e.preventDefault();
  const file = adminImageInput.files?.[0];
  if (!file) return notify('Please select a jewellery image.', 'error');

  const btn = document.getElementById('btnAdminSubmit');
  btn.disabled = true;
  btn.textContent = 'Publishing…';

  try {
    const fd = new FormData();
    fd.append('image', file);
    fd.append('name', document.getElementById('adminName').value.trim());
    fd.append('category', document.getElementById('adminCategory').value);
    fd.append('metal', document.getElementById('adminMetal').value);
    fd.append('price', document.getElementById('adminPrice').value);
    const mrp = document.getElementById('adminMrp').value;
    if (mrp) fd.append('original_price', mrp);
    fd.append('weight_g', document.getElementById('adminWeight').value || '3.0');
    fd.append('badge', document.getElementById('adminBadge').value.trim());
    fd.append('discount_text', document.getElementById('adminOffer').value.trim());
    fd.append('description', document.getElementById('adminDesc').value.trim());

    await createProduct(fd);
    adminForm.reset();
    previewAdminFile(null);
    notify('Published! Virtual try-on assets are preparing in the background.', 'success');
    await loadCatalog();
  } catch (err) {
    notify(`Upload failed: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publish Jewellery';
  }
});

// ---------- Storefront Filter & Navigation Events ----------

function setCategory(cat) {
  state.category = cat;
  document.querySelectorAll('#categoryTabs .cat-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.cat === cat);
  });
  const radio = document.querySelector(`input[name="category"][value="${cat}"]`);
  if (radio) radio.checked = true;
  renderCatalog();
}

document.querySelectorAll('#categoryTabs .cat-chip').forEach(btn => {
  btn.addEventListener('click', () => setCategory(btn.dataset.cat));
});

document.querySelectorAll('input[name="category"]').forEach(r => {
  r.addEventListener('change', () => setCategory(r.value));
});

document.querySelectorAll('input[name="weight"]').forEach(r => {
  r.addEventListener('change', () => {
    state.weightRange = r.value;
    renderCatalog();
  });
});

document.querySelectorAll('input[name="metal"]').forEach(r => {
  r.addEventListener('change', () => {
    state.metal = r.value;
    renderCatalog();
  });
});

searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  renderCatalog();
});

sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  renderCatalog();
});

btnWishlistFilter.addEventListener('click', () => {
  state.wishlistOnly = !state.wishlistOnly;
  btnWishlistFilter.classList.toggle('active', state.wishlistOnly);
  renderCatalog();
});

document.getElementById('btnClearFilters').addEventListener('click', () => {
  state.category = 'all';
  state.metal = 'all';
  state.weightRange = 'all';
  state.query = '';
  state.wishlistOnly = false;
  searchInput.value = '';
  btnWishlistFilter.classList.remove('active');
  document.querySelector('input[name="weight"][value="all"]').checked = true;
  document.querySelector('input[name="metal"][value="all"]').checked = true;
  setCategory('all');
});

document.getElementById('brandHome').addEventListener('click', () => {
  document.getElementById('btnClearFilters').click();
});

document.getElementById('btnOpenAdmin').addEventListener('click', openAdminModal);
document.getElementById('btnCloseAdmin').addEventListener('click', closeAdminModal);
document.getElementById('btnAdminRefresh').addEventListener('click', loadCatalog);
adminModal.addEventListener('click', e => {
  if (e.target === adminModal) closeAdminModal();
});

loadCatalog();
