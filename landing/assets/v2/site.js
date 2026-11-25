/*
  LACOS — perilaku bersama v2. Dimuat setelah GSAP + plugin + Lenis (lihat partials).
  Semua modul berbasis atribut, jadi halaman cukup menulis markup:
    loader      #loader (opsional; hanya kunjungan pertama per sesi)
    hero        [data-hero-headline], [data-hero-subline]
    reveal      [split-text] per huruf, [fade-text] per baris, [fade-block] memudar
    marquee     [data-marquee] > .marquee__collection > .marquee__list
    titik       [data-dots-stage] > .dots + .dots-card-slot
    tab         [data-tabs] (role=tablist) + .tab-panels
    menu        [data-menu-open], #menu, [data-menu-close]
    parallax    [data-parallax] (yPercent negatif saat discroll)
  Angka durasi/kurva dari kode wiemer.store.
  Halaman yang butuh menunggu konten dinamis memanggil LACOS.refresh().
*/
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof gsap !== 'undefined';
  const LACOS = window.LACOS = window.LACOS || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ── helper umum (juga dipakai halaman) ── */
  LACOS.API = 'https://api.lacosindonesia.com';
  LACOS.WA = '6281803390888';
  LACOS.esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  LACOS.rupiah = n => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');
  LACOS.isVideo = u => /\.(mp4|webm|mov)(\?|$)/i.test(u || '');
  LACOS.waLink = text => `https://wa.me/${LACOS.WA}?text=${encodeURIComponent(text)}`;
  LACOS.toast = (msg, type = 'info', ms = 3500) => {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.toggle('error', type === 'error');
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
  };
  LACOS.refresh = () => { if (hasGsap && window.ScrollTrigger) ScrollTrigger.refresh(); };
  LACOS.track = (name, params) => { if (typeof window.gtag === 'function') gtag('event', name, params); };

  /* ── klik WhatsApp → event GA4 "contact" (meneruskan pelacakan situs lama, commit 18edb96) ──
     Metode: data-track di tautan, atau posisi tautan (footer/nav/menu), atau jenis halaman. */
  const pageKind = (() => { const p = location.pathname.replace(/\/$/, ''); return !p ? 'home' : p.split('/')[1]; })();
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href*="wa.me/"]');
    if (!a || a.hasAttribute('data-lead')) return; // data-lead → form lead, dicatat sebagai generate_lead
    const method = a.dataset.track || (a.closest('footer') ? 'whatsapp_footer' : a.closest('.nav, .menu') ? 'whatsapp_nav' : 'whatsapp_' + pageKind);
    LACOS.track('contact', { method });
  });

  /* ── konversi kunjungan (2026-11-25): klik petunjuk arah Google Maps → event GA4 "get_directions",
     klik telepon → "contact" (method telepon_*). Tandai keduanya sebagai Key event di GA4 bersama
     "contact" dan "generate_lead"; laporan SEO Sabtu membacanya (scripts/seo/laporan-mingguan.mjs). */
  const posisi = a => a.dataset.track || (a.closest('footer') ? 'footer' : a.closest('.nav, .menu') ? 'nav' : pageKind);
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (/^https?:\/\/(www\.)?(maps\.google\.|google\.[a-z.]+\/maps|maps\.app\.goo\.gl)/i.test(href)) LACOS.track('get_directions', { method: posisi(a) });
    else if (/^tel:/i.test(href)) LACOS.track('contact', { method: 'telepon_' + posisi(a) });
  });

  /* ── form lead bersama: simpan ke /public/leads (CRM), lalu lanjut ke WhatsApp ──
     Field, teks persetujuan, payload & event sama dengan modal "Mulai Project" situs lama.
     Pakai: <a href="https://wa.me/..." data-lead data-lead-brief="Neon box">…</a>
     (tanpa JS, tautan tetap membuka WhatsApp). Atau panggil LACOS.lead.open({...}). */
  LACOS.lead = (() => {
    let el = null;
    const build = () => {
      if (el) return el;
      el = document.createElement('div');
      el.innerHTML = `
        <div class="drawer-bg" data-lead-close></div>
        <aside class="drawer lead-drawer" role="dialog" aria-modal="true" aria-labelledby="lead-title" aria-hidden="true" data-lenis-prevent>
          <div class="drawer-head"><span class="t-mono pill">Konsultasi gratis</span><button class="round" type="button" data-lead-close aria-label="Tutup"><svg><use href="#i-x"/></svg></button></div>
          <div class="drawer-body">
            <form class="lead-form" novalidate>
              <h2 class="t-h3" id="lead-title">Mulai project</h2>
              <p class="t-body t-muted" style="margin-top:10px">Isi brief di bawah, tim kami akan segera merespon via WhatsApp.</p>
              <div class="field"><label for="lead-nama">Nama / Instansi <i>*</i></label><input id="lead-nama" name="nama" autocomplete="name" placeholder="Contoh: Budi — PT Sejahtera" required></div>
              <div class="field"><label for="lead-wa">Nomor WhatsApp <i>*</i></label><input id="lead-wa" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel" placeholder="Contoh: 08123456789" required></div>
              <div class="field"><label for="lead-brief">Brief project</label><textarea id="lead-brief" name="brief" rows="3" placeholder="Sebutkan jenis project (misal: neon box untuk kafe)"></textarea></div>
              <label class="check"><input type="checkbox" name="marketing_opt_in"> <span>Saya bersedia menerima info promo Lacos lewat WhatsApp. Opsional dan dapat dicabut kapan saja.</span></label>
              <button class="btn btn--block" type="submit" style="margin-top:24px">Kirim permintaan</button>
            </form>
            <div class="lead-done" hidden>
              <h2 class="t-h3">Permintaan terkirim!</h2>
              <p class="t-body t-muted" style="margin-top:10px">Data Anda sudah kami terima. Lanjutkan ke WhatsApp untuk konsultasi langsung?</p>
              <a class="btn btn--block" target="_blank" rel="noopener" data-track="whatsapp_lead" style="margin-top:24px">Lanjut ke WhatsApp</a>
              <button class="btn btn--ghost btn--block" type="button" data-lead-close style="margin-top:10px">Nanti saja</button>
            </div>
          </div>
        </aside>`;
      document.body.appendChild(el);
      const form = el.querySelector('form');
      el.querySelectorAll('[data-lead-close]').forEach(b => b.addEventListener('click', close));
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const nama = form.nama.value.trim(), whatsapp = form.whatsapp.value.trim(), brief = form.brief.value.trim();
        if (!nama || !whatsapp) { LACOS.toast('Harap isi Nama dan Nomor WhatsApp.', 'error'); (nama ? form.whatsapp : form.nama).focus(); return; }
        const btn = form.querySelector('button[type=submit]');
        btn.disabled = true; btn.textContent = 'Memproses…';
        try {
          await submit({ nama, whatsapp, brief, marketing_opt_in: form.marketing_opt_in.checked });
          form.reset(); done(nama, brief);
        } catch (err) {
          LACOS.toast(err.message || 'Gagal mengirim permintaan. Silakan coba lagi.', 'error');
        } finally { btn.disabled = false; btn.textContent = 'Kirim permintaan'; }
      });
      return el;
    };
    async function submit(payload) {
      const r = await fetch(LACOS.API + '/public/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Gagal menyimpan permintaan');
      LACOS.track('generate_lead', { method: 'order_form' });
    }
    function show() {
      const d = el.querySelector('.drawer'), bg = el.querySelector('.drawer-bg');
      d.classList.add('open'); bg.classList.add('open'); d.setAttribute('aria-hidden', 'false');
      LACOS.lenis && LACOS.lenis.stop();
    }
    function close() {
      if (!el) return;
      const d = el.querySelector('.drawer'), bg = el.querySelector('.drawer-bg');
      d.classList.remove('open'); bg.classList.remove('open'); d.setAttribute('aria-hidden', 'true');
      LACOS.lenis && LACOS.lenis.start();
    }
    function done(nama, brief) {
      build();
      el.querySelector('.lead-form').hidden = true;
      const box = el.querySelector('.lead-done'); box.hidden = false;
      box.querySelector('a').href = LACOS.waLink(`Halo, saya ${nama}. ${brief || 'Saya ingin konsultasi project.'}`);
      show();
    }
    function open(opts = {}) {
      build();
      el.querySelector('.lead-form').hidden = false; el.querySelector('.lead-done').hidden = true;
      el.querySelector('#lead-title').textContent = opts.title || 'Mulai project';
      // ganti brief kalau masih kosong atau masih isian otomatis sebelumnya — ketikan pengunjung tidak ditimpa
      const ta = el.querySelector('#lead-brief');
      if (opts.brief && (!ta.value || ta.value === ta.dataset.prefill)) { ta.value = opts.brief; ta.dataset.prefill = opts.brief; }
      show();
      setTimeout(() => el.querySelector('#lead-nama').focus(), 350);
    }
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    document.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('[data-lead]');
      if (!t) return;
      e.preventDefault();
      open({ brief: t.dataset.leadBrief, title: t.dataset.leadTitle });
    });
    return { open, close, submit, done };
  })();

  /* ── menu mobile ── */
  const menu = $('#menu');
  const setMenu = open => {
    if (!menu) return;
    menu.classList.toggle('open', open);
    menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    $$('[data-menu-open]').forEach(b => b.setAttribute('aria-expanded', open));
    if (LACOS.lenis) open ? LACOS.lenis.stop() : LACOS.lenis.start();
    document.documentElement.style.overflow = open ? 'hidden' : '';
  };
  $$('[data-menu-open]').forEach(b => b.addEventListener('click', () => setMenu(true)));
  $$('[data-menu-close], #menu a').forEach(b => b.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

  /* ── tanpa GSAP (CDN gagal): semua tetap tampil & bisa dipakai ── */
  if (!hasGsap) {
    const l = $('#loader'); if (l) l.style.display = 'none';
    $$('[data-logo-wall-block]').forEach(b => { b.hidden = true; });  // dinding logo butuh GSAP
    $$('[data-tabs]').forEach(nav => {
      const btns = $$('[role="tab"]', nav);
      btns.forEach(t => t.addEventListener('click', () => btns.forEach(x => { const on = x === t; x.setAttribute('aria-selected', on); const p = document.getElementById(x.getAttribute('aria-controls')); if (p) p.hidden = !on; })));
    });
    LACOS.ready = Promise.resolve();
    return;
  }

  gsap.registerPlugin(...[window.ScrollTrigger, window.SplitText, window.CustomEase, window.InertiaPlugin, window.Observer].filter(Boolean));
  CustomEase.create('loader', '0.65, 0.01, 0.05, 0.99');
  CustomEase.create('parallax', '0.7, 0.05, 0.13, 1');

  /* ── Lenis ── */
  if (!reduce && typeof Lenis !== 'undefined') {
    LACOS.lenis = new Lenis({ autoRaf: true });
    LACOS.lenis.on('scroll', ScrollTrigger.update);
    // tautan jangkar di halaman yang sama ikut scroll halus
    $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
      const id = a.getAttribute('href'); if (id.length < 2) return;
      const el = $(id); if (!el) return;
      e.preventDefault(); LACOS.lenis.scrollTo(el, { offset: -24 });
    }));
  }

  /* ── loader: initLogoRevealLoader (referensi 3 s; di sini 2 s, sekali per sesi) ── */
  function runLoader(onComplete) {
    const wrap = $('#loader');
    if (!wrap) { onComplete(); return; }
    wrap.style.animation = 'none';
    let seen = false;
    try { seen = !!sessionStorage.getItem('lacos-loader-seen'); sessionStorage.setItem('lacos-loader-seen', '1'); } catch (e) {}
    if (reduce || seen) { wrap.style.display = 'none'; onComplete(); return; }
    LACOS.lenis && LACOS.lenis.stop();
    const [t1, t2] = $$('[data-load-text]', wrap);
    const w1 = new SplitText(t1, { type: 'lines,chars', mask: 'lines' });
    const w2 = new SplitText(t2, { type: 'lines,chars', mask: 'lines' });
    gsap.set([w1.chars, w2.chars], { autoAlpha: 0, yPercent: 125 });
    gsap.set([t1, t2], { autoAlpha: 1 });
    const tl = gsap.timeline({ defaults: { ease: 'loader', duration: 2 }, onComplete: () => { LACOS.lenis && LACOS.lenis.start(); onComplete(); } })
      .to($('.loader__bar', wrap), { scaleX: 1 })
      .to($('.loader__logo .is-top', wrap), { clipPath: 'inset(0% 0% 0% 0%)' }, '<')
      .to($('.loader__container', wrap), { autoAlpha: 0, duration: 0.5 })
      .to($('.loader__bar', wrap), { scaleX: 0, transformOrigin: 'right center', duration: 0.5 }, '<')
      .add('hideContent', '<')
      .to($('.loader__bg', wrap), { yPercent: -101, duration: 1 }, 'hideContent')
      .set(wrap, { display: 'none' });
    tl.to(w1.chars, { autoAlpha: 1, yPercent: 0, duration: 0.6, stagger: { each: 0.02 } }, 0);
    tl.to(w1.chars, { autoAlpha: 0, yPercent: -125, duration: 0.4, stagger: { each: 0.02 } }, '>+=0.4');
    tl.to(w2.chars, { autoAlpha: 1, yPercent: 0, duration: 0.6, stagger: { each: 0.02 } }, '<');
    tl.to(w2.chars, { autoAlpha: 0, yPercent: -125, duration: 0.4, stagger: { each: 0.02 } }, 'hideContent-=0.5');
  }

  /* ── hero: initHeroReveal ── */
  const heroSplits = [];
  const heroSubs = $$('[data-hero-subline]');
  if (!reduce) {
    $$('[data-hero-headline]').forEach(h => { const s = new SplitText(h, { type: 'chars,words,lines', mask: 'lines' }); gsap.set(s.chars, { yPercent: 110, autoAlpha: 0 }); heroSplits.push(s); });
    gsap.set(heroSubs, { autoAlpha: 0 });
  }
  function heroReveal() {
    if (reduce) return;
    const tl = gsap.timeline();
    heroSplits.forEach(s => tl.to(s.chars, { yPercent: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', stagger: { each: 0.03 } }, 0));
    heroSubs.forEach(el => tl.to(el, { autoAlpha: 1, duration: 0.8, ease: 'power3.out' }, '>-0.2'));
  }

  /* ── reveal saat discroll: initTextRevealOnScroll ──
     Referensi memakai start 'clamp(top 85%)'; di sini sengaja tanpa clamp: dengan clamp, elemen
     yang sudah terlihat saat halaman dibuka (judul subhalaman) baru muncul setelah di-scroll 1px. */
  LACOS.reveal = (root = document) => {
    if (reduce) return;
    $$('[split-text]:not([data-rv])', root).forEach(h => {
      h.setAttribute('data-rv', '');
      const s = new SplitText(h, { type: 'chars,words,lines', mask: 'lines' });
      gsap.set(s.chars, { yPercent: 110, autoAlpha: 0 });
      gsap.to(s.chars, { yPercent: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', stagger: { each: 0.03 }, scrollTrigger: { trigger: h, start: 'top 85%', once: true } });
    });
    $$('[fade-text]:not([data-rv])', root).forEach(el => {
      el.setAttribute('data-rv', '');
      const delay = parseFloat(el.getAttribute('fade-delay')) || 0;
      const blocks = el.children.length && !el.matches('p') ? [...el.children] : [el];
      const lines = [];
      blocks.forEach(b => lines.push(...new SplitText(b, { type: 'lines', mask: 'lines' }).lines));
      gsap.from(lines, { yPercent: 110, duration: 0.8, stagger: 0.08, ease: 'expo.out', delay, scrollTrigger: { trigger: el, start: 'top 85%', once: true } });
    });
    $$('[fade-block]:not([data-rv])', root).forEach(el => {
      el.setAttribute('data-rv', '');
      const delay = parseFloat(el.getAttribute('fade-delay')) || 0;
      gsap.set(el, { autoAlpha: 0 });
      gsap.to(el, { autoAlpha: 1, duration: 0.6, ease: 'power3.out', delay, scrollTrigger: { trigger: el, start: 'top 85%', once: true } });
    });
  };

  /* ── parallax ── */
  if (!reduce) $$('[data-parallax]').forEach(el => {
    gsap.to(el, { yPercent: -(parseFloat(el.dataset.parallax) || 12), ease: 'none', scrollTrigger: { trigger: el.parentElement, start: 'top top', end: 'bottom top', scrub: true } });
  });

  /* ── marquee seret: initDraggableMarquee (duration 35, multiplier 35, sensitivity 0.01) ──
     Otomatis untuk [data-marquee]; [data-marquee="manual"] menunggu halaman memanggil
     LACOS.marquee(el) — dipakai bila isi daftar baru datang dari API. */
  LACOS.marquee = wrapper => {
    if (wrapper._marquee) return;
    const collection = $('.marquee__collection', wrapper), list = $('.marquee__list', wrapper);
    if (!collection || !list) return;
    wrapper._marquee = true;
    const duration = parseFloat(wrapper.dataset.duration) || 35, multiplier = 35, sensitivity = 0.01;
    const listWidth = list.scrollWidth;
    if (!listWidth) return;
    while (collection.scrollWidth < wrapper.getBoundingClientRect().width + listWidth + 2) {
      const c = list.cloneNode(true); c.setAttribute('aria-hidden', 'true'); collection.appendChild(c);
    }
    const wrapX = gsap.utils.wrap(-listWidth, 0);
    const loop = gsap.to(collection, { x: -listWidth, duration, ease: 'none', repeat: -1, onReverseComplete: () => loop.progress(1), modifiers: { x: x => wrapX(parseFloat(x)) + 'px' } });
    if (reduce) { loop.pause(); return; }
    const ts = { value: 1 };
    Observer.create({ target: wrapper, type: 'pointer,touch', preventDefault: true, debounce: false,
      onChangeX: ev => {
        const v = gsap.utils.clamp(-multiplier, multiplier, ev.velocityX * -sensitivity);
        gsap.killTweensOf(ts);
        gsap.timeline({ onUpdate: () => loop.timeScale(ts.value) }).to(ts, { value: v, duration: 0.1, overwrite: true }).to(ts, { value: v < 0 ? -1 : 1, duration: 1.0 });
      } });
  };
  $$('[data-marquee]:not([data-marquee="manual"])').forEach(LACOS.marquee);

  /* ── grid titik: initGlowingInteractiveDotsGrid (desktop saja, seperti referensi) ── */
  $$('[data-dots-stage]').forEach(stage => {
    const container = $('.dots', stage), slot = $('.dots-card-slot', stage);
    const colors = { base: '#e5e5e5', active: '#121212' };
    const threshold = 200, speedThreshold = 100, shockRadius = 325, shockPower = 5, maxSpeed = 5000;
    let centers = [];
    function build() {
      container.innerHTML = ''; centers = [];
      if (innerWidth <= 900) { stage.style.height = ''; slot.style.paddingTop = ''; return; }
      const cols = 12, rows = 9, cell = stage.clientWidth / cols;
      const cardH = slot.firstElementChild.offsetHeight;
      const stageH = Math.max(rows * cell, cardH + 2 * cell);
      stage.style.height = stageH + 'px';
      container.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
      slot.style.paddingTop = Math.max(0, (stageH - cardH) / 2) + 'px';
      const dots = [];
      for (let i = 0; i < cols * rows; i++) { const d = document.createElement('div'); d.className = 'dot'; container.appendChild(d); dots.push(d); }
      requestAnimationFrame(() => {
        const card = slot.firstElementChild.getBoundingClientRect(), pad = 24;
        dots.forEach(d => {
          const r = d.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          if (cx > card.left - pad && cx < card.right + pad && cy > card.top - pad && cy < card.bottom + pad) { d.style.visibility = 'hidden'; return; }
          gsap.set(d, { x: 0, y: 0, backgroundColor: colors.base });
          centers.push({ el: d, x: cx + scrollX, y: cy + scrollY });
        });
      });
    }
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(build, 150); });
    build(); document.fonts.ready.then(build); addEventListener('load', build);
    if (reduce || matchMedia('(hover: none)').matches) return;
    const push = (el, px, py) => { el._busy = true; gsap.to(el, { inertia: { x: px, y: py, resistance: 750 }, onComplete() { gsap.to(el, { x: 0, y: 0, duration: 1.5, ease: 'elastic.out(1,0.75)' }); el._busy = false; } }); };
    let lt = 0, lx = 0, ly = 0;
    addEventListener('mousemove', e => {
      const now = performance.now(), dt = now - lt || 16;
      let vx = (e.pageX - lx) / dt * 1000, vy = (e.pageY - ly) / dt * 1000, speed = Math.hypot(vx, vy);
      if (speed > maxSpeed) { const k = maxSpeed / speed; vx *= k; vy *= k; speed = maxSpeed; }
      lt = now; lx = e.pageX; ly = e.pageY;
      requestAnimationFrame(() => centers.forEach(({ el, x, y }) => {
        const dist = Math.hypot(x - e.pageX, y - e.pageY), t = Math.max(0, 1 - dist / threshold);
        gsap.set(el, { backgroundColor: gsap.utils.interpolate(colors.base, colors.active, t) });
        if (speed > speedThreshold && dist < threshold && !el._busy) push(el, (x - e.pageX) + vx * 0.005, (y - e.pageY) + vy * 0.005);
      }));
    });
    addEventListener('click', e => centers.forEach(({ el, x, y }) => {
      const dist = Math.hypot(x - e.pageX, y - e.pageY);
      if (dist < shockRadius && !el._busy) { const f = Math.max(0, 1 - dist / shockRadius); push(el, (x - e.pageX) * shockPower * f, (y - e.pageY) * shockPower * f); }
    }));
  });

  /* ── dinding logo: kotak-kotak kubus yang berputar ke belakang dari sisi atas, acak ──
     Data /public/brand-logos; logo ditautkan ke /portfolio?brand= hanya bila brand itu punya
     proyek (aturan marquee beranda lama). Logo yang tidak tampil jadi antrean cadangan, sehingga
     tak pernah ada dua logo sama di layar. */
  $$('[data-logo-wall]').forEach(async wall => {
    const block = wall.closest('[data-logo-wall-block]') || wall;
    let logos, active;
    try {
      const [lr, pr] = await Promise.all([fetch(LACOS.API + '/public/brand-logos'), fetch(LACOS.API + '/public/portfolio').catch(() => null)]);
      logos = lr.ok ? await lr.json() : [];
      const pf = pr && pr.ok ? await pr.json() : [];
      active = new Set((Array.isArray(pf) ? pf : pf.data || []).flatMap(p => p.brand_slugs || []).map(s => String(s).toLowerCase()));
    } catch (e) { logos = []; }
    logos = (Array.isArray(logos) ? logos : []).filter(l => l && l.url);
    if (!logos.length) { block.hidden = true; return; }
    for (let i = logos.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [logos[i], logos[j]] = [logos[j], logos[i]]; }

    const markup = l => {
      const name = LACOS.esc(l.nama || 'Klien LACOS');
      const inv = /(^|[-_/])white([-_.]|$)/i.test(l.url) ? ' class="lw-invert"' : '';
      const img = `<img src="${LACOS.esc(l.url)}" alt="${name}" loading="lazy" decoding="async"${inv}>`;
      const slug = String(l.portfolio_slug || '');
      return slug && active.has(slug.toLowerCase())
        ? `<a href="/portfolio?brand=${encodeURIComponent(slug)}" title="${name}">${img}</a>`
        : `<span title="${name}">${img}</span>`;
    };
    let slots = [], queue = [], cells = [], cols = 0, timer = 0, visible = false, last = -1;
    const busy = new Set();
    function build() {
      const desktop = innerWidth > 900, c = desktop ? 6 : 3, rows = desktop ? 2 : 3;
      if (c === cols) return;
      cols = c;
      const n = Math.min(logos.length, c * rows);
      slots = logos.slice(0, n); queue = logos.slice(n);
      wall.innerHTML = slots.map(l => `<div class="lw-cell"><div class="lw-cube"><div class="lw-face lw-face--front">${markup(l)}</div><div class="lw-face lw-face--bottom" aria-hidden="true"></div></div></div>`).join('');
      cells = [...wall.children];
      busy.clear(); last = -1;
    }
    function flip() {
      if (!queue.length || !hasGsap || reduce) return;
      const free = cells.map((_, i) => i).filter(i => !busy.has(i) && i !== last);
      if (!free.length) return;
      const i = free[Math.floor(Math.random() * free.length)];
      const cube = cells[i].firstElementChild, front = cube.children[0], bottom = cube.children[1];
      const incoming = queue.shift();
      bottom.innerHTML = markup(incoming);
      busy.add(i); last = i;
      const h = cells[i].offsetHeight, st = { deg: 0 };
      const paint = () => { cube.style.transform = `translateZ(${-h / 2}px) rotateX(${st.deg}deg)`; };
      gsap.to(st, { deg: 90, duration: 0.8, ease: 'loader', onUpdate: paint, onComplete() {
        queue.push(slots[i]); slots[i] = incoming;
        front.innerHTML = bottom.innerHTML; bottom.innerHTML = '';
        st.deg = 0; paint(); busy.delete(i);
      } });
    }
    const loop = () => { clearTimeout(timer); timer = setTimeout(() => { if (visible && !document.hidden) flip(); loop(); }, 1200 + Math.random() * 1200); };
    build();
    addEventListener('resize', () => build());
    if (!hasGsap || reduce || !queue.length) return;
    new IntersectionObserver(es => { visible = es[0].isIntersecting; }, { rootMargin: '0px 0px -10% 0px' }).observe(wall);
    loop();
  });

  /* ── tab memantul: initBouncyContentTabs (travel .35, settle .25, overshoot 16) ── */
  LACOS.tabs = nav => {
    const cfg = { travel: 0.35, settle: 0.25, squashDown: 0.15, squashBack: 0.35, overshoot: 16 };
    let ind = $('.tabs__indicator', nav), ghost = $('.tabs__ghost', nav);
    if (!ind) { ind = document.createElement('span'); ind.className = 'tabs__indicator'; nav.prepend(ind); }
    if (!ghost) { ghost = document.createElement('span'); ghost.className = 'tabs__ghost'; nav.prepend(ghost); }
    const buttons = $$('[role="tab"]', nav);
    const panels = buttons.map(b => document.getElementById(b.getAttribute('aria-controls')));
    const wrap = panels[0] && panels[0].parentElement;
    let active = Math.max(0, buttons.findIndex(b => b.getAttribute('aria-selected') === 'true'));
    const pos = { left: 0, right: 0 }; let ghostOn = false;
    if (wrap) { wrap.classList.add('js'); panels.forEach((p, i) => { p.hidden = i !== active; p.toggleAttribute('data-active', i === active); }); }
    const rect = b => ({ left: b.offsetLeft, right: b.offsetLeft + b.offsetWidth, top: b.offsetTop, height: b.offsetHeight });
    const render = () => gsap.set(ind, { x: pos.left, width: pos.right - pos.left });
    const place = i => { const r = rect(buttons[i]); pos.left = r.left; pos.right = r.right; gsap.set(ind, { y: r.top, height: r.height, scaleY: 1 }); render(); };
    const setH = () => wrap && panels[active] && gsap.set(wrap, { height: panels[active].offsetHeight });
    const sync = () => buttons.forEach((b, i) => { b.setAttribute('aria-selected', i === active); b.tabIndex = i === active ? 0 : -1; });
    function goTo(i) {
      if (i === active) return;
      const prev = active, dir = i > active ? 1 : -1; active = i; sync();
      const inc = panels[i], out = panels[prev];
      if (inc && out) {
        inc.hidden = false; inc.setAttribute('data-active', ''); out.removeAttribute('data-active');
        if (reduce) { out.hidden = true; setH(); }
        else gsap.timeline()
          .to(out, { x: dir * -35, autoAlpha: 0, duration: 0.2, ease: 'power2.out' }, 0)
          .to(wrap, { height: inc.offsetHeight, duration: 0.3, ease: 'power2.inOut' }, 0.1)
          .fromTo(inc, { x: dir * 35, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.3, ease: 'power2.out' }, 0)
          .set(out, { x: 0, onComplete: () => { out.hidden = true; } });
      }
      nav.dispatchEvent(new CustomEvent('tabchange', { detail: { index: i, button: buttons[i] } }));
      if (reduce) { place(i); return; }
      const t = rect(buttons[i]), h = t.left > pos.left ? 1 : -1;
      let os = gsap.utils.clamp(6, cfg.overshoot, Math.abs(t.left - pos.left) * 0.08) * h;
      os = h > 0 ? Math.min(os, nav.clientWidth - t.right) : Math.max(os, -t.left);
      gsap.killTweensOf(pos); gsap.killTweensOf(ind);
      gsap.to(ind, { y: t.top, height: t.height, duration: cfg.travel, ease: 'power3.out' });
      gsap.timeline()
        .to(pos, { left: t.left + os, right: t.right + os, duration: cfg.travel, ease: 'power3.out', onUpdate: render })
        .to(pos, { left: t.left, right: t.right, duration: cfg.settle, ease: 'power2.inOut', onUpdate: render });
      gsap.timeline().to(ind, { scaleY: 0.78, duration: cfg.squashDown, ease: 'power2.out' }).to(ind, { scaleY: 1, duration: cfg.squashBack, ease: 'back.out(2.5)' });
    }
    const moveGhost = b => {
      const r = rect(b);
      if (!ghostOn) { ghostOn = true; gsap.set(ghost, { x: r.left, y: r.top, width: r.right - r.left, height: r.height }); gsap.to(ghost, { autoAlpha: 1, duration: 0.25, ease: 'power2.out' }); }
      else gsap.to(ghost, { x: r.left, y: r.top, width: r.right - r.left, height: r.height, autoAlpha: 1, duration: 0.3, ease: 'power3.out' });
    };
    buttons.forEach((b, i) => {
      b.addEventListener('click', () => goTo(i));
      b.addEventListener('mouseenter', () => moveGhost(b));
      b.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = (i + d + buttons.length) % buttons.length; goTo(n); buttons[n].focus(); } });
    });
    nav.addEventListener('mouseleave', () => { ghostOn = false; gsap.to(ghost, { autoAlpha: 0, duration: 0.2, ease: 'power1.out' }); });
    const refresh = () => { place(active); setH(); };
    addEventListener('resize', refresh); document.fonts.ready.then(refresh); refresh();
    return { goTo, refresh };
  };
  $$('[data-tabs]').forEach(nav => LACOS.tabs(nav));

  /* ── mulai ── */
  LACOS.ready = new Promise(resolve => {
    document.fonts.ready.then(() => {
      LACOS.reveal();
      runLoader(() => { heroReveal(); resolve(); });
      ScrollTrigger.refresh();
    });
  });
  addEventListener('load', () => ScrollTrigger.refresh());
})();
