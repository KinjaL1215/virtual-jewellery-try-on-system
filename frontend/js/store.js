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

  countEl.textContent =
    `Showing ${items.length} of ${state.allProducts.length} designs`;

  gridEl.replaceChildren();

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const heading = document.createElement('h3');
    heading.textContent = 'No jewellery matches your selection';

    const message = document.createElement('p');
    message.textContent =
      'Try clearing filters or upload a new design from Admin Upload.';

    empty.append(heading, message);
    gridEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const saved = state.wishlist.has(item.id);

    const card = document.createElement('article');
    card.className = 'product-card';

    // Card media
    const media = document.createElement('div');
    media.className = 'card-media';

    const badge = document.createElement('span');
    badge.className = 'card-badge';
    badge.textContent = item.badge || 'SHIPS WITHIN 48 HOURS';

    const wishBtn = document.createElement('button');
    wishBtn.className = 'wish-btn';
    wishBtn.type = 'button';
    wishBtn.setAttribute('aria-label', 'Save to wishlist');
    wishBtn.textContent = saved ? '♥' : '♡';

    if (saved) wishBtn.classList.add('saved');

    const img = document.createElement('img');
    img.alt = String(item.name ?? '');
    img.loading = 'lazy';
    img.src = resolveAssetUrl(item.image_url);

    const tryonFloatBtn = document.createElement('button');
    tryonFloatBtn.className = 'tryon-float-btn';
    tryonFloatBtn.type = 'button';
    tryonFloatBtn.textContent = '✦ Try On';

    media.append(badge, wishBtn, img, tryonFloatBtn);

    // Card body
    const body = document.createElement('div');
    body.className = 'card-body';

    const priceRow = document.createElement('div');
    priceRow.className = 'price-row';

    const priceGroup = document.createElement('div');
    priceGroup.className = 'price-group';

    const currentPrice = document.createElement('span');
    currentPrice.className = 'price-now';
    currentPrice.textContent = formatINR(item.price);

    priceGroup.appendChild(currentPrice);

    if (Number(item.original_price) > Number(item.price)) {
      const oldPrice = document.createElement('span');
      oldPrice.className = 'price-old';
      oldPrice.textContent = formatINR(item.original_price);
      priceGroup.appendChild(oldPrice);
    }

    priceRow.appendChild(priceGroup);

    if (Number(item.reviews) > 0) {
      const rating = document.createElement('span');
      rating.className = 'rating-pill';

      const ratingValue = document.createElement('span');
      const numericRating = Number(item.rating);
      ratingValue.textContent = (
        Number.isFinite(numericRating) && numericRating
          ? numericRating
          : 5
      ).toFixed(0);

      const star = document.createElement('span');
      star.className = 'star';
      star.textContent = '★';

      const reviewCount = document.createElement('span');
      reviewCount.textContent = ` (${Number(item.reviews)})`;

      rating.append(ratingValue, ' ', star, reviewCount);
      priceRow.appendChild(rating);
    }

    const offer = document.createElement('div');
    offer.className = 'offer-line';
    offer.textContent =
      item.discount_text || '100% OFF ON MAKING CHARGES';

    const name = document.createElement('div');
    name.className = 'product-name';
    name.textContent = String(item.name ?? '');
    name.title = String(item.name ?? '');

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const delivery = document.createElement('span');
    delivery.className = 'delivery-text';
    delivery.textContent =
      item.delivery_text || `${item.metal || ''} · ${item.weight_g || 0}g`;

    const tryonLink = document.createElement('button');
    tryonLink.className = 'card-tryon-link';
    tryonLink.type = 'button';
    tryonLink.textContent = 'Try On →';

    meta.append(delivery, tryonLink);
    body.append(priceRow, offer, name, meta);
    card.append(media, body);

    // Try-on actions
    const openTryOn = () => {
      tryOnModal.open(item, state.allProducts);
    };

    media.addEventListener('click', e => {
      if (e.target.closest('.wish-btn')) return;
      openTryOn();
    });

    tryonFloatBtn.addEventListener('click', e => {
      e.stopPropagation();
      openTryOn();
    });

    tryonLink.addEventListener('click', openTryOn);

    // Wishlist action
    wishBtn.addEventListener('click', e => {
      e.stopPropagation();

      if (state.wishlist.has(item.id)) {
        state.wishlist.delete(item.id);
      } else {
        state.wishlist.add(item.id);
      }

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
  adminListEl.replaceChildren();

  const allowedStatuses = ['queued', 'processing', 'ready', 'failed'];

  for (const item of state.allProducts) {
    const rawStatus = String(item.model_status || 'queued');
    const status = allowedStatuses.includes(rawStatus)
      ? rawStatus
      : 'queued';

    const statusLabel = status === 'ready'
      ? '3D Ready'
      : status === 'failed'
        ? 'Needs Retry'
        : 'Preparing 3D…';

    const row = document.createElement('div');
    row.className = 'admin-item';

    const img = document.createElement('img');
    img.alt = '';
    img.src = resolveAssetUrl(item.image_url);

    const details = document.createElement('div');
    details.style.minWidth = '0';

    const name = document.createElement('div');
    name.className = 'admin-item-name';
    name.textContent = String(item.name ?? '');

    const meta = document.createElement('div');
    meta.className = 'admin-item-meta';

    const price = document.createElement('span');
    price.textContent = formatINR(item.price);

    const category = document.createElement('span');
    category.textContent = `· ${item.category ?? ''}`;

    const weight = document.createElement('span');
    weight.textContent = `· ${item.weight_g ?? 0}g`;

    const statusTag = document.createElement('span');
    statusTag.className = 'status-tag';
    statusTag.classList.add(status);
    statusTag.textContent = statusLabel;

    meta.append(price, category, weight, statusTag);
    details.append(name, meta);

    const actions = document.createElement('div');
    actions.className = 'admin-actions';

    if (status === 'failed') {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn-xs btn-retry';
      retryBtn.textContent = 'Retry';

      retryBtn.addEventListener('click', async () => {
        try {
          await reprocessProduct(item.id);
          notify('Re-queued background 3D preparation.', 'info');
          await loadCatalog();
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      actions.appendChild(retryBtn);
    }

    const tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn-xs btn-try';
    tryBtn.textContent = 'Try On';

    tryBtn.addEventListener('click', () => {
      closeAdminModal();
      tryOnModal.open(item, state.allProducts);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn-xs btn-danger-xs btn-del';
    deleteBtn.textContent = 'Delete';

    deleteBtn.addEventListener('click', async () => {
      try {
        await deleteProduct(item.id);
        notify('Removed from catalog.', 'info');
        await loadCatalog();
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    actions.append(tryBtn, deleteBtn);
    row.append(img, details, actions);

    adminListEl.appendChild(row);
  }
}


function previewAdminFile(file) {
  if (adminPreviewImg.dataset.objectUrl) {
    URL.revokeObjectURL(adminPreviewImg.dataset.objectUrl);
    delete adminPreviewImg.dataset.objectUrl;
  }

  if (!file) {
    adminPreviewImg.removeAttribute('src');
    adminPreviewImg.hidden = true;
    adminDropText.hidden = false;
    return;
  }

  const allowedTypes = [
    'image/jpeg',
    'image/png',
    'image/webp'
  ];

  if (!allowedTypes.includes(file.type)) {
    adminImageInput.value = '';
    adminPreviewImg.removeAttribute('src');
    adminPreviewImg.hidden = true;
    adminDropText.hidden = false;
    notify('Only JPG, PNG and WebP images are allowed.', 'error');
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    adminImageInput.value = '';
    adminPreviewImg.removeAttribute('src');
    adminPreviewImg.hidden = true;
    adminDropText.hidden = false;
    notify('Image size must be below 5 MB.', 'error');
    return;
  }

  const objectUrl = URL.createObjectURL(file);

  adminPreviewImg.dataset.objectUrl = objectUrl;
  adminPreviewImg.src = objectUrl;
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
