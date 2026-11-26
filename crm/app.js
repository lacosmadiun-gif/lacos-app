(() => {
  'use strict';
  const API = ['localhost','127.0.0.1'].includes(location.hostname) ? 'http://localhost:8787' : 'https://api.lacosindonesia.com';
  const $ = (id) => document.getElementById(id);
  const state = { user:null, health:null, page:'inbox', conversations:[], opportunities:[], campaigns:[], templates:[], contacts:[], users:[], selectedConversation:null, contactFilter:'all', avatars:{} };
  const names = { inbox:'Inbox',pipeline:'Pipeline',tasks:'Tugas',campaign:'Campaign',contacts:'Kontak',contact:'Profil kontak',reports:'Laporan' };
  const stages = { prospect:'Prospek',quote:'Penawaran',negotiation:'Negosiasi',deal:'Deal',lost:'Gagal' };
  const campaignStatuses = { draft:'Draft',pending_approval:'Menunggu persetujuan',approved:'Disetujui',scheduled:'Terjadwal',sending:'Mengirim',completed:'Selesai',cancelled:'Dibatalkan',blocked:'Terblokir' };
  const recipientStatuses = { pending:'Menunggu',queued:'Dalam antrean',sent:'Terkirim',delivered:'Diterima',read:'Dibaca',failed:'Gagal',skipped:'Dilewati' };
  const templateStatuses = { not_submitted:'Belum diajukan',pending:'Menunggu Meta',approved:'Disetujui',rejected:'Ditolak',paused:'Dijeda Meta',
    disabled:'Dinonaktifkan Meta',flagged:'Ditandai Meta',locked:'Dikunci',archived:'Diarsipkan',deleted:'Dihapus di WhatsApp',limit_exceeded:'Batas jumlah template' };
  const templateCategories = { utility:'Utilitas', marketing:'Marketing', authentication:'Autentikasi' };
  const conversationStatuses = { open:'Terbuka',closed:'Selesai' };
  const messageStatuses = { received:'Diterima',queued:'Dalam antrean',sent:'Terkirim',delivered:'Sampai',read:'Dibaca',failed:'Gagal' };
  const consentLabels = { opted_in:'Opt-in promosi',opted_out:'Opt-out',unknown:'Belum ada izin' };
  const orderStatus = (value) => String(value||'').replaceAll('_',' ');
  const CONTACT_LIMIT = 300; // Worker caps /crm/contacts at this many rows.
  const ERP_ORDERS_URL = 'https://app.lacosindonesia.com/#penjualan';
  const ce = (tag, className = '', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const button = (label, fn, variant = '') => {
    const node = ce('button',`btn ${variant==='primary'?'btn-acc':variant==='danger'?'btn-danger':'btn-ghost'}`,label); node.type='button';
    // Disabled until the handler settles, so a double click cannot create two records.
    node.addEventListener('click',async()=>{ if(node.disabled) return; node.disabled=true; try { await fn(); } finally { node.disabled=false; } });
    return node;
  };
  function updateThemeUI() {
    const light=document.body.classList.contains('light');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#ffffff':'#0e0e12');
    $('theme-icon-sun').style.display=light?'none':'block';
    $('theme-icon-moon').style.display=light?'block':'none';
    $('theme-toggle').setAttribute('aria-label',light?'Gunakan tema gelap':'Gunakan tema terang');
    $('theme-toggle').title=light?'Gunakan tema gelap':'Gunakan tema terang';
  }
  updateThemeUI();
  // Inbox desktop mengisi sisa layar di bawah topbar, seperti WhatsApp Web.
  const topbar=document.querySelector('.topbar');
  const syncTopbar=()=>document.documentElement.style.setProperty('--crm-topbar-h',`${topbar.offsetHeight}px`);
  if(window.ResizeObserver) new ResizeObserver(syncTopbar).observe(topbar); else syncTopbar();
  // ── Riwayat & tombol kembali (Android) ───────────────────────────────────
  // Di Android, gestur geser-kembali = history.back(). Dulu pindah halaman
  // memakai replaceState, jadi hampir tidak ada entri history dan sekali geser
  // langsung keluar dari CRM. Sekarang tiap hal yang menumpuk punya satu entri:
  // halaman selain Inbox, profil kontak, chat & info kontak saat layar penuh,
  // laci menu, panel notifikasi, dialog. Kembali menutup yang paling atas.
  // Inbox = dasar (depth 0): dari halaman lain kembali ke Inbox, dari Inbox
  // keluar — pola navigasi bawah aplikasi Android.
  //
  // history.state = {crm:1, depth, page, contact}. Lapisan yang ditutup dari UI
  // (×, Batal, latar, tombol ←) ikut membuang entrinya lewat history.go(-n),
  // supaya gestur berikutnya tidak "mati". popstate hasil history.go() itu
  // diabaikan, dan pushState yang terjadi sebelum traversal selesai ditunda —
  // kalau tidak, traversal yang masih antre ikut membuang entri baru tersebut.
  const nav={ layers:[], skip:0, queue:[] };
  // Inbox dengan chat terbuka = #inbox?c=<id>: tautan & muat ulang membuka chat itu lagi.
  const hashFor=(page)=>page==='contact'?`#${state.contactFrom||'contacts'}`:page==='inbox' && state.chat?`#inbox?c=${state.chat.id}`:`#${page}`;
  function historyWrite(fn) { if(nav.skip) nav.queue.push(fn); else fn(); }
  const hasLayer=(id)=>nav.layers.some(l=>l.id===id);
  // close = menutup tampilan saja, TANPA menyentuh history.
  function pushLayer(id,close,{page=state.page,contact,url=hashFor(page)}={}) {
    nav.layers.push({ id, close, below:{ page:state.page, contact:state.contactKey, scroll:window.scrollY } });
    const entry={ crm:1, depth:nav.layers.length, page, contact:contact ?? (page==='contact'?state.contactKey:null) };
    historyWrite(()=>history.pushState(entry,'',url));
  }
  // Ganti URL entri sekarang tanpa menambah entri (chat dibuka/ditutup di desktop).
  function setHash(url) { historyWrite(()=>{ if(location.hash!==url) history.replaceState(history.state,'',url); }); }
  function closeAbove(depth) { nav.layers.splice(depth).reverse().forEach(l=>l.close()); }
  // Halaman di bawah lapisan yang ditutup: muat ulang kalau berbeda, lalu
  // kembalikan posisi gulir seperti sebelum lapisan dibuka.
  function restore(below) {
    if(!below?.page) return;
    const scroll=()=>{ if(below.scroll) window.scrollTo(0,below.scroll); };
    if(below.page==='contact') {
      if(below.contact && (state.page!=='contact' || state.contactKey!==below.contact)) { state.contactKey=below.contact; action(()=>loadPage('contact').then(scroll)); }
      return;
    }
    if(below.page!==state.page) action(()=>loadPage(below.page).then(scroll));
  }
  // Tutup lapisan `id` (dan yang di atasnya) dari UI, lalu buang entrinya.
  // false = lapisan itu tidak terdaftar (mis. chat di desktop): tutup biasa.
  function dismiss(id) {
    let i=-1; for(let k=nav.layers.length-1;k>=0;k--) if(nav.layers[k].id===id) { i=k; break; }
    if(i<0) return false;
    const {below}=nav.layers[i], n=nav.layers.length-i;
    closeAbove(i); nav.skip++; history.go(-n); restore(below);
    return true;
  }
  window.addEventListener('popstate',e=>{
    if(nav.skip) { if(--nav.skip===0) nav.queue.splice(0).forEach(fn=>fn()); return; }
    const target=e.state?.crm ? e.state.depth : 0;
    // Maju (forward) tidak didukung: lapisan yang sudah ditutup tidak bisa dibuka lagi.
    if(target>nav.layers.length) { nav.skip++; history.go(nav.layers.length-target); return; }
    const below=nav.layers[target]?.below;
    closeAbove(target);
    restore(e.state?.crm ? { page:e.state.page, contact:e.state.contact, scroll:below?.scroll } : { page:'inbox' });
  });
  // Pindah lewat menu/notifikasi: kosongkan tumpukan, lalu halaman tujuan di
  // atas Inbox — kembali selalu ke Inbox, bukan menyusuri semua halaman.
  async function goPage(page) {
    // Entri 'stale' (dari sebelum muat ulang) milik dokumen lama: melompat ke
    // sana memuat ulang halaman penuh dan tujuan ini hilang — biarkan di bawah.
    const keep=nav.layers.filter(l=>l.id==='stale').length, n=nav.layers.length-keep;
    if(n) { closeAbove(keep); nav.skip++; history.go(-n); }
    if(page!=='inbox') pushLayer('page',()=>{},{page});
    await loadPage(page);
  }
  // Masuk dari isi halaman (tombol/tautan): di atas halaman sekarang, kembali ke sini.
  async function openPage(page) {
    if(page!==state.page) pushLayer('page',()=>{},{page});
    await loadPage(page);
  }

  // Ponsel: menu samping jadi laci yang dibuka dari tombol di topbar. Desktop: selalu tampil.
  function showNav(open) {
    document.body.classList.toggle('nav-open',open);
    $('nav-toggle').setAttribute('aria-expanded',String(open));
    $('nav-backdrop').hidden=!open;
    if(open) ($('sidebar').querySelector('.nav-item.active')||$('sidebar').querySelector('.nav-item')).focus();
  }
  function setNav(open) {
    if(document.body.classList.contains('nav-open')===open) return;
    if(open) { showNav(true); pushLayer('drawer',()=>showNav(false)); }
    else if(!dismiss('drawer')) showNav(false);
  }
  $('nav-toggle').addEventListener('click',()=>setNav(true));
  $('nav-close').addEventListener('click',()=>{ setNav(false); $('nav-toggle').focus(); });
  $('nav-backdrop').addEventListener('click',()=>setNav(false));
  document.addEventListener('keydown',e=>{ if(e.key==='Escape' && document.body.classList.contains('nav-open')) { setNav(false); $('nav-toggle').focus(); } });
  window.matchMedia('(min-width: 760px)').addEventListener?.('change',()=>setNav(false));
  // Badge menu tidak terlihat saat laci tertutup: tandai tombol menu.
  const syncNavDot=()=>{ $('nav-dot').hidden=$('tasks-badge').hidden && $('contacts-badge').hidden; };
  // Desktop: menu samping bisa diciutkan jadi deretan ikon (label tetap jadi nama tombol
  // untuk pembaca layar, dan tooltip saat disorot). Pilihan diingat per perangkat.
  const prefOn=(k)=>{ try { return localStorage.getItem(k)==='1'; } catch { return false; } };
  const prefSet=(k,on)=>{ try { localStorage.setItem(k,on?'1':'0'); } catch {} };
  function setNavMini(on,save=true) {
    document.body.classList.toggle('nav-mini',on);
    const b=$('nav-collapse'), label=on?'Lebarkan menu':'Ciutkan menu';
    b.querySelector('.nav-label').textContent=label; b.title=label; b.setAttribute('aria-expanded',String(!on));
    if(!on) $('sidebar').querySelectorAll('.nav-item:not(#nav-collapse)[title]').forEach(n=>n.removeAttribute('title'));
    if(save) prefSet('crm.navMini',on);
  }
  // Tooltip diambil saat disorot: label "Aktifkan notifikasi" bisa berubah sesudahnya.
  $('sidebar').addEventListener('pointerover',e=>{
    const n=document.body.classList.contains('nav-mini') && e.target.closest('.nav-item:not(#nav-collapse)');
    if(n) n.title=n.querySelector('.nav-label')?.textContent||'';
  });
  $('nav-collapse').addEventListener('click',()=>setNavMini(!document.body.classList.contains('nav-mini')));
  setNavMini(prefOn('crm.navMini'),false);
  $('theme-toggle').addEventListener('click',()=>{
    const light=document.body.classList.toggle('light');
    localStorage.setItem('theme',light?'light':'dark');
    updateThemeUI();
  });
  if(window.matchMedia) {
    const preference=window.matchMedia('(prefers-color-scheme: light)');
    preference.addEventListener?.('change',event=>{
      if(!localStorage.getItem('theme')) {
        document.body.classList.toggle('light',event.matches);
        updateThemeUI();
      }
    });
  }
  const fmtDate = (value) => value ? new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—';
  const fmtDay = (value) => value ? new Intl.DateTimeFormat('id-ID',{dateStyle:'medium'}).format(new Date(value)) : '—';
  const rupiah = (value) => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Number(value)||0);
  let toastTimer;
  function notice(message, error=false) { const n=$('notice'); n.textContent=message; n.classList.toggle('error',error); n.hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>n.hidden=true,6000); }
  async function api(path, options={}) {
    const res=await fetch(`${API}${path}`,{credentials:'include',...options,headers:{...(options.body instanceof FormData ? {} : {'Content-Type':'application/json'}),...(options.headers||{})}});
    let data; try { data=await res.json(); } catch { data={error:`HTTP ${res.status}`}; }
    if(!res.ok) throw new Error(data.error||`HTTP ${res.status}`);
    return data;
  }
  const post=(path,body={})=>api(path,{method:'POST',body:JSON.stringify(body)});
  const patch=(path,body)=>api(path,{method:'PATCH',body:JSON.stringify(body)});
  function allowed(perm) { return state.user?.permissions?.includes('all') || state.user?.permissions?.includes(perm); }
  // Angka penjualan (nilai pelanggan, estimasi peluang, harga order, laporan) hanya untuk izin
  // penjualan/keuangan — sama dengan Worker (moneyOk di crm/handler.js) dan ERP. Tanpanya Worker
  // tidak mengirim angkanya; di sini elemennya tidak digambar, supaya tidak tampil "Rp 0".
  const moneyOn=()=>(state.user?.permissions||[]).some(p=>p==='all'||p==='penjualan'||p==='keuangan'||p==='payables:view'||p.startsWith('penjualan:')||p.startsWith('keuangan:'));
  const channelReady = () => Boolean(state.health?.channel) && state.health.channel !== 'disconnected';
  // Pilot Kirimi: chat dari nomor uji bisa dibalas walau kanal resmi belum terhubung.
  // Daftar nomornya dari Worker (health.test_channel), yang juga menolak nomor lain.
  const testNumber = (phone) => Boolean(phone) && Boolean(state.health?.test_channel?.numbers?.includes(phone));
  const chatPhone = () => state.chat?.data?.conversation?.phone_norm;
  // Jalur balas chat yang terbuka, dinilai Worker (thread GET `reply`): via kirimi_waba |
  // kirimi_qr | null, open, until (jendela 24 jam), reason. Worker lama tanpa `reply` → aturan lama.
  const chatReply = () => state.chat?.data?.reply || null;
  const canReply = (phone, reply) => {
    if(reply===undefined && phone && phone===chatPhone()) reply=chatReply();
    return reply ? Boolean(reply.open) : (channelReady() || testNumber(phone));
  };
  // Kanal resmi nomor kantor (Cloud API): Kirimi WABA, lalu Dualhook sejak 13 Okt 2026.
  const officialVia = (via) => via==='kirimi_waba' || via==='dualhook';
  // Template WhatsApp (di luar jendela 24 jam) dari Worker: health.templates.mode 'on' = semua chat,
  // 'test' = hanya nomor uji tim (health.templates.numbers). Worker menolak hal yang sama.
  const templateOn = (phone) => { const t=state.health?.templates;
    return allowed('crm:inbox_manage') && Boolean(phone) && (t?.mode==='on' || (t?.mode==='test' && Boolean(t.numbers?.includes(phone)))); };
  // Cloud API (WABA) hanya menerima gambar JPEG/PNG; WebP hanya lewat pilot QR.
  // File apa pun boleh dilampirkan. Yang tidak diterima WhatsApp (CorelDraw, AI, ZIP…, WebP/gambar
  // > 5 MB di nomor kantor) dikirim Worker sebagai link unduhan 7 hari — aturan sama dengan
  // WABA_SEND_MIME / KIRIMI_SEND_MIME di Worker.
  const OFFICIAL_FILE=/^(image\/(jpeg|png)|application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))|text\/plain)$/;
  const sentAsLink = (file) => officialVia(chatReply()?.via)
    ? !OFFICIAL_FILE.test(file.type) || (file.type.startsWith('image/') && file.size>5*1048576)
    : !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type);
  const contactName = (phone) => state.contacts.find(x=>x.phone_norm===phone)?.name;
  function rawCloseDialog() { if($('dialog').open) $('dialog').close(); $('dialog-body').replaceChildren(); $('dialog-actions').replaceChildren(); }
  function closeDialog() { if(!dismiss('dialog')) rawCloseDialog(); }
  $('dialog-close').addEventListener('click',closeDialog);
  // Ditutup browser sendiri: Escape, atau gestur kembali Android lewat
  // CloseWatcher (tanpa menyentuh history) — entrinya dibuang di sini. Kalau
  // dialog baru sudah terbuka lagi saat event ini tiba, abaikan.
  $('dialog').addEventListener('close',()=>{ if(!$('dialog').open && hasLayer('dialog')) dismiss('dialog'); });
  // The shell is <form method="dialog">: Enter in a lone input would close it without saving.
  $('dialog').querySelector('form').addEventListener('submit',e=>e.preventDefault());
  function dialog(title,body,actions=[]) { $('dialog').querySelector('.dialog-shell').classList.remove('wide'); $('dialog-title').textContent=title; $('dialog-body').replaceChildren(body); $('dialog-actions').replaceChildren(...actions); if(!$('dialog').open) { $('dialog').showModal(); pushLayer('dialog',rawCloseDialog); } }
  function field(label,type='text',value='',options=null) {
    const wrap=ce('label','field'); wrap.append(ce('span','',label)); let input;
    if(type==='textarea') { input=ce('textarea'); input.value=value; }
    else if(type==='select') { input=ce('select'); for(const [v,t] of options||[]) { const o=ce('option','',t); o.value=v; input.append(o); } input.value=value; }
    else { input=ce('input'); input.type=type; input.value=value; }
    wrap.append(input); return {wrap,input};
  }
  function empty(container,title,description='') { container.replaceChildren(); const box=ce('div','empty-state'); box.append(ce('h3','',title),ce('p','',description)); container.append(box); }
  function action(task) { return Promise.resolve().then(task).catch(e=>notice(e.message,true)); }
  function loading(...containers) { containers.forEach(c=>{ const box=ce('div','empty-state loading'); box.append(ce('p','','Memuat…')); c.replaceChildren(box); }); }

  async function loadPage(page) {
    if(page==='reports' && !moneyOn()) page='inbox'; // Laporan = angka penjualan (Worker 403)
    if(page!=='inbox') document.body.classList.remove('wa-fullscreen');
    state.page=page; document.body.dataset.page=page; document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==`page-${page}`);
    document.querySelectorAll('.nav-item[data-page]').forEach(el=>{ const on=el.dataset.page===(page==='contact'?'contacts':page); el.classList.toggle('active',on); if(on) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current'); });
    $('page-title').textContent=names[page]; $('breadcrumb').textContent=page==='contact'?'KONTAK / PROFIL':names[page].toUpperCase();
    window.scrollTo(0,0);
    if(page==='inbox') loading($('conversation-list'));
    if(page==='pipeline') loading($('pipeline-board'));
    if(page==='campaign') loading($('campaign-list'),$('template-list'));
    if(page==='contacts') loading($('contact-list'));
    if(page==='inbox') { await loadInbox(); if(state.chat) setChatOpen(true); }
    if(page==='pipeline') await loadPipeline();
    if(page==='campaign') await loadCampaigns();
    if(page==='contacts') await loadContacts();
    if(page==='contact') { loading($('contact-page')); await renderContactPage(); }
    if(page==='tasks') { loading($('task-list')); await loadTasks(); }
    if(page==='reports') await loadReports();
  }
  document.querySelectorAll('.nav-item[data-page]').forEach(b=>b.addEventListener('click',()=>action(()=>goPage(b.dataset.page))));

  // ── Inbox: tata letak dan interaksi WhatsApp, warna dari token ERP ─────────
  const ICONS = {
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    back:'<path d="M19 12H5m6-7-7 7 7 7"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    close:'<path d="M6 6l12 12M18 6 6 18"/>',
    send:'<path d="M4 12 20 4l-6 16-3-7-7-1Z"/>',
    note:'<path d="M5 4h10l4 4v12H5z"/><path d="M15 4v4h4M8 12h8M8 16h5"/>',
    check:'<path d="m4 12 5 5L20 6"/>',
    checks:'<path d="m2 13 4 4L16 7"/><path d="m11 16 1 1L22 7"/>',
    clock:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
    chat:'<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
    clip:'<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
    bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    sliders:'<path d="M4 6h10m4 0h2M4 12h4m4 0h8M4 18h12m4 0h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    panelClose:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
    panelOpen:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',
    spark:'<path d="M10 3.5 11.9 9l5.6 1.9-5.6 1.9L10 18.5l-1.9-5.7L2.5 10.9 8.1 9z"/><path d="M18 3v4M16 5h4M18 16v4M16 18h4"/>',
    smile:'<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  };
  function icon(name, size=20) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('width',size); svg.setAttribute('height',size);
    svg.setAttribute('fill','none'); svg.setAttribute('stroke','currentColor'); svg.setAttribute('stroke-width','2');
    svg.setAttribute('stroke-linecap','round'); svg.setAttribute('stroke-linejoin','round'); svg.setAttribute('aria-hidden','true');
    svg.innerHTML=ICONS[name]; return svg;
  }
  function iconButton(name,label,fn,className='') {
    const node=ce('button',`wa-icon-btn ${className}`.trim()); node.type='button'; node.title=label; node.setAttribute('aria-label',label);
    node.append(icon(name)); node.addEventListener('click',fn); return node;
  }
  const initials=(name)=>String(name||'?').replace(/[^\p{L}\p{N} ]/gu,' ').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'#';
  const avatarTone=(key)=>{ let h=0; for(const ch of String(key)) h=(h*31+ch.charCodeAt(0))>>>0; return h%6; };
  // Foto profil WhatsApp (Whapi, diisi cron Worker) menutupi inisial; gagal dimuat = inisial.
  // Diunduh sekali per versi (cookie sesi ikut), dikecilkan ke 128px, disimpan sebagai data: URL —
  // gambar data: tampil seketika, jadi daftar yang digambar ulang tiap polling tidak berkedip.
  const AVATAR_PX=128, avatarPhotos=new Map(), avatarReady=new Map(); // `nomor:versi` → Promise / data URL (null = gagal)
  function avatarPhoto(key,v) {
    const id=`${key}:${v}`;
    if(!avatarPhotos.has(id)) avatarPhotos.set(id,fetch(`${API}/crm/avatars/${encodeURIComponent(key)}?v=${encodeURIComponent(v)}`,{credentials:'include'}).then(async res=>{
      if(!res.ok) throw new Error(`HTTP ${res.status}`);
      const bmp=await createImageBitmap(await res.blob()), side=Math.min(bmp.width,bmp.height), c=document.createElement('canvas'), g=c.getContext('2d');
      c.width=c.height=AVATAR_PX; g.fillStyle='#fff'; g.fillRect(0,0,AVATAR_PX,AVATAR_PX);
      g.drawImage(bmp,(bmp.width-side)/2,(bmp.height-side)/2,side,side,0,0,AVATAR_PX,AVATAR_PX); bmp.close?.();
      return c.toDataURL('image/jpeg',0.86);
    }).catch(()=>null).then(url=>{ avatarReady.set(id,url); return url; }));
    return avatarPhotos.get(id);
  }
  function avatar(name,key,size='') {
    const node=ce('span',`wa-avatar tone-${avatarTone(key)} ${size}`.trim(),/^\d+$/.test(String(name))?'':initials(name)); if(/^\d+$/.test(String(name))) node.append(icon('chat',18));
    const v=key && state.avatars[key];
    if(v) { const id=`${key}:${v}`, put=(url)=>{ if(!url) return; const img=ce('img','wa-avatar-img'); img.alt=''; img.src=url; node.append(img); };
      if(avatarReady.has(id)) put(avatarReady.get(id)); else avatarPhoto(key,v).then(put); }
    node.setAttribute('aria-hidden','true'); return node;
  }
  // Peta nomor → versi foto, disegarkan paling sering 10 menit sekali (cron mengisi pelan).
  let avatarsAt=0;
  function loadAvatars() {
    if(Date.now()-avatarsAt<600000) return;
    avatarsAt=Date.now();
    api('/crm/avatars').then(r=>{
      const next=r?.avatars && typeof r.avatars==='object' ? r.avatars : {};
      if(JSON.stringify(next)===JSON.stringify(state.avatars)) return;
      state.avatars=next; if(state.page==='inbox' && state.conversations?.length) renderInbox();
    }).catch(()=>{});
  }
  const dayKey=(d)=>`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  function relativeDay(value) {
    const d=new Date(value), today=new Date(), yesterday=new Date(); yesterday.setDate(today.getDate()-1);
    if(dayKey(d)===dayKey(today)) return 'Hari ini';
    if(dayKey(d)===dayKey(yesterday)) return 'Kemarin';
    if(today-d<6*864e5) return new Intl.DateTimeFormat('id-ID',{weekday:'long'}).format(d);
    return new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'long',year:'numeric'}).format(d);
  }
  const clock=(value)=>new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  function listTime(value) {
    if(!value) return '';
    const label=relativeDay(value);
    if(label==='Hari ini') return clock(value);
    if(label==='Kemarin' || !/\d/.test(label)) return label;
    return new Intl.DateTimeFormat('id-ID',{day:'2-digit',month:'2-digit',year:'2-digit'}).format(new Date(value));
  }
  // Alasan gagal dari WhatsApp/Kirimi (provider_payload.error); kode Meta yang sering muncul diterjemahkan.
  const FAIL_REASON={ '131047':'lewat 24 jam sejak pesan terakhir pelanggan', '131026':'nomor tidak bisa menerima pesan (tidak ada WhatsApp / aplikasi lama)',
    '131051':'jenis pesan tidak didukung', '131053':'lampiran gagal diunggah ke WhatsApp', '131049':'ditahan WhatsApp untuk menjaga kualitas', '131056':'terlalu banyak pesan ke nomor ini' };
  function failReason(m) {
    if(!m || m.status!=='failed') return '';
    if(m.error==='uncertain') return 'hasil kirim belum pasti, cek HP sebelum mengirim ulang';
    return FAIL_REASON[m.error_code]||m.error||'';
  }
  function ticks(status,m=null) {
    const map={ queued:['clock','Dalam antrean'], sent:['check','Terkirim'], delivered:['checks','Sampai'], read:['checks','Dibaca'], failed:['alert','Gagal'] };
    const [name,base]=map[status]||[]; if(!name) return null;
    const why=failReason(m), label=why?`${base}: ${why}`:base;
    const node=ce('span',`wa-ticks ${status}`); node.title=label; node.setAttribute('aria-label',label); node.append(icon(name,15)); return node;
  }
  const lastActivity=(c)=>c.last_created_at||c.last_message_at||c.updated_at;
  // ── Triase (features.inbox_triage): state turunan, sama dengan triageState di
  // worker/modules/crm/sla.js. Tenggat SLA datang absolut dari Worker (jam kerja
  // dan libur sudah dihitung di sana), jadi di sini cukup dibandingkan dengan jam.
  const triageOn=()=>Boolean(state.health?.features?.inbox_triage);
  const collabOn=()=>Boolean(state.health?.features?.inbox_collab);
  const searchOn=()=>Boolean(state.health?.features?.inbox_search);
  const aiOn=()=>Boolean(state.health?.features?.ai) && allowed('crm:inbox_manage');
  function triage(c,now=Date.now()) {
    const t=v=>v?Date.parse(v):NaN, lastIn=t(c.last_inbound_at);
    const snoozed=c.status==='open' && t(c.snoozed_until)>now && !(lastIn>t(c.snoozed_at));
    const waitingCustomer=c.status==='open' && Number.isFinite(t(c.waiting_customer_at)) && !(lastIn>t(c.waiting_customer_at));
    const awaiting=c.status==='open' && Boolean(c.waiting_since) && !snoozed;
    const sla=!awaiting||!c.sla_due_at?null:now>=Date.parse(c.sla_due_at)?'late':now>=Date.parse(c.sla_warn_at)?'warn':'ok';
    return { awaiting, snoozed, waitingCustomer:waitingCustomer&&!awaiting, sla };
  }
  const sinceShort=(iso)=>{ const m=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/60e3)); return m<60?`${m} mnt`:m<1440?`${Math.floor(m/60)} jam`:`${Math.floor(m/1440)} hari`; };
  const timeLabel=(iso)=>relativeDay(iso)==='Hari ini'?clock(iso):fmtDate(iso);
  // Teks, bukan warna saja: "Lewat SLA" / "Segera balas" / lama menunggu.
  function slaBadge(c) {
    const s=triage(c); if(!s.awaiting) return null;
    const [cls,text,label]=s.sla==='late'?['late','Lewat SLA',`Lewat target balas (${timeLabel(c.sla_due_at)})`]
      :s.sla==='warn'?['warn','Segera balas',`Target balas ${timeLabel(c.sla_due_at)}`]
      :['wait',sinceShort(c.waiting_since),`Menunggu balasan ${sinceShort(c.waiting_since)}`];
    const node=ce('span',`wa-sla ${cls}`,text); node.title=label; node.setAttribute('aria-label',label); return node;
  }
  const inboxFilters={
    all:()=>true,
    unread:c=>Number(c.unread)>0,
    mine:c=>c.assignee_id===state.user.id,
    open:c=>c.status==='open',
    closed:c=>c.status==='closed',
    needs:c=>triage(c).awaiting,
    unassigned:c=>c.status==='open' && !c.assignee_id,
    waiting:c=>triage(c).waitingCustomer,
    snoozed:c=>triage(c).snoozed,
  };
  const TRIAGE_CHIPS=[['needs','Perlu dibalas'],['mine','Milik saya'],['unassigned','Belum ditugaskan'],['unread','Belum dibaca'],['waiting','Menunggu pelanggan'],['snoozed','Ditunda'],['all','Semua'],['closed','Selesai']];
  const COUNTED=['needs','unassigned','unread','snoozed'];
  function setupTriage() {
    if(!triageOn()) return;
    $('conversation-filters').replaceChildren(...TRIAGE_CHIPS.map(([f,label])=>{ const b=ce('button','chip',label); b.type='button'; b.dataset.filter=f; b.dataset.label=label; b.addEventListener('click',()=>{ state.inboxFilter=f; renderInbox(); }); return b; }));
    state.inboxFilter='needs'; state.inboxSort='waiting'; $('conversation-sort-row').hidden=false;
    $('inbox-settings-btn').hidden=state.user?.role!=='admin';
    $('select-mode-btn').hidden=!allowed('crm:inbox_manage');
  }
  // "Paling lama menunggu": giliran tertua dulu; yang tidak menunggu di belakang, terbaru dulu.
  function sortRows(rows) {
    if(!triageOn()) return rows;
    const recent=(a,b)=>Date.parse(lastActivity(b))-Date.parse(lastActivity(a));
    if(state.inboxSort!=='waiting') return [...rows].sort(recent);
    const key=c=>triage(c).awaiting?Date.parse(c.waiting_since):Infinity;
    return [...rows].sort((a,b)=>key(a)-key(b) || recent(a,b));
  }
  state.inboxFilter='all'; state.inboxSort='recent'; state.chat=null; state.infoOpen=false; state.quickReplies={available:null,items:[]};
  state.selecting=false; state.selected=new Set(); state.visibleIds=[];
  state.found={q:'',results:[],loading:false};
  let inboxPoll=null;

  async function loadInbox() {
    const [conversations,users,contacts,quick]=await Promise.all([api('/crm/conversations'),api(triageOn()?'/crm/users?scope=crm':'/crm/users'),api('/crm/contacts'),api('/crm/quick-replies').catch(()=>({available:false,items:[]})),loadOpenTasks()]);
    state.conversations=conversations; state.users=users; state.contacts=contacts; state.quickReplies=quick;
    $('conversation-search').placeholder=searchOn()?'Cari nama, nomor, atau isi pesan':'Cari nama atau nomor';
    renderInbox(); startInboxPoll();
    if(!state.chat) $('conversation-detail').replaceChildren(chatPlaceholder());
  }
  function renderInbox() {
    const list=$('conversation-list'), q=$('conversation-search').value.trim().toLowerCase();
    document.querySelectorAll('#conversation-filters .chip').forEach(chip=>{ const active=chip.dataset.filter===state.inboxFilter; chip.classList.toggle('active',active); chip.setAttribute('aria-pressed',String(active)); });
    document.querySelectorAll('#conversation-filters .chip').forEach(chip=>{ const f=chip.dataset.filter; if(!COUNTED.includes(f)) return;
      const label=chip.dataset.label||'Belum dibaca', n=state.conversations.filter(inboxFilters[f]).length; chip.textContent=n?`${label} · ${n}`:label; });
    const unreadTotal=state.conversations.reduce((n,c)=>n+(Number(c.unread)||0),0);
    $('wa-rail-unread').hidden=!unreadTotal; $('wa-rail-unread').textContent=unreadTotal>99?'99+':String(unreadTotal);
    $('wa-list-expand').setAttribute('aria-label',unreadTotal?`Tampilkan daftar chat, ${unreadTotal} pesan belum dibaca`:'Tampilkan daftar chat');
    const rows=sortRows(state.conversations.filter(c=>(!q||c.phone_norm.includes(q)||contactName(c.phone_norm)?.toLowerCase().includes(q)||c.wa_name?.toLowerCase().includes(q)) && inboxFilters[state.inboxFilter](c)));
    state.visibleIds=rows.map(c=>c.id);
    const known=new Set(state.conversations.map(c=>c.id)); [...state.selected].forEach(x=>{ if(!known.has(x)) state.selected.delete(x); });
    renderBulkBar();
    const found=foundSection();
    if(!rows.length && found) return list.replaceChildren(found);
    if(!rows.length) return state.inboxFilter==='needs' && state.conversations.length && !q
      ? empty(list,'Semua chat sudah dibalas','Chat yang menunggu balasan muncul di sini, paling lama menunggu di atas.')
      : empty(list,state.conversations.length?'Tidak ada chat yang cocok':'Belum ada chat',state.conversations.length?(q && state.found.q?'Tidak ada di nama, nomor, maupun isi pesan.':'Coba kata kunci atau filter lain.'):'Chat WhatsApp muncul di sini setelah kanal terhubung.');
    list.replaceChildren(...rows.map(c=>{
      const name=contactName(c.phone_norm)||c.wa_name||c.phone_norm, unread=Number(c.unread)||0;
      const picked=state.selecting && state.selected.has(c.id);
      const row=ce('button',`wa-row${unread?' unread':''}${c.id===state.selectedConversation&&!state.selecting?' active':''}${state.selecting?' selecting':''}${picked?' picked':''}`); row.type='button';
      const sla=triageOn()?slaBadge(c):null, st=triageOn()?triage(c):{};
      row.setAttribute('aria-label',`${name}${unread?`, ${unread} pesan belum dibaca`:''}${sla?`, ${sla.getAttribute('aria-label')}`:st.snoozed?', ditunda':''}`);
      const main=ce('span','wa-row-main'), top=ce('span','wa-row-top'), bottom=ce('span','wa-row-bottom');
      top.append(ce('strong','wa-row-name',name),ce('time','wa-row-time',listTime(lastActivity(c))));
      const preview=ce('span','wa-preview');
      if(c.last_direction==='outbound'){ const t=ticks(c.last_status); if(t) preview.append(t); }
      // Ikon Lucide, bukan emoji (aturan design system).
      if(c.last_body==null && c.last_kind==='media') preview.append(icon('clip',14));
      preview.append(ce('span','',c.last_body ?? (c.last_kind==='media'?'Media':c.last_kind?'Pesan':c.phone_norm)));
      bottom.append(preview);
      if(c.status==='closed') bottom.append(ce('span','wa-pill','Selesai'));
      if(sla) bottom.append(sla); else if(st.snoozed) bottom.append(ce('span','wa-pill','Ditunda')); else if(st.waitingCustomer) bottom.append(ce('span','wa-pill','Menunggu pelanggan'));
      if(unread) bottom.append(ce('span','wa-unread',unread>99?'99+':String(unread)));
      main.append(top,bottom);
      if(c.labels?.length){ const labels=ce('span','wa-row-labels'); c.labels.slice(0,3).forEach(l=>labels.append(ce('span','wa-label',l))); main.append(labels); }
      row.append(avatar(name,c.phone_norm),main);
      if(state.selecting) {
        const box=ce('span','wa-check'); if(picked) box.append(icon('check',14)); row.prepend(box);
        row.setAttribute('aria-pressed',String(picked)); row.setAttribute('aria-label',`Pilih ${row.getAttribute('aria-label')}`);
        row.addEventListener('click',()=>{ if(state.selected.has(c.id)) state.selected.delete(c.id); else state.selected.add(c.id); renderInbox(); });
      } else row.addEventListener('click',()=>action(()=>openConversation(c.id)));
      return row;
    }));
    if(found) list.append(found);
    renderRail(rows);
  }
  // Daftar chat diciutkan (desktop): rel berisi avatar chat yang sama dengan daftar (filter, cari,
  // urutan ikut), badge belum dibaca, chat terbuka disorot — seperti rel Telegram. Nama di tooltip.
  // Hanya digambar saat rel tampil; setListCollapsed menggambarnya ulang saat diciutkan.
  function renderRail(rows) {
    const rail=$('wa-rail-chats');
    if(!$('wa').classList.contains('list-collapsed')) return rail.replaceChildren();
    rail.replaceChildren(...rows.map(c=>{
      const name=contactName(c.phone_norm)||c.wa_name||c.phone_norm, unread=Number(c.unread)||0, active=c.id===state.selectedConversation;
      const b=ce('button',`wa-rail-chat${active?' active':''}${unread?' unread':''}`); b.type='button'; b.setAttribute('role','listitem');
      const label=`${name}${unread?`, ${unread} pesan belum dibaca`:''}`;
      b.title=label; b.setAttribute('aria-label',label); if(active) b.setAttribute('aria-current','true');
      b.append(avatar(name,c.phone_norm)); if(unread) b.append(ce('span','wa-unread',unread>99?'99+':String(unread)));
      b.addEventListener('click',()=>action(()=>openConversation(c.id)));
      return b;
    }));
    rail.querySelector('.active')?.scrollIntoView({block:'nearest'});
  }
  // ── Cari isi pesan (features.inbox_search) ──────────────────────────────────
  // Kata kunci dibersihkan sama seperti Worker (token huruf/angka, huruf tunggal
  // dibuang). Hasil mencakup SEMUA chat, tidak ikut chip filter: yang dicari
  // biasanya obrolan lama yang sudah selesai.
  const contentQuery=(q)=>[...new Set((String(q||'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>t.length>1||/\p{N}/u.test(t)))].slice(0,6).join(' ');
  let foundTimer=null, foundSeq=0;
  function searchContent() {
    const key=searchOn()?contentQuery($('conversation-search').value):'';
    if(key===state.found.q) return;
    clearTimeout(foundTimer); const seq=++foundSeq;
    const usable=key.replace(/ /g,'').length>=3;
    state.found={q:usable?key:'',results:[],loading:usable};
    if(!usable) return;
    foundTimer=setTimeout(()=>api(`/crm/search?q=${encodeURIComponent(key)}`)
      .then(r=>{ if(seq!==foundSeq) return; state.found={q:key,results:r.available===false?[]:(r.results||[]),loading:false};
        if(r.available===false && state.health?.features) state.health.features.inbox_search=false; })
      .catch(e=>{ if(seq===foundSeq){ state.found={q:key,results:[],loading:false}; notice(e.message,true); } })
      .finally(()=>{ if(seq===foundSeq && state.page==='inbox') renderInbox(); }),300);
  }
  // Cuplikan dari ts_headline: kata yang cocok diapit U+0002/U+0003, bukan HTML.
  // Dipecah jadi text node + <mark>, jadi isi pesan tidak pernah jadi markup.
  function snippetNodes(text) {
    const out=[]; let marked=false;
    for(const part of String(text||'').split(/([\u0002\u0003])/)) {
      if(part==='\u0002'){ marked=true; continue; }
      if(part==='\u0003'){ marked=false; continue; }
      if(part) out.push(marked?ce('mark','',part):document.createTextNode(part));
    }
    return out;
  }
  function foundSection() {
    const f=state.found;
    if(!searchOn() || state.selecting || !f.q || (!f.loading && !f.results.length)) return null;
    const box=ce('section','wa-found'); box.setAttribute('aria-label','Hasil di isi pesan');
    const n=f.results.length;
    box.append(ce('h3','wa-found-head',f.loading?'Mencari di isi pesan…':`Di isi pesan · ${n>=30?'30 terbaru':n}`));
    f.results.forEach(hit=>{
      const name=contactName(hit.phone_norm)||state.conversations.find(c=>c.phone_norm===hit.phone_norm)?.wa_name||hit.phone_norm;
      const row=ce('button','wa-row wa-found-row'); row.type='button';
      const main=ce('span','wa-row-main'), top=ce('span','wa-row-top'), snip=ce('span','wa-found-snippet');
      top.append(ce('strong','wa-row-name',name),ce('time','wa-row-time',listTime(hit.created_at)));
      if(hit.kind==='note') snip.append(ce('span','wa-pill','Catatan'),' ');
      snip.append(...snippetNodes(hit.snippet));
      main.append(top,snip); row.append(avatar(name,hit.phone_norm),main);
      row.addEventListener('click',()=>action(()=>jumpTo(hit)));
      box.append(row);
    });
    return box;
  }
  // Buka chat lalu gulir ke pesan/catatan yang dicari. Detail chat hanya membawa
  // 200 item terbaru; yang lebih lama dimuat lewat kursor `before` yang sama
  // dengan tombol "Muat pesan lebih lama", paling banyak 10 halaman.
  async function jumpTo(hit) {
    if(state.chat?.id!==hit.conversation_id) await openConversation(hit.conversation_id);
    const chat=state.chat; if(!chat || chat.id!==hit.conversation_id) return;
    const has=()=>(hit.kind==='note'?chat.notes:chat.msgs).has(hit.id);
    let pages=0;
    while(!has() && chat.cursor && pages<10) {
      const data=await api(`/crm/conversations/${chat.id}?before=${encodeURIComponent(chat.cursor)}`);
      if(state.chat!==chat) return;
      absorb(chat,data); chat.hasMore=Boolean(data.has_more); chat.cursor=data.before||null; pages++;
    }
    const thread=$('wa-thread'); if(!thread) return;
    if(pages) thread.replaceChildren(threadItems(threadView(chat)));
    const el=[...thread.querySelectorAll('[data-item-id]')].find(x=>x.dataset.itemId===hit.id);
    if(!el) return notice('Pesan ini terlalu jauh di riwayat. Pakai "Muat pesan lebih lama" untuk membukanya.');
    el.scrollIntoView({block:'center'});
    el.classList.add('wa-hit'); setTimeout(()=>el.classList.remove('wa-hit'),2400);
  }
  document.querySelectorAll('#conversation-filters .chip').forEach(chip=>chip.addEventListener('click',()=>{ state.inboxFilter=chip.dataset.filter; renderInbox(); }));
  $('conversation-sort').addEventListener('change',()=>{ state.inboxSort=$('conversation-sort').value; renderInbox(); });
  // ── Aksi massal: mode pilih + bilah bawah. Satu POST /crm/conversations/bulk per aksi.
  function setSelecting(on) {
    state.selecting=on; if(!on) state.selected.clear();
    $('select-mode-btn').textContent=on?'Batal':'Pilih'; $('select-mode-btn').setAttribute('aria-pressed',String(on));
    renderInbox();
  }
  $('select-mode-btn').addEventListener('click',()=>setSelecting(!state.selecting));
  async function bulkRun(body,message) {
    const ids=[...state.selected]; if(!ids.length) return;
    const r=await post('/crm/conversations/bulk',{ids,...body});
    const touchesChat=state.chat && ids.includes(state.chat.id);
    closeDialog(); setSelecting(false);
    if(touchesChat) await refreshAfterEdit(); else { state.conversations=await api('/crm/conversations'); renderInbox(); }
    notice(`${r.updated??ids.length} chat ${message}`);
  }
  function bulkAssignDialog() {
    const f=field('Penanggung jawab','select','',[['','Belum ditugaskan'],...state.users.filter(u=>u.can_inbox!==false).map(u=>[u.id,u.nama])]);
    const box=ce('div'); box.append(ce('p','muted',`${state.selected.size} chat terpilih.`),f.wrap);
    dialog('Tugaskan chat',box,[button('Batal',closeDialog),button('Tugaskan',()=>action(()=>bulkRun({action:'assign',assignee_id:f.input.value||null},'ditugaskan')),'primary')]);
  }
  function bulkLabelDialog() {
    const add=field('Tambah label (pisahkan dengan koma)'), remove=field('Hapus label (pisahkan dengan koma)');
    const split=(v)=>v.split(',').map(x=>x.trim()).filter(Boolean);
    const box=ce('div'); box.append(ce('p','muted',`${state.selected.size} chat terpilih. Label lain tidak berubah.`),add.wrap,remove.wrap);
    dialog('Label chat',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{ const a=split(add.input.value), r=split(remove.input.value); if(!a.length&&!r.length) throw new Error('Isi label yang ditambah atau dihapus'); await bulkRun({action:'labels',add:a,remove:r},'diperbarui labelnya'); }),'primary')]);
  }
  function renderBulkBar() {
    const bar=$('bulk-bar'); bar.hidden=!state.selecting;
    if(!state.selecting) return bar.replaceChildren();
    const n=state.selected.size, allPicked=state.visibleIds.length>0 && state.visibleIds.every(x=>state.selected.has(x));
    const all=ce('button','link-button',allPicked?'Kosongkan':'Pilih semua'); all.type='button';
    all.addEventListener('click',()=>{ state.visibleIds.forEach(x=>allPicked?state.selected.delete(x):state.selected.add(x)); renderInbox(); });
    const head=ce('div','wa-bulk-head'); head.append(ce('strong','',`${n} dipilih`),all);
    const acts=ce('div','wa-bulk-actions');
    const act=(label,fn)=>{ const b=button(label,fn); b.disabled=!n; return b; };
    acts.append(act('Tugaskan',bulkAssignDialog));
    if(collabOn()) acts.append(act('Label',bulkLabelDialog));
    acts.append(act('Tunda',()=>snoozeDialog(null,d=>bulkRun({action:'snooze',snoozed_until:d.toISOString()},`ditunda sampai ${fmtDate(d)}`))),
      act('Selesai',()=>action(()=>bulkRun({action:'close'},'ditandai selesai'))));
    bar.replaceChildren(head,acts);
  }

  // ── Pintasan keyboard (hanya perangkat ber-pointer halus, halaman Inbox) ──
  const SHORTCUTS=[['J / K','Chat berikut / sebelumnya'],['E','Tandai selesai'],['W','Menunggu pelanggan'],['Z','Tunda…'],['A','Ambil chat'],['L','Ubah label'],['N','Tulis catatan internal'],['R','Balas (jadi catatan selama WhatsApp belum terhubung)'],['/','Cari chat'],['?','Daftar pintasan ini'],['Esc','Tutup info, chat, atau mode pilih']];
  function shortcutHelp() {
    const list=ce('dl','shortcut-list'); SHORTCUTS.forEach(([k,v])=>{ const kbd=ce('kbd','',k); const dt=ce('dt'); dt.append(kbd); list.append(dt,ce('dd','',v)); });
    dialog('Pintasan keyboard',list,[button('Tutup',closeDialog)]);
  }
  function focusComposer(mode) {
    if(!state.chat || !allowed('crm:inbox_manage')) return;
    if(state.chat.composerMode!==mode) { state.chat.composerMode=mode; $('conversation-detail').querySelector('.wa-composer')?.replaceWith(composerBar(state.chat.id)); }
    $('conversation-detail').querySelector('.wa-composer textarea')?.focus();
  }
  function stepChat(delta) {
    const ids=state.visibleIds; if(!ids.length) return;
    const i=state.chat?ids.indexOf(state.chat.id):-1;
    const next=ids[i<0?(delta>0?0:ids.length-1):Math.min(ids.length-1,Math.max(0,i+delta))];
    if(next && next!==state.chat?.id) action(()=>openConversation(next));
  }
  document.addEventListener('keydown',e=>{
    if(state.page!=='inbox' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if(!window.matchMedia?.('(pointer:fine)').matches) return;
    if(e.target.closest?.('input,textarea,select,[contenteditable="true"]') || $('dialog').open || !$('notif-panel').hidden) return;
    if(e.key==='Escape' && state.selecting) { setSelecting(false); return; }
    const k=e.key.length===1?e.key.toLowerCase():e.key, chat=state.chat, row=chat&&state.conversations.find(x=>x.id===chat.id);
    const manage=allowed('crm:inbox_manage'), open=row?.status==='open';
    const run=(fn)=>{ e.preventDefault(); fn(); };
    if(k==='?') return run(shortcutHelp);
    if(k==='/') return run(()=>{ if($('wa').classList.contains('list-collapsed')) setListCollapsed(false); $('conversation-search').focus(); });
    if(k==='j') return run(()=>stepChat(1));
    if(k==='k') return run(()=>stepChat(-1));
    if(!chat) return;
    if(k==='n') return run(()=>focusComposer('note'));
    if(k==='r') return run(()=>focusComposer(canReply(chatPhone())?'reply':'note'));
    if(!manage) return;
    if(k==='l') return run(()=>labelDialog(chat.id,chat.data.conversation.labels||[]));
    if(k==='e' && open) return run(()=>action(()=>updateConversation(chat.id,{status:'closed'},'Chat ditandai selesai')));
    if(!triageOn() || !open) return;
    if(k==='w') return run(()=>action(()=>updateConversation(chat.id,{waiting_customer:true},'Ditandai menunggu balasan pelanggan')));
    if(k==='z') return run(()=>snoozeDialog(chat.id));
    if(k==='a' && !row.assignee_id) return run(()=>action(()=>claimConversation(chat.id)));
  });
  $('inbox-settings-btn').replaceChildren(icon('sliders'));
  $('inbox-settings-btn').addEventListener('click',()=>action(inboxSettingsDialog));
  // Desktop: daftar chat bisa diciutkan jadi rel tipis supaya percakapan lebih lebar;
  // rel tetap menunjukkan jumlah belum dibaca. Pilihan diingat per perangkat.
  $('wa-list-collapse').replaceChildren(icon('panelClose'));
  $('wa-list-expand').replaceChildren(icon('panelOpen'));
  function setListCollapsed(on,{save=true,focus=false}={}) {
    $('wa').classList.toggle('list-collapsed',on);
    ['wa-list-collapse','wa-list-expand'].forEach(id=>$(id).setAttribute('aria-expanded',String(!on)));
    if(on && state.selecting) setSelecting(false);
    if(state.conversations?.length) renderInbox(); // rel avatar digambar / dikosongkan
    if(save) prefSet('crm.chatListMini',on);
    if(focus) $(on?'wa-list-expand':'wa-list-collapse').focus();
  }
  $('wa-list-collapse').addEventListener('click',()=>setListCollapsed(true,{focus:true}));
  $('wa-list-expand').addEventListener('click',()=>setListCollapsed(false,{focus:true}));
  setListCollapsed(prefOn('crm.chatListMini'),{save:false});
  $('pilot-send').replaceChildren(icon('send'));
  $('quick-replies-btn').replaceChildren(icon('bolt'));
  $('quick-replies-btn').addEventListener('click',()=>quickReplyManager());
  $('conversation-search').addEventListener('input',()=>{ searchContent(); renderInbox(); });

  const narrow=()=>window.matchMedia?.('(max-width:759.98px)').matches;
  function setChatOpen(open) {
    $('wa').classList.toggle('chat-open',open);
    document.body.classList.toggle('wa-fullscreen',open && narrow());
  }
  // Chat yang jadi lapisan (ponsel) ditutup lewat closeChatLayer: URL-nya ikut
  // entri history di bawahnya, jadi jangan disentuh — saat popstate entri itu
  // bisa saja halaman lain (chat dibuka dari Tugas).
  const closeChatLayer=()=>closeChat(false);
  function closeChat(syncUrl=true) {
    state.chat=null; state.selectedConversation=null; state.infoOpen=false; setChatOpen(false); renderInfo();
    if(syncUrl && state.page==='inbox') setHash('#inbox');
    const pane=$('conversation-detail'); pane.replaceChildren(chatPlaceholder()); renderInbox();
  }
  function chatPlaceholder() {
    const box=ce('div','wa-placeholder'); const mark=ce('span','wa-placeholder-icon'); mark.append(icon('chat',40));
    box.append(mark,ce('h3','','Lacos CRM untuk WhatsApp'),ce('p','',channelReady()?'Pilih chat di kiri untuk membalas pelanggan.':'Pilih chat di kiri. Membalas dari CRM aktif setelah kanal WhatsApp terhubung; catatan internal sudah bisa dipakai sekarang.'));
    return box;
  }
  // Worker mengirim halaman terbaru (pesan + catatan) dan kursor `before` untuk
  // halaman lebih lama. Semua yang pernah dimuat disimpan per id: poll 20 detik
  // hanya membawa halaman terbaru dan tidak boleh menghapus halaman lama yang dibuka.
  function absorb(chat,data) {
    let changed=false, inbound=false;
    data.messages.forEach(m=>{ const old=chat.msgs.get(m.id); if(!old || old.status!==m.status || old.body!==m.body || old.attachment_id!==m.attachment_id){ chat.msgs.set(m.id,m); changed=true; if(!old && m.direction==='inbound') inbound=true; } });
    data.notes.forEach(n=>{ if(!chat.notes.has(n.id)){ chat.notes.set(n.id,n); changed=true; } });
    return { changed, inbound };
  }
  const threadView=(chat)=>({ messages:[...chat.msgs.values()], notes:[...chat.notes.values()], hasMore:chat.hasMore });
  async function openConversation(id) {
    const data=await api(`/crm/conversations/${id}`);
    const contact=await api(`/crm/contacts/${data.conversation.phone_norm}`).catch(()=>null);
    const first=state.chat?.id!==id;
    const same=state.chat?.id===id;
    if(first) { clearMediaCache(); if(state.chat?.staged?.url) URL.revokeObjectURL(state.chat.staged.url); }
    state.chat={ id, data, contact, msgs:new Map(), notes:new Map(), hasMore:Boolean(data.has_more), cursor:data.before||null, composerMode:same?state.chat.composerMode:(canReply(data.conversation.phone_norm,data.reply??null)?'reply':'note'), draft:same?state.chat.draft:'', staged:same?state.chat.staged:null };
    absorb(state.chat,data);
    state.selectedConversation=id;
    if(first && narrow() && !hasLayer('chat')) pushLayer('chat',closeChatLayer,{page:'inbox'});
    else setHash(hashFor('inbox'));
    setChatOpen(true); renderChat(); renderInfo(); markRead(id);
  }
  async function loadOlder(btn) {
    const chat=state.chat; if(!chat?.cursor) return;
    btn.textContent='Memuat…';
    try {
      const data=await api(`/crm/conversations/${chat.id}?before=${encodeURIComponent(chat.cursor)}`);
      if(state.chat!==chat) return;
      absorb(chat,data); chat.hasMore=Boolean(data.has_more); chat.cursor=data.before||null;
      // Posisi baca dipertahankan: jarak dari bawah tetap, pesan lama muncul di atas.
      const thread=$('wa-thread'), fromBottom=thread.scrollHeight-thread.scrollTop;
      thread.replaceChildren(threadItems(threadView(chat))); thread.scrollTop=thread.scrollHeight-fromBottom;
    } finally { btn.textContent='Muat pesan lebih lama'; }
  }
  // Buka chat dari halaman lain (Tugas, profil kontak). Di ponsel chat layar
  // penuh jadi satu lapisan di atas halaman asal: sekali kembali, pulang ke sana.
  async function openChatFrom(id) {
    if(state.page!=='inbox') pushLayer(narrow()?'chat':'page',narrow()?closeChatLayer:()=>{},{page:'inbox',url:`#inbox?c=${id}`});
    await loadPage('inbox'); await openConversation(id);
  }
  function markRead(id) {
    const c=state.conversations.find(x=>x.id===id);
    if(c) c.unread=0; renderInbox();
    post(`/crm/conversations/${id}/read`).catch(()=>{}); // Missing migration must not break the chat.
  }
  // Kontak ERP dulu, lalu nama profil WhatsApp pengirim (wa_name dari webhook), lalu nomor.
  function chatTitle() { const {data,contact}=state.chat; return contact?.name||data.conversation.wa_name||data.conversation.phone_norm; }
  function renderChat() {
    const {id,data}=state.chat, conv=data.conversation, pane=$('conversation-detail');
    const head=ce('header','wa-chat-head');
    head.append(iconButton('back','Kembali ke daftar chat',()=>{ if(!dismiss('chat')) closeChat(); },'wa-back'));
    const who=ce('button','wa-chat-who'); who.type='button'; who.title='Info kontak';
    const text=ce('span','wa-chat-who-text'); const owner=state.users.find(u=>u.id===conv.assignee_id)?.nama;
    text.append(ce('strong','',chatTitle()),ce('small','',[conv.phone_norm,conversationStatuses[conv.status]||conv.status,owner?`PJ: ${owner}`:null].filter(Boolean).join(' · ')));
    who.append(avatar(chatTitle(),conv.phone_norm),text); who.addEventListener('click',()=>toggleInfo());
    if(canWork()) head.append(who,...(aiOn()?[iconButton('spark','Asisten AI',()=>aiDialog(id))]:[]),iconButton('clock','Tambah follow-up',()=>taskDialog({entity_type:'crm_conversation',entity_id:id,label:chatTitle()},async()=>renderInfo())),iconButton('info','Info kontak',()=>toggleInfo(),state.infoOpen?'active':''));
    else head.append(who,iconButton('info','Info kontak',()=>toggleInfo(),state.infoOpen?'active':''));
    const thread=ce('div','wa-thread'); thread.id='wa-thread'; thread.setAttribute('role','log'); thread.setAttribute('aria-label',`Percakapan dengan ${chatTitle()}`);
    thread.append(threadItems(threadView(state.chat)));
    pane.replaceChildren(...[head,triageBar(id),thread,composerBar(id)].filter(Boolean));
    thread.scrollTop=thread.scrollHeight;
  }
  // ── Media di gelembung ──────────────────────────────────────────────────
  // Lampiran privat diambil sebagai blob (cookie sesi ikut) → object URL, di-cache per
  // id selama chat terbuka. Tidak ada URL publik; <img src> langsung ke API tidak dipakai.
  const mediaCache=new Map();
  function mediaBlob(id) {
    if(!mediaCache.has(id)) mediaCache.set(id,fetch(`${API}/crm/attachments/${id}`,{credentials:'include'}).then(async res=>{
      if(!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob=await res.blob(), cd=res.headers.get('Content-Disposition')||'', m=cd.match(/filename\*=UTF-8''([^;]+)/i);
      return { url:URL.createObjectURL(blob), type:blob.type, size:blob.size, name:m?decodeURIComponent(m[1]):'lampiran' };
    }).catch(e=>{ mediaCache.delete(id); throw e; }));
    return mediaCache.get(id);
  }
  function clearMediaCache() { for(const p of mediaCache.values()) p.then(f=>URL.revokeObjectURL(f.url)).catch(()=>{}); mediaCache.clear(); }
  const MEDIA_LABEL={ image:'Gambar', sticker:'Stiker', audio:'Pesan suara', ptt:'Pesan suara', voice:'Pesan suara', video:'Video', document:'Dokumen', link:'File' };
  const fileSize=(n)=>n>=1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.max(1,Math.ceil(n/1024))} KB`;
  function mediaView(m) {
    const box=ce('div','wa-media-box'), label=ce('span','wa-media'), text=ce('span','',MEDIA_LABEL[m.media_type]||'Media');
    label.append(icon('clip',14),text); box.append(label);
    if(!m.attachment_id) return box; // berkasnya belum/tidak tersimpan
    // Dokumen (CorelDraw, PDF, ZIP…) baru diunduh saat diklik — bukan tiap chat dibuka.
    const meta=(state.chat?.data?.attachments||[]).find(a=>a.id===m.attachment_id);
    if(meta && !/^(image|audio|video)\//.test(meta.mime_type)) { box.replaceChildren(docLink(meta,m)); return box; }
    mediaBlob(m.attachment_id).then(f=>{
      const thread=$('wa-thread'), atBottom=thread && thread.scrollHeight-thread.scrollTop-thread.clientHeight<80;
      const keepBottom=()=>{ const t=$('wa-thread'); if(atBottom && t) t.scrollTop=t.scrollHeight; };
      let el;
      if(f.type.startsWith('image/')) {
        el=ce('img','wa-img'); el.alt=MEDIA_LABEL[m.media_type]||'Gambar'; el.src=f.url; el.addEventListener('load',keepBottom,{once:true});
        if(m.media_type!=='sticker') { el.tabIndex=0; el.setAttribute('role','button'); el.title='Lihat gambar';
          const open=()=>mediaDialog(f,m); el.addEventListener('click',open); el.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } }); }
      } else if(f.type.startsWith('audio/')) { el=ce('audio','wa-audio'); el.controls=true; el.preload='metadata'; el.src=f.url; }
      else if(f.type.startsWith('video/')) { el=ce('video','wa-video'); el.controls=true; el.preload='metadata'; el.src=f.url; }
      else { el=ce('a','wa-doc'); el.href=f.url; el.download=f.name; el.append(icon('note',18),ce('span','wa-doc-name',f.name),ce('small','',fileSize(f.size))); }
      box.replaceChildren(el); keepBottom();
    }).catch(()=>{ text.textContent=`${MEDIA_LABEL[m.media_type]||'Media'} (gagal dimuat)`; });
    return box;
  }
  function docLink(meta,m) {
    const el=ce('a','wa-doc'); el.href=`${API}/crm/attachments/${meta.id}`; el.target='_blank'; el.rel='noopener';
    const size=ce('small','',m.media_type==='link'?`${fileSize(meta.byte_size)} · link unduhan`:fileSize(meta.byte_size));
    if(m.media_type==='link') el.title='Pelanggan menerima link unduhan (berlaku 7 hari) — WhatsApp tidak menerima file jenis ini.';
    el.append(icon('note',18),ce('span','wa-doc-name',meta.filename),size);
    el.addEventListener('click',e=>{ e.preventDefault(); size.textContent='Mengunduh…';
      mediaBlob(meta.id).then(f=>{ const a=ce('a'); a.href=f.url; a.download=f.name||meta.filename; document.body.append(a); a.click(); a.remove(); })
        .catch(()=>notice('File gagal diunduh',true))
        .finally(()=>{ size.textContent=m.media_type==='link'?`${fileSize(meta.byte_size)} · link unduhan`:fileSize(meta.byte_size); }); });
    return el;
  }
  function mediaDialog(f,m) {
    const box=ce('div','media-view'), img=ce('img'); img.src=f.url; img.alt=MEDIA_LABEL[m.media_type]||'Gambar'; box.append(img);
    if(m.body) box.append(ce('p','media-caption',m.body));
    const dl=ce('a','btn btn-ghost','Unduh'); dl.href=f.url; dl.download=f.name;
    dialog(MEDIA_LABEL[m.media_type]||'Gambar',box,[dl,button('Tutup',closeDialog,'primary')]);
    $('dialog').querySelector('.dialog-shell').classList.add('wide');
  }
  // ── Emoji ──────────────────────────────────────────────────────────────
  const EMOJI=['😊','😁','😂','🤣','😅','🙂','😉','😍','🥰','😘','🤗','🤔','😮','😢','😭','😎','🙏','👍','👌','👏','🙌','💪','🤝','👋','❤️','🔥','✨','⭐','🎉','✅','❌','⚠️','📦','🚚','📍','📞','⏰','📅','📝','✏️','📄','🧾','💰','💳','🖼️','💡','🛠️','🏪'];
  function emojiPicker(input,onInsert) {
    const el=ce('div','wa-emoji'); el.hidden=true; el.setAttribute('role','dialog'); el.setAttribute('aria-label','Pilih emoji');
    EMOJI.forEach(e=>{ const b=ce('button','',e); b.type='button'; b.setAttribute('aria-label',`Sisipkan ${e}`);
      b.addEventListener('mousedown',ev=>ev.preventDefault());
      b.addEventListener('click',()=>{ const s=input.selectionStart??input.value.length, end=input.selectionEnd??s; input.setRangeText(e,s,end,'end'); onInsert(); input.focus(); });
      el.append(b); });
    const outside=(ev)=>{ if(!el.contains(ev.target) && !ev.target.closest?.('.wa-emoji-btn')) close(); };
    function close() { el.hidden=true; document.removeEventListener('mousedown',outside); }
    function toggle() { if(!el.hidden) return close(); el.hidden=false; document.addEventListener('mousedown',outside); }
    el.addEventListener('keydown',ev=>{ if(ev.key==='Escape'){ ev.preventDefault(); ev.stopPropagation(); close(); input.focus(); } });
    return { el, toggle, close };
  }
  // ── Lampiran yang akan dikirim (balas) ─────────────────────────────────
  function stageFile(file) {
    if(!state.chat || !file) return;
    if(file.size<1 || file.size>10485760) return notice('Lampiran harus 1–10 MB.',true);
    if(state.chat.staged?.url) URL.revokeObjectURL(state.chat.staged.url);
    state.chat.staged={ file, url:/^image\/(jpeg|png|webp|gif)$/.test(file.type)?URL.createObjectURL(file):null, uploadedId:null, link:sentAsLink(file) };
    state.chat.composerMode='reply';
    const old=$('conversation-detail').querySelector('.wa-composer'); if(old) { const fresh=composerBar(state.chat.id); old.replaceWith(fresh); fresh.querySelector('textarea')?.focus(); }
  }
  function threadItems(data) {
    const frag=document.createDocumentFragment();
    const system=ce('div','wa-system'); system.append(icon('note',14),ce('span','','Catatan internal hanya terlihat oleh tim Lacos, tidak dikirim ke pelanggan.')); frag.append(system);
    if(data.hasMore) { const more=button('Muat pesan lebih lama',()=>action(()=>loadOlder(more))); more.classList.add('wa-load-older'); frag.prepend(more); }
    const items=[...data.messages.map(m=>({type:'msg',at:m.created_at,m})),...data.notes.map(n=>({type:'note',at:n.created_at,n}))].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    if(!items.length) { frag.append(ce('div','wa-empty-thread','Belum ada pesan di percakapan ini.')); return frag; }
    let lastDay='', prev=null;
    for(const item of items) {
      const day=dayKey(new Date(item.at));
      if(day!==lastDay){ frag.append(ce('div','wa-day',relativeDay(item.at))); lastDay=day; prev=null; }
      if(item.type==='note'){
        const note=ce('div','wa-note'); note.dataset.itemId=item.n.id; note.append(ce('span','wa-note-head',`Catatan internal · ${item.n.author?.nama||'Tim'}`),noteBody(item.n),ce('time','',clock(item.at)));
        frag.append(note); prev=null; continue;
      }
      const m=item.m, out=m.direction==='outbound';
      const grouped=prev && prev.direction===m.direction; // prev resets on a new day or a note
      const wrap=ce('div',`wa-msg ${out?'out':'in'}${grouped?'':' tail'}`); wrap.dataset.itemId=m.id;
      const sticker=m.kind==='media' && m.media_type==='sticker';
      const bubble=ce('div',`wa-bubble${m.kind==='media'?' has-media':''}${sticker?' sticker':''}`); const body=ce('span','wa-text',m.body ?? (m.kind==='media'?'':'Pesan'));
      if(m.kind==='media') bubble.append(mediaView(m));
      // Diketik di WA Business HP kantor (echo Dualhook), bukan dari CRM.
      const fromPhone=out && m.via==='wa_app';
      body.append(ce('span',`wa-spacer${out?' out':''}${fromPhone?' phone':''}${m.kind==='template'?' template':''}`));
      const meta=ce('span','wa-meta'); if(fromPhone){ const v=ce('span','wa-via','HP'); v.title='Dikirim dari WA Business HP kantor'; meta.append(v); }
      if(m.kind==='template'){ const v=ce('span','wa-via','Template'); v.title='Template WhatsApp yang disetujui Meta (berbayar)'; meta.append(v); }
      meta.append(ce('time','',clock(m.created_at))); if(out){ const t=ticks(m.status,m); if(t) meta.append(t); }
      bubble.append(body,meta); wrap.append(bubble); frag.append(wrap); prev=m;
    }
    return frag;
  }
  // Isi catatan; "@Nama" yang benar-benar di-mention (id di n.mentions) disorot.
  // Hanya text node + span: isi catatan tidak pernah lewat innerHTML.
  function noteBody(n) {
    const p=ce('p'), body=String(n.body||'');
    const names=(n.mentions||[]).map(id=>state.users.find(u=>u.id===id)?.nama).filter(Boolean).sort((a,b)=>b.length-a.length);
    if(!names.length) { p.textContent=body; return p; }
    const re=new RegExp(`@(${names.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})`,'g');
    let last=0;
    for(const m of body.matchAll(re)) { p.append(document.createTextNode(body.slice(last,m.index)),ce('span','wa-mention',m[0])); last=m.index+m[0].length; }
    p.append(document.createTextNode(body.slice(last))); return p;
  }
  // Picker "@" di mode catatan, pola sama dengan quickReplyPicker. Id yang dipilih
  // disimpan di state.chat.mentions (nama → id), tidak di-parse dari teks.
  function mentionPicker(input,onInsert) {
    const el=ce('div','wa-qr'); el.hidden=true; el.setAttribute('role','listbox'); el.setAttribute('aria-label','Sebut rekan');
    let matches=[], index=0, token=null;
    const close=()=>{ el.hidden=true; token=null; input.removeAttribute('aria-activedescendant'); };
    // Nama boleh berspasi ("Sari CS"); spasi di akhir atau ganda = selesai menyebut.
    const tokenAtCaret=()=>{ const before=input.value.slice(0,input.selectionStart); const m=before.match(/(^|\s)@([\p{L}\p{N} ._-]{0,30})$/u); return m && !/\s{2}|\s$/.test(m[2]) ? {start:before.length-m[2].length-1,query:m[2].toLowerCase()} : null; };
    function insert(u) {
      const text=`@${u.nama} `, end=input.selectionStart;
      input.value=input.value.slice(0,token.start)+text+input.value.slice(end);
      (state.chat.mentions||=new Map()).set(u.nama,u.id);
      const caret=token.start+text.length; input.setSelectionRange(caret,caret); close(); onInsert(); input.focus();
    }
    function render() {
      el.replaceChildren();
      matches.forEach((u,i)=>{
        const opt=ce('div',`wa-qr-item${i===index?' active':''}`); opt.id=`mn-${u.id}`; opt.setAttribute('role','option'); opt.setAttribute('aria-selected',String(i===index));
        opt.append(ce('strong','',`@${u.nama}`)); opt.addEventListener('mousedown',e=>{ e.preventDefault(); insert(u); }); el.append(opt);
      });
      input.setAttribute('aria-activedescendant',`mn-${matches[index].id}`);
    }
    function update() {
      token=tokenAtCaret(); if(!token) return close();
      matches=(state.users||[]).filter(u=>u.id!==state.user.id && u.nama.toLowerCase().includes(token.query)).slice(0,6);
      // Tidak ada yang cocok = orang sedang menulis biasa sesudah "@": jangan ganggu.
      if(!matches.length) return close();
      index=0; el.hidden=false; render();
    }
    function handleKey(e) {
      if(el.hidden) return false;
      if(e.key==='Escape') { e.preventDefault(); e.stopPropagation(); close(); return true; }
      if(!matches.length) return false;
      if(e.key==='ArrowDown'||e.key==='ArrowUp') { e.preventDefault(); index=(index+(e.key==='ArrowDown'?1:matches.length-1))%matches.length; render(); return true; }
      if((e.key==='Enter'&&!e.shiftKey)||e.key==='Tab') { e.preventDefault(); insert(matches[index]); return true; }
      return false;
    }
    return { el, update, handleKey, close };
  }
  // Hanya mention yang teks "@Nama"-nya masih ada di catatan yang dikirim.
  const mentionIds=(text)=>[...(state.chat?.mentions||new Map())].filter(([name])=>text.includes(`@${name}`)).map(([,id])=>id);
  function composerBar(id) {
    const bar=ce('footer','wa-composer');
    if(!allowed('crm:inbox_manage')) { bar.classList.add('locked'); bar.append(ce('p','wa-composer-note','Membalas atau menulis catatan butuh izin kelola Inbox.')); return bar; }
    const mode=state.chat.composerMode;
    const modes=ce('div','wa-modes'); modes.setAttribute('role','group'); modes.setAttribute('aria-label','Jenis pesan');
    for(const [value,label] of [['reply','Balas'],['note','Catatan internal']]) {
      const b=ce('button',`wa-mode${mode===value?' active':''}`,label); b.type='button'; b.setAttribute('aria-pressed',String(mode===value));
      if(value==='reply' && !canReply(chatPhone())) { b.disabled=true; b.title=chatReply()?.reason||'Kanal WhatsApp belum terhubung'; }
      b.addEventListener('click',()=>{ state.chat.composerMode=value; const fresh=composerBar(id); bar.replaceWith(fresh); fresh.querySelector('textarea')?.focus(); });
      modes.append(b);
    }
    const row=ce('div',`wa-composer-row${mode==='note'?' note':''}`);
    const input=ce('textarea'); input.rows=1; input.placeholder=mode==='note'?'Tulis catatan internal · / untuk balasan cepat':'Ketik pesan · / untuk balasan cepat';
    input.setAttribute('aria-label',mode==='note'?'Catatan internal':'Pesan WhatsApp');
    const grow=()=>{ input.style.height='auto'; input.style.height=`${Math.min(input.scrollHeight,140)}px`; };
    // Draft lives in state so a re-render (poll, assignee change) never eats what is being typed.
    input.value=state.chat.draft||''; requestAnimationFrame(grow);
    const quick=quickReplyPicker(input,()=>{ state.chat.draft=input.value; grow(); });
    const mention=mode==='note' && collabOn() ? mentionPicker(input,()=>{ state.chat.draft=input.value; grow(); }) : null;
    if(mention) input.placeholder='Tulis catatan internal · / balasan cepat · @ sebut rekan';
    input.addEventListener('input',()=>{ state.chat.draft=input.value; grow(); quick.update(); mention?.update(); });
    const send=ce('button','wa-send'); send.type='button'; send.append(icon(mode==='note'?'note':'send')); send.setAttribute('aria-label',mode==='note'?'Simpan catatan':'Kirim'); send.title=send.getAttribute('aria-label');
    const emoji=emojiPicker(input,()=>{ state.chat.draft=input.value; grow(); });
    const emojiBtn=iconButton('smile','Emoji',()=>emoji.toggle(),'wa-emoji-btn');
    // Lampiran hanya untuk balasan ke chat yang memang bisa dibalas.
    const canAttach=mode==='reply' && canReply(chatPhone());
    const staged=canAttach ? state.chat.staged : null;
    let picker=null, stagedEl=null;
    if(canAttach) {
      picker=ce('input'); picker.type='file'; picker.hidden=true;
      picker.addEventListener('change',()=>{ stageFile(picker.files?.[0]); picker.value=''; });
      input.addEventListener('paste',e=>{ const f=[...(e.clipboardData?.files||[])][0]; if(f){ e.preventDefault(); stageFile(f); } });
      if(staged) {
        stagedEl=ce('div','wa-staged');
        if(staged.url) { const img=ce('img'); img.src=staged.url; img.alt=''; stagedEl.append(img); } else stagedEl.append(icon('note',22));
        const size=ce('small','',staged.link?`${fileSize(staged.file.size)} · dikirim sebagai link unduhan`:fileSize(staged.file.size));
        if(staged.link) size.title='WhatsApp tidak menerima file jenis ini. Pelanggan menerima pesan berisi link unduhan yang berlaku 7 hari.';
        stagedEl.append(ce('span','wa-staged-name',staged.file.name),size,
          iconButton('close','Batalkan lampiran',()=>{ if(staged.url) URL.revokeObjectURL(staged.url); state.chat.staged=null; const fresh=composerBar(id); bar.replaceWith(fresh); fresh.querySelector('textarea')?.focus(); }));
        input.placeholder='Tambahkan keterangan (opsional)';
      }
    }
    const submit=async()=>{
      const text=input.value.trim(); if((!text && !staged) || send.disabled) return;
      send.disabled=true; input.disabled=true;
      try {
        if(mode==='note') { const mentions=mention?mentionIds(text):[]; await post(`/crm/conversations/${id}/notes`,{body:text,...(mentions.length?{mentions}:{})}); state.chat.mentions=new Map(); }
        else if(staged) {
          // Unggah sekali; kalau kirim gagal, coba lagi memakai lampiran yang sama.
          if(!staged.uploadedId) { const form=new FormData(); form.append('file',staged.file); staged.uploadedId=(await api(`/crm/conversations/${id}/attachments`,{method:'POST',body:form})).id; }
          await post(`/crm/conversations/${id}/send`,{body:text,attachment_id:staged.uploadedId});
          if(staged.url) URL.revokeObjectURL(staged.url); state.chat.staged=null;
        }
        else await post(`/crm/conversations/${id}/send`,{body:text});
        input.value=''; state.chat.draft=''; await refreshChat(true);
        if(staged && !state.chat.staged) { const fresh=composerBar(id); bar.replaceWith(fresh); fresh.querySelector('textarea')?.focus(); }
      } catch(e) {
        notice(e.message,true);
        // Kirim yang hasilnya belum pasti tetap tercatat (Gagal) — tampilkan di thread.
        if(mode==='reply') refreshChat(true).catch(()=>{});
      }
      finally { send.disabled=false; input.disabled=false; grow(); input.focus(); }
    };
    send.addEventListener('click',submit);
    // WhatsApp Web: Enter mengirim, Shift+Enter baris baru.
    input.addEventListener('keydown',e=>{ if(quick.handleKey(e) || mention?.handleKey(e)) return; if(e.key==='Escape' && !emoji.el.hidden){ e.preventDefault(); e.stopPropagation(); emoji.close(); return; } if(e.key==='Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); submit(); } });
    input.addEventListener('blur',()=>setTimeout(()=>{ quick.close(); mention?.close(); },150));
    row.append(emojiBtn,...(canAttach?[iconButton('clip','Lampirkan file',()=>picker.click(),'wa-attach'),picker]:[]),input,send);
    bar.append(quick.el,...(mention?[mention.el]:[]),emoji.el,modes,...(stagedEl?[stagedEl]:[]),row);
    bar.append(...composerNoteEls(id));
    return bar;
  }
  // Di luar jendela 24 jam: jalan keluarnya template yang disetujui Meta (berbayar) — atau balas dari
  // WA Business di HP kantor (gratis, tidak terikat 24 jam). Mode uji: tombol juga ada di dalam jendela.
  function composerNoteEls(id) {
    const r=chatReply(), phone=chatPhone();
    const closed=officialVia(r?.via) && !r.open, testMode=state.health?.templates?.mode==='test';
    if(!templateOn(phone) || (!closed && !testMode)) { const note=composerNote(); return note?[ce('p','wa-composer-note',note)]:[]; }
    const box=ce('div','wa-template-cta');
    if(closed) box.append(ce('p','wa-composer-note',/24 jam/.test(r.reason||'')
      ? 'Sudah lewat 24 jam sejak pesan terakhir pelanggan. Dari CRM, WhatsApp hanya mengizinkan template yang disetujui Meta.'
      : r.reason||'Chat ini belum bisa dibalas biasa dari CRM.'));
    const send=ce('button','btn btn-acc wa-template-btn'); send.type='button'; send.id='wa-template-btn';
    send.append(icon('send',16),document.createTextNode(testMode?'Kirim template (uji)':'Kirim template'));
    send.addEventListener('click',()=>waTemplateDialog(id));
    box.append(send,ce('p','wa-composer-note',closed?'Atau balas dari WA Business di HP kantor — gratis dan tidak terikat 24 jam.':'Mode uji: hanya untuk nomor uji tim.'));
    return [box];
  }
  // Pilih template → isi variabel → pratinjau (+ perkiraan biaya) → kirim. Semua teks lewat textContent.
  const TPL_VAR=/\{\{\s*([a-z_][a-z0-9_]*|\d{1,2})\s*\}\}/g;
  async function waTemplateDialog(id, refresh=false) {
    const box=ce('div','tpl-dialog'); box.append(ce('p','muted','Memuat template…'));
    let chosen=null;   // { t, inputs: Map(kunci variabel → input) }
    const sendBtn=button('Kirim template',async()=>{
      if(!chosen) return;
      const params=Object.fromEntries([...chosen.inputs].map(([k,i])=>[k,i.value.trim()]));
      try {
        await post(`/crm/conversations/${id}/template`,{template_id:chosen.t.id,params});
        closeDialog(); notice('Template terkirim'); await refreshChat(true);
      } catch(e) { notice(e.message,true); refreshChat(true).catch(()=>{}); }
    },'primary');
    sendBtn.id='tpl-send'; sendBtn.hidden=true;
    dialog('Kirim template WhatsApp',box,[button('Batal',closeDialog),sendBtn]);
    let data;
    try { data=await api(`/crm/conversations/${id}/templates${refresh?'?refresh=1':''}`); }
    catch(e) { box.replaceChildren(ce('p','warning',e.message)); return; }
    if(state.chat?.id!==id || !$('dialog').open) return;
    const cost=data.cost||state.health?.templates?.cost||{};
    const label=(t)=>t.wa_name.replace(/_/g,' ');
    const badge=(t)=>ce('span',`badge ${t.category==='marketing'?'disconnected':'neutral'}`,templateCategories[t.category]||t.category||'?');
    const firstName=()=>{ const n=state.chat?.contact?.name; return n && !/^\d+$/.test(n) ? n.split(/\s+/)[0] : ''; };
    const reload=()=>button('Muat ulang dari WhatsApp',()=>waTemplateDialog(id,true));
    function list() {
      chosen=null; sendBtn.hidden=true; box.replaceChildren();
      if(data.sync_error) box.append(ce('p','warning',`Daftar template belum bisa diperbarui dari WhatsApp (${data.sync_error}). Yang tampil = daftar terakhir.`));
      if(data.window?.blocks) { box.append(ce('p','warning','Jendela balas 24 jam masih terbuka — balas biasa saja (gratis). Template hanya untuk chat yang sudah lewat 24 jam.')); return; }
      if(!data.templates.length) {
        box.append(ce('p','','Belum ada template yang disetujui Meta.'),
          ce('p','muted','Template dibuat dan diajukan di dashboard Dualhook (menu Templates) atau WhatsApp Manager. Setelah disetujui Meta, template muncul di sini.'),reload());
        return;
      }
      box.append(ce('p','muted','Pilih template yang sudah disetujui Meta.'));
      const ul=ce('div','tpl-list');
      for(const t of data.templates) {
        const item=ce('button','tpl-item'); item.type='button'; item.dataset.template=t.wa_name; item.disabled=!t.sendable;
        const head=ce('span','tpl-item-head'); head.append(ce('strong','',label(t)),badge(t));
        if(t.language!=='id') head.append(ce('span','badge neutral',t.language));
        item.append(head,ce('span','tpl-item-body',[t.header,t.body].filter(Boolean).join(' · ')));
        if(t.why) item.append(ce('small','warning',t.why));
        item.addEventListener('click',()=>form(t));
        ul.append(item);
      }
      box.append(ul,reload());
    }
    function form(t) {
      box.replaceChildren();
      const back=ce('button','link-button','‹ Pilih template lain'); back.type='button'; back.addEventListener('click',list);
      const head=ce('div','tpl-item-head'); head.append(ce('strong','',label(t)),badge(t));
      box.append(back,head);
      const inputs=new Map();
      for(const p of t.params) {
        const f=field(p.label,'text',/^body\.(nama|name|nama_pelanggan|customer_name)$/.test(p.key)?firstName():'');
        f.input.maxLength=p.max; f.input.dataset.param=p.key; if(p.example) f.input.placeholder=`contoh: ${p.example}`;
        f.input.addEventListener('input',render); inputs.set(p.key,f.input); box.append(f.wrap);
        if(p.prefix) box.append(ce('small','muted tpl-hint',`Ditambahkan di belakang ${p.prefix}`));
      }
      const preview=ce('div','tpl-preview'); preview.setAttribute('aria-label','Pratinjau pesan');
      const each=Number(cost[t.category]), kind=(templateCategories[t.category]||'').toLowerCase();
      box.append(ce('p','muted','Yang diterima pelanggan:'),preview,
        ce('p','tpl-cost',`Berbayar: template ${kind} ± ${Number.isFinite(each)?rupiah(each):'—'} per pesan terkirim, ditagih Meta ke akun WhatsApp kantor. ${cost.note||''}`.trim()));
      if(data.mode==='test') box.append(ce('p','muted','Mode uji: hanya bisa dikirim ke nomor uji tim.'));
      const fill=(text,part)=>String(text||'').replace(TPL_VAR,(m,n)=>inputs.get(`${part}.${n}`)?.value.trim()||m);
      function render() {
        preview.replaceChildren();
        if(t.header) preview.append(ce('strong','tpl-preview-head',fill(t.header,'header')));
        preview.append(ce('span','tpl-preview-body',fill(t.body,'body')));
        if(t.footer) preview.append(ce('small','tpl-preview-foot',t.footer));
        if(t.buttons?.length) { const b=ce('span','tpl-preview-buttons'); t.buttons.forEach(x=>b.append(ce('span','',x))); preview.append(b); }
        sendBtn.disabled=[...inputs.values()].some(i=>!i.value.trim());
      }
      chosen={ t, inputs }; sendBtn.hidden=false; render();
      inputs.values().next().value?.focus();
    }
    list();
  }
  // Keterangan di bawah composer: jalur uji, jendela 24 jam (WABA), atau kanal mati.
  function composerNote() {
    const r=chatReply(), qr='Nomor uji: balasan dikirim lewat Kirimi QR (jalur tidak resmi, khusus pengembangan).';
    if(r?.via==='kirimi_qr') return qr;
    if(officialVia(r?.via)) {
      if(!r.open) return r.reason||'Chat ini belum bisa dibalas dari CRM.';
      const until=Date.parse(r.until), left=until-Date.now();
      // Diingatkan saat sisa < 3 jam; sebelumnya tidak perlu mengganggu.
      if(Number.isFinite(left) && left<3*3600e3) return `Jendela balas 24 jam tutup ${dayKey(new Date(until))===dayKey(new Date())?'':'besok '}pukul ${clock(until)}. Sesudahnya balas dari WA Business di HP.`;
      return '';
    }
    if(channelReady()) return '';
    return testNumber(chatPhone()) ? qr : 'Kanal WhatsApp belum terhubung. Balas pelanggan lewat aplikasi WhatsApp; catat hasilnya di sini.';
  }
  // ── Balasan cepat: ketik "/pintasan" di composer, seperti WhatsApp Business ──
  function quickReplyPicker(input,onInsert) {
    const el=ce('div','wa-qr'); el.hidden=true; el.setAttribute('role','listbox'); el.setAttribute('aria-label','Balasan cepat');
    let matches=[], index=0, token=null;
    const close=()=>{ el.hidden=true; token=null; input.removeAttribute('aria-activedescendant'); };
    const tokenAtCaret=()=>{ const before=input.value.slice(0,input.selectionStart); const m=before.match(/(^|\s)\/([a-z0-9_-]*)$/i); return m?{start:before.length-m[2].length-1,query:m[2].toLowerCase()}:null; };
    const firstName=()=>{ const name=state.chat?.contact?.name; return name && !/^\d+$/.test(name) ? name.split(/\s+/)[0] : ''; };
    function insert(item) {
      const text=item.body.replaceAll('{nama}',firstName()).replace(/ {2,}/g,' ');
      const end=input.selectionStart;
      input.value=input.value.slice(0,token.start)+text+input.value.slice(end);
      const caret=token.start+text.length; input.setSelectionRange(caret,caret); close(); onInsert(); input.focus();
    }
    function render() {
      el.replaceChildren();
      const {available,items}=state.quickReplies;
      if(available===false) { el.append(ce('p','wa-qr-empty','Balasan cepat aktif setelah migrasi database diterapkan.')); return; }
      if(!matches.length) {
        const empty=ce('div','wa-qr-empty'); empty.append(ce('span','',items.length?`Tidak ada pintasan “/${token.query}”.`:'Belum ada balasan cepat.'));
        if(allowed('crm:inbox_manage')) { const manage=ce('button','link-button','Kelola balasan cepat'); manage.type='button'; manage.addEventListener('mousedown',e=>{ e.preventDefault(); close(); quickReplyManager(); }); empty.append(manage); }
        el.append(empty); return;
      }
      matches.forEach((item,i)=>{
        const opt=ce('div',`wa-qr-item${i===index?' active':''}`); opt.id=`qr-${item.id}`; opt.setAttribute('role','option'); opt.setAttribute('aria-selected',String(i===index));
        opt.append(ce('strong','',`/${item.shortcut}`),ce('span','',item.body.replaceAll('{nama}',firstName()||'{nama}')));
        opt.addEventListener('mousedown',e=>{ e.preventDefault(); insert(item); });
        el.append(opt);
      });
      input.setAttribute('aria-activedescendant',`qr-${matches[index].id}`);
      el.querySelector('.active')?.scrollIntoView({block:'nearest'});
    }
    function update() {
      token=tokenAtCaret(); if(!token) return close();
      const q=token.query, items=state.quickReplies.items||[];
      matches=[...items.filter(x=>x.shortcut.startsWith(q)),...items.filter(x=>!x.shortcut.startsWith(q)&&(x.shortcut.includes(q)||x.body.toLowerCase().includes(q)))].slice(0,8);
      index=0; el.hidden=false; render();
    }
    function handleKey(e) {
      if(el.hidden) return false;
      if(e.key==='Escape') { e.preventDefault(); e.stopPropagation(); close(); return true; }
      if(!matches.length) return false;
      if(e.key==='ArrowDown'||e.key==='ArrowUp') { e.preventDefault(); index=(index+(e.key==='ArrowDown'?1:matches.length-1))%matches.length; render(); return true; }
      if((e.key==='Enter'&&!e.shiftKey)||e.key==='Tab') { e.preventDefault(); insert(matches[index]); return true; }
      return false;
    }
    return { el, update, handleKey, close };
  }
  async function reloadQuickReplies() { state.quickReplies=await api('/crm/quick-replies').catch(()=>({available:false,items:[]})); }
  function quickReplyManager() {
    const box=ce('div','qr-manager'); const manage=allowed('crm:inbox_manage');
    const render=()=>{
      box.replaceChildren();
      const {available,items}=state.quickReplies;
      if(available===false) { box.append(ce('p','warning','Balasan cepat butuh migrasi database 20261008104009 yang belum diterapkan. Setelah diterapkan, fitur ini langsung aktif tanpa deploy ulang.')); return; }
      box.append(ce('p','muted','Ketik / di kolom pesan untuk memakai. Tulis {nama} untuk menyisipkan nama depan pelanggan.'));
      if(!items.length) box.append(ce('p','muted','Belum ada balasan cepat.'));
      items.forEach(item=>{
        const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',`/${item.shortcut}`),ce('small','qr-body',item.body)); row.append(main);
        if(manage) { const acts=ce('div','row-actions'); acts.append(button('Ubah',()=>editForm(item)),button('Hapus',()=>action(async()=>{ if(!confirm(`Hapus balasan cepat /${item.shortcut}?`)) return; await api(`/crm/quick-replies/${item.id}`,{method:'DELETE'}); await reloadQuickReplies(); render(); notice('Balasan cepat dihapus'); }),'danger')); row.append(acts); }
        box.append(row);
      });
      if(manage) box.append(editForm(null,true));
    };
    function editForm(item,inline=false) {
      const form=ce('div','qr-form'); const shortcut=field('Pintasan (tanpa /)','text',item?.shortcut||''), body=field('Isi balasan','textarea',item?.body||'');
      shortcut.input.placeholder='mis. harga, alamat, jam'; shortcut.input.maxLength=32;
      const save=button(item?'Simpan perubahan':'Tambah balasan cepat',()=>action(async()=>{
        const payload={shortcut:shortcut.input.value,body:body.input.value};
        if(item) await patch(`/crm/quick-replies/${item.id}`,payload); else await post('/crm/quick-replies',payload);
        await reloadQuickReplies(); render(); notice(item?'Balasan cepat diperbarui':'Balasan cepat ditambahkan');
      }),'primary');
      form.append(ce('h4','',item?`Ubah /${item.shortcut}`:'Tambah baru'),shortcut.wrap,body.wrap,save);
      if(!inline) { box.replaceChildren(form,button('Batal',render)); shortcut.input.focus(); }
      return form;
    }
    dialog('Balasan cepat',box,[button('Tutup',closeDialog)]);
    action(async()=>{ await reloadQuickReplies(); render(); });
  }
  async function refreshChat(forceBottom=false) {
    const chat=state.chat; if(!chat) return;
    const data=await api(`/crm/conversations/${chat.id}`);
    if(state.chat!==chat) return;
    // Dibandingkan per id pesan, bukan jumlah: halaman terbaru selalu ≤ 200 item,
    // jadi jumlahnya bisa tetap sama padahal ada pesan baru.
    // reply ikut dibandingkan: pesan masuk baru membuka lagi jendela 24 jam (composer berubah).
    const convChanged=JSON.stringify(data.conversation)!==JSON.stringify(chat.data.conversation) || JSON.stringify(data.reply??null)!==JSON.stringify(chat.data.reply??null);
    const {changed,inbound}=absorb(chat,data);
    chat.data=data;
    if(convChanged) { renderChat(); renderInfo(); }
    else if(changed || forceBottom) {
      const thread=$('wa-thread'); const nearBottom=!thread || thread.scrollHeight-thread.scrollTop-thread.clientHeight<80;
      if(thread){ const top=thread.scrollTop; thread.replaceChildren(threadItems(threadView(chat))); thread.scrollTop=nearBottom||forceBottom?thread.scrollHeight:top; }
    }
    if(inbound && document.visibilityState==='visible') markRead(chat.id);
  }
  // ── Triase di chat: status giliran + aksi tercepat (Ambil, Sudah dibalas) ──
  function triageBar(id) {
    if(!triageOn()) return null;
    const c=state.conversations.find(x=>x.id===id); if(!c || c.status!=='open') return null;
    const s=triage(c), manage=allowed('crm:inbox_manage'), bar=ce('div','wa-triage'), text=ce('p','wa-triage-text'), acts=ce('div','wa-triage-actions');
    if(s.awaiting) { text.append(`Menunggu balasan sejak ${timeLabel(c.waiting_since)}`); const b=slaBadge(c); if(b) text.append(' ',b);
      if(manage) acts.append(button(channelReady()?'Tandai sudah dibalas':'Sudah dibalas di HP',()=>action(()=>updateConversation(id,{handled:true},'Giliran ini ditandai sudah dibalas')),'primary')); }
    else if(s.snoozed) { text.append(`Ditunda sampai ${timeLabel(c.snoozed_until)}`); if(manage) acts.append(button('Batal tunda',()=>action(()=>updateConversation(id,{snoozed_until:null},'Tunda dibatalkan')))); }
    else if(s.waitingCustomer) { text.append(`Menunggu balasan pelanggan sejak ${timeLabel(c.waiting_customer_at)}`); if(manage) acts.append(button('Batalkan',()=>action(()=>updateConversation(id,{waiting_customer:false},'Tidak lagi menunggu pelanggan')))); }
    if(!c.assignee_id) { if(!text.childNodes.length) text.append('Belum ada penanggung jawab'); if(manage) acts.prepend(button('Ambil',()=>action(()=>claimConversation(id)))); }
    if(!text.childNodes.length) return null;
    bar.append(text,acts); return bar;
  }
  function refreshTriageBar() {
    if(!state.chat) return;
    const pane=$('conversation-detail'), old=pane.querySelector('.wa-triage'), fresh=triageBar(state.chat.id);
    if(old && fresh) old.replaceWith(fresh); else if(old) old.remove(); else if(fresh) pane.querySelector('.wa-chat-head')?.after(fresh);
  }
  async function updateConversation(id,body,message) { await patch(`/crm/conversations/${id}`,body); await refreshAfterEdit(); notice(message); }
  async function claimConversation(id) {
    try { await post(`/crm/conversations/${id}/claim`); notice('Chat ini sekarang milik Anda'); }
    finally { await refreshAfterEdit(); }   // 409: tampilkan siapa yang sudah mengambil
  }
  // submit(date) dipakai satu chat (PATCH) maupun aksi massal (POST bulk).
  function snoozeDialog(id,submit=async(d)=>{ await patch(`/crm/conversations/${id}`,{snoozed_until:d.toISOString()}); closeDialog(); await refreshAfterEdit(); notice(`Ditunda sampai ${fmtDate(d)}`); }) {
    const at=(days,h)=>{ const d=new Date(); d.setDate(d.getDate()+days); d.setHours(h,0,0,0); return d; };
    const monday=at(((8-new Date().getDay())%7)||7,9);
    const apply=async(d)=>{ if(!(d>new Date())) throw new Error('Pilih waktu di masa depan'); await submit(d); };
    const box=ce('div','snooze-dialog'), presets=ce('div','snooze-presets');
    for(const [label,d] of [['1 jam lagi',new Date(Date.now()+36e5)],['Besok 09.00',at(1,9)],['Senin 09.00',monday]]) { const b=button(label,()=>action(()=>apply(d))); b.append(ce('small','',fmtDate(d))); presets.append(b); }
    const custom=field('Atau pilih sendiri','datetime-local',localInput(new Date(Date.now()+3*36e5)));
    box.append(ce('p','muted','Chat disembunyikan dari "Perlu dibalas" sampai waktunya, lalu muncul lagi dan penanggung jawab diberi tahu. Pesan baru dari pelanggan langsung membangunkannya.'),presets,custom.wrap);
    dialog('Tunda chat',box,[button('Batal',closeDialog),button('Tunda',()=>action(()=>apply(new Date(custom.input.value))),'primary')]);
  }
  // ── Asisten AI (features.ai): ringkas, draf balasan, ekstrak pesanan ────────
  // Dari chat (conversationId) atau dari percakapan yang ditempel (null). Hasil
  // hanya ditampilkan lewat textContent; setiap aksi tetap diklik CS.
  const AI_TASK_BUTTONS=[['ringkas','Ringkas'],['balas','Draf balasan'],['ekstrak','Ekstrak pesanan']];
  function aiDialog(conversationId=null) {
    const box=ce('div','ai-panel'); let paste=null;
    if(!conversationId) {
      paste=field('Tempel percakapan WhatsApp','textarea'); paste.input.rows=7; paste.input.maxLength=20000;
      paste.input.placeholder='Salin chat dari WhatsApp di HP, lalu tempel di sini.';
      const count=ce('small','muted ai-count','0 / 20.000 karakter');
      paste.input.addEventListener('input',()=>{ count.textContent=`${paste.input.value.length.toLocaleString('id-ID')} / 20.000 karakter`; });
      box.append(paste.wrap,count);
    }
    const tasks=ce('div','ai-tasks'), out=ce('div','ai-result'); out.setAttribute('aria-live','polite');
    const buttons=AI_TASK_BUTTONS.map(([task,label])=>{
      const b=ce('button','btn btn-ghost',label); b.type='button'; b.dataset.task=task;
      b.addEventListener('click',async()=>{
        if(buttons.some(x=>x.disabled)) return;
        if(paste && paste.input.value.trim().length<20) { out.replaceChildren(ce('p','warning','Tempel percakapannya dulu (minimal 20 karakter).')); return; }
        buttons.forEach(x=>{ x.disabled=true; x.classList.toggle('active',x===b); });
        out.replaceChildren(ce('p','muted ai-wait','Menunggu AI… biasanya 10–30 detik.'));
        try { renderAiResult(out,await post('/crm/ai',{ task, ...(conversationId?{conversation_id:conversationId}:{text:paste.input.value}) }),conversationId); }
        catch(e) { out.replaceChildren(ce('p','warning',e.message)); }
        finally { buttons.forEach(x=>{ x.disabled=false; }); }
      });
      return b;
    });
    tasks.append(...buttons);
    box.append(tasks,out,ce('p','muted ai-foot','Dibuat AI (Claude) — periksa sebelum dipakai. Isi chat dikirim ke Anthropic untuk diproses.'));
    dialog(conversationId?'Asisten AI':'Asisten AI · tempel percakapan',box,[button('Tutup',closeDialog)]);
    $('dialog').querySelector('.dialog-shell').classList.add('wide');
  }
  const aiList=(items)=>{ const ul=ce('ul','ai-list'); items.forEach(t=>ul.append(ce('li','',t))); return ul; };
  function renderAiResult(out,r,conversationId) {
    const res=r.result, wrap=ce('div','ai-out'), acts=ce('div','ai-actions');
    const meta=[r.cached?'Dari cache — tidak ditagih lagi':null, r.fallback?`Dijawab model cadangan (${r.served_model})`:null, r.truncated?'Chat panjang: hanya bagian terakhir yang dibaca':null].filter(Boolean);
    if(meta.length) { const m=ce('div','ai-meta'); meta.forEach(t=>m.append(ce('span','wa-pill',t))); wrap.append(m); }
    if(r.task==='ringkas') {
      wrap.append(ce('p','ai-summary',res.ringkasan||'—'));
      if(res.kebutuhan.length) wrap.append(ce('h4','','Kebutuhan'),aiList(res.kebutuhan));
      if(res.langkah_berikut.length) wrap.append(ce('h4','','Langkah berikut'),aiList(res.langkah_berikut));
      if(conversationId) acts.append(button('Simpan sebagai catatan',()=>action(async()=>{
        const lines=[`Ringkasan AI: ${res.ringkasan}`, ...(res.kebutuhan.length?['Kebutuhan:',...res.kebutuhan.map(t=>`- ${t}`)]:[]), ...(res.langkah_berikut.length?['Langkah berikut:',...res.langkah_berikut.map(t=>`- ${t}`)]:[])];
        await post(`/crm/conversations/${conversationId}/notes`,{ body:lines.join('\n').slice(0,4000) });
        closeDialog(); notice('Ringkasan disimpan sebagai catatan internal'); if(state.chat?.id===conversationId) await refreshChat(true);
      }),'primary'));
    } else if(r.task==='balas') {
      const draft=ce('textarea','ai-draft'); draft.value=res.balasan; draft.rows=5; draft.setAttribute('aria-label','Draf balasan (boleh disunting)');
      wrap.append(draft);
      if(res.perlu_dicek.length) wrap.append(ce('p','warning','Cek dulu sebelum dikirim:'),aiList(res.perlu_dicek));
      if(res.dipakai.length) wrap.append(ce('p','muted',`Memakai balasan cepat: ${res.dipakai.map(s=>`/${s}`).join(', ')}`));
      acts.append(button('Salin',()=>action(async()=>{
        try { await navigator.clipboard.writeText(draft.value); } catch { draft.select(); document.execCommand('copy'); }
        notice('Draf disalin. Tempel di WhatsApp.');
      }),'primary'));
      // Selama kanal WA belum terhubung composer hanya menulis catatan internal — draf
      // untuk pelanggan tidak boleh masuk ke sana (akan tersimpan sebagai catatan).
      // Pengecualian: chat nomor uji Kirimi, yang memang bisa dibalas.
      if(conversationId && state.chat?.id===conversationId && canReply(chatPhone())) acts.append(button('Masukkan ke balasan',()=>{
        state.chat.composerMode='reply'; state.chat.draft=draft.value; closeDialog(); renderChat(); $('conversation-detail').querySelector('.wa-composer textarea')?.focus();
      }));
    } else {
      const head=[res.judul?`“${res.judul}”`:null, res.tenggat?`Tenggat ${fmtDay(res.tenggat)}`:null, res.lokasi?`Lokasi ${res.lokasi}`:null].filter(Boolean);
      if(head.length) wrap.append(ce('p','ai-summary',head.join(' · ')));
      const list=ce('div','ai-items');
      if(!res.items.length) list.append(ce('p','muted','Tidak ada barang yang bisa dikenali dari percakapan.'));
      res.items.forEach(it=>{
        const row=ce('div','ai-item'), main=ce('div','ai-item-main');
        main.append(ce('strong','',it.name),ce('small','',[it.from_catalog?'Katalog':'Kustom — isi harganya',it.detail].filter(Boolean).join(' · ')));
        row.append(main,ce('span','ai-item-price',`${Number(it.qty).toLocaleString('id-ID')} ${it.unit} × ${rupiah(it.unit_price)}`));
        list.append(row);
      });
      wrap.append(list,ce('p','ai-total',`Perkiraan total (harga katalog): ${rupiah(res.total)}`));
      if(res.items.some(it=>!it.from_catalog)) wrap.append(ce('p','muted','Item kustom berharga 0 — isi harganya di draft order.'));
      if(res.items.length && allowed('crm:pipeline_manage')) acts.append(button('Buat peluang + draft order',()=>action(async()=>{
        const phone=conversationId && state.chat?.id===conversationId ? state.chat.data.conversation.phone_norm : '';
        state.contacts=await api('/crm/contacts');
        opportunityDialog({ phone, title:res.judul, amount:res.total, source:conversationId?'whatsapp':undefined,
          items:res.items.map(it=>({ ...it, name:(it.detail?`${it.name} — ${it.detail}`:it.name).slice(0,200) })) });
      }),'primary'));
    }
    if(acts.childNodes.length) wrap.append(acts);
    out.replaceChildren(wrap);
  }
  $('ai-paste-btn').replaceChildren(icon('spark'));
  $('ai-paste-btn').addEventListener('click',()=>aiDialog(null));
  async function refreshAiFeature() {
    try { state.health=await api('/crm/health'); } catch { return; }
    $('ai-paste-btn').hidden=!aiOn();
    if(state.chat) renderChat();
  }
  const CHANNEL_STORE={ quarantine:'Belum diproses', 'pending/history':'Riwayat chat', 'pending/large':'Riwayat (potongan besar)',
    'pending/smb_app_state_sync':'Kontak HP kantor', 'pending/invalid':'ID WABA/nomor tidak cocok' };
  function channelSection(st) {
    const out=[ce('h4','','WhatsApp kantor (Dualhook)')];
    if(st.missing?.length) out.push(ce('p','warning',`Secret Worker belum lengkap: ${st.missing.join(', ')}.`));
    if(st.ids_match===false && st.seen) out.push(ce('p','warning',`Meta mengirim WABA ${st.seen.waba_id} / nomor ${st.seen.phone_number_id||'-'}, tidak sama dengan secret CRM_WABA_ID / CRM_PHONE_NUMBER_ID.`));
    const waiting=Object.entries(st.storage||{}).filter(([k,v])=>CHANNEL_STORE[k] && v.count>0);
    const line=ce('p','muted channel-store',waiting.length?waiting.map(([k,v])=>`${CHANNEL_STORE[k]}: ${v.count}`).join(' · '):'Tidak ada event yang menunggu.');
    out.push(line);
    if(waiting.length) out.push(button('Proses yang tersimpan',()=>action(async()=>{
      const total={done:0,failed:0,invalid:0};
      for(let i=0;i<40;i++) {
        const r=await post('/crm/channel/replay');
        for(const k of Object.keys(total)) total[k]+=Number(r?.[k])||0;
        line.textContent=`Diproses ${total.done}…`;
        if(!r?.more || (!r.done && !r.failed)) break;
      }
      line.textContent=`Selesai: ${total.done} diproses${total.failed?`, ${total.failed} gagal (dicoba lagi nanti)`:''}${total.invalid?`, ${total.invalid} dilewati`:''}.`;
      state.conversations=await api('/crm/conversations'); renderInbox();
    })));
    out.push(ce('p','muted','Riwayat chat ≤ 6 bulan dikirim Meta sekali saat nomor disambungkan; diimpor tanpa notifikasi, tanpa "belum dibaca", chat > 3 hari langsung Selesai.'));
    return out;
  }
  async function inboxSettingsDialog() {
    const data=await api('/crm/settings'); if(!data.available) throw new Error('Pengaturan Inbox belum tersedia: migrasi database belum diterapkan');
    const p=data.policy, box=ce('div','inbox-settings');
    const sla=field('Target balas (menit kerja)','number',String(p.sla_minutes)), warn=field('Peringatan setelah (menit kerja)','number',String(p.warn_minutes));
    const start=field('Jam mulai','time',p.work_start), end=field('Jam selesai','time',p.work_end);
    const days=field('Hari kerja','select',String(p.workdays_per_week),[['5','Senin–Jumat'],['6','Senin–Sabtu'],['7','Setiap hari']]);
    [sla,warn].forEach(f=>{ f.input.min='1'; f.input.step='1'; }); warn.input.min='0';
    const grid=ce('div','inbox-settings-grid'); grid.append(sla.wrap,warn.wrap,start.wrap,end.wrap,days.wrap);
    const check=(label,checked)=>{ const w=ce('label','check-field'), i=ce('input'); i.type='checkbox'; i.checked=checked; w.append(i,ce('span','',label)); return {wrap:w,input:i}; };
    const auto=check('Bagikan chat baru otomatis: pemilik peluang dulu, lalu bergilir',p.auto_assign);
    const enabled=new Set(data.members.filter(m=>m.enabled).map(m=>m.user_id));
    const members=data.users.map(u=>({ id:u.id, ...check(u.nama,enabled.has(u.id)) }));
    const memberBox=ce('div','inbox-members'); members.forEach(m=>memberBox.append(m.wrap));
    if(!members.length) memberBox.append(ce('p','muted','Belum ada pengguna dengan izin kelola Inbox.'));
    const reset=check('Mulai hitung SLA dari sekarang (misalnya sesudah impor riwayat chat)',false);
    box.append(ce('h4','','Jam kerja & SLA'),grid,ce('p','muted','Hari libur mengikuti kalender perusahaan di HR. Pesan di luar jam kerja mulai dihitung saat jam kerja berikutnya.'),
      ce('h4','','Pembagian chat'),auto.wrap,ce('p','muted','Ikut pembagian bergilir:'),memberBox,
      ce('h4','','Mulai hitung'),ce('p','muted',p.sla_since?`SLA dihitung untuk pesan sejak ${fmtDate(p.sla_since)}.`:'SLA dihitung untuk semua pesan.'),reset.wrap);
    // Asisten AI: hanya kalau Worker sudah mengenalnya (ai_key ada di respons).
    const aiSection='ai_key' in data;
    const aiSwitch=check('Asisten AI (Claude): ringkasan, draf balasan, dan ekstrak pesanan',Boolean(p.ai_enabled));
    const aiLimit=field('Batas panggilan per hari (seluruh tim)','number',String(p.ai_daily_limit??100)); aiLimit.input.min='1'; aiLimit.input.max='1000'; aiLimit.input.step='1';
    if(aiSection) {
      const u=data.ai_usage, usd=(n)=>`US$${Number(n||0).toLocaleString('id-ID',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
      box.append(ce('h4','','Asisten AI'),aiSwitch.wrap,aiLimit.wrap,
        ...(data.ai_key?[]:[ce('p','warning','Kunci API belum dipasang di Worker (secret CRM_ANTHROPIC_API_KEY). Asisten tetap mati sampai kunci dipasang.')]),
        ...(u?[ce('p','muted ai-usage',`Hari ini ${u.today_calls} panggilan · ±${usd(u.today_cost_usd)}. Bulan ini ${u.month_calls} panggilan · ±${usd(u.month_cost_usd)}.`)]:[]),
        ce('p','muted','Isi chat yang diproses dikirim ke Anthropic. Batas per orang: 30 panggilan per jam. Hasil yang sama tidak ditagih dua kali.'));
    }
    // Nomor kantor lewat Dualhook: status kanal + proses event yang tersimpan (riwayat 6 bulan,
    // potongan besar, event yang dulu id-nya tidak cocok). Admin saja; Worker menolak selain itu.
    if(state.health?.provider==='dualhook' && state.user?.role==='admin') {
      const st=await api('/crm/channel/status').catch(()=>null);
      if(st) box.append(...channelSection(st));
    }
    dialog('Pengaturan Inbox',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{
      await patch('/crm/settings',{ sla_minutes:Number(sla.input.value), warn_minutes:Number(warn.input.value), work_start:start.input.value, work_end:end.input.value,
        workdays_per_week:Number(days.input.value), auto_assign:auto.input.checked, members:members.filter(m=>m.input.checked).map(m=>m.id), ...(reset.input.checked?{reset_sla_since:true}:{}),
        ...(aiSection?{ ai_enabled:aiSwitch.input.checked, ai_daily_limit:Number(aiLimit.input.value) }:{}) });
      closeDialog(); notice('Pengaturan Inbox disimpan'); state.conversations=await api('/crm/conversations'); renderInbox(); refreshTriageBar();
      if(aiSection) await refreshAiFeature();
    }),'primary')]);
  }
  // Chat terbuka disegarkan tiap 4 detik, daftar chat tiap 8 detik (dulu keduanya 20 detik —
  // pesan baru terasa "delay"). Hanya saat Inbox terlihat; kembali ke tab = langsung segarkan.
  let inboxTick=0;
  function pollInbox() {
    if(state.page!=='inbox' || document.visibilityState!=='visible') return;
    if(inboxTick%2===0) loadAvatars();
    if(inboxTick++%2===0) api('/crm/conversations').then(rows=>{ state.conversations=rows; if(state.chat){ const c=rows.find(x=>x.id===state.chat.id); if(c) c.unread=0; } renderInbox(); refreshTriageBar(); }).catch(()=>{});
    refreshChat().catch(()=>{});
  }
  function startInboxPoll() {
    if(inboxPoll) return;
    inboxPoll=setInterval(pollInbox,4000);
  }
  document.addEventListener('visibilitychange',()=>{ if(inboxPoll && document.visibilityState==='visible') { inboxTick=0; pollInbox(); } });
  function stopInboxPoll() { clearInterval(inboxPoll); inboxPoll=null; }

  function setInfo(open) { state.infoOpen=open; renderInfo(); $('conversation-detail').querySelector('.wa-chat-head .wa-icon-btn:last-child')?.classList.toggle('active',open); }
  // Di bawah 1280px info kontak menutupi chat (layar penuh) → lapisan sendiri.
  const infoCovers=()=>!window.matchMedia?.('(min-width:1280px)').matches;
  function toggleInfo(force) {
    const open=force ?? !state.infoOpen;
    if(open===state.infoOpen) return;
    if(open) { setInfo(true); if(infoCovers()) pushLayer('info',()=>setInfo(false)); }
    else if(!dismiss('info')) setInfo(false);
  }
  function infoSection(title,...children) { const s=ce('section','wa-info-section'); s.append(ce('h4','',title),...children); return s; }
  function renderInfo() {
    const panel=$('conversation-info');
    $('wa').classList.toggle('info-open',Boolean(state.chat && state.infoOpen));
    panel.hidden=!(state.chat && state.infoOpen);
    if(panel.hidden) return panel.replaceChildren();
    const {id,data,contact}=state.chat, conv=data.conversation, manage=allowed('crm:inbox_manage');
    const head=ce('header','wa-info-head'); head.append(iconButton('close','Tutup info kontak',()=>toggleInfo(false)),ce('strong','','Info kontak'));
    const body=ce('div','wa-info-body');
    const hero=ce('div','wa-info-hero'); hero.append(avatar(chatTitle(),conv.phone_norm,'xl'),ce('h3','',chatTitle()),ce('p','muted',conv.phone_norm));
    if(contact) { const profile=ce('button','link-button','Lihat profil kontak'); profile.type='button'; profile.addEventListener('click',()=>action(()=>openContactPage(contact.contact_key))); hero.append(profile); }
    else {
      hero.append(ce('p','warning','Nomor ini belum tercatat di ERP.'));
      if(canWork()) {
        const refresh=async()=>{ state.chat.contact=await api(`/crm/contacts/${conv.phone_norm}`).catch(()=>null); renderInbox(); renderChat(); renderInfo(); };
        hero.append(button('Simpan sebagai lead',()=>leadDialog({whatsapp:conv.phone_norm},refresh),'primary'),button('Pelanggan lama? Tautkan',()=>linkCustomerDialog(conv.phone_norm,refresh)));
      }
    }
    if(contact) hero.append(ce('span',`badge ${contact.marketing_consent==='opted_in'?'ok':'neutral'}`,consentLabels[contact.marketing_consent]||contact.marketing_consent));
    // Konteks penjualan di atas: itu yang dicari sebelum membalas.
    const [ctxSection,oppSection,orderSection]=contact?contextSections(contact):[];
    body.append(hero,...(contact?[ctxSection,oppSection]:[]));

    const handling=ce('div','wa-info-grid');
    if(manage) {
      const assignee=ce('select'); assignee.setAttribute('aria-label','Penanggung jawab'); const blank=ce('option','','Belum ditugaskan'); blank.value=''; assignee.append(blank);
      state.users.filter(u=>u.can_inbox!==false || u.id===conv.assignee_id).forEach(u=>{ const o=ce('option','',u.nama); o.value=u.id; assignee.append(o); }); assignee.value=conv.assignee_id||'';
      assignee.addEventListener('change',()=>action(async()=>{ assignee.disabled=true; try { await patch(`/crm/conversations/${id}`,{assignee_id:assignee.value||null}); notice('Penanggung jawab diperbarui'); await refreshAfterEdit(); } finally { assignee.disabled=false; } }));
      const pj=ce('label','field'); pj.append(ce('span','','Penanggung jawab'),assignee); handling.append(pj);
      const acts=ce('div','button-group');
      acts.append(button(conv.status==='open'?'Tandai selesai':'Buka lagi',()=>action(async()=>{ await patch(`/crm/conversations/${id}`,{status:conv.status==='open'?'closed':'open'}); await refreshAfterEdit(); })));
      const row=state.conversations.find(x=>x.id===id), st=row&&triageOn()?triage(row):null;
      if(st && conv.status==='open') {
        acts.append(st.snoozed?button('Batal tunda',()=>action(()=>updateConversation(id,{snoozed_until:null},'Tunda dibatalkan'))):button('Tunda…',()=>snoozeDialog(id)));
        acts.append(st.waitingCustomer?button('Batalkan menunggu',()=>action(()=>updateConversation(id,{waiting_customer:false},'Tidak lagi menunggu pelanggan')))
          :button('Menunggu pelanggan',()=>action(()=>updateConversation(id,{waiting_customer:true},'Ditandai menunggu balasan pelanggan'))));
      }
      handling.append(acts);
    } else {
      const owner=state.users.find(u=>u.id===conv.assignee_id)?.nama;
      handling.append(ce('p','muted',`Penanggung jawab: ${owner||(conv.assignee_id?'pengguna lain':'belum ditugaskan')} · ${conversationStatuses[conv.status]||conv.status}`));
    }
    body.append(infoSection('Penanganan',handling));

    const followups=ce('div','task-list compact');
    const convTasks=(state.openTasks||[]).filter(t=>t.entity_type==='crm_conversation'&&t.entity_id===id);
    convTasks.forEach(t=>followups.append(taskRow(t,async()=>renderInfo(),{hideEntity:true})));
    if(!convTasks.length) followups.append(ce('span','muted','Belum ada follow-up'));
    const followSection=infoSection('Follow-up',followups);
    if(canWork()) followSection.append(button('Tambah follow-up',()=>taskDialog({entity_type:'crm_conversation',entity_id:id,label:chatTitle()},async()=>renderInfo())));
    body.append(followSection);
    if(orderSection) body.append(orderSection);
    const labels=ce('div','wa-row-labels'); (conv.labels||[]).forEach(l=>labels.append(ce('span','wa-label',l)));
    if(!conv.labels?.length) labels.append(ce('span','muted','Belum ada label'));
    const labelSection=infoSection('Label',labels); if(manage) labelSection.append(button('Ubah label',()=>labelDialog(id,conv.labels||[])));
    body.append(labelSection);


    const files=ce('div','wa-files');
    if(data.attachments.length) data.attachments.forEach(a=>{ const link=ce('a','wa-file'); link.href=`${API}/crm/attachments/${a.id}`; link.target='_blank'; link.rel='noopener'; link.append(icon('clip',16),ce('span','',a.filename),ce('small','',`${Math.ceil(a.byte_size/1024)} KB`)); files.append(link); });
    else files.append(ce('span','muted','Belum ada lampiran'));
    const fileSection=infoSection('Lampiran privat',files); if(manage) fileSection.append(button('Unggah lampiran',()=>attachmentDialog(id)));
    body.append(fileSection);

    panel.replaceChildren(head,body);
  }
  // Konteks pelanggan di samping chat: nilai, peluang terbuka, order terakhir.
  // Komponen sama dengan profil kontak, versi ringkas.
  function contextSections(contact) {
    const v=contact.value, ctx=ce('div','wa-info-erp');
    if(contact.leads[0]?.brief) ctx.append(ce('p','wa-brief',contact.leads[0].brief));
    if(v?.orders) ctx.append(valueTiles(v,'wa-value'));
    else ctx.append(ce('p','muted',v?.quotes_in_erp?`Belum ada order berjalan. ${v.quotes_in_erp} penawaran masih draft/negosiasi di ERP.`:contact.customers.length?'Belum ada order berjalan atau selesai di ERP.':'Masih lead, belum jadi pelanggan ERP.'));
    if(contact.ambiguous) ctx.append(ce('p','warning','Nomor ini cocok ke beberapa rekaman ERP; tinjau di menu Kontak.'));
    const opps=contact.opportunities||[], oppList=ce('div','profile-list');
    opps.forEach(o=>oppList.append(opportunityRow(o,{edit:false})));
    if(!opps.length) oppList.append(ce('p','muted','Belum ada peluang terbuka.'));
    const oppSection=infoSection(`Peluang terbuka${opps.length?` (${opps.length})`:''}`,oppList);
    if(contact.phone_norm && !contact.ambiguous && allowed('crm:pipeline_manage')) oppSection.append(button('Buat peluang',()=>opportunityDialog({phone:contact.phone_norm})));
    const orders=ce('div','profile-list');
    contact.orders.slice(0,3).forEach(o=>orders.append(orderRow(o)));
    if(!contact.orders.length) orders.append(ce('p','muted','Belum ada order di ERP.'));
    else if(contact.orders.length>3) { const more=ce('button','link-button',`Lihat ${contact.orders.length} order di profil`); more.type='button'; more.addEventListener('click',()=>action(()=>openContactPage(contact.contact_key))); orders.append(more); }
    return [infoSection('Konteks pelanggan',ctx),oppSection,infoSection('Order terakhir',orders)];
  }
  async function refreshChatContact() {
    const chat=state.chat; if(!chat) return;
    const contact=await api(`/crm/contacts/${chat.data.conversation.phone_norm}`).catch(()=>null);
    if(state.chat!==chat) return;
    chat.contact=contact; renderInfo();
  }
  async function refreshAfterEdit() {
    const chat=state.chat; if(!chat) return;
    state.conversations=await api('/crm/conversations'); renderInbox();
    const data=await api(`/crm/conversations/${chat.id}`); if(state.chat!==chat) return;
    absorb(chat,data); chat.data=data; renderChat(); renderInfo();
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || state.page!=='inbox' || $('dialog').open || !$('notif-panel').hidden || state.selecting) return;
    if(state.infoOpen) toggleInfo(false); else if(state.chat && !dismiss('chat')) closeChat();
  });
  window.matchMedia?.('(max-width:759.98px)').addEventListener?.('change',()=>setChatOpen(Boolean(state.chat)));
  function labelDialog(id,current) { const f=field('Label, pisahkan dengan koma','text',current.join(', '));const box=ce('div');box.append(f.wrap);dialog('Label percakapan',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/conversations/${id}`,{labels:f.input.value.split(',').map(x=>x.trim()).filter(Boolean)});closeDialog();await refreshAfterEdit();notice('Label diperbarui');}),'primary')]); }
  function attachmentDialog(id) { const f=field('File apa pun hingga 10 MB','file'); const box=ce('div'); box.append(f.wrap); dialog('Lampiran privat',box,[button('Batal',closeDialog),button('Unggah',()=>action(async()=>{ const file=f.input.files?.[0]; if(!file) throw new Error('Pilih berkas dulu'); const form=new FormData(); form.append('file',file); await api(`/crm/conversations/${id}/attachments`,{method:'POST',body:form}); closeDialog(); await refreshAfterEdit(); notice('Lampiran tersimpan'); }),'primary')]); }
  // Seret berkas ke panel chat = lampirkan ke balasan (hanya chat yang bisa dibalas).
  $('conversation-detail').addEventListener('dragover',e=>{ if(state.chat && canReply(chatPhone()) && allowed('crm:inbox_manage') && [...(e.dataTransfer?.types||[])].includes('Files')) e.preventDefault(); });
  $('conversation-detail').addEventListener('drop',e=>{ const f=e.dataTransfer?.files?.[0]; if(!f || !state.chat || !canReply(chatPhone()) || !allowed('crm:inbox_manage')) return; e.preventDefault(); stageFile(f); });
  // Memulai chat ke nomor uji; pesannya tercatat di Inbox dan balasannya lewat Inbox biasa.
  $('pilot-send').addEventListener('click',()=>{
    const numbers=state.health?.pilot?.recipients||[];
    const to=numbers.length>1?field('Nomor uji','select',numbers[0],numbers.map(n=>[n,n])):null;
    const f=field('Isi pesan uji','textarea');
    const box=ce('div');
    box.append(ce('p','warning',`Hanya ke nomor uji${numbers.length===1?` ${numbers[0]}`:''}. Jalur QR Kirimi tidak resmi; kalau hasilnya belum pasti, cek HP sebelum mengulang.`),...(to?[to.wrap]:[]),f.wrap);
    dialog('Pesan uji Kirimi',box,[button('Batal',closeDialog),button('Kirim',()=>action(async()=>{
      let sent;
      try { sent=await post('/crm/pilot/send',{message:f.input.value,to:to?to.input.value:numbers[0]}); }
      finally { if(state.page==='inbox') loadInbox().catch(()=>{}); }
      closeDialog(); notice('Pesan uji terkirim. Balasan dari nomor uji masuk ke Inbox.');
      if(sent?.conversation_id && state.page==='inbox') await openConversation(sent.conversation_id);
    }),'primary')]);
  });

  async function loadPipeline() {
    const [opps]=await Promise.all([api('/crm/opportunities'),loadOpenTasks()]);
    state.opportunities=opps;
    loadErpPending();
    const owners=new Map(state.opportunities.filter(o=>o.owner_id).map(o=>[o.owner_id,o.owner?.nama||'Pengguna lain']));
    const select=$('pipeline-owner'), current=select.value||'all';
    select.replaceChildren(...[['all','Semua owner'],['mine','Milik saya'],['none','Tanpa owner'],...[...owners].filter(([id])=>id!==state.user.id).sort((a,b)=>a[1].localeCompare(b[1],'id'))].map(([v,t])=>{ const o=ce('option','',t); o.value=v; return o; }));
    select.value=[...select.options].some(o=>o.value===current)?current:'all';
    renderPipeline();
  }
  // Penawaran ERP yang belum bisa masuk Pipeline (impor otomatis butuh nomor WA).
  const pendingReasons={ no_phone:'nomor WA pelanggan kosong', ambiguous:'nomornya dipakai lebih dari satu pelanggan', no_customer:'order belum ditautkan ke pelanggan' };
  async function loadErpPending() {
    const box=$('pipeline-notice');
    const data=await api('/crm/erp-quotes/pending').catch(()=>null);
    if(!data?.count) { box.hidden=true; return box.replaceChildren(); }
    const by=data.items.reduce((m,i)=>(m[i.reason]=(m[i.reason]||0)+1,m),{});
    const text=ce('p','',`${data.count} penawaran ERP belum masuk Pipeline: ${Object.entries(by).map(([r,n])=>`${n} ${pendingReasons[r]||r}`).join(', ')}.`);
    box.replaceChildren(text);
    if(by.no_phone) box.append(button('Lengkapi nomor WA',()=>action(()=>routeTo('contacts',{filter:'invalid'},{drill:true}))));
    else if(by.ambiguous) box.append(button('Tinjau kontak',()=>action(()=>routeTo('contacts',{filter:'review'},{drill:true}))));
    box.hidden=false;
  }
  const QUIET_DAYS=7;
  const idleDays=(o)=>Math.floor((Date.now()-Date.parse(o.updated_at))/864e5);
  const isOpen=(o)=>['prospect','quote','negotiation'].includes(o.stage);
  const isQuiet=(o)=>isOpen(o) && idleDays(o)>=QUIET_DAYS && !opportunityTask(o);
  const pipelineFocus={ all:()=>true, quiet:isQuiet, late_task:o=>{ const t=opportunityTask(o); return Boolean(t && dueInfo(t).cls==='overdue'); }, late_close:o=>isOpen(o) && Boolean(o.expected_close_date) && o.expected_close_date<today() };
  function pipelineRows() {
    const q=$('pipeline-search').value.trim().toLowerCase(), owner=$('pipeline-owner').value||'all', focus=pipelineFocus[$('pipeline-focus').value]||pipelineFocus.all;
    return state.opportunities.filter(o=>{
      if(!focus(o)) return false;
      if(owner==='mine' && o.owner_id!==state.user.id) return false;
      if(owner==='none' && o.owner_id) return false;
      if(!['all','mine','none'].includes(owner) && o.owner_id!==owner) return false;
      if(!q) return true;
      return [o.title,o.phone_norm,o.customer?.nama,o.lead?.nama,o.erp_order?.nomor_order].some(v=>String(v||'').toLowerCase().includes(q));
    });
  }
  // Seret kartu antar tahap (mouse). Di layar sentuh, pindah tahap lewat "Ubah".
  const canDrag=()=>window.matchMedia?.('(pointer:fine)').matches;
  let dragId=null;
  // Kolom detail peluang aktif setelah migrasi 20261008104036; sebelum itu field-nya disembunyikan.
  const details=()=>Boolean(state.health?.features?.opportunity_details);
  const sources={ whatsapp:'WhatsApp',instagram:'Instagram',facebook:'Facebook',tiktok:'TikTok',google:'Google',website:'Website',referral:'Rekomendasi',walk_in:'Datang langsung',repeat:'Pelanggan lama',other:'Lainnya' };
  const lostReasons=['Harga terlalu mahal','Memilih kompetitor','Tidak ada respons','Waktu pengerjaan tidak cocok','Budget ditunda','Kebutuhan berubah'];
  const today=()=>new Date().toISOString().slice(0,10);
  function dropAllowed(o,stage) { return o && o.stage!==stage && (!o.order_id || orderOpen(o)) && !(stage==='deal' && o.stage==='lost'); }
  async function moveOpportunity(o,stage) {
    if(stage==='deal') { if(orderOpen(o)) return confirmOrderDialog(o); notice('Buat penawaran (draft order ERP) dulu sebelum Deal'); return erpOrderDialog(o); }
    if(stage==='lost' && details()) return lostReasonDialog(o);
    const before={stage:o.stage,updated_at:o.updated_at};
    o.stage=stage; o.updated_at=new Date().toISOString(); renderPipeline();
    try { await patch(`/crm/opportunities/${o.id}`,{stage}); notice(`“${o.title}” dipindah ke ${stages[stage]}`); }
    catch(e) { Object.assign(o,before); renderPipeline(); notice(e.message,true); }
  }
  function lostReasonField(value='') {
    const preset=lostReasons.includes(value)?value:(value?'__other':'');
    const select=field('Alasan gagal','select',preset,[['','Pilih alasan'],...lostReasons.map(r=>[r,r]),['__other','Lainnya…']]);
    const other=field('Tulis alasannya','text',preset==='__other'?value:''); other.wrap.hidden=preset!=='__other'; other.input.maxLength=500;
    select.input.addEventListener('change',()=>{ other.wrap.hidden=select.input.value!=='__other'; if(!other.wrap.hidden) other.input.focus(); });
    const wrap=ce('div'); wrap.append(select.wrap,other.wrap);
    return { wrap, value:()=>select.input.value==='__other'?other.input.value.trim():select.input.value };
  }
  function lostReasonDialog(o,after=loadPipeline) {
    const reason=lostReasonField(o.lost_reason||''); const box=ce('div');
    box.append(ce('p','muted',`“${o.title}” akan dipindah ke Gagal. Alasannya dipakai di laporan untuk melihat kenapa peluang hilang.`),reason.wrap);
    if(orderOpen(o)) box.append(ce('p','warning',`Draft order ${o.erp_order.nomor_order} di ERP ikut dibatalkan.`));
    dialog('Tandai gagal',box,[button('Batal',closeDialog),button('Tandai gagal',()=>action(async()=>{
      const lost_reason=reason.value(); if(!lost_reason) throw new Error('Pilih atau tulis alasan gagal');
      await patch(`/crm/opportunities/${o.id}`,{stage:'lost',lost_reason}); closeDialog(); await after(); notice(`“${o.title}” ditandai gagal`);
    }),'danger')]);
  }
  const opportunityTask=(o)=>(state.openTasks||[]).filter(t=>t.entity_type==='crm_opportunity'&&t.entity_id===o.id).sort((a,b)=>String(a.due_at||'9').localeCompare(String(b.due_at||'9')))[0];
  function renderPipeline() {
    const board=$('pipeline-board'); board.replaceChildren(); const manage=allowed('crm:pipeline_manage');
    const rows=pipelineRows();
    const filtered=rows.length!==state.opportunities.length;
    $('pipeline-summary').textContent=`${rows.length} peluang${moneyOn()?` · ${rupiah(rows.filter(o=>!['lost'].includes(o.stage)).reduce((sum,o)=>sum+(Number(o.amount_estimate)||0),0))} aktif`:''}${filtered?` (dari ${state.opportunities.length})`:''}`;
    const quiet=state.opportunities.filter(isQuiet).length; if(quiet) $('pipeline-summary').textContent+=` · ${quiet} terbengkalai`;
    Object.entries(stages).forEach(([stage,label])=>{
      const items=rows.filter(o=>o.stage===stage);
      const col=ce('div','pipeline-column'); col.dataset.stage=stage; const head=ce('div','pipeline-head');
      head.append(ce('h3','',`${label} · ${items.length}`),...(moneyOn()?[ce('small','',rupiah(items.reduce((sum,o)=>sum+(Number(o.amount_estimate)||0),0)))]:[]));
      col.append(head);
      if(!items.length) col.append(ce('p','pipeline-empty',filtered?'Tidak ada yang cocok':'Belum ada peluang'));
      items.forEach(o=>{
        const card=ce('div','pipeline-card');
        const movable=manage && (!o.order_id || orderOpen(o));
        if(movable && canDrag()) {
          card.draggable=true; card.classList.add('draggable'); card.title='Seret ke tahap lain';
          card.addEventListener('dragstart',e=>{ dragId=o.id; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',o.id); requestAnimationFrame(()=>card.classList.add('dragging')); board.classList.add('dragging'); });
          card.addEventListener('dragend',()=>{ dragId=null; card.classList.remove('dragging'); board.classList.remove('dragging'); board.querySelectorAll('.drop-target').forEach(c=>c.classList.remove('drop-target')); });
        }
        const title=ce('button','pipeline-title link-button',o.title); title.type='button'; title.title='Detail peluang';
        title.addEventListener('click',()=>action(()=>opportunityDetail(o)));
        const contactLink=ce('button','pipeline-contact link-button',`${o.customer?.nama||o.lead?.nama||'Kontak'} · ${o.phone_norm}`); contactLink.type='button'; contactLink.title='Buka profil kontak';
        contactLink.addEventListener('click',()=>action(()=>openContactPage(o.phone_norm)));
        card.append(title,contactLink,...(moneyOn()?[ce('p','pipeline-amount',rupiah(o.amount_estimate))]:[]));
        const chips=ce('div','pipeline-chips');
        if(o.source) chips.append(ce('span','wa-label',sources[o.source]||o.source));

        if(o.expected_close_date && !['deal','lost'].includes(stage)) chips.append(ce('span',`due-chip ${o.expected_close_date<today()?'overdue':''}`.trim(),`Target ${new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short'}).format(new Date(`${o.expected_close_date}T00:00:00`))}`));
        if(stage==='lost' && o.lost_reason) chips.append(ce('span','due-chip',o.lost_reason));
        const next=opportunityTask(o);
        if(next) { const d=dueInfo(next); const chip=ce('span',`due-chip ${d.cls}`); chip.append(icon('clock',12),ce('span','',d.label)); chips.append(chip); }
        else if(isQuiet(o)) { const q=ce('span','due-chip overdue',`Diam ${idleDays(o)} hari`); q.title='Hari sejak perubahan terakhir, tanpa follow-up terbuka'; chips.append(q); }
        if(chips.childElementCount) card.append(chips);
        card.append(ce('small','',`${o.owner?.nama?`Owner: ${o.owner.nama} · `:''}Diperbarui ${fmtDate(o.updated_at)}`));
        if(o.order_id) {
          card.append(ce('p','pipeline-order',`${orderOpen(o)?'Penawaran':'Order'} ${o.erp_order?.nomor_order||'ERP'}${o.erp_order?.status?` · ${erpLabel(o.erp_order.status)}`:''}`));
          card.append(erpLink(o.order_id,'Buka di ERP','muted'));
        }
        const actions=ce('div','card-actions');
        if(movable) actions.append(button('Ubah',()=>editOpportunityDialog(o)));
        if(manage && !o.order_id && stage!=='lost') actions.append(button('Buat penawaran',()=>action(()=>erpOrderDialog(o)),'primary'));
        if(manage && orderOpen(o)) actions.append(button('Konfirmasi',()=>confirmOrderDialog(o),'primary'));
        if(actions.childElementCount) card.append(actions);
        col.append(card);
      });
      col.addEventListener('dragover',e=>{ const o=state.opportunities.find(x=>x.id===dragId); if(!dropAllowed(o,stage)) return; e.preventDefault(); e.dataTransfer.dropEffect='move'; col.classList.add('drop-target'); });
      col.addEventListener('dragleave',e=>{ if(!col.contains(e.relatedTarget)) col.classList.remove('drop-target'); });
      col.addEventListener('drop',e=>{ e.preventDefault(); col.classList.remove('drop-target'); const o=state.opportunities.find(x=>x.id===(dragId||e.dataTransfer.getData('text/plain'))); if(dropAllowed(o,stage)) action(()=>moveOpportunity(o,stage)); });
      board.append(col);
    });
  }
  let pipelineSearchTimer;
  $('pipeline-search').addEventListener('input',()=>{ clearTimeout(pipelineSearchTimer); pipelineSearchTimer=setTimeout(renderPipeline,150); });
  $('pipeline-owner').addEventListener('change',renderPipeline);
  $('pipeline-focus').addEventListener('change',renderPipeline);
  function detailFields(o={}) {
    const source=field('Sumber','select',o.source||'',[['','Belum diisi'],...Object.entries(sources)]);
    const close=field('Target closing','date',o.expected_close_date||'');
    return { wraps:[source.wrap,close.wrap], values:()=>({ source:source.input.value||null, expected_close_date:close.input.value||null }) };
  }
  async function refreshOpportunityViews() {
    if(state.page==='pipeline') await loadPipeline(); else if(state.page==='contact') await renderContactPage(); else if(state.page==='inbox') await refreshChatContact();
  }
  // Inbox membaca peluang terbuka dari kontak chat; halaman lain dari /crm/opportunities.
  async function findOpportunity(id) {
    if(state.page==='inbox' && state.chat?.contact) return state.chat.contact.opportunities?.find(x=>x.id===id);
    return (await api('/crm/opportunities')).find(x=>x.id===id);
  }
  function opportunityDialog(prefill=null) {
    const box=ce('div'); const search=field('Cari kontak ERP (nama atau nomor)','text',prefill?.phone||''); const select=field('Kontak','select','', [['','Pilih kontak']]); const title=field('Judul peluang'); const amount=field('Estimasi nilai (Rp)','number','0');
    title.input.placeholder='Mis. Neon box toko 2x1 m'; amount.input.min='0';
    if(prefill?.title) title.input.value=prefill.title;
    if(prefill?.amount) amount.input.value=String(prefill.amount);
    const extra=details()?detailFields(prefill?.source?{source:prefill.source}:{}):null;
    box.append(search.wrap,select.wrap,title.wrap,...(moneyOn()?[amount.wrap]:[]),...(extra?.wraps||[]));
    let searchSeq=0, searchTimer;
    const runSearch=()=>action(async()=>{ const seq=++searchSeq,q=search.input.value.trim(); const rows=q ? await api(`/crm/contacts?search=${encodeURIComponent(q)}`) : state.contacts; if(seq!==searchSeq)return; select.input.replaceChildren(); const eligible=rows.filter(c=>c.phone_norm&&!c.ambiguous); const blank=ce('option','',rows.length&&!eligible.length?'Kontak ditemukan, nomor belum valid atau ambigu':'Pilih kontak'); blank.value=''; select.input.append(blank); eligible.slice(0,50).forEach(c=>{const o=ce('option','',`${c.name} · ${c.phone_norm}`);o.value=c.phone_norm;select.input.append(o);}); if(prefill && eligible.some(c=>c.phone_norm===prefill.phone)) select.input.value=prefill.phone; });
    search.input.addEventListener('input',()=>{ clearTimeout(searchTimer); searchTimer=setTimeout(runSearch,250); }); runSearch();
    dialog('Buat peluang dari kontak ERP',box,[button('Batal',closeDialog),button('Buat peluang',()=>action(async()=>{
      if(!select.input.value) throw new Error('Pilih kontak dulu');
      const created=await post('/crm/opportunities',{phone:select.input.value,title:title.input.value,...(moneyOn()?{amount_estimate:amount.input.value}:{}),...(extra?extra.values():{})});
      closeDialog(); await refreshOpportunityViews(); notice('Peluang dibuat');
      nextStepDialog(created,prefill?.items);
    }),'primary')]);
  }
  // Langkah berikut sesudah peluang dibuat: langsung susun penawaran (draft order ERP).
  function nextStepDialog(o,items) {
    if(!o?.id) return;
    const box=ce('div'); box.append(ce('p','',`Peluang “${o.title}” dibuat.`),ce('p','muted',items?.length?`Susun penawarannya sekarang? ${items.length} item dari asisten AI sudah disiapkan di draft order.`:'Susun penawarannya sekarang? Draft order dibuat di ERP; SPH dicetak dari ERP seperti biasa.'));
    dialog('Lanjut ke penawaran?',box,[button('Nanti',closeDialog),button('Lanjut buat draft order',()=>action(()=>erpOrderDialog(o,{items})),'primary')]);
  }
  $('new-opportunity').addEventListener('click',()=>action(async()=>{state.contacts=await api('/crm/contacts');opportunityDialog();}));
  function editOpportunityDialog(o,after=refreshOpportunityViews) {
    const title=field('Judul peluang','text',o.title), amount=field('Estimasi nilai (Rp)','number',String(Number(o.amount_estimate)||0)), stage=field('Tahap','select',o.stage,Object.entries(stages).filter(([v])=>v!=='deal'));
    amount.input.min='0';
    const extra=details()?detailFields(o):null, reason=details()?lostReasonField(o.lost_reason||''):null;
    if(reason){ reason.wrap.hidden=o.stage!=='lost'; stage.input.addEventListener('change',()=>{ reason.wrap.hidden=stage.input.value!=='lost'; }); }
    const cancelNote=ce('p','warning',orderOpen(o)?`Memilih Gagal ikut membatalkan draft order ${o.erp_order.nomor_order} di ERP.`:''); cancelNote.hidden=!orderOpen(o)||o.stage==='lost';
    if(orderOpen(o)) stage.input.addEventListener('change',()=>{ cancelNote.hidden=stage.input.value!=='lost'; });
    const box=ce('div'); box.append(title.wrap,...(moneyOn()?[amount.wrap]:[]),stage.wrap,...(reason?[reason.wrap]:[]),cancelNote,...(extra?.wraps||[]),ce('p','muted','Deal hanya lewat "Konfirmasi order", supaya selalu ada order ERP yang dikonfirmasi.'));
    dialog('Ubah peluang',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{
      const payload={title:title.input.value,...(moneyOn()?{amount_estimate:amount.input.value===''?0:amount.input.value}:{}),stage:stage.input.value,...(extra?extra.values():{})};
      if(reason && stage.input.value==='lost') { payload.lost_reason=reason.value(); if(!payload.lost_reason) throw new Error('Pilih atau tulis alasan gagal'); }
      await patch(`/crm/opportunities/${o.id}`,payload);closeDialog();await after();notice('Peluang diperbarui');
    }),'primary')]);
  }
  function activityText(a) {
    const d=a.details||{};
    if(a.action==='opportunity_created') return 'Peluang dibuat';
    if(a.action==='imported_from_erp') return `Masuk dari penawaran ERP ${d.nomor_order||''}`;
    if(a.action==='convert_to_order') return 'Dijadikan draft order ERP';
    if(a.action==='erp_order_created') return `Penawaran dibuat: draft order ${d.nomor_order||''} (${d.total!==undefined?`${rupiah(d.total)}, `:''}${d.items||0} item)`;
    if(a.action==='deal_confirmed') return `Order ${d.nomor_order||''} dikonfirmasi · Deal`;
    if(a.action==='deal_from_erp') return `Order ${d.nomor_order||''} dikonfirmasi di ERP · Deal`;
    if(a.action==='lost_from_erp') return `Order ${d.nomor_order||''} dibatalkan di ERP · Gagal`;
    if(a.action==='opportunity_stage_changed') return `Tahap → ${stages[d.stage]||d.stage}${d.source==='erp'?' (dari ERP)':''}`;
    if(a.action==='task_created') return `Follow-up dibuat: ${d.title||''}${d.due_at?` (tenggat ${fmtDate(d.due_at)})`:''}`;
    if(a.action==='task_done') return `Follow-up selesai: ${d.title||''}`;
    if(a.action==='task_reopened') return `Follow-up dibuka lagi: ${d.title||''}`;
    if(a.action==='opportunity_updated') {
      const parts=[];
      if(d.stage) parts.push(`tahap ${stages[d.stage]||d.stage}`);
      if(d.title) parts.push(`judul “${d.title}”`);
      if(d.amount_estimate!==undefined) parts.push(`nilai ${rupiah(d.amount_estimate)}`);
      if(d.source!==undefined) parts.push(`sumber ${sources[d.source]||'dikosongkan'}`);
      if(d.expected_close_date!==undefined) parts.push(`target ${d.expected_close_date||'dikosongkan'}`);
      if(d.lost_reason) parts.push(`alasan gagal “${d.lost_reason}”`);
      if(d.erp_order_cancelled) parts.push(`draft order ${d.erp_order_cancelled} dibatalkan`);
      return parts.length?`Diubah: ${parts.join(', ')}`:'Diubah';
    }
    return a.action.replaceAll('_',' ');
  }
  async function opportunityDetail(o) {
    const [activity,,orderBox]=await Promise.all([api(`/crm/opportunities/${o.id}/activity`).catch(()=>[]),loadOpenTasks(),erpOrderSection(o)]);
    const box=ce('div','opp-detail'); const dl=ce('dl','opp-facts');
    const facts=[['Kontak',`${o.customer?.nama||o.lead?.nama||'Kontak'} · ${o.phone_norm}`],['Tahap',stages[o.stage]||o.stage],...(moneyOn()?[['Estimasi nilai',rupiah(o.amount_estimate)]]:[]),['Owner',o.owner?.nama||'—']];
    if(details()) facts.push(['Sumber',sources[o.source]||'Belum diisi'],['Target closing',o.expected_close_date||'—']);
    if(o.lost_reason) facts.push(['Alasan gagal',o.lost_reason]);

    facts.forEach(([k,v])=>dl.append(ce('dt','',k),ce('dd','',v)));
    box.append(dl);
    box.append(ce('h4','',o.order_id?'Penawaran (order ERP)':'Penawaran'),orderBox);
    const tasks=(state.openTasks||[]).filter(t=>t.entity_type==='crm_opportunity'&&t.entity_id===o.id);
    box.append(ce('h4','',`Follow-up terbuka (${tasks.length})`));
    const list=ce('div','task-list compact'); tasks.forEach(t=>list.append(taskRow(t,()=>{ closeDialog(); return opportunityDetail(o); },{hideEntity:true})));
    if(!tasks.length) list.append(ce('p','muted','Belum ada follow-up.'));
    box.append(list);
    box.append(ce('h4','','Riwayat aktivitas'));
    const timeline=ce('ol','timeline');
    activity.forEach(a=>{ const li=ce('li'); li.append(ce('strong','',activityText(a)),ce('small','',`${a.actor?.nama||'Sistem'} · ${fmtDate(a.created_at)}`)); timeline.append(li); });
    if(!activity.length) timeline.append(ce('li','muted','Belum ada aktivitas tercatat.'));
    box.append(timeline);
    const actions=[button('Tutup',closeDialog)];
    if(canWork()) actions.unshift(button('Tambah follow-up',()=>taskDialog({entity_type:'crm_opportunity',entity_id:o.id,label:o.customer?.nama||o.lead?.nama||o.title},()=>opportunityDetail(o))));
    if((!o.order_id || orderOpen(o)) && allowed('crm:pipeline_manage')) actions.unshift(button('Ubah',()=>editOpportunityDialog(o)));
    if(!o.order_id && o.stage!=='lost' && allowed('crm:pipeline_manage')) actions.unshift(button('Buat penawaran',()=>action(()=>erpOrderDialog(o)),'primary'));
    if(orderOpen(o) && allowed('crm:pipeline_manage')) actions.unshift(button('Konfirmasi order',()=>confirmOrderDialog(o),'primary'));
    dialog(o.title,box,actions);
  }

  // ── Follow-up & tugas (staff_tasks ERP dengan entity CRM) ──────────────────
  const canWork=()=>allowed('crm:inbox_manage')||allowed('crm:pipeline_manage');
  state.openTasks=[]; state.taskFilter='today'; state.taskScope='mine';
  async function loadOpenTasks() {
    const [tasks,leads]=await Promise.all([api('/crm/tasks').catch(()=>state.openTasks||[]),api('/crm/leads/summary').catch(()=>state.leadSummary||null)]);
    state.openTasks=tasks; state.leadSummary=leads;
    updateTaskBadge(); updateLeadBadge(); return state.openTasks;
  }
  function updateLeadBadge() {
    const n=state.leadSummary?.new_count||0, badge=$('contacts-badge');
    badge.textContent=n>99?'99+':String(n); badge.hidden=!n; badge.setAttribute('aria-label',`${n} lead baru`); syncNavDot();
    const chip=document.querySelector('#contact-filters [data-filter="new"]'); if(chip) chip.textContent=n?`Lead baru · ${n}`:'Lead baru';
  }
  function dueInfo(t) {
    if(t.status==='done') return { cls:'done', label:`Selesai ${t.completed_at?fmtDate(t.completed_at):''}`.trim() };
    if(!t.due_at) return { cls:'none', label:'Tanpa tenggat' };
    const due=new Date(t.due_at), now=new Date();
    if(due<now) return { cls:'overdue', label:`Terlambat · ${relativeDay(t.due_at)==='Hari ini'?clock(t.due_at):fmtDate(t.due_at)}` };
    if(dayKey(due)===dayKey(now)) return { cls:'today', label:`Hari ini ${clock(t.due_at)}` };
    const tomorrow=new Date(now); tomorrow.setDate(now.getDate()+1);
    if(dayKey(due)===dayKey(tomorrow)) return { cls:'upcoming', label:`Besok ${clock(t.due_at)}` };
    if(due-now<6*864e5) { const w=new Intl.DateTimeFormat('id-ID',{weekday:'long'}).format(due); return { cls:'upcoming', label:`${w[0].toUpperCase()}${w.slice(1)} ${clock(t.due_at)}` }; }
    return { cls:'upcoming', label:fmtDate(t.due_at) };
  }
  const taskBucket=(t)=>{ const c=dueInfo(t).cls; return c==='none'?'nodue':c; };
  function updateTaskBadge() {
    const mine=(state.openTasks||[]).filter(t=>t.assigned_user_id===state.user?.id && ['overdue','today'].includes(dueInfo(t).cls)).length;
    const badge=$('tasks-badge'); badge.textContent=mine>99?'99+':String(mine); badge.hidden=!mine;
    badge.setAttribute('aria-label',`${mine} follow-up hari ini atau terlambat`); syncNavDot();
  }
  const entityLabel={ crm_conversation:'Chat', crm_opportunity:'Peluang', crm_lead:'Lead', crm_customer:'Pelanggan' };
  function taskTarget(t) { return t.entity?.phone_norm ? contactName(t.entity.phone_norm) || t.entity.name || t.entity.phone_norm : t.entity?.name || 'Kontak'; }
  async function openTaskEntity(t) {
    if(t.entity_type==='crm_conversation') return openChatFrom(t.entity_id);
    if(t.entity_type==='crm_opportunity') { const opps=await api('/crm/opportunities'); const o=opps.find(x=>x.id===t.entity_id); if(o) return opportunityDetail(o); throw new Error('Peluang tidak ditemukan'); }
    if(t.entity?.phone_norm) return openContactPage(t.entity.phone_norm);
    return openContactPage(`${t.entity_type==='crm_lead'?'lead':'customer'}-${t.entity_id}`);
  }
  function taskRow(t,after,{hideEntity=false}={}) {
    const due=dueInfo(t), row=ce('div',`task-row ${due.cls}`);
    const check=ce('button',`task-check${t.status==='done'?' done':''}`); check.type='button';
    check.setAttribute('aria-label',t.status==='done'?`Buka lagi: ${t.title}`:`Tandai selesai: ${t.title}`); check.disabled=!canWork();
    check.append(icon('check',14));
    check.addEventListener('click',()=>action(async()=>{ check.disabled=true; await patch(`/crm/tasks/${t.id}`,{status:t.status==='done'?'todo':'done'}); notice(t.status==='done'?'Follow-up dibuka lagi':'Follow-up selesai'); await loadOpenTasks(); await after(); }));
    const main=ce('div','task-main'); main.append(ce('strong','',t.title));
    const meta=ce('div','task-meta');
    meta.append(ce('span',`due-chip ${due.cls}`,due.label));
    if(!hideEntity) { const target=ce('button','link-button',`${entityLabel[t.entity_type]||'Kontak'} · ${t.entity_type==='crm_opportunity'&&t.entity?.title?t.entity.title:taskTarget(t)}`); target.type='button'; target.addEventListener('click',()=>action(()=>openTaskEntity(t))); meta.append(target); }
    meta.append(ce('span','muted',t.assignee?.nama?`PJ: ${t.assignee.nama}`:'Belum ditugaskan'));
    main.append(meta); if(t.description) main.append(ce('p','task-desc',t.description));
    row.append(check,main);
    if(canWork() && t.status!=='done') row.append(button('Ubah',()=>taskDialog({entity_type:t.entity_type,entity_id:t.entity_id,label:taskTarget(t),task:t},after)));
    return row;
  }
  function localInput(date) { const d=new Date(date); d.setMinutes(d.getMinutes()-d.getTimezoneOffset()); return d.toISOString().slice(0,16); }
  function duePresets(input) {
    const at=(days,h,m=0)=>{ const d=new Date(); d.setDate(d.getDate()+days); d.setHours(h,m,0,0); return d; };
    const presets=[['1 jam lagi',()=>new Date(Date.now()+36e5)],['Sore ini 16.00',()=>at(0,16)],['Besok 09.00',()=>at(1,9)],['3 hari lagi',()=>at(3,9)],['Minggu depan',()=>at(7,9)]];
    const row=ce('div','chips due-presets');
    presets.forEach(([label,fn])=>{ const b=ce('button','chip',label); b.type='button'; b.addEventListener('click',()=>{ input.value=localInput(fn()); row.querySelectorAll('.chip').forEach(c=>c.classList.toggle('active',c===b)); }); row.append(b); });
    return row;
  }
  async function taskDialog({entity_type,entity_id,label,task=null},after=async()=>{}) {
    if(!state.users?.length) state.users=await api('/crm/users').catch(()=>[]);
    const title=field('Follow-up','text',task?.title||`Follow up ${label||''}`.trim()); title.input.maxLength=200;
    const due=field('Tenggat','datetime-local',task?.due_at?localInput(task.due_at):localInput(new Date(Date.now()+864e5).setHours(9,0,0,0)));
    const owner=field('Penanggung jawab','select',task?.assigned_user_id||state.user.id,state.users.map(u=>[u.id,u.id===state.user.id?`${u.nama} (saya)`:u.nama]));
    if(task?.assigned_user_id && ![...owner.input.options].some(o=>o.value===task.assigned_user_id)) { const o=ce('option','',task.assignee?.nama||'Pengguna lain'); o.value=task.assigned_user_id; owner.input.append(o); owner.input.value=task.assigned_user_id; }
    const note=field('Catatan (opsional)','textarea',task?.description||'');
    const box=ce('div'); box.append(ce('p','muted',`Untuk: ${entityLabel[entity_type]||'Kontak'} · ${label||'—'}`),title.wrap,duePresets(due.input),due.wrap,owner.wrap,note.wrap);
    dialog(task?'Ubah follow-up':'Tambah follow-up',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{
      const payload={title:title.input.value,due_at:due.input.value?new Date(due.input.value).toISOString():null,assigned_user_id:owner.input.value,description:note.input.value};
      if(task) await patch(`/crm/tasks/${task.id}`,payload); else await post('/crm/tasks',{entity_type,entity_id,...payload});
      closeDialog(); await loadOpenTasks(); await after(); notice(task?'Follow-up diperbarui':'Follow-up dibuat');
    }),'primary')]);
  }
  async function loadTasks() {
    const scope=$('task-scope').value; state.taskScope=scope;
    const [open,done]=await Promise.all([loadOpenTasks(),state.taskFilter==='done'?api(`/crm/tasks?status=done${scope==='mine'?'&scope=mine':''}`):Promise.resolve([])]);
    if(!state.contacts?.length) state.contacts=await api('/crm/contacts').catch(()=>[]);
    renderTasks(open,done);
  }
  function renderTasks(open,done) {
    const scope=state.taskScope, mineOnly=(t)=>scope!=='mine'||t.assigned_user_id===state.user.id;
    const rows=open.filter(mineOnly);
    const counts={ overdue:0,today:0,upcoming:0,nodue:0 }; rows.forEach(t=>counts[taskBucket(t)]++);
    document.querySelectorAll('#task-filters .chip').forEach(chip=>{
      const f=chip.dataset.filter, active=f===state.taskFilter; chip.classList.toggle('active',active); chip.setAttribute('aria-pressed',String(active));
      chip.textContent=`${chip.dataset.label}${counts[f]?` · ${counts[f]}`:''}`;
    });
    const list=$('task-list');
    const shown=state.taskFilter==='done'?done:rows.filter(t=>taskBucket(t)===state.taskFilter);
    if(!shown.length) return empty(list,{overdue:'Tidak ada yang terlambat',today:'Tidak ada follow-up hari ini',upcoming:'Belum ada follow-up mendatang',nodue:'Semua follow-up punya tenggat',done:'Belum ada yang selesai'}[state.taskFilter],'Tambah follow-up dari chat, peluang, profil kontak, atau tombol di atas.');
    list.replaceChildren(...shown.map(t=>taskRow(t,loadTasks)));
  }
  document.querySelectorAll('#task-filters .chip').forEach(chip=>{ chip.dataset.label=chip.textContent; chip.addEventListener('click',()=>action(async()=>{ state.taskFilter=chip.dataset.filter; await loadTasks(); })); });
  $('task-scope').addEventListener('change',()=>action(loadTasks));
  $('new-task').addEventListener('click',()=>action(async()=>{
    if(!state.contacts?.length) state.contacts=await api('/crm/contacts');
    const box=ce('div'); const search=field('Cari kontak (nama atau nomor)'); const select=field('Kontak','select','',[['','Pilih kontak']]);
    const fill=()=>{ const q=search.input.value.trim().toLowerCase(); select.input.replaceChildren(ce('option','','Pilih kontak')); select.input.firstChild.value='';
      state.contacts.filter(c=>!q||c.name.toLowerCase().includes(q)||c.phone_norm?.includes(q)).slice(0,50).forEach(c=>{ const o=ce('option','',`${c.name}${c.phone_norm?` · ${c.phone_norm}`:''}`); o.value=c.contact_key; select.input.append(o); }); };
    search.input.addEventListener('input',fill); fill(); box.append(search.wrap,select.wrap);
    dialog('Follow-up untuk siapa?',box,[button('Batal',closeDialog),button('Lanjut',()=>{
      const c=state.contacts.find(x=>x.contact_key===select.input.value); if(!c) return notice('Pilih kontak dulu',true);
      const entity=c.customers[0]?{entity_type:'crm_customer',entity_id:c.customers[0].id}:{entity_type:'crm_lead',entity_id:c.leads[0].id};
      return taskDialog({...entity,label:c.name},loadTasks);
    },'primary')]);
  }));

  // ── Lead baru dari CRM ─────────────────────────────────────────────────────
  function leadDialog(prefill={},after=null) {
    const nama=field('Nama','text',prefill.nama||''), wa=field('Nomor WhatsApp','tel',prefill.whatsapp||''), brief=field('Kebutuhan (opsional)','textarea',''), note=field('Catatan internal (opsional)','textarea','');
    nama.input.maxLength=120; wa.input.placeholder='0812xxxxxxx'; brief.input.placeholder='Mis. neon box 2x1 m untuk toko';
    const box=ce('div'), hint=ce('div','lead-hint'); hint.hidden=true;
    box.append(nama.wrap,hint,wa.wrap,brief.wrap,note.wrap,ce('p','muted','Lead dari CRM tidak otomatis setuju menerima promosi. Izin promosi tetap dicatat dari formulir pelanggan.'));
    // Nama mirip pelanggan ERP tanpa nomor: kemungkinan pelanggan lama, tautkan saja supaya tidak dobel.
    const pool=(state.contacts.length?Promise.resolve(state.contacts):api('/crm/contacts')).then(rows=>rows.filter(numberless)).catch(()=>[]);
    let hintTimer;
    nama.input.addEventListener('input',()=>{ clearTimeout(hintTimer); hintTimer=setTimeout(async()=>{
      const match=(await pool).map(c=>[c,nameMatch(nama.input.value,c.name)]).filter(([,score])=>score>0).sort((a,b)=>b[1]-a[1])[0]?.[0];
      hint.hidden=!match; if(!match) return hint.replaceChildren();
      hint.replaceChildren(ce('span','',`Mungkin pelanggan lama: ${match.name} (belum bernomor).`),button(`Tautkan ke ${match.name}`,()=>action(async()=>{
        if(!wa.input.value.trim()) { wa.input.focus(); throw new Error('Isi nomor WhatsApp dulu, lalu tautkan'); }
        const r=await saveCustomerPhone(match.customers[0],wa.input.value,prefill.whatsapp?'chat':'manual'); closeDialog();
        state.contacts=await api('/crm/contacts').catch(()=>state.contacts);
        if(after) await after(r); else await openContactPage(r.contact_key);
      })));
    },250); });
    dialog('Tambah lead',box,[button('Batal',closeDialog),button('Simpan lead',()=>action(async()=>{
      const lead=await post('/crm/leads',{nama:nama.input.value,whatsapp:wa.input.value,brief:brief.input.value,catatan:note.input.value});
      closeDialog(); notice(`Lead ${lead.nama} tersimpan di ERP`);
      state.contacts=await api('/crm/contacts').catch(()=>state.contacts);
      if(after) await after(lead); else await openContactPage(lead.contact_key);
    }),'primary')]);
  }
  $('new-lead').addEventListener('click',()=>leadDialog());

  // ── Laporan ─────────────────────────────────────────────────────────────────
  // Satu filter (periode) di atas semua kartu; grafik HTML/CSS dengan tooltip yang
  // tidak menjadi satu-satunya jalan membaca angka (nilai tertulis atau ada tabel).
  state.reportDays=30;
  const rupiahShort=(v)=>{ const n=Number(v)||0, a=Math.abs(n);
    if(a>=1e9) return `Rp ${(n/1e9).toLocaleString('id-ID',{maximumFractionDigits:1})} M`;
    if(a>=1e6) return `Rp ${(n/1e6).toLocaleString('id-ID',{maximumFractionDigits:1})} jt`;
    if(a>=1e3) return `Rp ${(n/1e3).toLocaleString('id-ID',{maximumFractionDigits:0})} rb`;
    return rupiah(n); };
  const tip=ce('div','viz-tip'); tip.hidden=true; tip.setAttribute('role','tooltip'); document.body.append(tip);
  function showTip(target,lines,event) {
    tip.replaceChildren(...lines.map(([value,label,cls])=>{ const row=ce('div','viz-tip-row'); if(cls) row.append(ce('span',`viz-key ${cls}`)); row.append(ce('strong','',value),ce('span','',label)); return row; }));
    tip.hidden=false;
    const r=target.getBoundingClientRect(), x=event?.clientX ?? r.left+r.width/2, y=event?.clientY ?? r.top;
    const w=tip.offsetWidth, h=tip.offsetHeight;
    tip.style.left=`${Math.min(Math.max(8,x-w/2),innerWidth-w-8)}px`; tip.style.top=`${y-h-12<8?y+16:y-h-12}px`;
  }
  const hideTip=()=>{ tip.hidden=true; };
  function hoverable(node,lines) {
    node.tabIndex=0;
    node.addEventListener('pointermove',e=>showTip(node,lines(),e)); node.addEventListener('pointerleave',hideTip);
    node.addEventListener('focus',()=>showTip(node,lines())); node.addEventListener('blur',hideTip);
  }
  function reportCard(title,subtitle,...children) { const card=ce('section','panel report-card'); const head=ce('div','report-card-head'); head.append(ce('h3','',title)); if(subtitle) head.append(ce('p','muted',subtitle)); card.append(head,...children); return card; }
  function statTile(label,value,detail,cls='') { const t=ce('div',`stat-tile ${cls}`.trim()); t.append(ce('span','stat-label',label),ce('strong','stat-value',value)); if(detail) t.append(ce('span','stat-detail',detail)); return t; }
  function hbars(rows,{label,value,valueText,tipLines}) {
    const max=Math.max(...rows.map(value),0)||1; const box=ce('div','hbars'); box.setAttribute('role','list');
    rows.forEach(r=>{
      const row=ce('div','hbar-row'); row.setAttribute('role','listitem');
      const track=ce('div','hbar-track'); const fill=ce('div','hbar-fill'); fill.style.width=`${(value(r)/max)*100}%`; track.append(fill);
      row.append(ce('span','hbar-label',label(r)),track,ce('span','hbar-value',valueText(r)));
      row.setAttribute('aria-label',`${label(r)}: ${valueText(r)}`);
      hoverable(row,()=>tipLines(r)); box.append(row);
    });
    return box;
  }
  function trendChart(weeks) {
    const wrap=ce('div','trend');
    const legend=ce('div','viz-legend'); [['viz-1','Peluang baru'],['viz-2','Menang (jadi order)']].forEach(([cls,label])=>{ const item=ce('span','viz-legend-item'); item.append(ce('span',`viz-key ${cls}`),ce('span','',label)); legend.append(item); });
    const max=Math.max(1,...weeks.flatMap(w=>[w.created,w.won]));
    const top=Math.max(2,Math.ceil(max/2)*2); // even, so the middle gridline is a whole number
    const plot=ce('div','trend-plot');
    const grid=ce('div','trend-grid'); [top,top/2,0].forEach(v=>{ const line=ce('div','trend-gridline'); line.append(ce('span','',v.toLocaleString('id-ID'))); grid.append(line); });
    const cols=ce('div','trend-cols');
    const weekLabel=(w)=>new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short'}).format(new Date(`${w.week_start}T00:00:00`));
    weeks.forEach(w=>{
      const g=ce('div','trend-group'); const bars=ce('div','trend-bars');
      [['viz-1',w.created],['viz-2',w.won]].forEach(([cls,v])=>{ const b=ce('span',`trend-bar ${cls}`); b.style.height=`${(v/top)*100}%`; bars.append(b); });
      g.append(bars,ce('span','trend-x',weekLabel(w)));
      g.setAttribute('aria-label',`Minggu ${weekLabel(w)}: ${w.created} peluang baru, ${w.won} menang`);
      hoverable(g,()=>[[`Minggu ${weekLabel(w)}`,''],[String(w.created),'peluang baru','viz-1'],[String(w.won),`menang${w.won?` · ${rupiahShort(w.won_value)}`:''}`,'viz-2']]);
      cols.append(g);
    });
    plot.append(grid,cols);
    const table=ce('table','report-table'); table.hidden=true;
    const thead=ce('thead'); const hr=ce('tr'); ['Minggu mulai','Peluang baru','Menang','Nilai menang'].forEach(h=>hr.append(ce('th','',h))); thead.append(hr);
    const tbody=ce('tbody'); weeks.forEach(w=>{ const tr=ce('tr'); [weekLabel(w),w.created,w.won,rupiah(w.won_value)].forEach(v=>tr.append(ce('td','',String(v)))); tbody.append(tr); });
    table.append(thead,tbody);
    const toggle=ce('button','link-button','Tampilkan tabel'); toggle.type='button';
    toggle.addEventListener('click',()=>{ table.hidden=!table.hidden; plot.hidden=!table.hidden; toggle.textContent=table.hidden?'Tampilkan tabel':'Tampilkan grafik'; });
    wrap.append(legend,plot,table,toggle);
    return wrap;
  }
  function ownerTable(owners) {
    if(!owners.length) return ce('p','muted','Belum ada peluang.');
    const scroll=ce('div','table-scroll'); const table=ce('table','report-table');
    const hr=ce('tr'); ['Owner','Terbuka','Nilai terbuka','Menang','Nilai menang','Gagal'].forEach(h=>hr.append(ce('th','',h)));
    const thead=ce('thead'); thead.append(hr); const tbody=ce('tbody');
    owners.forEach(o=>{ const tr=ce('tr'); [o.name,o.open,rupiahShort(o.open_value),o.won,rupiahShort(o.won_value),o.lost].forEach((v,i)=>tr.append(ce('td',i?'num':'',String(v)))); tbody.append(tr); });
    table.append(thead,tbody); scroll.append(table); return scroll;
  }
  const migrationNote=(what)=>ce('p','muted',`${what} muncul setelah migrasi detail peluang (20261008104036) diterapkan.`);
  async function loadReports() {
    const root=$('reports'); root.classList.add('refreshing');
    document.querySelectorAll('#report-range .chip').forEach(c=>{ const on=Number(c.dataset.days)===state.reportDays; c.classList.toggle('active',on); c.setAttribute('aria-pressed',String(on)); });
    if(!root.childElementCount) loading(root);
    try { state.report=await api(`/crm/reports?days=${state.reportDays}`); renderReports(); }
    finally { root.classList.remove('refreshing'); }
  }
  document.querySelectorAll('#report-range .chip').forEach(c=>c.addEventListener('click',()=>{ state.reportDays=Number(c.dataset.days); action(loadReports); }));
  // Inbox & SLA: yang menunggu sekarang + waktu tangani per giliran (audit "sudah dibalas"/selesai).
  function inboxReportCard(t,days) {
    const pct=(v)=>v===null?'—':`${Math.round(v*100)}%`, mins=(v)=>v===null?'—':`${v} mnt`;
    const body=ce('div');
    body.append(ce('p','muted',`${t.awaiting} menunggu sekarang · ${t.late} lewat SLA · ${t.handled.count} giliran ditangani, rata-rata ${mins(t.handled.avg_minutes)} kerja, ${pct(t.handled.within_sla)} tepat SLA`));
    if(!t.by_agent.length) { body.append(ce('p','muted','Belum ada chat yang menunggu atau ditangani di periode ini.')); return reportCard(`Inbox & SLA · ${days} hari`,null,body); }
    const scroll=ce('div','table-scroll'), table=ce('table','report-table'), hr=ce('tr'), thead=ce('thead'), tbody=ce('tbody');
    ['Agen','Menunggu','Lewat SLA','Ditangani','Rata-rata','Tepat SLA'].forEach(h=>hr.append(ce('th','',h))); thead.append(hr);
    t.by_agent.forEach(a=>{ const tr=ce('tr'); tr.append(ce('td','',a.name),ce('td','',String(a.awaiting)),ce('td','',String(a.late)),ce('td','',String(a.handled)),ce('td','',mins(a.avg_minutes)),ce('td','',pct(a.within_sla))); if(a.late) tr.classList.add('stale'); tbody.append(tr); });
    table.append(thead,tbody); scroll.append(table); body.append(scroll);
    return reportCard(`Inbox & SLA · ${days} hari`,'Waktu tangani dihitung dalam menit kerja, dari pesan pelanggan sampai ditandai sudah dibalas atau selesai',body);
  }
  function renderReports() {
    const r=state.report, root=$('reports'); hideTip();
    $('report-updated').textContent=`Diperbarui ${fmtDate(r.generated_at)}`;
    const kpis=ce('div','stat-row');
    kpis.append(
      statTile('Pipeline terbuka',rupiahShort(r.pipeline.open_value),`${r.pipeline.open_count} peluang aktif`),
      statTile(`Menang ${r.days} hari`,rupiahShort(r.period.won_value),`${r.period.won} jadi order`),
      statTile('Win rate',r.period.win_rate===null?'—':`${Math.round(r.period.win_rate*100)}%`,`${r.period.won} menang · ${r.period.lost} gagal`),
      statTile(`Peluang baru ${r.days} hari`,String(r.period.created),'dibuat di periode ini'),
      statTile('Chat menunggu balasan',r.inbox.awaiting_reply===null?'—':String(r.inbox.awaiting_reply),r.inbox.triage?`${r.inbox.triage.late} lewat SLA · ${r.inbox.unassigned} tanpa PJ`:`${r.inbox.open} terbuka · ${r.inbox.unassigned} tanpa PJ`,r.inbox.triage?.late||r.inbox.awaiting_reply?'attention':''),
      statTile('Follow-up terlambat',String(r.tasks.overdue),`${r.tasks.open} follow-up terbuka`,r.tasks.overdue?'attention':''),
      ...(r.quotes?[statTile('Penawaran menunggu',rupiahShort(r.quotes.waiting.value),`${r.quotes.waiting.count} SPH terkirim · ${r.quotes.stale.count} > ${r.quotes.stale.days} hari`,r.quotes.stale.count?'attention':'')]:[]),
      statTile('Peluang terbengkalai',String(r.pipeline.quiet_count??'—'),'tanpa perubahan & follow-up ≥ 7 hari',r.pipeline.quiet_count?'attention':''),
    );
    const stageCard=reportCard('Pipeline per tahap','Semua peluang saat ini, menurut nilai estimasi',
      hbars(r.pipeline.stages,{ label:x=>stages[x.stage], value:x=>x.value, valueText:x=>`${rupiahShort(x.value)} · ${x.count}`, tipLines:x=>[[rupiah(x.value),stages[x.stage]],[String(x.count),'peluang']] }));
    const trendCard=reportCard('Tren 8 minggu','Peluang baru dibandingkan peluang yang jadi order, per minggu',trendChart(r.weeks));
    const lostCard=reportCard(`Alasan gagal · ${r.days} hari`,null,
      r.lost_reasons===null?migrationNote('Alasan gagal'):r.lost_reasons.length?hbars(r.lost_reasons,{ label:x=>x.key, value:x=>x.count, valueText:x=>String(x.count), tipLines:x=>[[String(x.count),x.key],[rupiah(x.value),'nilai hilang']] }):ce('p','muted','Belum ada peluang gagal di periode ini.'));
    const sourceCard=reportCard(`Sumber peluang baru · ${r.days} hari`,null,
      r.sources===null?migrationNote('Sumber peluang'):r.sources.length?hbars(r.sources,{ label:x=>sources[x.key]||x.key, value:x=>x.count, valueText:x=>String(x.count), tipLines:x=>[[String(x.count),sources[x.key]||x.key],[rupiah(x.value),'nilai estimasi']] }):ce('p','muted','Belum ada peluang baru di periode ini.'));
    const ownerCard=reportCard('Kinerja per owner',`Peluang terbuka saat ini; menang & gagal dalam ${r.days} hari`,ownerTable(r.owners));
    const overdue=ce('div','profile-list');
    if(!r.tasks.overdue_by.length) overdue.append(ce('p','muted','Tidak ada follow-up terlambat.'));
    r.tasks.overdue_by.forEach(x=>{ const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',x.name)); row.append(main,ce('span','due-chip overdue',`${x.count} terlambat`)); overdue.append(row); });
    const overdueCard=reportCard('Follow-up terlambat per orang',null,overdue);
    const quoteBody=ce('div');
    if(r.quotes) {
      quoteBody.append(ce('p','muted',`${r.quotes.drafted.count} draft order belum ada SPH (${rupiahShort(r.quotes.drafted.value)}) · ${r.quotes.waiting.count} SPH menunggu jawaban`));
      if(!r.quotes.top_waiting.length) quoteBody.append(ce('p','muted','Tidak ada SPH yang menunggu jawaban.'));
      else { const scroll=ce('div','table-scroll'); const table=ce('table','report-table'); const hr=ce('tr'); ['Order','Peluang','Nilai','SPH terakhir'].forEach(h=>hr.append(ce('th','',h))); const thead=ce('thead'); thead.append(hr); const tbody=ce('tbody');
        r.quotes.top_waiting.forEach(q=>{ const tr=ce('tr'); const num=ce('td'); num.append(erpLink(q.order_id,q.nomor_order,'link-button'));
          tr.append(num,ce('td','',q.title||'—'),ce('td','',rupiahShort(q.total)),ce('td','',`${q.days_waiting??'—'} hari lalu`)); if(q.days_waiting>=r.quotes.stale.days) tr.classList.add('stale'); tbody.append(tr); });
        table.append(thead,tbody); scroll.append(table); quoteBody.append(scroll); }
    }
    const quoteCard=reportCard('Penawaran menunggu jawaban','Draft order ERP dengan SPH terkirim, belum dikonfirmasi; urut nilai terbesar',quoteBody);
    const grid=ce('div','report-grid');
    grid.append(stageCard,trendCard,quoteCard,lostCard,sourceCard,ownerCard,overdueCard);
    if(r.inbox.triage) grid.append(inboxReportCard(r.inbox.triage,r.days));
    root.replaceChildren(kpis,grid);
  }

  // ── Penawaran = draft order ERP + SPH ERP (satu sumber) ─────────────────────
  // CRM menyiapkan draft order dari peluang; SPH dibuat, dicetak, dan diubah di ERP.
  const ERP_URL='https://app.lacosindonesia.com/';
  const erpOrderUrl=(id)=>`${ERP_URL}?order=${encodeURIComponent(id)}#penjualan`;
  // Label sama dengan ERP (frontend/modules/order-workflow.js).
  const erpStatuses={ draft:'Draft', negotiation:'Negosiasi', confirmed:'Dikonfirmasi', design_in_progress:'Sedang Didesain', design_review:'Menunggu Approval', revision_requested:'Revisi', design_approved:'Desain Disetujui', ready_for_production:'Antri Cetak/Cutting', ready_for_assembly:'Siap Dirakit', in_production:'Sedang Dirakit', production_done:'Produksi Selesai', handover_pending:'Menunggu Finalisasi', picked_up:'Diambil Customer', installation_scheduled:'Jadwal Pemasangan', installation_done:'Pemasangan Selesai', done:'Selesai', cancelled:'Dibatalkan' };
  const erpLabel=(s)=>erpStatuses[s]||orderStatus(s);
  const orderOpen=(o)=>Boolean(o?.order_id) && ['draft','negotiation'].includes(o.erp_order?.status);
  async function loadCatalog() { if(!state.catalog) state.catalog=await api('/crm/catalog'); return state.catalog; }
  function quoteTotals(items,discountPct,ppnRate) {
    const subtotal=items.reduce((s,i)=>s+Math.round((Number(i.qty)||0)*Math.round(Number(i.unit_price)||0)),0);
    const discount=Math.round(subtotal*(Number(discountPct)||0)/100), ppn=Math.round((subtotal-discount)*ppnRate);
    return { subtotal, discount, ppn, total:subtotal-discount+ppn };
  }
  function erpLink(id,label='Buka order & SPH di ERP',variant='btn btn-ghost') { const a=ce('a',variant,label); a.href=erpOrderUrl(id); a.target='_blank'; a.rel='noopener'; return a; }
  // opts.items: item siap pakai (mis. hasil ekstrak AI — harga sudah harga katalog dari Worker).
  async function erpOrderDialog(o,opts={}) {
    if(!moneyOn()) throw new Error('Menyusun penawaran (harga & diskon) butuh izin penjualan.'); // Worker juga 403
    const catalog=await loadCatalog(), maxDisc=catalog.max_discount_pct??10;
    const items=(opts.items||[]).map(it=>({ product_id:it.product_id||null, name:String(it.name||'').slice(0,200), qty:it.qty||1, unit:it.unit||'pcs', unit_price:Number(it.unit_price)||0,
      ...(it.pricing_model?{pricing_model:it.pricing_model}:{}), ...(it.pricing_model==='area'?{panjang:it.panjang??'',lebar:it.lebar??''}:{}) }));
    const box=ce('div','quote-editor');
    box.append(ce('p','muted',`Membuat draft order ERP untuk “${o.title}”. Setelah itu SPH dibuat & dicetak di ERP dengan template yang sama seperti biasa.`));
    const pick=ce('div','quote-pick'); const search=field('Tambah dari katalog produk ERP'); search.input.placeholder='Ketik nama atau kode produk';
    const results=ce('div','quote-results'); results.hidden=true;
    const showResults=()=>{ const q=search.input.value.trim().toLowerCase(); results.replaceChildren(); if(!q){ results.hidden=true; return; }
      const rows=catalog.items.filter(p=>p.nama.toLowerCase().includes(q)||String(p.kode_produk||'').toLowerCase().includes(q)).slice(0,8);
      if(!rows.length) results.append(ce('p','muted','Tidak ada produk yang cocok. Pakai "Tambah item kustom".'));
      rows.forEach(p=>{ const b=ce('button','quote-result'); b.type='button'; b.append(ce('strong','',p.nama),ce('small','',`${p.kode_produk?`${p.kode_produk} · `:''}${rupiah(p.harga_jual)} / ${p.pricing_model==='area'?'m²':p.satuan||'pcs'}`));
        b.addEventListener('click',()=>{ items.push({ product_id:p.id, name:p.nama, qty:1, unit:p.pricing_model==='area'?'m²':(p.satuan||'pcs'), unit_price:Number(p.harga_jual)||0, pricing_model:p.pricing_model, ...(p.pricing_model==='area'?{panjang:'',lebar:''}:{}) }); search.input.value=''; results.hidden=true; renderItems(); }); results.append(b); });
      results.hidden=false; };
    search.input.addEventListener('input',showResults);
    const custom=button('Tambah item kustom',()=>{ items.push({ product_id:null, name:'', qty:1, unit:'pcs', unit_price:0 }); renderItems(); list.lastElementChild?.querySelector('input')?.focus(); });
    pick.append(search.wrap,results,custom);
    const list=ce('div','quote-items');
    const disc=field(`Diskon (%) · maks ${maxDisc}%`,'number','0'); disc.input.min='0'; disc.input.max=String(maxDisc); disc.input.step='0.5';
    const ppnWrap=ce('label','check-field'); const ppn=ce('input'); ppn.type='checkbox'; ppnWrap.append(ppn,ce('span','',`Order kena PPN ${Math.round(catalog.ppn_rate*100)}% (PKP)`));
    const settings=ce('div','quote-settings'); settings.append(disc.wrap,ppnWrap);
    const totals=ce('div','quote-totals');
    const renderTotals=()=>{ const t=quoteTotals(items,disc.input.value,ppn.checked?catalog.ppn_rate:0); totals.replaceChildren();
      const row=(k,v,strong=false)=>{ const r=ce('div',`quote-total-row${strong?' grand':''}`); r.append(ce('span','',k),ce('span','',v)); totals.append(r); };
      row('Subtotal',rupiah(t.subtotal)); if(t.discount) row(`Diskon ${disc.input.value}%`,`− ${rupiah(t.discount)}`); if(t.ppn) row(`PPN ${Math.round(catalog.ppn_rate*100)}%`,`+ ${rupiah(t.ppn)}`); row('Total',rupiah(t.total),true);
      if(Number(disc.input.value)>maxDisc) totals.append(ce('p','warning',`Diskon maksimal ${maxDisc}%.`)); };
    function renderItems() {
      list.replaceChildren();
      if(!items.length) list.append(ce('p','muted quote-empty','Belum ada item. Cari di katalog atau tambah item kustom.'));
      items.forEach((it,i)=>{
        const card=ce('div','quote-item'); const head=ce('div','quote-item-head'); head.append(ce('strong','',`Item ${i+1}${it.product_id?' · katalog':''}`),iconButton('close','Hapus item',()=>{ items.splice(i,1); renderItems(); }));
        const name=field('Nama item','text',it.name); name.input.maxLength=200; name.input.addEventListener('input',()=>{ it.name=name.input.value; });
        const grid=ce('div','quote-item-grid');
        const qty=field(it.pricing_model==='area'?'Luas (m²)':'Qty','number',String(it.qty)); qty.input.min='0'; qty.input.step='0.01';
        const unit=field('Satuan','text',it.unit||'pcs'); unit.input.maxLength=20; unit.input.addEventListener('input',()=>{ it.unit=unit.input.value; });
        const price=field('Harga satuan (Rp)','number',String(it.unit_price)); price.input.min='0';
        const line=ce('div','quote-line'); const lineVal=()=>{ line.textContent=rupiah(Math.round((Number(it.qty)||0)*Math.round(Number(it.unit_price)||0))); };
        qty.input.addEventListener('input',()=>{ it.qty=qty.input.value; lineVal(); renderTotals(); });
        price.input.addEventListener('input',()=>{ it.unit_price=price.input.value; lineVal(); renderTotals(); });
        if(it.pricing_model==='area' || it.panjang!==undefined) {
          const p=field('Panjang (cm)','number',it.panjang??''), l=field('Lebar (cm)','number',it.lebar??'');
          const sync=()=>{ it.panjang=p.input.value; it.lebar=l.input.value; const a=(Number(p.input.value)||0)*(Number(l.input.value)||0)/10000; if(a>0){ it.qty=Math.round(a*100)/100; qty.input.value=String(it.qty); lineVal(); renderTotals(); } };
          p.input.addEventListener('input',sync); l.input.addEventListener('input',sync);
          grid.append(p.wrap,l.wrap);
        }
        grid.append(qty.wrap,unit.wrap,price.wrap);
        if(['letter','neon'].includes(it.pricing_model)) card.append(ce('p','muted','Harga huruf/neon dihitung di Kalkulator ERP. Sesuaikan harga & qty di sini.'));
        lineVal(); card.prepend(head); card.append(name.wrap,grid,line); list.append(card);
      });
      renderTotals();
    }
    disc.input.addEventListener('input',renderTotals); ppn.addEventListener('change',renderTotals);
    box.append(pick,list,settings,totals,ce('p','muted','Spesifikasi, perihal, dan catatan SPH diisi di ERP saat membuat SPH.')); renderItems();
    const payload=()=>({ items:items.map(({pricing_model,...i})=>({...i,panjang:i.panjang===''?null:i.panjang,lebar:i.lebar===''?null:i.lebar})), discount_pct:Number(disc.input.value)||0, ppn:ppn.checked });
    dialog(`Penawaran · ${o.title}`,box,[button('Batal',closeDialog),button('Buat draft order ERP',()=>action(async()=>{
      if(!items.length) throw new Error('Tambahkan minimal satu item');
      const r=await post(`/crm/opportunities/${o.id}/erp-order`,payload());
      closeDialog(); notice(`Draft order ${r.nomor_order} dibuat di ERP. Lanjutkan SPH di ERP.`);
      await refreshOpportunityViews();
      const fresh=await findOpportunity(o.id); if(fresh) await opportunityDetail(fresh);
    }),'primary')]);
    $('dialog').querySelector('.dialog-shell').classList.add('wide');
  }
  async function erpOrderSection(o) {
    const wrap=ce('div','profile-list');
    if(!o.order_id) { wrap.append(ce('p','muted',o.stage==='lost'?'Peluang gagal; tidak ada penawaran.':'Belum ada penawaran. Buat draft order ERP untuk mulai SPH.')); return wrap; }
    let data; try { data=await api(`/crm/opportunities/${o.id}/erp-order`); } catch(e) { wrap.append(ce('p','warning',e.message)); return wrap; }
    const {order,items,documents}=data;
    const head=ce('div','profile-row'); const main=ce('div','row-main');
    main.append(ce('strong','',order.nomor_order),ce('small','',moneyOn()?`${rupiah(order.total)}${Number(order.diskon)?` · diskon ${Number(order.diskon)}%`:''}${order.tax_ppn?' · PPN':''}${order.paid?` · dibayar ${rupiah(order.paid)}`:''}`:`${items.length} item`));
    head.append(main,ce('span',`badge ${order.status==='cancelled'?'neutral':['draft','negotiation'].includes(order.status)?'disconnected':'ok'}`,erpLabel(order.status)));
    wrap.append(head);
    const ul=ce('ul','erp-items'); items.forEach(it=>ul.append(ce('li','',`${it.nama} — ${Number(it.qty).toLocaleString('id-ID')} ${it.satuan||''}${moneyOn()?` × ${rupiah(it.harga_satuan)}`:''}`))); if(items.length) wrap.append(ul);
    if(moneyOn()) wrap.append(ce('small','muted',documents.length?`SPH: ${documents.map(d=>`${d.doc_number} (${fmtDate(d.created_at)})`).join(' · ')}`:'Belum ada SPH. Buat dan cetak SPH di ERP.'));
    wrap.append(erpLink(order.id));
    return wrap;
  }
  function confirmOrderDialog(o) {
    const box=ce('div'); box.append(ce('p','',`Konfirmasi order ${o.erp_order?.nomor_order||''} di ERP?`),ce('p','muted','Status order menjadi Dikonfirmasi (masuk alur desain & produksi ERP) dan peluang menjadi Deal. Pastikan pelanggan sudah menyetujui SPH.'));
    dialog('Konfirmasi order',box,[button('Batal',closeDialog),button('Konfirmasi order',()=>action(async()=>{ const r=await post(`/crm/opportunities/${o.id}/confirm`); closeDialog(); notice(`Order ${r.nomor_order||''} dikonfirmasi · Deal`); await refreshOpportunityViews(); }),'primary')]);
  }

  // ── Notifikasi CRM: tabel notifications ERP, tipe crm_* milik user ini ──────
  state.notifs=[];
  // Rute per notifikasi (bukan per tipe), supaya notifikasi chat bisa membuka chat-nya: ['inbox',{c:id}].
  function notifRoute(n) {
    if(['crm_message','crm_sla','crm_snooze','crm_mention'].includes(n.type)) return ['inbox',{c:String(n.ref_id||'').split('@')[0]}];
    if(n.type==='crm_followup' || n.type==='crm_digest') return ['tasks'];
    if(n.type==='crm_lead') return ['contacts',{filter:'new'}];
    return ['inbox'];
  }
  async function loadNotifs() {
    const rows=await api('/notifications').catch(()=>null); if(!rows) return;
    // Admin ERP menerima notifikasi semua orang dari /notifications; lonceng CRM hanya milik sendiri.
    state.notifs=rows.filter(n=>String(n.type).startsWith('crm_') && n.user_id===state.user.id);
    const unread=state.notifs.filter(n=>!n.read).length;
    $('notif-dot').hidden=!unread; $('notif-btn').setAttribute('aria-label',unread?`Notifikasi, ${unread} belum dibaca`:'Notifikasi');
    if(!$('notif-panel').hidden) renderNotifs();
  }
  function renderNotifs() {
    const head=ce('div','notif-head'); head.append(ce('strong','','Notifikasi'));
    const unread=state.notifs.filter(n=>!n.read);
    if(unread.length) head.append(button('Tandai semua dibaca',()=>action(async()=>{ await Promise.all(unread.map(n=>post(`/notifications/${n.id}/read`))); await loadNotifs(); })));
    const list=ce('div','notif-list');
    if(!state.notifs.length) list.append(ce('p','muted notif-empty','Belum ada notifikasi. Chat baru, peringatan SLA, pengingat follow-up, dan lead baru muncul di sini.'));
    state.notifs.slice(0,30).forEach(n=>{
      const b=ce('button',`notif-item${n.read?'':' unread'}`); b.type='button'; b.append(ce('strong','',n.title),ce('span','',n.body),ce('small','',fmtDate(n.created_at)));
      // Tidak memanggil closeNotifs(): goPage() mengosongkan tumpukan, panel ikut tertutup.
      b.addEventListener('click',()=>action(async()=>{ if(!n.read) post(`/notifications/${n.id}/read`).then(loadNotifs).catch(()=>{}); const [page,params]=notifRoute(n); await routeTo(page,params); }));
      list.append(b);
    });
    $('notif-panel').replaceChildren(head,list);
  }
  function showNotifs(open) { $('notif-panel').hidden=!open; $('notif-btn').setAttribute('aria-expanded',String(open)); }
  function openNotifs() { renderNotifs(); showNotifs(true); pushLayer('notif',()=>showNotifs(false)); loadNotifs(); }
  function closeNotifs() { if(!dismiss('notif')) showNotifs(false); }
  $('notif-btn').addEventListener('click',e=>{ e.stopPropagation(); if($('notif-panel').hidden) openNotifs(); else closeNotifs(); });
  document.addEventListener('click',e=>{ if(!$('notif-panel').hidden && !$('notif-panel').contains(e.target)) closeNotifs(); });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('notif-panel').hidden) { closeNotifs(); $('notif-btn').focus(); } });
  let notifPoll=null;
  function startNotifPoll() { if(notifPoll) return; loadNotifs(); notifPoll=setInterval(()=>{ if(document.visibilityState==='visible') loadNotifs(); },60000); }
  // Hash = halaman (#tasks, #contacts?filter=new, #inbox?c=<id chat>). Dipakai tautan notifikasi, push & refresh.
  // drill: dari isi halaman (kembali ke halaman ini), bukan dari menu/notifikasi.
  const isUuid=(v)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v||''));
  async function routeTo(page,params={},{drill=false}={}) {
    if(page==='contacts' && params?.filter && contactFilters[params.filter]) state.contactFilter=params.filter;
    await (drill?openPage(page):goPage(page));
    if(page==='inbox' && isUuid(params?.c)) await openConversation(params.c);
  }
  function routeFromHash(hash) { const [page,query]=String(hash||'').replace(/^#/,'').split('?'); return names[page] && page!=='contact' ? [page,Object.fromEntries(new URLSearchParams(query||''))] : null; }
  // ── Push di perangkat ini (pola sama dengan initPushSubscription ERP) ────────
  const pushSupported=()=>'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos=()=>/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.navigator.standalone;
  const vapidKey=(b64)=>{ const s=(b64+'='.repeat((4-b64.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'); return Uint8Array.from(atob(s),c=>c.charCodeAt(0)); };
  const b64url=(buf)=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  async function pushRegistration() { await navigator.serviceWorker.register('/sw.js'); return navigator.serviceWorker.ready; }
  const pushBody=(sub)=>({ endpoint:sub.endpoint, p256dh:b64url(sub.getKey('p256dh')), auth:b64url(sub.getKey('auth')), app:'crm' });
  async function updatePushToggle({resync=false}={}) {
    const btn=$('push-toggle');
    const label=btn.querySelector('.nav-label');
    if(!pushSupported()) { btn.hidden=!isIos(); label.textContent='Notifikasi di iPhone'; btn.dataset.mode='ios'; return; }
    btn.hidden=false; btn.dataset.mode='';
    const reg=await pushRegistration().catch(()=>null); const sub=reg?await reg.pushManager.getSubscription().catch(()=>null):null;
    label.textContent=sub?'Matikan notifikasi':(Notification.permission==='denied'?'Notifikasi diblokir':'Aktifkan notifikasi');
    // Kirim ulang tiap boot: mengikat perangkat ke user yang login dan menandai baris lama
    // dengan app 'crm' (worker memilih langganan per aplikasi — tanpa itu push ERP+CRM dobel).
    if(resync && sub && Notification.permission==='granted') post('/push/subscribe',pushBody(sub)).catch(()=>{});
  }
  $('push-toggle').addEventListener('click',()=>action(async()=>{
    if($('push-toggle').dataset.mode==='ios') return notice('Di iPhone: buka CRM di Safari → Bagikan → Tambah ke Layar Utama, lalu buka dari ikon itu dan aktifkan notifikasi.');
    const reg=await pushRegistration(); const existing=await reg.pushManager.getSubscription();
    if(existing) { await api('/push/subscribe',{method:'DELETE',body:JSON.stringify({endpoint:existing.endpoint})}).catch(()=>{}); await existing.unsubscribe(); notice('Notifikasi dimatikan di perangkat ini'); return updatePushToggle(); }
    if(Notification.permission==='denied') throw new Error('Izin notifikasi diblokir di browser. Aktifkan lewat pengaturan situs.');
    if(await Notification.requestPermission()!=='granted') throw new Error('Izin notifikasi tidak diberikan');
    const {public_key}=await api('/push/vapid-public-key'); if(!public_key) throw new Error('Notifikasi belum dikonfigurasi di server');
    const sub=await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:vapidKey(public_key) });
    await post('/push/subscribe',pushBody(sub));
    notice('Notifikasi aktif di perangkat ini'); await updatePushToggle();
  }));
  if('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message',ev=>{ if(ev.data?.type!=='PUSH_CLICK') return; const r=routeFromHash(String(ev.data.url).split('#')[1]); if(r) action(()=>routeTo(...r)); });

  async function loadCampaigns() { const [campaigns,templates]=await Promise.all([api('/crm/campaigns'),api('/crm/templates')]); state.campaigns=campaigns;state.templates=templates;renderCampaigns(); }
  function renderCampaigns() {
    const manage=allowed('crm:campaign_manage');
    $('new-campaign').disabled=!state.templates.length;
    $('new-campaign').title=state.templates.length?'':'Buat template terlebih dahulu';
    const templateName=(id)=>state.templates.find(t=>t.id===id)?.name||'Template terhapus';
    const list=$('campaign-list'); if(!state.campaigns.length) empty(list,'Belum ada campaign',state.templates.length?'Buat campaign dari template yang ada.':'Buat template terlebih dahulu.'); else list.replaceChildren(...state.campaigns.map(c=>{
      const row=ce('div','row'); const main=ce('div','row-main'); main.append(ce('strong','',c.name),ce('small','',`Template: ${templateName(c.template_id)}`),ce('small','',`${campaignStatuses[c.status]||c.status} · ${c.audience_count} audiens · dibuat ${fmtDate(c.created_at)}`)); if(c.scheduled_at) main.append(ce('small','',`Rencana jadwal: ${fmtDate(c.scheduled_at)} (belum dijadwalkan kirim)`));
      const actions=ce('div','row-actions'); actions.append(button('Pratinjau',()=>action(()=>previewCampaign(c))));
      actions.append(button('Status penerima',()=>action(()=>recipientDialog(c))));
      const mine=c.created_by===state.user.id;
      if(c.status==='draft' && mine && manage) actions.append(button('Edit',()=>editCampaign(c)));
      if(c.status==='draft' && mine && manage) actions.append(button('Ajukan',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/submit`);await loadCampaigns();notice('Campaign menunggu persetujuan admin lain');})));
      if(c.status==='pending_approval' && !mine && allowed('crm:campaign_approve')) actions.append(button('Setujui',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/approve`);await loadCampaigns();notice('Disetujui; pengiriman tetap menunggu provider');}),'primary'));
      if(c.status==='pending_approval' && mine) actions.append(ce('span','badge neutral','Menunggu admin lain'));
      if(c.status==='approved' && manage) {
        if(channelReady() && state.health?.campaigns) actions.append(button(c.scheduled_at?'Jadwalkan':'Kirim sekarang',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/send`);await loadCampaigns();}),'primary'));
        else actions.append(ce('span','badge disconnected',channelReady()?'Kirim campaign belum tersedia':'Menunggu kanal WhatsApp'));
      }
      if(['draft','pending_approval','approved'].includes(c.status) && manage) actions.append(button('Batalkan',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/cancel`);await loadCampaigns();}),'danger'));
      row.append(main,actions); return row;
    }));
    // Template dari WhatsApp (provider_template_id) = disinkron dari WABA nomor kantor; sisanya lokal CRM.
    const tmpl=$('template-list'); if(!state.templates.length) empty(tmpl,'Belum ada template','Template adalah isi pesan yang dipakai campaign.'); else tmpl.replaceChildren(...state.templates.map(t=>{const row=ce('div','row'); const main=ce('div','row-main');const wa=Boolean(t.provider_template_id);main.append(ce('strong','',t.name),ce('small','template-body',t.body),ce('small','',wa?`WhatsApp · ${templateCategories[t.category]||t.category||'kategori ?'} · ${templateStatuses[t.provider_status]||t.provider_status}${t.provider_reason?` (${t.provider_reason})`:''}`:`Provider: ${templateStatuses[t.provider_status]||t.provider_status}`));row.append(main);const locked=state.campaigns.some(c=>c.template_id===t.id&&!['draft','cancelled'].includes(c.status));if(manage&&t.provider_status==='not_submitted'&&!locked){const actions=ce('div','row-actions');actions.append(button('Edit',()=>templateDialog(t)));row.append(actions);}return row;}));
  }
  async function previewCampaign(c) { const data=await api(`/crm/campaigns/${c.id}/preview`);const box=ce('div');box.append(ce('p','',`${data.count} kontak dengan izin promosi aktif.`),ce('p','warning',data.cost_note));if(data.recipients.length){const ul=ce('ul');data.recipients.slice(0,20).forEach(r=>ul.append(ce('li','',`${r.name} · ${r.phone_norm}`)));box.append(ul);}box.append(ce('p','muted','Tidak ada pengiriman atau antrean yang dibuat.'));dialog(`Pratinjau: ${c.name}`,box,[button('Tutup',closeDialog)]); }
  async function recipientDialog(c) { const rows=await api(`/crm/campaigns/${c.id}/recipients`);const box=ce('div');if(!rows.length) box.append(ce('p','muted','Belum ada penerima. Channel belum terhubung dan tidak ada antrean pengiriman.'));else rows.forEach(r=>{const item=ce('div','row');const main=ce('div','row-main');main.append(ce('strong','',r.phone_norm),ce('small','',`${recipientStatuses[r.status]||r.status} · ${fmtDate(r.updated_at)}`));if(r.error)main.append(ce('small','warning',r.error));item.append(main);box.append(item);});dialog(`Status penerima: ${c.name}`,box,[button('Tutup',closeDialog)]); }
  function templateDialog(t=null) {
    const box=ce('div'),name=field('Nama template','text',t?.name||''),body=field('Isi pesan','textarea',t?.body||'');
    box.append(name.wrap,body.wrap,ce('p','muted','Template masih lokal CRM sampai provider terhubung dan menyetujuinya.'));
    dialog(t?'Edit template':'Buat template',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{
      if(t) await patch(`/crm/templates/${t.id}`,{name:name.input.value,body:body.input.value}); else await post('/crm/templates',{name:name.input.value,body:body.input.value});
      closeDialog();await loadCampaigns();notice(t?'Template diperbarui':'Template dibuat');
    }),'primary')]);
  }
  $('new-template').addEventListener('click',()=>templateDialog());
  // Baca ulang template dari WABA nomor kantor (Dualhook); hanya-baca di sisi Meta.
  $('sync-templates').addEventListener('click',()=>action(async()=>{
    const r=await post('/crm/templates/sync'); await loadCampaigns();
    notice(`${r.synced} template dari WhatsApp (${r.approved} disetujui)${r.removed?` · ${r.removed} sudah dihapus di WhatsApp`:''}`);
  }));
  const segmentOptions=[['all','Semua kontak opt-in'],['customer','Pelanggan opt-in'],['lead','Leads opt-in'],['lead_new','Leads baru opt-in'],['lead_contacted','Leads dihubungi opt-in']];
  const segmentValue=(f)=>f?.lead_status?`lead_${f.lead_status}`:f?.source?.length===1?f.source[0]:'all';
  const segmentFilter=(value)=>value==='all'?{source:['customer','lead']}:value.startsWith('lead_')?{source:['lead'],lead_status:value.slice(5)}:{source:[value]};
  function editCampaign(c) { const box=ce('div'),name=field('Nama campaign','text',c.name),segment=field('Segmentasi','select',segmentValue(c.audience_filter),segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local',c.scheduled_at?new Date(c.scheduled_at).toISOString().slice(0,16):'');box.append(name.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Edit draft campaign',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/campaigns/${c.id}`,{name:name.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); }
  $('new-campaign').addEventListener('click',()=>{const box=ce('div'),name=field('Nama campaign'),template=field('Template','select','',state.templates.map(t=>[t.id,t.name])),segment=field('Segmentasi','select','all',segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local');box.append(name.wrap,template.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Buat draft campaign',box,[button('Batal',closeDialog),button('Simpan draft',()=>action(async()=>{await post('/crm/campaigns',{name:name.input.value,template_id:template.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); });

  // Segmen nilai (repeat/dorman) dihitung server dari seluruh order ERP; daftar biasa tidak menyentuhnya.
  // "Nomor belum valid" ikut memuat nilai: daftar kerja diurutkan dari pelanggan yang paling butuh nomor.
  const VALUE_SEGMENTS=['repeat','dormant'], VALUE_FILTERS=[...VALUE_SEGMENTS,'invalid'], DORMANT_DAYS=180;
  const valueSegment=()=>VALUE_SEGMENTS.includes(state.contactFilter)?state.contactFilter:null;
  const valueLoad=()=>VALUE_FILTERS.includes(state.contactFilter)?state.contactFilter:null;
  async function loadContacts() {
    const load=valueLoad(), segment=valueSegment();
    const rows=await api(`/crm/contacts?search=${encodeURIComponent($('contact-search').value)}${load?`&with=value${segment?`&segment=${segment}`:''}`:''}`);
    if(load!==valueLoad()) return;
    state.contacts=rows; state.contactsSegment=load; renderContacts();
  }
  const sinceText=(days)=>days==null?'—':days<1?'hari ini':days<2?'kemarin':days<60?`${days} hari lalu`:days<365?`${Math.floor(days/30)} bulan lalu`:`${Math.floor(days/365)} tahun lalu`;
  const LEAD_STALE_MS=24*3600e3;
  const leadStatuses={ new:'Baru', contacted:'Sudah dihubungi', converted:'Jadi pelanggan', closed:'Ditutup' };
  const newLead=(c)=>c.leads.find(l=>l.status==='new');
  const staleLead=(l)=>l?.status==='new' && l.created_at && Date.now()-Date.parse(l.created_at)>LEAD_STALE_MS;
  const contactFilters={ all:()=>true, new:c=>Boolean(newLead(c)), repeat:c=>Boolean(c.value?.repeat), dormant:c=>c.value?.orders>0 && c.value.days_since_last_order>=DORMANT_DAYS,
    opted_in:c=>c.marketing_consent==='opted_in', review:c=>c.phone_norm&&c.ambiguous, invalid:c=>!c.phone_norm };
  const segmentEmpty={ repeat:'Belum ada pelanggan dengan 2 order atau lebih.', dormant:'Tidak ada pelanggan yang berhenti order lebih dari 6 bulan.' };
  function renderContacts() {
    const list=$('contact-list'); let rows=state.contacts.filter(contactFilters[state.contactFilter]||contactFilters.all);
    if(state.contactFilter==='new') rows=[...rows].sort((a,b)=>String(newLead(a)?.created_at).localeCompare(String(newLead(b)?.created_at)));
    document.querySelectorAll('#contact-filters .chip').forEach(chip=>{ const active=chip.dataset.filter===state.contactFilter; chip.classList.toggle('active',active); chip.setAttribute('aria-pressed',String(active)); });
    if(state.contactFilter==='invalid') return renderPhoneWorklist(list,rows);
    const count=$('contact-count'); count.replaceChildren(ce('span','',valueSegment()?`Menampilkan ${rows.length} pelanggan · urut ${moneyOn()?'nilai order terbesar':'jumlah order terbanyak'}`:`Menampilkan ${rows.length} kontak`));
    if(state.contacts.length>=CONTACT_LIMIT) count.append(ce('span','warning',` · hanya ${CONTACT_LIMIT} kontak pertama yang dimuat, persempit pencarian`));
    if(!rows.length) return empty(list,'Kontak tidak ditemukan',segmentEmpty[state.contactFilter]||(state.contacts.length?'Tidak ada kontak di filter ini.':''));
    list.replaceChildren(...rows.map(c=>{const row=ce('button','row row-button');row.type='button';const main=ce('span','row-main');const rawPhone=c.customers[0]?.telepon||c.leads[0]?.whatsapp;main.append(ce('strong','',c.name),ce('small','',`${c.phone_norm||rawPhone||'Nomor belum diisi'} · ${c.customers.length} pelanggan · ${c.leads.length} lead`));const badges=ce('span','row-badges');badges.append(ce('span',`badge ${c.marketing_consent==='opted_in'?'ok':'neutral'}`,consentLabels[c.marketing_consent]||c.marketing_consent));if(!c.phone_norm) badges.append(ce('span','badge disconnected','Nomor belum valid'));else if(c.ambiguous) badges.append(ce('span','badge disconnected','Perlu tinjau'));const fresh=newLead(c);if(fresh){main.append(ce('small','',`Lead baru · masuk ${fmtDate(fresh.created_at)}`));if(staleLead(fresh)) badges.append(ce('span','badge disconnected','Belum dihubungi > 24 jam'));}const v=c.value;if(v?.orders){main.append(ce('small','contact-value',`${moneyOn()?`${rupiahShort(v.lifetime_total)} · `:''}${v.orders} order · terakhir ${sinceText(v.days_since_last_order)}`));if(moneyOn() && v.outstanding>0) badges.append(ce('span','badge disconnected',`Sisa ${rupiahShort(v.outstanding)}`));}row.append(main,badges);row.addEventListener('click',()=>action(()=>openContactPage(c.contact_key)));return row;}));
  }
  document.querySelectorAll('#contact-filters .chip').forEach(chip=>chip.addEventListener('click',()=>{
    state.contactFilter=chip.dataset.filter;
    if(valueLoad()!==(state.contactsSegment??null)) action(loadContacts); else renderContacts();
  }));
  async function setLeadStatus(lead,status,catatan) {
    await patch(`/crm/leads/${lead.id}`,{status,...(catatan?{catatan}:{})});
    notice({contacted:'Lead ditandai sudah dihubungi',closed:'Lead ditutup',new:'Lead dibuka lagi'}[status]);
    await loadOpenTasks(); if(state.page==='contact') await renderContactPage(); else if(state.page==='contacts') await loadContacts();
  }
  function closeLeadDialog(lead) {
    const reason=field('Alasan (opsional)','textarea'); reason.input.placeholder='Mis. sudah beli di tempat lain, nomor salah, hanya tanya harga';
    const box=ce('div'); box.append(ce('p','muted',`Lead ${lead.nama} tidak akan muncul lagi di "Lead baru". Alasannya disimpan di catatan lead ERP.`),reason.wrap);
    dialog('Tutup lead',box,[button('Batal',closeDialog),button('Tutup lead',()=>action(async()=>{ await setLeadStatus(lead,'closed',reason.input.value.trim()); closeDialog(); }),'danger')]);
  }
  // ── Nomor WA pelanggan ERP ──────────────────────────────────────────────────
  // Hampir semua pelanggan ERP lama belum punya nomor WA, padahal CRM menyambungkan
  // chat, peluang, dan penawaran lewat nomor. Order juga tidak bisa dikonfirmasi tanpa nomor.
  const numberless=(c)=>!c.phone_norm && c.customers.length>0;
  async function saveCustomerPhone(customer,phone,source='manual') {
    const r=await patch(`/crm/customers/${customer.id}/phone`,{phone,source});
    notice(`Nomor ${customer.nama} tersimpan${r.orders_filled?` · ${r.orders_filled} order berjalan ikut diperbarui`:''}`);
    return r;
  }
  function phoneForm(customer,after,source='manual') {
    const form=ce('form','phone-form'), input=ce('input'), save=ce('button','btn btn-acc','Simpan');
    input.type='tel'; input.inputMode='tel'; input.autocomplete='off'; input.placeholder='0812xxxxxxx'; input.setAttribute('aria-label',`Nomor WhatsApp ${customer.nama}`);
    save.type='submit'; form.append(input,save);
    form.addEventListener('submit',e=>{ e.preventDefault(); if(save.disabled) return; action(async()=>{ save.disabled=true; try { await after(await saveCustomerPhone(customer,input.value,source)); } finally { save.disabled=false; } }); });
    return form;
  }
  // Urutan kerja: punya penawaran terbuka dulu (tanpa nomor tidak masuk Pipeline dan
  // tidak bisa dikonfirmasi), lalu yang order-nya paling baru.
  const worklistRank=(c)=>[c.value?.quotes_in_erp>0?0:1, -(Date.parse(c.value?.last_order_at||'')||0), -(c.value?.orders||0)];
  function renderPhoneWorklist(list,rows) {
    const customers=rows.filter(numberless).sort((a,b)=>{ const x=worklistRank(a), y=worklistRank(b); return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]; });
    const others=rows.filter(c=>!numberless(c));
    const count=$('contact-count'); count.replaceChildren(ce('span','',`${customers.length} pelanggan tanpa nomor WA · yang punya penawaran terbuka di atas`));
    if(!rows.length) return empty(list,'Semua kontak sudah bernomor','Tidak ada pelanggan atau lead dengan nomor belum valid.');
    const items=customers.map(c=>{
      const row=ce('div','row phone-row'), main=ce('div','row-main'), v=c.value||{};
      const name=ce('button','link-button profile-link',c.name); name.type='button'; name.addEventListener('click',()=>action(()=>openContactPage(c.contact_key)));
      const facts=[v.quotes_in_erp?`${v.quotes_in_erp} penawaran terbuka`:null, v.orders?`${v.orders} order`:null, v.last_order_at?`terakhir ${sinceText(v.days_since_last_order)}`:null].filter(Boolean);
      main.append(name,ce('small','',facts.join(' · ')||'Belum ada order'));
      const badges=ce('span','row-badges'); if(v.quotes_in_erp) badges.append(ce('span','badge disconnected','Belum masuk Pipeline'));
      row.append(main,badges);
      if(canWork()) row.append(phoneForm(c.customers[0],async()=>{ state.contacts=state.contacts.filter(x=>x!==c); renderContacts(); }));
      return row;
    });
    const leadRows=others.map(c=>{ const row=ce('div','row phone-row'), main=ce('div','row-main'); main.append(ce('strong','',c.name),ce('small','',`Lead · ${c.leads[0]?.whatsapp||'nomor kosong'} · perbaiki nomornya di menu Leads ERP`)); row.append(main); return row; });
    list.replaceChildren(...items,...leadRows);
  }
  // Pelanggan lama yang chat lagi: tautkan nomornya ke pelanggan ERP yang sudah ada,
  // bukan membuat lead/pelanggan baru (yang akan jadi duplikat di ERP).
  async function linkCustomerDialog(phone,after) {
    const all=(await api('/crm/contacts')).filter(numberless);
    const search=field('Cari pelanggan tanpa nomor','search',''), list=ce('div','link-list');
    search.input.placeholder='Nama pelanggan di ERP';
    const fill=()=>{
      const q=search.input.value.trim().toLowerCase();
      const hits=all.filter(c=>!q||c.name.toLowerCase().includes(q)).slice(0,30);
      if(!hits.length) return list.replaceChildren(ce('p','muted',q?'Tidak ada pelanggan tanpa nomor dengan nama itu.':'Semua pelanggan sudah bernomor.'));
      list.replaceChildren(...hits.map(c=>{ const b=ce('button','link-option'); b.type='button'; b.append(ce('strong','',c.name),ce('small','',c.customers[0]?.email||'Pelanggan ERP'));
        b.addEventListener('click',()=>action(async()=>{ b.disabled=true; try { const r=await saveCustomerPhone(c.customers[0],phone,'chat'); closeDialog(); await after(r); } finally { b.disabled=false; } })); return b; }));
    };
    search.input.addEventListener('input',fill); fill();
    const box=ce('div'); box.append(ce('p','muted',`Nomor ${phone} akan disimpan ke pelanggan yang dipilih. Order dan riwayatnya tetap di pelanggan itu, tidak membuat pelanggan baru.`),search.wrap,list);
    dialog('Tautkan ke pelanggan lama',box,[button('Batal',closeDialog)]);
    search.input.focus();
  }
  // Nama dibandingkan tanpa sapaan/badan usaha: "Pak Budi (Toko Sinar)" ~ "Budi Toko Sinar".
  const NAME_NOISE=new Set(['pak','bu','ibu','bpk','bapak','kak','ka','mas','mbak','mba','bang','om','tante','sdr','sdri','h','hj','pt','cv','ud','toko']);
  const nameTokens=(s)=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').split(' ').filter(t=>t && !NAME_NOISE.has(t));
  function nameMatch(a,b) {
    const x=nameTokens(a), y=nameTokens(b); if(!x.length||!y.length) return 0;
    const sx=new Set(x), sy=new Set(y);
    if(sx.size===sy.size && [...sx].every(t=>sy.has(t))) return 2;
    const [small,big]=sx.size<=sy.size?[sx,sy]:[sy,sx];
    return [...small].every(t=>big.has(t)) && [...small].some(t=>t.length>=3) ? 1 : 0;
  }
  // ── Impor kontak HP (vCard / CSV Google Contacts) ───────────────────────────
  // File dibaca di browser ini saja. Server hanya menerima pasangan pelanggan-nomor
  // yang dicentang CS; daftar kontak pribadi di HP tidak pernah dikirim.
  const MAX_IMPORT_BYTES=5*1024*1024;
  const normPhone=(raw)=>{ let d=String(raw||'').replace(/\D/g,''); if(d.startsWith('0')) d=`62${d.slice(1)}`; return /^62\d{8,13}$/.test(d)?d:null; };
  function decodeQP(v) { try { return decodeURIComponent(v.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,'%$1')); } catch { return v; } }
  function parseVcf(text) {
    const out=[];
    for(const card of text.replace(/\r?\n[ \t]/g,'').split(/BEGIN:VCARD/i).slice(1)) {
      let name='', n=''; const phones=[];
      for(const line of card.split(/\r?\n/)) {
        const m=line.match(/^(?:item\d+\.)?([A-Z-]+)((?:;[^:]*)?):(.*)$/i); if(!m) continue;
        const key=m[1].toUpperCase(), params=m[2]||''; let value=m[3]||'';
        if(/ENCODING=QUOTED-PRINTABLE/i.test(params)) value=decodeQP(value);
        if(key==='FN') name=value.trim();
        else if(key==='N') n=value.split(';').slice(0,3).reverse().filter(Boolean).join(' ').trim();
        else if(key==='TEL') phones.push(value);
      }
      out.push({ name:name||n, phones });
    }
    return out;
  }
  function parseCsvRows(text) {
    const rows=[]; let row=[], cell='', quoted=false;
    for(let i=0;i<text.length;i++) {
      const ch=text[i];
      if(quoted) { if(ch==='"') { if(text[i+1]==='"') { cell+='"'; i++; } else quoted=false; } else cell+=ch; continue; }
      if(ch==='"') quoted=true;
      else if(ch===',') { row.push(cell); cell=''; }
      else if(ch==='\n'||ch==='\r') { if(ch==='\r'&&text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; }
      else cell+=ch;
    }
    if(cell||row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r=>r.some(c=>c.trim()));
  }
  function parseCsv(text) {
    const [head,...rows]=parseCsvRows(text.replace(/^﻿/,'')); if(!head) return [];
    const h=head.map(x=>x.trim().toLowerCase()), col=(n)=>h.indexOf(n);
    const phoneCols=h.map((x,i)=>/phone|telepon|mobile|\bhp\b|whatsapp/.test(x) && !/type|label/.test(x)?i:-1).filter(i=>i>=0);
    const nameCol=['name','nama','display name','file as'].map(col).find(i=>i>=0);
    const parts=['first name','middle name','last name'].map(col);
    return rows.map(r=>({
      name:(nameCol!==undefined&&r[nameCol]?.trim())||parts.filter(i=>i>=0).map(i=>r[i]?.trim()).filter(Boolean).join(' '),
      phones:phoneCols.flatMap(i=>String(r[i]||'').split(':::')),
    }));
  }
  function buildImportRows(entries,contacts) {
    const used=new Map(contacts.filter(c=>c.phone_norm).map(c=>[c.phone_norm,c.name]));
    const people=entries.map(e=>({ name:e.name, phones:[...new Set(e.phones.map(normPhone).filter(Boolean))] })).filter(e=>e.name && e.phones.length);
    return contacts.filter(numberless).map(c=>{
      const cands=[];
      people.forEach(p=>{ const score=nameMatch(c.name,p.name); if(score) p.phones.forEach(ph=>cands.push({ phone:ph, from:p.name, score, usedBy:used.get(ph)||null })); });
      if(!cands.length) return null;
      cands.sort((a,b)=>b.score-a.score);
      const free=cands.filter(x=>!x.usedBy), strong=[...new Set(free.filter(x=>x.score===2).map(x=>x.phone))];
      return { contact:c, cands, free, preselect:strong.length===1 ? strong[0] : null };
    }).filter(Boolean).sort((a,b)=>Number(Boolean(b.preselect))-Number(Boolean(a.preselect))||a.contact.name.localeCompare(b.contact.name,'id'));
  }
  function importContactsDialog() {
    const box=ce('div','import-contacts'), input=ce('input'), result=ce('div','import-result');
    input.type='file'; input.accept='.vcf,.vcard,.csv,text/vcard,text/x-vcard,text/csv';
    const pick=ce('label','field'); pick.append(ce('span','','File kontak (.vcf atau .csv)'),input);
    box.append(ce('p','muted','Ekspor kontak dari HP CS (Google Contacts → Ekspor → vCard atau Google CSV), lalu pilih filenya. File dibaca di browser ini saja: yang dikirim ke server hanya pasangan yang kamu centang.'),pick,result);
    const save=button('Simpan nomor',()=>{},'primary'); save.hidden=true;
    dialog('Impor kontak HP',box,[button('Tutup',closeDialog),save]);
    $('dialog').querySelector('.dialog-shell').classList.add('wide');
    let rows=[];
    input.addEventListener('change',()=>action(async()=>{
      const file=input.files?.[0]; if(!file) return;
      if(file.size>MAX_IMPORT_BYTES) throw new Error('File terlalu besar (maks 5 MB)');
      const text=await file.text();
      const entries=/BEGIN:VCARD/i.test(text)?parseVcf(text):parseCsv(text);
      const contacts=await api('/crm/contacts');
      rows=buildImportRows(entries,contacts);
      const withPhone=entries.filter(e=>e.phones.some(normPhone)).length;
      if(!rows.length) { save.hidden=true; return result.replaceChildren(ce('p','muted',`${withPhone} kontak bernomor dibaca, tapi tidak ada yang namanya cocok dengan ${contacts.filter(numberless).length} pelanggan tanpa nomor.`)); }
      const table=ce('div','import-table');
      rows.forEach(r=>{
        const line=ce('label','import-row'), check=ce('input'); check.type='checkbox';
        const main=ce('span','import-main'); main.append(ce('strong','',r.contact.name));
        let select=null;
        if(r.free.length) {
          select=ce('select'); select.setAttribute('aria-label',`Nomor untuk ${r.contact.name}`);
          r.free.forEach(x=>{ const o=ce('option','',`${x.phone} · ${x.from}${x.score===2?'':' (mirip)'}`); o.value=x.phone; select.append(o); });
          if(r.preselect) select.value=r.preselect;
          check.checked=Boolean(r.preselect);
          main.append(select);
        } else check.disabled=true;
        const taken=r.cands.filter(x=>x.usedBy);
        if(taken.length) main.append(ce('small','muted',`Dilewati: ${[...new Set(taken.map(x=>`${x.phone} sudah dipakai ${x.usedBy}`))].join('; ')}`));
        line.append(check,main); table.append(line);
        r.check=check; r.select=select;
      });
      const strong=rows.filter(r=>r.preselect).length;
      result.replaceChildren(ce('p','',`${withPhone} kontak bernomor dibaca · ${rows.length} pelanggan punya kandidat · ${strong} cocok persis (sudah dicentang). Periksa sebelum menyimpan.`),table);
      const sync=()=>{ const n=rows.filter(r=>r.check.checked).length; save.textContent=`Simpan ${n} nomor`; save.disabled=!n; };
      table.addEventListener('change',sync); sync(); save.hidden=false;
    }));
    save.addEventListener('click',()=>action(async()=>{
      const chosen=rows.filter(r=>r.check?.checked && r.select).map(r=>({ customer_id:r.contact.customers[0].id, phone:r.select.value, name:r.contact.name }));
      if(!chosen.length) return;
      save.disabled=true;
      let saved=0; const failed=[];
      for(let i=0;i<chosen.length;i+=100) {
        const batch=chosen.slice(i,i+100), res=await post('/crm/customers/phones',{ items:batch.map(({customer_id,phone})=>({customer_id,phone})) });
        saved+=res.saved; res.results.forEach((x,j)=>{ if(!x.ok) failed.push(`${batch[j].name}: ${x.error}`); });
      }
      result.replaceChildren(ce('p','',`${saved} nomor tersimpan${failed.length?`, ${failed.length} gagal`:''}.`),...failed.map(f=>ce('p','warning',f)));
      save.hidden=true; notice(`${saved} nomor pelanggan tersimpan`);
      if(state.page==='contacts') await loadContacts();
    }));
  }
  $('import-contacts').addEventListener('click',()=>importContactsDialog());

  // ── Profil kontak: semua yang diketahui CRM & ERP tentang satu nomor ──────
  async function openContactPage(key) {
    if(state.page!=='contact') state.contactFrom=state.page;
    pushLayer('contact',()=>{},{page:'contact',contact:key});
    state.contactKey=key; await loadPage('contact');
  }
  const stageBadge={ prospect:'neutral',quote:'neutral',negotiation:'disconnected',deal:'ok',lost:'neutral' };
  function profileCard(title,...children) { const card=ce('section','panel profile-card'); card.append(ce('h3','',title),...children); return card; }
  // Nilai pelanggan: hanya order berjalan/selesai. Penawaran (draft/negosiasi) dan order batal dikeluarkan.
  function valueCard(v) {
    const card=profileCard('Nilai pelanggan');
    if(!v.orders) { card.append(ce('p','muted',v.quotes_in_erp?`Belum ada order berjalan. ${v.quotes_in_erp} penawaran masih draft/negosiasi di ERP.`:'Belum ada order berjalan atau selesai di ERP.')); return card; }
    card.append(valueTiles(v));
    const skipped=[v.quotes_in_erp?`${v.quotes_in_erp} penawaran (draft/negosiasi)`:null,v.cancelled?`${v.cancelled} order batal`:null].filter(Boolean);
    if(skipped.length) card.append(ce('p','muted value-note',`${skipped.join(' dan ')} tidak dihitung.`));
    return card;
  }
  function valueTiles(v,cls='stat-row value-row') {
    const tiles=ce('div',cls);
    if(!moneyOn()) { const dormant=v.days_since_last_order>=DORMANT_DAYS;
      tiles.append(statTile('Order',String(v.orders),v.repeat?'Pelanggan repeat':'order berjalan/selesai'),
        statTile('Order terakhir',sinceText(v.days_since_last_order),dormant?'Tidak order > 6 bulan':fmtDay(v.last_order_at),dormant?'attention':''));
      return tiles; }
    const pct=v.lifetime_total>0?Math.round(v.paid/v.lifetime_total*100):0, dormant=v.days_since_last_order>=DORMANT_DAYS;
    tiles.append(
      statTile('Total order',rupiahShort(v.lifetime_total),`${v.orders} order${v.repeat?' · repeat':''}`),
      statTile('Sudah dibayar',rupiahShort(v.paid),`${pct}% dari total`),
      statTile('Sisa tagihan',rupiahShort(v.outstanding),v.outstanding>0?'Belum lunas':'Semua lunas',v.outstanding>0?'attention':''),
      statTile('Order terakhir',sinceText(v.days_since_last_order),dormant?'Tidak order > 6 bulan':fmtDay(v.last_order_at),dormant?'attention':''),
    );
    tiles.querySelectorAll('.stat-value').forEach((el,i)=>{ const full=[v.lifetime_total,v.paid,v.outstanding][i]; if(full!=null) el.title=rupiah(full); });
    return tiles;
  }
  function opportunityRow(o,{edit=true}={}) {
    const row=ce('div','profile-row'); const main=ce('div','row-main');
    const t=ce('button','link-button profile-link',o.title); t.type='button'; t.addEventListener('click',()=>action(()=>opportunityDetail(o)));
    main.append(t,ce('small','',`${moneyOn()?`${rupiah(o.amount_estimate)} · `:''}diperbarui ${fmtDate(o.updated_at)}${o.erp_order?.nomor_order?` · Order ${o.erp_order.nomor_order}`:''}`));
    row.append(main,ce('span',`badge ${stageBadge[o.stage]||'neutral'}`,stages[o.stage]||o.stage));
    if(edit && (!o.order_id || orderOpen(o)) && allowed('crm:pipeline_manage')) row.append(button('Ubah',()=>editOpportunityDialog(o)));
    return row;
  }
  function payBadge(o) {
    if(!moneyOn()) return null;
    if(o.status==='cancelled' || ['draft','negotiation'].includes(o.status)) return null;
    if(o.total>0 && o.paid>=o.total) return ce('span','badge ok','Lunas');
    if(o.paid>0) return ce('span','badge neutral',`DP ${Math.min(99,Math.floor(o.paid/o.total*100))}%`);
    return ce('span',`badge ${o.status==='done'?'disconnected':'neutral'}`,'Belum bayar');
  }
  function orderRow(o) {
    const row=ce('div','profile-row'), main=ce('div','row-main');
    const quote=['draft','negotiation'].includes(o.status);
    const link=ce('a','profile-link',o.nomor_order||'Order'); link.href=erpOrderUrl(o.id); link.target='_blank'; link.rel='noopener';
    main.append(link,ce('small','',`${fmtDay(o.created_at)}${moneyOn()?` · ${quote?'penawaran ':''}${rupiah(o.total)}`:quote?' · penawaran':''}`));
    const badges=ce('span','row-badges');
    badges.append(ce('span',`badge ${o.status==='done'?'ok':'neutral'}`,erpLabel(o.status)));
    const pay=payBadge(o); if(pay) badges.append(pay);
    row.append(main,badges);
    if(o.status==='cancelled') row.classList.add('is-cancelled');
    return row;
  }
  async function renderContactPage() {
    const key=state.contactKey, root=$('contact-page');
    const back=button(`← ${names[state.contactFrom]||'Kontak'}`,()=>{ if(!dismiss('contact')) action(()=>loadPage(state.contactFrom||'contacts')); }); back.classList.add('profile-back');
    let c;
    const [contactResult,opps,convs,users]=await Promise.all([
      api(`/crm/contacts/${encodeURIComponent(key)}`).then(v=>({v}),e=>({e})),
      api('/crm/opportunities').catch(()=>[]),
      api('/crm/conversations').catch(()=>[]),
      state.users?.length?state.users:api('/crm/users').catch(()=>[]),
    ]);
    if(state.contactKey!==key) return;
    state.users=users;
    if(contactResult.e) {
      // Nomor bisa punya chat tanpa rekaman pelanggan/lead di ERP.
      const box=ce('section','panel'); empty(box,'Kontak tidak ada di ERP',`${/^62\d+$/.test(key)?key:'Kontak ini'} belum tercatat sebagai pelanggan atau lead.`);
      if(/^62\d+$/.test(key) && canWork()) {
        const ctas=ce('div','button-group empty-cta');
        ctas.append(button('Simpan sebagai lead',()=>leadDialog({whatsapp:key}),'primary'),button('Pelanggan lama? Tautkan',()=>linkCustomerDialog(key,async r=>{ state.contactKey=r.contact_key; await renderContactPage(); })));
        box.firstChild.append(ctas);
      }
      return root.replaceChildren(back,box);
    }
    c=contactResult.v;
    const conv=c.phone_norm?convs.find(x=>x.phone_norm===c.phone_norm):null;
    const thread=conv?await api(`/crm/conversations/${conv.id}`).catch(()=>null):null;
    const mine=c.phone_norm?opps.filter(o=>o.phone_norm===c.phone_norm):[];
    const phone=c.phone_norm||c.customers[0]?.telepon||c.leads[0]?.whatsapp||'Nomor belum diisi';

    const hero=ce('section','panel profile-hero');
    const heroText=ce('div','profile-hero-text');
    heroText.append(ce('h2','',c.name),ce('p','muted',phone));
    const badges=ce('div','row-badges');
    badges.append(ce('span',`badge ${c.marketing_consent==='opted_in'?'ok':'neutral'}`,consentLabels[c.marketing_consent]||c.marketing_consent));
    if(!c.phone_norm) badges.append(ce('span','badge disconnected','Nomor belum valid'));
    else if(c.ambiguous) badges.append(ce('span','badge disconnected','Perlu tinjau'));
    if(c.customers.length) badges.append(ce('span','badge neutral','Pelanggan'));
    if(c.leads.length) badges.append(ce('span','badge neutral','Lead'));
    heroText.append(badges);
    const actions=ce('div','button-group profile-actions');
    if(conv) actions.append(button('Buka chat',()=>action(()=>openChatFrom(conv.id)),'primary'));
    if(c.phone_norm && !c.ambiguous && allowed('crm:pipeline_manage')) actions.append(button('Buat peluang',()=>opportunityDialog({phone:c.phone_norm})));
    if(c.phone_norm && c.marketing_consent==='opted_in' && allowed('crm:inbox_manage')) actions.append(button('Catat opt-out',()=>action(async()=>{ await post('/crm/consents/opt-out',{phone:c.phone_norm,reason:'Permintaan pelanggan dicatat CS'}); notice('Opt-out tercatat'); await renderContactPage(); }),'danger'));
    hero.append(avatar(c.name,c.phone_norm||key,'xl'),heroText,actions);

    const warnings=[];
    if(numberless(c) && canWork()) {
      const card=ce('section','panel profile-phone');
      card.append(ce('strong','','Nomor WhatsApp belum diisi'),ce('p','muted','Tanpa nomor, chat, peluang, dan penawaran tidak tersambung ke pelanggan ini, dan order-nya tidak bisa dikonfirmasi di ERP.'),
        phoneForm(c.customers[0],async r=>{ state.contactKey=r.contact_key; await renderContactPage(); }));
      warnings.push(card);
    } else if(!c.phone_norm) warnings.push(ce('p','warning profile-warning','Nomor WhatsApp belum valid. Perbaiki di ERP supaya kontak ini bisa dipakai untuk chat, peluang, atau campaign.'));
    else if(c.ambiguous) warnings.push(ce('p','warning profile-warning','Nomor ini cocok ke beberapa rekaman ERP dengan nama berbeda. Rapikan data pelanggan/lead di ERP sebelum membuat peluang.'));

    // Peluang
    const oppList=ce('div','profile-list');
    if(!mine.length) oppList.append(ce('p','muted','Belum ada peluang untuk nomor ini.'));
    mine.forEach(o=>oppList.append(opportunityRow(o)));
    // Order ERP
    const orderList=ce('div','profile-list');
    if(!c.orders.length) orderList.append(ce('p','muted','Belum ada order di ERP.'));
    c.orders.forEach(o=>orderList.append(orderRow(o)));
    const v=c.value, orderCount=v?v.orders+v.quotes_in_erp+v.cancelled:c.orders.length;
    if(orderCount>c.orders.length) orderList.append(ce('p','muted',`Menampilkan ${c.orders.length} order terbaru dari ${orderCount}.`));
    if(c.orders.length){ const a=ce('a','muted','Buka menu Penjualan di ERP'); a.href=ERP_ORDERS_URL; a.target='_blank'; a.rel='noopener'; orderList.append(a); }
    // Identitas ERP
    const ident=ce('div','profile-list');
    c.customers.forEach(x=>{ const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',x.nama),ce('small','',['Pelanggan',x.telepon,x.email].filter(Boolean).join(' · '))); row.append(main); ident.append(row); });
    c.leads.forEach(x=>{
      const row=ce('div','profile-row'); const main=ce('div','row-main');
      main.append(ce('strong','',x.nama),ce('small','',['Lead',leadStatuses[x.status]||x.status,x.whatsapp,x.created_at?`masuk ${fmtDate(x.created_at)}`:null].filter(Boolean).join(' · ')));
      if(x.brief) main.append(ce('p','wa-brief',x.brief));
      row.append(main);
      if(staleLead(x)) row.append(ce('span','badge disconnected','Belum dihubungi > 24 jam'));
      if(canWork() && x.status!=='converted') {
        const acts=ce('div','row-actions');
        if(x.status==='new') acts.append(button('Tandai sudah dihubungi',()=>action(()=>setLeadStatus(x,'contacted')),'primary'));
        if(x.status!=='closed') acts.append(button('Tutup lead',()=>closeLeadDialog(x)));
        else acts.append(button('Buka lagi',()=>action(()=>setLeadStatus(x,'new'))));
        row.append(acts);
      }
      ident.append(row);
    });
    // Percakapan
    const chat=ce('div','profile-list');
    if(!conv) chat.append(ce('p','muted',c.phone_norm?'Belum ada percakapan WhatsApp dengan nomor ini.':'Percakapan butuh nomor WhatsApp yang valid.'));
    else {
      const owner=state.users?.find(u=>u.id===conv.assignee_id)?.nama;
      const row=ce('div','profile-row'); const main=ce('div','row-main');
      main.append(ce('strong','',`${conversationStatuses[conv.status]||conv.status}${owner?` · PJ: ${owner}`:''}`),ce('small','',conv.last_body?`${conv.last_direction==='outbound'?'Anda: ':''}${conv.last_body}`:`Aktivitas terakhir ${fmtDate(conv.updated_at)}`));
      row.append(main); if(Number(conv.unread)>0) row.append(ce('span','wa-unread',String(conv.unread)));
      chat.append(row);
      const notes=(thread?.notes||[]).slice(-3).reverse();
      if(notes.length){ chat.append(ce('h4','profile-subhead','Catatan internal terakhir')); notes.forEach(n=>{ const note=ce('div','wa-note'); note.append(ce('span','wa-note-head',`${n.author?.nama||'Tim'} · ${fmtDate(n.created_at)}`),ce('p','',n.body)); chat.append(note); }); }
    }
    const contactTasks=(await loadOpenTasks()).filter(t=>(c.phone_norm&&t.entity?.phone_norm===c.phone_norm)||c.customers.some(x=>x.id===t.entity_id)||c.leads.some(x=>x.id===t.entity_id));
    const taskList=ce('div','task-list compact');
    contactTasks.forEach(t=>taskList.append(taskRow(t,renderContactPage)));
    if(!contactTasks.length) taskList.append(ce('p','muted','Belum ada follow-up untuk kontak ini.'));
    const followCard=profileCard(`Follow-up (${contactTasks.length})`,taskList);
    const followEntity=conv?{entity_type:'crm_conversation',entity_id:conv.id}:c.customers[0]?{entity_type:'crm_customer',entity_id:c.customers[0].id}:c.leads[0]?{entity_type:'crm_lead',entity_id:c.leads[0].id}:null;
    if(followEntity && canWork()) followCard.append(button('Tambah follow-up',()=>taskDialog({...followEntity,label:c.name},renderContactPage)));
    const grid=ce('div','profile-grid');
    const left=ce('div','profile-col'), right=ce('div','profile-col');
    if(v) left.append(valueCard(v));
    left.append(profileCard(`Peluang (${mine.length})`,oppList),profileCard(`Order ERP (${orderCount})`,orderList));
    right.append(followCard,profileCard('Percakapan WhatsApp',chat),profileCard('Identitas di ERP',ident));
    grid.append(left,right);
    root.replaceChildren(back,hero,...warnings,grid);
  }
  let searchTimer; $('contact-search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>action(loadContacts),250);});

  // Blok akun di kaki sidebar (pola sama dengan ERP): inisial, nama, peran.
  const roleLabels={ admin:'Admin', owner:'Owner', cs:'CS', marketing:'Marketing', design:'Desain', production:'Produksi', finance:'Keuangan' };
  function renderAccount(u) {
    const name=u?.name||'';
    $('user-name').textContent=name;
    $('user-role').textContent=roleLabels[u?.role]||(u?.role?String(u.role).replace(/_/g,' '):'');
    $('account-avatar').textContent=name.split(/[\s@.]+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
    $('sidebar').querySelector('.account').title=name;
  }
  async function bootstrap() {
    try {
      let session;
      try { session=await api('/crm/session'); }
      catch(e) { if(e.message.includes('Unauthorized')) { await post('/auth/refresh'); session=await api('/crm/session'); } else throw e; }
      state.user=session.user; renderAccount(session.user); $('login').hidden=true;$('app').hidden=false;
      const health=await api('/crm/health'); state.health=health;
      // Versi pendek untuk ponsel supaya judul halaman tidak terjepit; teks lengkap tetap di tooltip.
      { const off=health.channel==='disconnected', test=off&&Boolean(health.test_channel), waba=officialVia(health.provider), b=$('channel-badge');
        const full=test?'WhatsApp uji (Kirimi)':off?'WhatsApp belum terhubung':waba?'WhatsApp kantor terhubung':'WhatsApp terhubung';
        b.className=`badge ${off?'disconnected':'ok'}`;
        b.replaceChildren(ce('span','cb-long',full),ce('span','cb-short',test?'WA uji':off?'WA nonaktif':'WA aktif'));
        b.title=test?'Hanya chat nomor uji yang bisa dibalas, lewat Kirimi QR (tidak resmi)'
          :waba?`Nomor kantor lewat WhatsApp resmi (${health.provider==='dualhook'?'Dualhook':'Kirimi WABA'}). Dari CRM, balasan bebas hanya dalam 24 jam sejak pesan terakhir pelanggan.`:full; }
      $('pilot-send').hidden=!health.pilot?.ready;
      setupTriage();
      $('ai-paste-btn').hidden=!aiOn();
      $('new-opportunity').hidden=!allowed('crm:pipeline_manage');
      document.querySelector('.nav-item[data-page="reports"]').hidden=!moneyOn();
      $('new-lead').hidden=!canWork(); $('import-contacts').hidden=!canWork(); $('new-task').hidden=!canWork();
      loadOpenTasks(); startNotifPoll(); loadAvatars(); updatePushToggle({resync:true}).catch(()=>{});
      const fromHash=routeFromHash(location.hash);
      if(fromHash?.[1].filter && contactFilters[fromHash[1].filter]) state.contactFilter=fromHash[1].filter;
      const start=fromHash?fromHash[0]:'inbox';
      $('new-template').hidden=!allowed('crm:campaign_manage');
      $('sync-templates').hidden=!(health.features?.wa_templates && health.provider==='dualhook' && (allowed('crm:campaign_manage')||allowed('crm:inbox_manage')));
      $('new-campaign').hidden=!allowed('crm:campaign_manage');
      const chatId=fromHash?.[0]==='inbox' && isUuid(fromHash[1].c) ? fromHash[1].c : null;
      if(history.state?.crm) {
        // Muat ulang: entri riwayat lama tetap ada; lapisannya tidak bisa dipulihkan,
        // jadi diganti penanda kosong supaya kembali tetap turun satu tingkat.
        nav.layers=Array.from({length:history.state.depth||0},()=>({id:'stale',close(){},below:null}));
        // Chat layar penuh (ponsel) yang terbuka saat dimuat ulang = entri teratas ini.
        const top=nav.layers.at(-1);
        if(chatId && narrow() && history.state.page==='inbox') { if(top) Object.assign(top,{id:'chat',close:closeChatLayer}); else history.replaceState(history.state,'','#inbox'); }
        if(history.state.page==='contact' && history.state.contact) { state.contactKey=history.state.contact; await loadPage('contact'); }
        else await loadPage(history.state.page && names[history.state.page] ? history.state.page : start);
      } else {
        // Tautan langsung (#tasks dari push, bookmark): Inbox diselipkan di bawah
        // halamannya supaya kembali tidak langsung keluar dari CRM.
        history.replaceState({crm:1,depth:0,page:'inbox',contact:null},'','#inbox');
        await goPage(start);
      }
      // Chat yang sudah dihapus/tidak ada: daftar tetap tampil, hash dibersihkan.
      if(chatId && state.page==='inbox') await openConversation(chatId).catch(e=>{
        notice(e.message,true);
        const top=nav.layers.at(-1); if(top?.id==='chat') Object.assign(top,{id:'stale',close(){}});
        setHash('#inbox');
      });
    } catch(e) { $('app').hidden=true;$('login').hidden=false; if(!e.message.includes('Unauthorized')) $('login-error').textContent=e.message==='Failed to fetch'?'API CRM tidak dapat dijangkau. Coba lagi nanti.':e.message; }
  }
  $('login-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{ $('login-error').textContent='';try{await post('/auth/login',{email:$('login-email').value,password:$('login-password').value});$('login-password').value='';await bootstrap();}catch(error){$('login-error').textContent=error.message;}});});
  $('logout').addEventListener('click',()=>action(async()=>{await post('/auth/logout');location.reload();}));
  bootstrap();
})();
