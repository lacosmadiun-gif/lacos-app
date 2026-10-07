/* =============================================================================
   LACOS — main.js
   Shared functions: nav, modal, lightbox, toast, reveal, utils
   ============================================================================= */
// Hack iOS/Mobile: Force :active state to fire on touch devices
document.addEventListener('touchstart', function() {}, {passive: true});

const API = 'https://api.lacosindonesia.com';

// ── Helpers ──────────────────────────────────────────────────────────────────
function rupiah(num) { return 'Rp ' + Math.round(num).toLocaleString('id-ID'); }

function isVidUrl(url) { return /\.(mp4|webm|mov)(\?|$)/i.test(url || ''); }

// ── Toast ─────────────────────────────────────────────────────────────────────
function showToast(msg, type = 'info', duration = 3500) {
  const icons = { success: '✓', error: '✕', info: 'ℹ', warning: '⚠' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span style="font-size:16px;flex-shrink:0">${icons[type] || 'ℹ'}</span><span>${msg}</span>`;
  const container = document.getElementById('toast-container');
  if (!container) return;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, duration);
}

// ── Hamburger nav ─────────────────────────────────────────────────────────────
function toggleMenu() {
  const menu = document.getElementById('navMenu');
  if (menu) menu.classList.toggle('active');
  const hamburger = document.querySelector('.hamburger');
  if (hamburger) hamburger.classList.toggle('active');
}

// Close menu on nav link click (mobile)
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => {
      const menu = document.getElementById('navMenu');
      if (menu) menu.classList.remove('active');
      const hamburger = document.querySelector('.hamburger');
      if (hamburger) hamburger.classList.remove('active');
    });
  });
});

// ── Order Modal ───────────────────────────────────────────────────────────────
let _pendingBrief = false;
let _pendingWaMsg = null;

function openModal(context) {
  const orderModal = document.getElementById('orderModal');
  if (!orderModal) return;
  const title = document.getElementById('modal-title');
  const sub = document.getElementById('modal-subtitle');
  const btn = document.getElementById('btnSubmitOrder');
  if (context === 'brief') {
    if (title) title.textContent = 'Download Brief';
    if (sub) sub.textContent = 'Masukkan info kamu — brief estimasi akan otomatis terunduh setelah submit.';
    if (btn) btn.textContent = 'Submit & Download Brief';
  } else if (context === 'wa') {
    if (title) title.textContent = 'Hampir Selesai!';
    if (sub) sub.textContent = 'Masukkan info kamu supaya tim kami bisa langsung follow up estimasi ini.';
    if (btn) btn.textContent = 'Lanjut ke WhatsApp →';
  } else {
    if (title) title.textContent = 'Mulai Project';
    if (sub) sub.textContent = 'Isi brief di bawah, tim kami akan segera merespon via WhatsApp.';
    if (btn) btn.textContent = 'Kirim Permintaan';
  }
  orderModal.classList.add('active');
}

function closeModal() {
  const orderModal = document.getElementById('orderModal');
  if (orderModal) orderModal.classList.remove('active');
  _pendingBrief = false;
  _pendingWaMsg = null;
}

function showWaConfirm(name, wa, brief) {
  const waText = encodeURIComponent(`Halo, saya ${name}. ${brief || 'Saya ingin konsultasi project.'}`);
  const btnGoWA = document.getElementById('btnGoWA');
  if (btnGoWA) {
    btnGoWA.onclick = () => {
      window.open(`https://wa.me/6281803390888?text=${waText}`, '_blank');
      closeWaConfirm();
    };
  }
  const modal = document.getElementById('waConfirmModal');
  if (modal) modal.classList.add('active');
}

function closeWaConfirm() {
  const modal = document.getElementById('waConfirmModal');
  if (modal) modal.classList.remove('active');
}

async function submitOrder() {
  const btn = document.getElementById('btnSubmitOrder');
  const nameEl = document.getElementById('orderName');
  const waEl = document.getElementById('orderWA');
  const briefEl = document.getElementById('orderBrief');
  const name = nameEl ? nameEl.value.trim() : '';
  const wa = waEl ? waEl.value.trim() : '';
  const brief = briefEl ? briefEl.value.trim() : '';
  const marketingEl = document.getElementById('orderMarketingOptIn');
  const marketingOptIn = marketingEl?.checked === true;
  if (!name || !wa) { showToast('Harap isi Nama dan Nomor WhatsApp.', 'warning'); return; }
  if (btn) { btn.textContent = 'Memproses...'; btn.disabled = true; }
  try {
    const response = await fetch(API + '/public/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama: name, whatsapp: wa, brief, marketing_opt_in: marketingOptIn })
    });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Gagal menyimpan permintaan');
  } catch (error) {
    showToast(error.message || 'Gagal mengirim permintaan. Silakan coba lagi.', 'warning');
    if (btn) { btn.textContent = 'Kirim Permintaan'; btn.disabled = false; }
    return;
  }
  if (nameEl) nameEl.value = '';
  if (waEl) waEl.value = '';
  if (briefEl) briefEl.value = '';
  if (marketingEl) marketingEl.checked = false;
  if (btn) { btn.textContent = 'Kirim Permintaan'; btn.disabled = false; }
  if (typeof gtag !== 'undefined') gtag('event', 'generate_lead', { method: 'order_form' });
  const doingBrief = _pendingBrief;
  const waMsg = _pendingWaMsg;
  closeModal();
  if (doingBrief && typeof _doDownloadBrief === 'function') {
    await _doDownloadBrief();
  }
  if (waMsg) {
    window.open(`https://wa.me/6281803390888?text=${encodeURIComponent(waMsg)}`, '_blank');
  } else {
    showWaConfirm(name, wa, brief);
  }
}

// ── Lightbox ──────────────────────────────────────────────────────────────────
let _lbImgs = [], _lbIdx = 0, _lbRenderToken = 0;
let _lbGesture = null;
const _lbPreloadCache = new Map();

function openPfGallery(id) {
  const imgs = window._pfGalleries?.[id];
  if (!imgs || !imgs.length) return;
  _lbImgs = imgs; _lbIdx = 0; lbShow();
}

function lbPreloadAround() {
  [_lbIdx - 1, _lbIdx + 1].forEach(index => {
    const url = _lbImgs[index];
    if (!url || _lbPreloadCache.has(url)) return;
    let preload;
    if (isVidUrl(url)) {
      preload = document.createElement('video');
      preload.preload = 'metadata';
      preload.muted = true;
      preload.playsInline = true;
      preload.src = url;
      preload.load();
    } else {
      if (typeof Image === 'undefined') return;
      preload = new Image();
      preload.decoding = 'async';
      preload.src = url;
    }
    _lbPreloadCache.set(url, preload);
  });
}

function lbShow() {
  const url = _lbImgs[_lbIdx];
  const imgEl = document.getElementById('lightbox-img');
  const vidEl = document.getElementById('lightbox-vid');
  if (!imgEl) return;
  const lb = document.getElementById('lightbox');
  const renderToken = ++_lbRenderToken;
  const mediaReady = () => {
    if (renderToken === _lbRenderToken) lb?.classList.remove('is-loading');
  };
  lb?.classList.add('active', 'is-loading');
  if (isVidUrl(url)) {
    imgEl.style.display = 'none';
    if (vidEl) {
      vidEl.onloadeddata = mediaReady;
      vidEl.onerror = mediaReady;
      vidEl.src = url;
      vidEl.style.display = 'block';
      vidEl.play().catch(() => {});
      if (vidEl.readyState >= 2) requestAnimationFrame(mediaReady);
    }
  } else {
    if (vidEl) { vidEl.pause(); vidEl.src = ''; vidEl.style.display = 'none'; }
    imgEl.onload = mediaReady;
    imgEl.onerror = mediaReady;
    imgEl.src = url;
    imgEl.style.display = 'block';
    if (imgEl.complete && imgEl.naturalWidth) requestAnimationFrame(mediaReady);
  }
  const counter = document.getElementById('lb-counter');
  if (counter) counter.textContent = _lbImgs.length > 1 ? `${_lbIdx + 1} / ${_lbImgs.length}` : '';
  const prev = document.getElementById('lb-prev');
  const next = document.getElementById('lb-next');
  if (prev) prev.classList.toggle('hidden', _lbIdx === 0);
  if (next) next.classList.toggle('hidden', _lbIdx === _lbImgs.length - 1);
  lbPreloadAround();
}

function lbNav(dir) {
  const nextIdx = Math.max(0, Math.min(_lbImgs.length - 1, _lbIdx + dir));
  if (nextIdx === _lbIdx) return;
  _lbIdx = nextIdx;
  lbShow();
}

function lbNavButton(event, dir) {
  if (event.type === 'pointerdown') {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    lbNav(dir);
    return;
  }

  // Pointer activation is already handled above. A click with detail 0 is
  // generated by keyboard/screen-reader activation and must remain supported.
  if (event.type === 'click' && event.detail === 0) lbNav(dir);
}

function closeLightbox() {
  _lbRenderToken++;
  _lbGesture = null;
  const vidEl = document.getElementById('lightbox-vid');
  if (vidEl) { vidEl.pause(); vidEl.src = ''; vidEl.onloadeddata = null; vidEl.onerror = null; }
  const imgEl = document.getElementById('lightbox-img');
  if (imgEl) { imgEl.onload = null; imgEl.onerror = null; }
  const lb = document.getElementById('lightbox');
  if (lb) lb.classList.remove('active', 'is-loading');
  _lbImgs = []; _lbIdx = 0;
}

function initLightboxGestures() {
  const lb = document.getElementById('lightbox');
  if (!lb || lb.dataset.swipeReady === '1') return;
  lb.dataset.swipeReady = '1';

  lb.addEventListener('pointerdown', event => {
    if (!lb.classList.contains('active')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target.closest?.('.lb-nav, .modal-close')) return;
    _lbGesture = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  });

  lb.addEventListener('pointermove', event => {
    const gesture = _lbGesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
    _lbGesture = null;
    event.preventDefault();
    lbNav(dx < 0 ? 1 : -1);
  });

  const clearGesture = event => {
    if (_lbGesture?.pointerId === event.pointerId) _lbGesture = null;
  };
  lb.addEventListener('pointerup', clearGesture);
  lb.addEventListener('pointercancel', clearGesture);
  lb.addEventListener('dragstart', event => {
    if (event.target.matches?.('#lightbox-img, #lightbox-vid')) event.preventDefault();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLightboxGestures, { once: true });
} else {
  initLightboxGestures();
}

document.addEventListener('keydown', e => {
  const lb = document.getElementById('lightbox');
  if (!lb?.classList.contains('active')) return;
  if (e.key === 'ArrowLeft') lbNav(-1);
  if (e.key === 'ArrowRight') lbNav(1);
  if (e.key === 'Escape') closeLightbox();
});

// ── Newsletter ────────────────────────────────────────────────────────────────
async function submitNewsletter() {
  const emailEl = document.getElementById('newsletter-email');
  const msgEl = document.getElementById('newsletter-msg');
  const btn = document.getElementById('newsletter-btn');
  if (!emailEl) return;
  const email = emailEl.value.trim();
  if (!email) { showToast('Masukkan email yang valid.', 'warning'); return; }
  if (btn) btn.textContent = 'Memproses...';
  try {
    await fetch(API + '/public/newsletter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    if (msgEl) { msgEl.style.display = 'block'; msgEl.textContent = 'Terima kasih! Kamu sudah berlangganan.'; msgEl.style.color = '#aaffaa'; }
    emailEl.value = '';
  } catch (_) {
    if (msgEl) { msgEl.style.display = 'block'; msgEl.textContent = 'Gagal berlangganan. Coba lagi.'; msgEl.style.color = '#ff8888'; }
  }
  if (btn) btn.textContent = 'Subscribe';
}

// ── Scroll Reveal ──────────────────────────────────────────────────────────────
function initReveal() {
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); } });
  }, { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));
}

// ── On-demand script loader ────────────────────────────────────────────────────
const _scriptLoads = {};
function loadScriptOnce(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve();
  if (_scriptLoads[src]) return _scriptLoads[src];
  _scriptLoads[src] = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) { existing.addEventListener('load', resolve, { once: true }); existing.addEventListener('error', reject, { once: true }); return; }
    const script = document.createElement('script');
    script.src = src; script.async = true; script.onload = resolve; script.onerror = reject;
    document.head.appendChild(script);
  });
  return _scriptLoads[src];
}

function ensurePdfLibs() {
  return Promise.all([
    loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/handlebars.js/4.7.8/handlebars.min.js', 'Handlebars'),
    loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf'),
    loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', 'QRCode'),
  ]);
}

// ── Copy article link ─────────────────────────────────────────────────────────
function copyArticleLink() {
  navigator.clipboard.writeText(window.location.href).then(() => {
    const btn = document.getElementById('fs-copy');
    if (!btn) return;
    const orig = btn.innerHTML;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><path d="M20 6 9 17l-5-5"/></svg>`;
    setTimeout(() => { btn.innerHTML = orig; }, 1500);
  });
}

// ── Site settings (hero video) ────────────────────────────────────────────────
async function loadSiteSettings() {
  try {
    const r = await fetch(API + '/public/settings');
    if (!r.ok) return;
    const settings = await r.json();
    const heroVideoUrl = settings.find ? settings.find(s => s.key === 'hero_video_url')?.value : settings.hero_video_url;
    if (heroVideoUrl) {
      const v = document.getElementById('hero-video-el');
      if (v) { v.src = heroVideoUrl; }
    }
  } catch (_) {}
}

// ── Brand logos marquee ───────────────────────────────────────────────────────
async function loadBrandLogos() {
  const track = document.getElementById('brands-track');
  if (!track) return;
  try {
    const r = await fetch(API + '/public/portfolio/brands');
    if (!r.ok) return;
    const brands = await r.json();
    window._brandLogosLanding = brands;
    if (!brands.length) return;
    const logos = brands.filter(b => b.logo_url).slice(0, 16);
    if (!logos.length) return;
    // Konten di-dobel supaya animasi scrollBrands (translateX 0 → -50%) loop mulus
    const html = logos.map(b =>
      `<div class="brand-logo-item"><img src="${b.logo_url}" alt="${b.nama || ''}" loading="lazy" decoding="async"></div>`
    ).join('');
    track.innerHTML = html + html;
  } catch (_) {}
}

// Brands marquee: pause-on-hover (track element persists, innerHTML replacement aman)
(function() {
  const wrap = document.getElementById('brands-marquee-wrap');
  const track = document.getElementById('brands-track');
  if (wrap && track) {
    wrap.addEventListener('mouseenter', () => track.style.animationPlayState = 'paused');
    wrap.addEventListener('mouseleave', () => track.style.animationPlayState = 'running');
  }
})();

// ── Reviews infinite scroll ───────────────────────────────────────────────────
function initReviewsScroll() {
  const wrap = document.getElementById('rv-wrap');
  if (!wrap) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const cols = [0, 1, 2].map(i => document.getElementById('rv-col-' + i)).filter(Boolean);
  if (!cols.length) return;
  const speeds = [0.40, 0.62, 0.50];
  const pos = cols.map(() => 0);
  let paused = false;
  wrap.addEventListener('mouseenter', () => paused = true);
  wrap.addEventListener('mouseleave', () => paused = false);
  function tick() {
    if (!paused) {
      cols.forEach((col, i) => {
        pos[i] -= speeds[i];
        const half = col.scrollHeight / 2;
        if (-pos[i] >= half) pos[i] = 0;
        col.style.transform = 'translateY(' + pos[i] + 'px)';
      });
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// ── Reading progress bar ─────────────────────────────────────────────────────
(function() {
  const bar = document.getElementById('reading-progress');
  if (!bar) return;
  function update() {
    const doc = document.documentElement;
    const scrolled = doc.scrollTop || document.body.scrollTop;
    const total = doc.scrollHeight - doc.clientHeight;
    bar.style.width = (total > 0 ? Math.min(scrolled / total * 100, 100) : 0) + '%';
  }
  window.addEventListener('scroll', update, { passive: true });
  update();
})();

// ── Nav scrolled state ───────────────────────────────────────────────────────
(function() {
  const nav = document.querySelector('nav');
  if (!nav) return;
  window.addEventListener('scroll', () => {
    nav.classList.toggle('scrolled', window.scrollY > 80);
  }, { passive: true });
})();

// ── Back to top button ───────────────────────────────────────────────────────
(function() {
  const btn = document.createElement('button');
  btn.id = 'back-to-top';
  btn.setAttribute('aria-label', 'Kembali ke atas');
  btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
  btn.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  document.body.appendChild(btn);
  window.addEventListener('scroll', () => {
    btn.classList.toggle('show', window.scrollY > 400);
  }, { passive: true });
})();

// ── Init on DOM ready ─────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initReveal();
  initReviewsScroll();
});
