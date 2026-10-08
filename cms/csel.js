/* Dropdown design system ERP (.csel) untuk <select> native.
 *
 * Salinan IDENTIK ada di crm/csel.js dan cms/csel.js — ubah keduanya bersamaan.
 *
 * Tiap <select> di halaman di-"upgrade": select aslinya tetap ada (disembunyikan,
 * kelas .csel-src) dan tetap jadi sumber nilai. Jadi kode pemanggil tidak berubah:
 * `select.value = …`, `replaceChildren(...opsi)`, listener `change`, `onchange=`
 * inline — semuanya tetap jalan. Yang terlihat = markup ERP:
 *
 *   div.csel > button.csel-trigger > span.csel-val + svg.csel-chev
 *   div.csel-dd > (div.csel-search-wrap > input.csel-search-inp) · div.csel-grp · div.csel-item(.active)
 *
 * Posisi panel mengikuti csToggle ERP (frontend/modules/core/app-runtime.js):
 * position:fixed, lebar ≥ trigger (min 160), buka ke atas kalau ruang bawah
 * < 160px, tinggi maks 260. Panel dipindah ke <body> — atau ke <dialog> terdekat,
 * karena <dialog> modal ada di top layer dan menutupi apa pun di <body>.
 *
 * Pengecualian: <select multiple>, <select size="N>1">, <select data-native>.
 */
(function () {
  'use strict';
  if (window.csel) return;

  const SEARCH_MIN = 8;
  const proto = HTMLSelectElement.prototype;
  const VALUE = Object.getOwnPropertyDescriptor(proto, 'value');
  const INDEX = Object.getOwnPropertyDescriptor(proto, 'selectedIndex');
  const CHEV = '<svg class="csel-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const instances = new WeakMap();
  let current = null; // instance yang panelnya sedang terbuka
  let seq = 0;

  const skip = s => s.multiple || s.size > 1 || s.hasAttribute('data-native');
  const touch = () => matchMedia('(hover: none)').matches;

  function upgrade(select) {
    if (instances.has(select) || skip(select) || !select.parentNode) return;
    const id = `csel-${++seq}`;
    const wrap = document.createElement('div');
    wrap.className = 'csel';
    // Kelas tata letak (mis. .bl-sort) ikut ke pembungkus; .inp milik input native.
    select.classList.forEach(c => { if (c !== 'inp') wrap.classList.add(c); });
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'csel-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `${id}-dd`);
    trigger.innerHTML = `<span class="csel-val"></span>${CHEV}`;
    const label = select.getAttribute('aria-label');
    if (label) trigger.setAttribute('aria-label', label);
    // <label for="id-select"> → arahkan ke trigger yang bisa difokus.
    if (select.id) {
      trigger.id = `${select.id}-trigger`;
      document.querySelectorAll(`label[for="${CSS.escape(select.id)}"]`).forEach(l => { l.htmlFor = trigger.id; });
    }
    const dd = document.createElement('div');
    dd.className = 'csel-dd';
    dd.id = `${id}-dd`;
    dd.setAttribute('role', 'listbox');
    if (label) dd.setAttribute('aria-label', label);

    select.parentNode.insertBefore(wrap, select);
    // Trigger dulu: <label class="field"> menunjuk kontrol labelable PERTAMA di dalamnya.
    wrap.append(trigger, select);
    select.classList.add('csel-src');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const inst = { select, wrap, trigger, dd, items: [], kbd: -1 };
    instances.set(select, inst);

    // `select.value = …` dari kode tidak memicu event apa pun — patch per instance.
    Object.defineProperty(select, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); sync(inst); } });
    Object.defineProperty(select, 'selectedIndex', { configurable: true, get() { return INDEX.get.call(this); }, set(v) { INDEX.set.call(this, v); sync(inst); } });
    new MutationObserver(() => { sync(inst); if (current === inst) { build(inst); place(inst); } })
      .observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label'] });
    select.addEventListener('change', () => sync(inst));

    trigger.addEventListener('click', () => (current === inst ? close() : open(inst)));
    trigger.addEventListener('keydown', e => onKey(inst, e));
    dd.addEventListener('mousedown', e => { if (!e.target.closest('.csel-search-inp')) e.preventDefault(); }); // fokus tetap di trigger/search
    dd.addEventListener('click', e => {
      const it = e.target.closest('.csel-item');
      if (it && !it.hasAttribute('aria-disabled')) pick(inst, Number(it.dataset.i));
    });
    sync(inst);
  }

  function sync(inst) {
    const { select, trigger } = inst;
    const opt = select.options[INDEX.get.call(select)];
    const val = trigger.querySelector('.csel-val');
    val.textContent = opt ? opt.label || opt.text : '';
    // Opsi kosong pertama ("Pilih …") = placeholder, sama seperti .csel-val.ph ERP.
    val.classList.toggle('ph', !opt || opt.value === '');
    trigger.disabled = select.disabled;
    if (select.disabled && current === inst) close();
  }

  function build(inst) {
    const { select, dd } = inst;
    const keep = dd.querySelector('.csel-search-inp');
    const q = keep ? keep.value : '';
    dd.replaceChildren();
    inst.items = [];
    inst.kbd = -1;
    const opts = [...select.options];
    if (opts.length >= SEARCH_MIN) {
      const sw = document.createElement('div');
      sw.className = 'csel-search-wrap';
      const si = document.createElement('input');
      si.className = 'csel-search-inp';
      si.type = 'search';
      si.placeholder = 'Cari...';
      si.autocomplete = 'off';
      si.spellcheck = false;
      si.setAttribute('aria-label', 'Cari pilihan');
      si.value = q;
      si.addEventListener('input', () => filter(inst));
      si.addEventListener('keydown', e => onKey(inst, e));
      sw.append(si);
      dd.append(sw);
    }
    let grp = null;
    const cur = INDEX.get.call(select);
    opts.forEach((o, i) => {
      if (o.parentNode.tagName === 'OPTGROUP' && o.parentNode !== grp) {
        grp = o.parentNode;
        const g = document.createElement('div');
        g.className = 'csel-grp';
        g.textContent = grp.label;
        dd.append(g);
      }
      if (o.hidden) return;
      const it = document.createElement('div');
      it.className = `csel-item${i === cur ? ' active' : ''}`;
      it.id = `${dd.id}-${i}`;
      it.setAttribute('role', 'option');
      it.setAttribute('aria-selected', String(i === cur));
      it.dataset.i = i;
      it.textContent = o.label || o.text;
      if (o.disabled || o.parentNode.disabled) it.setAttribute('aria-disabled', 'true');
      dd.append(it);
      inst.items.push(it);
    });
    if (q) filter(inst);
  }

  function filter(inst) {
    const q = inst.dd.querySelector('.csel-search-inp').value.trim().toLowerCase();
    inst.items.forEach(it => { it.hidden = Boolean(q) && !it.textContent.toLowerCase().includes(q); });
    highlight(inst, visible(inst)[0] ? inst.items.indexOf(visible(inst)[0]) : -1);
  }

  const visible = inst => inst.items.filter(it => !it.hidden && !it.hasAttribute('aria-disabled'));

  function highlight(inst, idx) {
    inst.items.forEach((it, i) => it.classList.toggle('kbd', i === idx));
    inst.kbd = idx;
    const it = inst.items[idx];
    if (it) { it.scrollIntoView({ block: 'nearest' }); inst.trigger.setAttribute('aria-activedescendant', it.id); }
    else inst.trigger.removeAttribute('aria-activedescendant');
  }

  function move(inst, step) {
    const vis = visible(inst);
    if (!vis.length) return;
    const at = vis.indexOf(inst.items[inst.kbd]);
    const next = at < 0 ? (step > 0 ? 0 : vis.length - 1) : Math.max(0, Math.min(vis.length - 1, at + step));
    highlight(inst, inst.items.indexOf(vis[next]));
  }

  function place(inst) {
    const { trigger, dd } = inst;
    const rect = trigger.getBoundingClientRect();
    const w = Math.max(rect.width, 160);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxH = Math.max(120, Math.min(260, (openUp ? spaceAbove : spaceBelow) - 4));
    Object.assign(dd.style, {
      position: 'fixed',
      top: openUp ? 'auto' : `${rect.bottom + 4}px`,
      bottom: openUp ? `${window.innerHeight - rect.top + 4}px` : 'auto',
      left: `${left}px`,
      right: 'auto',
      width: `${w}px`,
      maxHeight: `${maxH}px`,
      zIndex: '22050',
    });
  }

  function open(inst) {
    close();
    if (inst.select.disabled) return;
    current = inst;
    build(inst);
    (inst.trigger.closest('dialog') || document.body).append(inst.dd);
    place(inst);
    inst.dd.classList.add('open');
    inst.trigger.classList.add('open');
    inst.trigger.setAttribute('aria-expanded', 'true');
    const active = inst.items.findIndex(it => it.classList.contains('active'));
    highlight(inst, active);
    const si = inst.dd.querySelector('.csel-search-inp');
    // Di HP keyboard virtual menutupi separuh layar — jangan munculkan tanpa diminta.
    if (si && !touch()) si.focus();
  }

  function close(refocus) {
    const inst = current;
    if (!inst) return;
    current = null;
    const hadFocus = inst.dd.contains(document.activeElement);
    inst.dd.classList.remove('open');
    inst.dd.remove();
    inst.trigger.classList.remove('open');
    inst.trigger.setAttribute('aria-expanded', 'false');
    inst.trigger.removeAttribute('aria-activedescendant');
    if (refocus || hadFocus) inst.trigger.focus();
  }

  function pick(inst, i) {
    const { select } = inst;
    const changed = INDEX.get.call(select) !== i;
    INDEX.set.call(select, i);
    sync(inst);
    close(true);
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  let typed = '', typedAt = 0;
  function onKey(inst, e) {
    const isOpen = current === inst;
    const k = e.key;
    if (!isOpen) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); open(inst); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; } // jangan ikut menutup <dialog>
    if (k === 'Tab') { close(); return; }
    if (k === 'ArrowDown') { e.preventDefault(); move(inst, 1); return; }
    if (k === 'ArrowUp') { e.preventDefault(); move(inst, -1); return; }
    if (k === 'Home' && e.target === inst.trigger) { e.preventDefault(); highlight(inst, inst.items.indexOf(visible(inst)[0])); return; }
    if (k === 'End' && e.target === inst.trigger) { e.preventDefault(); const v = visible(inst); highlight(inst, inst.items.indexOf(v[v.length - 1])); return; }
    if (k === 'Enter' || (k === ' ' && e.target === inst.trigger)) {
      e.preventDefault();
      const it = inst.items[inst.kbd];
      if (it && !it.hidden && !it.hasAttribute('aria-disabled')) pick(inst, Number(it.dataset.i)); else close(true);
      return;
    }
    // Ketik huruf saat fokus di trigger → lompat ke opsi berawalan itu (seperti select native).
    if (e.target === inst.trigger && k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed = now - typedAt > 700 ? k.toLowerCase() : typed + k.toLowerCase();
      typedAt = now;
      const hit = visible(inst).find(it => it.textContent.trim().toLowerCase().startsWith(typed));
      if (hit) highlight(inst, inst.items.indexOf(hit));
    }
  }

  document.addEventListener('pointerdown', e => {
    if (current && !current.dd.contains(e.target) && !current.trigger.contains(e.target)) close();
  }, true);
  window.addEventListener('resize', () => { if (current) place(current); });
  document.addEventListener('scroll', e => {
    if (!current || current.dd.contains(e.target)) return;
    const r = current.trigger.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) close(); else place(current);
  }, true);
  // <dialog> ditutup (tombol Batal, submit) → panel di dalamnya ikut ditutup.
  document.addEventListener('close', e => { if (current && e.target.contains(current.trigger)) close(); }, true);

  function scan(root) {
    (root || document).querySelectorAll('select').forEach(s => {
      const inst = instances.get(s);
      if (!inst) upgrade(s);
      // Kode yang memindahkan select keluar dari pembungkusnya → bungkus ulang.
      else if (s.parentNode !== inst.wrap && s.parentNode) { s.parentNode.insertBefore(inst.wrap, s); inst.wrap.append(s); }
    });
  }

  function start() {
    scan();
    new MutationObserver(muts => {
      if (muts.some(m => [...m.addedNodes].some(n => n.nodeType === 1))) scan();
    }).observe(document.body, { childList: true, subtree: true });
  }

  window.csel = { upgrade, scan, close: () => close() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
