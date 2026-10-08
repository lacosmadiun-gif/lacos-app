(() => {
  'use strict';
  const API = ['localhost','127.0.0.1'].includes(location.hostname) ? 'http://localhost:8787' : 'https://api.lacosindonesia.com';
  const $ = (id) => document.getElementById(id);
  const state = { user:null, health:null, page:'inbox', conversations:[], opportunities:[], campaigns:[], templates:[], contacts:[], users:[], selectedConversation:null, contactFilter:'all' };
  const names = { inbox:'Inbox',pipeline:'Pipeline',campaign:'Campaign',contacts:'Kontak',contact:'Profil kontak' };
  const stages = { prospect:'Prospek',quote:'Penawaran',negotiation:'Negosiasi',deal:'Deal',lost:'Gagal' };
  const campaignStatuses = { draft:'Draft',pending_approval:'Menunggu persetujuan',approved:'Disetujui',scheduled:'Terjadwal',sending:'Mengirim',completed:'Selesai',cancelled:'Dibatalkan',blocked:'Terblokir' };
  const recipientStatuses = { pending:'Menunggu',queued:'Dalam antrean',sent:'Terkirim',delivered:'Diterima',read:'Dibaca',failed:'Gagal',skipped:'Dilewati' };
  const templateStatuses = { not_submitted:'Belum diajukan',pending:'Menunggu',approved:'Disetujui',rejected:'Ditolak' };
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
  const channelReady = () => Boolean(state.health?.channel) && state.health.channel !== 'disconnected';
  const contactName = (phone) => state.contacts.find(x=>x.phone_norm===phone)?.name;
  function closeDialog() { $('dialog').close(); $('dialog-body').replaceChildren(); $('dialog-actions').replaceChildren(); }
  $('dialog-close').addEventListener('click',closeDialog);
  // The shell is <form method="dialog">: Enter in a lone input would close it without saving.
  $('dialog').querySelector('form').addEventListener('submit',e=>e.preventDefault());
  function dialog(title,body,actions=[]) { $('dialog-title').textContent=title; $('dialog-body').replaceChildren(body); $('dialog-actions').replaceChildren(...actions); $('dialog').showModal(); }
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
    if(page!=='inbox') document.body.classList.remove('wa-fullscreen');
    state.page=page; document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==`page-${page}`);
    document.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.page===(page==='contact'?'contacts':page)));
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
  }
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>action(()=>loadPage(b.dataset.page))));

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
  function avatar(name,key,size='') { const node=ce('span',`wa-avatar tone-${avatarTone(key)} ${size}`.trim(),/^\d+$/.test(String(name))?'':initials(name)); if(/^\d+$/.test(String(name))) node.append(icon('chat',18)); node.setAttribute('aria-hidden','true'); return node; }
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
  function ticks(status) {
    const map={ queued:['clock','Dalam antrean'], sent:['check','Terkirim'], delivered:['checks','Sampai'], read:['checks','Dibaca'], failed:['alert','Gagal'] };
    const [name,label]=map[status]||[]; if(!name) return null;
    const node=ce('span',`wa-ticks ${status}`); node.title=label; node.setAttribute('aria-label',label); node.append(icon(name,15)); return node;
  }
  const lastActivity=(c)=>c.last_created_at||c.last_message_at||c.updated_at;
  const inboxFilters={
    all:()=>true,
    unread:c=>Number(c.unread)>0,
    mine:c=>c.assignee_id===state.user.id,
    open:c=>c.status==='open',
    closed:c=>c.status==='closed',
  };
  state.inboxFilter='all'; state.chat=null; state.infoOpen=false; state.quickReplies={available:null,items:[]};
  let inboxPoll=null;

  async function loadInbox() {
    const [conversations,users,contacts,quick]=await Promise.all([api('/crm/conversations'),api('/crm/users'),api('/crm/contacts'),api('/crm/quick-replies').catch(()=>({available:false,items:[]}))]);
    state.conversations=conversations; state.users=users; state.contacts=contacts; state.quickReplies=quick; renderInbox(); startInboxPoll();
    if(!state.chat) $('conversation-detail').replaceChildren(chatPlaceholder());
  }
  function renderInbox() {
    const list=$('conversation-list'), q=$('conversation-search').value.trim().toLowerCase();
    document.querySelectorAll('#conversation-filters .chip').forEach(chip=>{ const active=chip.dataset.filter===state.inboxFilter; chip.classList.toggle('active',active); chip.setAttribute('aria-pressed',String(active)); });
    const unreadTotal=state.conversations.filter(c=>Number(c.unread)>0).length;
    const unreadChip=document.querySelector('#conversation-filters [data-filter="unread"]');
    if(unreadChip) unreadChip.textContent=unreadTotal?`Belum dibaca · ${unreadTotal}`:'Belum dibaca';
    const rows=state.conversations.filter(c=>(!q||c.phone_norm.includes(q)||contactName(c.phone_norm)?.toLowerCase().includes(q)) && inboxFilters[state.inboxFilter](c));
    if(!rows.length) return empty(list,state.conversations.length?'Tidak ada chat yang cocok':'Belum ada chat',state.conversations.length?'Coba kata kunci atau filter lain.':'Chat WhatsApp muncul di sini setelah kanal terhubung.');
    list.replaceChildren(...rows.map(c=>{
      const name=contactName(c.phone_norm)||c.phone_norm, unread=Number(c.unread)||0;
      const row=ce('button',`wa-row${unread?' unread':''}${c.id===state.selectedConversation?' active':''}`); row.type='button';
      row.setAttribute('aria-label',`${name}${unread?`, ${unread} pesan belum dibaca`:''}`);
      const main=ce('span','wa-row-main'), top=ce('span','wa-row-top'), bottom=ce('span','wa-row-bottom');
      top.append(ce('strong','wa-row-name',name),ce('time','wa-row-time',listTime(lastActivity(c))));
      const preview=ce('span','wa-preview');
      if(c.last_direction==='outbound'){ const t=ticks(c.last_status); if(t) preview.append(t); }
      preview.append(ce('span','',c.last_body ?? (c.last_kind==='media'?'📎 Media':c.last_kind?'Pesan':c.phone_norm)));
      bottom.append(preview);
      if(c.status==='closed') bottom.append(ce('span','wa-pill','Selesai'));
      if(unread) bottom.append(ce('span','wa-unread',unread>99?'99+':String(unread)));
      main.append(top,bottom);
      if(c.labels?.length){ const labels=ce('span','wa-row-labels'); c.labels.slice(0,3).forEach(l=>labels.append(ce('span','wa-label',l))); main.append(labels); }
      row.append(avatar(name,c.phone_norm),main);
      row.addEventListener('click',()=>action(()=>openConversation(c.id)));
      return row;
    }));
  }
  document.querySelectorAll('#conversation-filters .chip').forEach(chip=>chip.addEventListener('click',()=>{ state.inboxFilter=chip.dataset.filter; renderInbox(); }));
  $('quick-replies-btn').replaceChildren(icon('bolt'));
  $('quick-replies-btn').addEventListener('click',()=>quickReplyManager());
  $('conversation-search').addEventListener('input',renderInbox);

  const narrow=()=>window.matchMedia?.('(max-width:759.98px)').matches;
  function setChatOpen(open) {
    $('wa').classList.toggle('chat-open',open);
    document.body.classList.toggle('wa-fullscreen',open && narrow());
  }
  function closeChat() {
    state.chat=null; state.selectedConversation=null; state.infoOpen=false; setChatOpen(false); renderInfo();
    const pane=$('conversation-detail'); pane.replaceChildren(chatPlaceholder()); renderInbox();
  }
  function chatPlaceholder() {
    const box=ce('div','wa-placeholder'); const mark=ce('span','wa-placeholder-icon'); mark.append(icon('chat',40));
    box.append(mark,ce('h3','','Lacos CRM untuk WhatsApp'),ce('p','',channelReady()?'Pilih chat di kiri untuk membalas pelanggan.':'Pilih chat di kiri. Membalas dari CRM aktif setelah kanal WhatsApp terhubung; catatan internal sudah bisa dipakai sekarang.'));
    return box;
  }
  async function openConversation(id) {
    const data=await api(`/crm/conversations/${id}`);
    const contact=await api(`/crm/contacts/${data.conversation.phone_norm}`).catch(()=>null);
    const first=state.chat?.id!==id;
    const same=state.chat?.id===id;
    state.chat={ id, data, contact, composerMode:same?state.chat.composerMode:(channelReady()?'reply':'note'), draft:same?state.chat.draft:'' };
    state.selectedConversation=id;
    if(first && narrow() && !history.state?.crmChat) history.pushState({crmChat:id},'');
    setChatOpen(true); renderChat(); renderInfo(); markRead(id);
  }
  function markRead(id) {
    const c=state.conversations.find(x=>x.id===id);
    if(c) c.unread=0; renderInbox();
    post(`/crm/conversations/${id}/read`).catch(()=>{}); // Missing migration must not break the chat.
  }
  function chatTitle() { const {data,contact}=state.chat; return contact?.name||data.conversation.phone_norm; }
  function renderChat() {
    const {id,data}=state.chat, conv=data.conversation, pane=$('conversation-detail');
    const head=ce('header','wa-chat-head');
    head.append(iconButton('back','Kembali ke daftar chat',()=>history.state?.crmChat?history.back():closeChat(),'wa-back'));
    const who=ce('button','wa-chat-who'); who.type='button'; who.title='Info kontak';
    const text=ce('span','wa-chat-who-text'); const owner=state.users.find(u=>u.id===conv.assignee_id)?.nama;
    text.append(ce('strong','',chatTitle()),ce('small','',[conv.phone_norm,conversationStatuses[conv.status]||conv.status,owner?`PJ: ${owner}`:null].filter(Boolean).join(' · ')));
    who.append(avatar(chatTitle(),conv.phone_norm),text); who.addEventListener('click',()=>toggleInfo());
    head.append(who,iconButton('info','Info kontak',()=>toggleInfo(),state.infoOpen?'active':''));
    const thread=ce('div','wa-thread'); thread.id='wa-thread'; thread.setAttribute('role','log'); thread.setAttribute('aria-label',`Percakapan dengan ${chatTitle()}`);
    thread.append(threadItems(data));
    pane.replaceChildren(head,thread,composerBar(id));
    thread.scrollTop=thread.scrollHeight;
  }
  function threadItems(data) {
    const frag=document.createDocumentFragment();
    const system=ce('div','wa-system'); system.append(icon('note',14),ce('span','','Catatan internal hanya terlihat oleh tim Lacos, tidak dikirim ke pelanggan.')); frag.append(system);
    const items=[...data.messages.map(m=>({type:'msg',at:m.created_at,m})),...data.notes.map(n=>({type:'note',at:n.created_at,n}))].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    if(!items.length) { frag.append(ce('div','wa-empty-thread','Belum ada pesan di percakapan ini.')); return frag; }
    let lastDay='', prev=null;
    for(const item of items) {
      const day=dayKey(new Date(item.at));
      if(day!==lastDay){ frag.append(ce('div','wa-day',relativeDay(item.at))); lastDay=day; prev=null; }
      if(item.type==='note'){
        const note=ce('div','wa-note'); note.append(ce('span','wa-note-head',`Catatan internal · ${item.n.author?.nama||'Tim'}`),ce('p','',item.n.body),ce('time','',clock(item.at)));
        frag.append(note); prev=null; continue;
      }
      const m=item.m, out=m.direction==='outbound';
      const grouped=prev && prev.direction===m.direction; // prev resets on a new day or a note
      const wrap=ce('div',`wa-msg ${out?'out':'in'}${grouped?'':' tail'}`);
      const bubble=ce('div','wa-bubble'); const body=ce('span','wa-text',m.body ?? (m.kind==='media'?'📎 Media':'Pesan'));
      body.append(ce('span',`wa-spacer${out?' out':''}`));
      const meta=ce('span','wa-meta'); meta.append(ce('time','',clock(m.created_at))); if(out){ const t=ticks(m.status); if(t) meta.append(t); }
      bubble.append(body,meta); wrap.append(bubble); frag.append(wrap); prev=m;
    }
    return frag;
  }
  function composerBar(id) {
    const bar=ce('footer','wa-composer');
    if(!allowed('crm:inbox_manage')) { bar.classList.add('locked'); bar.append(ce('p','wa-composer-note','Membalas atau menulis catatan butuh izin kelola Inbox.')); return bar; }
    const mode=state.chat.composerMode;
    const modes=ce('div','wa-modes'); modes.setAttribute('role','group'); modes.setAttribute('aria-label','Jenis pesan');
    for(const [value,label] of [['reply','Balas'],['note','Catatan internal']]) {
      const b=ce('button',`wa-mode${mode===value?' active':''}`,label); b.type='button'; b.setAttribute('aria-pressed',String(mode===value));
      if(value==='reply' && !channelReady()) { b.disabled=true; b.title='Kanal WhatsApp belum terhubung'; }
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
    input.addEventListener('input',()=>{ state.chat.draft=input.value; grow(); quick.update(); });
    const send=ce('button','wa-send'); send.type='button'; send.append(icon(mode==='note'?'note':'send')); send.setAttribute('aria-label',mode==='note'?'Simpan catatan':'Kirim'); send.title=send.getAttribute('aria-label');
    const submit=async()=>{
      const text=input.value.trim(); if(!text || send.disabled) return;
      send.disabled=true; input.disabled=true;
      try {
        if(mode==='note') await post(`/crm/conversations/${id}/notes`,{body:text});
        else await post(`/crm/conversations/${id}/send`,{body:text});
        input.value=''; state.chat.draft=''; await refreshChat(true);
      } catch(e) { notice(e.message,true); }
      finally { send.disabled=false; input.disabled=false; grow(); input.focus(); }
    };
    send.addEventListener('click',submit);
    // WhatsApp Web: Enter mengirim, Shift+Enter baris baru.
    input.addEventListener('keydown',e=>{ if(quick.handleKey(e)) return; if(e.key==='Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); submit(); } });
    input.addEventListener('blur',()=>setTimeout(quick.close,150));
    row.append(input,send);
    bar.append(quick.el,modes,row);
    if(!channelReady()) bar.append(ce('p','wa-composer-note','Kanal WhatsApp belum terhubung. Balas pelanggan lewat aplikasi WhatsApp; catat hasilnya di sini.'));
    return bar;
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
      if(available===false) { box.append(ce('p','warning','Balasan cepat butuh migrasi database 20261008070000 yang belum diterapkan. Setelah diterapkan, fitur ini langsung aktif tanpa deploy ulang.')); return; }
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
    if(!state.chat) return;
    const id=state.chat.id, data=await api(`/crm/conversations/${id}`);
    if(state.chat?.id!==id) return;
    const before=state.chat.data, changed=data.messages.length!==before.messages.length || data.notes.length!==before.notes.length || data.messages.at(-1)?.status!==before.messages.at(-1)?.status || JSON.stringify(data.conversation)!==JSON.stringify(before.conversation);
    state.chat.data=data; if(!changed && !forceBottom) return;
    const thread=$('wa-thread'); const nearBottom=!thread || thread.scrollHeight-thread.scrollTop-thread.clientHeight<80;
    if(thread){ thread.replaceChildren(threadItems(data)); if(nearBottom||forceBottom) thread.scrollTop=thread.scrollHeight; }
    const hadNewInbound=data.messages.filter(m=>m.direction==='inbound').length>before.messages.filter(m=>m.direction==='inbound').length;
    if(hadNewInbound && document.visibilityState==='visible') markRead(id);
    if(JSON.stringify(data.conversation)!==JSON.stringify(before.conversation)) { renderChat(); renderInfo(); }
  }
  function startInboxPoll() {
    if(inboxPoll) return;
    inboxPoll=setInterval(()=>{
      if(state.page!=='inbox' || document.visibilityState!=='visible') return;
      api('/crm/conversations').then(rows=>{ state.conversations=rows; if(state.chat){ const c=rows.find(x=>x.id===state.chat.id); if(c) c.unread=0; } renderInbox(); }).catch(()=>{});
      refreshChat().catch(()=>{});
    },20000);
  }
  function stopInboxPoll() { clearInterval(inboxPoll); inboxPoll=null; }

  function toggleInfo(force) { state.infoOpen=force ?? !state.infoOpen; renderInfo(); $('conversation-detail').querySelector('.wa-chat-head .wa-icon-btn:last-child')?.classList.toggle('active',state.infoOpen); }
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
    const profile=ce('button','link-button','Lihat profil kontak'); profile.type='button'; profile.addEventListener('click',()=>action(()=>openContactPage(contact?.contact_key||conv.phone_norm))); hero.append(profile);
    if(contact) hero.append(ce('span',`badge ${contact.marketing_consent==='opted_in'?'ok':'neutral'}`,consentLabels[contact.marketing_consent]||contact.marketing_consent));
    body.append(hero);

    const handling=ce('div','wa-info-grid');
    if(manage) {
      const assignee=ce('select'); assignee.setAttribute('aria-label','Penanggung jawab'); const blank=ce('option','','Belum ditugaskan'); blank.value=''; assignee.append(blank);
      state.users.forEach(u=>{ const o=ce('option','',u.nama); o.value=u.id; assignee.append(o); }); assignee.value=conv.assignee_id||'';
      assignee.addEventListener('change',()=>action(async()=>{ assignee.disabled=true; try { await patch(`/crm/conversations/${id}`,{assignee_id:assignee.value||null}); notice('Penanggung jawab diperbarui'); await refreshAfterEdit(); } finally { assignee.disabled=false; } }));
      const pj=ce('label','field'); pj.append(ce('span','','Penanggung jawab'),assignee); handling.append(pj);
      handling.append(button(conv.status==='open'?'Tandai selesai':'Buka lagi',()=>action(async()=>{ await patch(`/crm/conversations/${id}`,{status:conv.status==='open'?'closed':'open'}); await refreshAfterEdit(); })));
    } else {
      const owner=state.users.find(u=>u.id===conv.assignee_id)?.nama;
      handling.append(ce('p','muted',`Penanggung jawab: ${owner||(conv.assignee_id?'pengguna lain':'belum ditugaskan')} · ${conversationStatuses[conv.status]||conv.status}`));
    }
    body.append(infoSection('Penanganan',handling));

    const labels=ce('div','wa-row-labels'); (conv.labels||[]).forEach(l=>labels.append(ce('span','wa-label',l)));
    if(!conv.labels?.length) labels.append(ce('span','muted','Belum ada label'));
    const labelSection=infoSection('Label',labels); if(manage) labelSection.append(button('Ubah label',()=>labelDialog(id,conv.labels||[])));
    body.append(labelSection);

    if(contact) {
      const erp=ce('div','wa-info-erp');
      erp.append(ce('p','muted',`${contact.customers.length} pelanggan · ${contact.leads.length} lead · ${contact.orders.length} order`));
      if(contact.leads[0]?.brief) erp.append(ce('p','wa-brief',contact.leads[0].brief));
      if(contact.orders.length){ const ul=ce('ul','wa-orders'); contact.orders.slice(0,5).forEach(o=>{ const li=ce('li'); li.append(ce('strong','',o.nomor_order),ce('small','',`${orderStatus(o.status)} · ${fmtDate(o.created_at)}`)); ul.append(li); }); erp.append(ul); }
      const erpSection=infoSection('Konteks ERP',erp);
      if(contact.phone_norm && !contact.ambiguous && allowed('crm:pipeline_manage')) erpSection.append(button('Buat peluang',()=>opportunityDialog({phone:contact.phone_norm})));
      else if(contact.ambiguous) erpSection.append(ce('p','warning','Nomor ini cocok ke beberapa rekaman ERP; tinjau di menu Kontak.'));
      body.append(erpSection);
    }

    const files=ce('div','wa-files');
    if(data.attachments.length) data.attachments.forEach(a=>{ const link=ce('a','wa-file'); link.href=`${API}/crm/attachments/${a.id}`; link.target='_blank'; link.rel='noopener'; link.append(icon('clip',16),ce('span','',a.filename),ce('small','',`${Math.ceil(a.byte_size/1024)} KB`)); files.append(link); });
    else files.append(ce('span','muted','Belum ada lampiran'));
    const fileSection=infoSection('Lampiran privat',files); if(manage) fileSection.append(button('Unggah lampiran',()=>attachmentDialog(id)));
    body.append(fileSection);

    panel.replaceChildren(head,body);
  }
  async function refreshAfterEdit() {
    const id=state.chat?.id; if(!id) return;
    state.conversations=await api('/crm/conversations'); renderInbox();
    state.chat.data=await api(`/crm/conversations/${id}`); renderChat(); renderInfo();
  }
  window.addEventListener('popstate',()=>{ if(state.chat && !history.state?.crmChat) closeChat(); });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || state.page!=='inbox' || $('dialog').open) return;
    if(state.infoOpen) toggleInfo(false); else if(state.chat) (history.state?.crmChat?history.back():closeChat());
  });
  window.matchMedia?.('(max-width:759.98px)').addEventListener?.('change',()=>setChatOpen(Boolean(state.chat)));
  function labelDialog(id,current) { const f=field('Label, pisahkan dengan koma','text',current.join(', '));const box=ce('div');box.append(f.wrap);dialog('Label percakapan',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/conversations/${id}`,{labels:f.input.value.split(',').map(x=>x.trim()).filter(Boolean)});closeDialog();await refreshAfterEdit();notice('Label diperbarui');}),'primary')]); }
  function attachmentDialog(id) { const f=field('PDF, gambar, atau teks hingga 10 MB','file'); const box=ce('div'); box.append(f.wrap); dialog('Lampiran privat',box,[button('Batal',closeDialog),button('Unggah',()=>action(async()=>{ const file=f.input.files?.[0]; if(!file) throw new Error('Pilih berkas dulu'); const form=new FormData(); form.append('file',file); await api(`/crm/conversations/${id}/attachments`,{method:'POST',body:form}); closeDialog(); await refreshAfterEdit(); notice('Lampiran tersimpan'); }),'primary')]); }
  $('pilot-send').addEventListener('click',()=>{
    const f=field('Isi pesan uji','textarea');
    const box=ce('div');
    box.append(ce('p','warning',`Hanya ke nomor uji ${state.health?.pilot?.recipient}. Jalur QR Kirimi tidak resmi; cek dashboard sebelum mengulang jika respons tidak pasti.`),f.wrap);
    dialog('Pilot Kirimi',box,[button('Batal',closeDialog),button('Kirim satu pesan',()=>action(async()=>{
      const result=await post('/crm/pilot/send',{message:f.input.value});
      closeDialog(); notice(`Kirimi menerima pesan uji (${result.status}). Periksa penerimaan di HP.`);
    }),'primary')]);
  });

  async function loadPipeline() {
    state.opportunities=await api('/crm/opportunities');
    const owners=new Map(state.opportunities.filter(o=>o.owner_id).map(o=>[o.owner_id,o.owner?.nama||'Pengguna lain']));
    const select=$('pipeline-owner'), current=select.value||'all';
    select.replaceChildren(...[['all','Semua owner'],['mine','Milik saya'],['none','Tanpa owner'],...[...owners].filter(([id])=>id!==state.user.id).sort((a,b)=>a[1].localeCompare(b[1],'id'))].map(([v,t])=>{ const o=ce('option','',t); o.value=v; return o; }));
    select.value=[...select.options].some(o=>o.value===current)?current:'all';
    renderPipeline();
  }
  function pipelineRows() {
    const q=$('pipeline-search').value.trim().toLowerCase(), owner=$('pipeline-owner').value||'all';
    return state.opportunities.filter(o=>{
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
  function dropAllowed(o,stage) { return o && o.stage!==stage && !o.order_id && !(stage==='deal' && o.stage==='lost'); }
  async function moveOpportunity(o,stage) {
    if(stage==='deal') return convertDialog(o);
    const before={stage:o.stage,updated_at:o.updated_at};
    o.stage=stage; o.updated_at=new Date().toISOString(); renderPipeline();
    try { await patch(`/crm/opportunities/${o.id}`,{stage}); notice(`“${o.title}” dipindah ke ${stages[stage]}`); }
    catch(e) { Object.assign(o,before); renderPipeline(); notice(e.message,true); }
  }
  function renderPipeline() {
    const board=$('pipeline-board'); board.replaceChildren(); const manage=allowed('crm:pipeline_manage');
    const rows=pipelineRows();
    const filtered=rows.length!==state.opportunities.length;
    $('pipeline-summary').textContent=`${rows.length} peluang · ${rupiah(rows.filter(o=>!['lost'].includes(o.stage)).reduce((sum,o)=>sum+(Number(o.amount_estimate)||0),0))} aktif${filtered?` (dari ${state.opportunities.length})`:''}`;
    Object.entries(stages).forEach(([stage,label])=>{
      const items=rows.filter(o=>o.stage===stage);
      const col=ce('div','pipeline-column'); col.dataset.stage=stage; const head=ce('div','pipeline-head');
      head.append(ce('h3','',`${label} · ${items.length}`),ce('small','',rupiah(items.reduce((sum,o)=>sum+(Number(o.amount_estimate)||0),0))));
      col.append(head);
      if(!items.length) col.append(ce('p','pipeline-empty',filtered?'Tidak ada yang cocok':'Belum ada peluang'));
      items.forEach(o=>{
        const card=ce('div','pipeline-card');
        const movable=manage && !o.order_id;
        if(movable && canDrag()) {
          card.draggable=true; card.classList.add('draggable'); card.title='Seret ke tahap lain';
          card.addEventListener('dragstart',e=>{ dragId=o.id; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',o.id); requestAnimationFrame(()=>card.classList.add('dragging')); board.classList.add('dragging'); });
          card.addEventListener('dragend',()=>{ dragId=null; card.classList.remove('dragging'); board.classList.remove('dragging'); board.querySelectorAll('.drop-target').forEach(c=>c.classList.remove('drop-target')); });
        }
        const contactLink=ce('button','pipeline-contact link-button',`${o.customer?.nama||o.lead?.nama||'Kontak'} · ${o.phone_norm}`); contactLink.type='button'; contactLink.title='Buka profil kontak';
        contactLink.addEventListener('click',()=>action(()=>openContactPage(o.phone_norm)));
        card.append(ce('strong','',o.title),contactLink,ce('p','pipeline-amount',rupiah(o.amount_estimate)));
        card.append(ce('small','',`${o.owner?.nama?`Owner: ${o.owner.nama} · `:''}Diperbarui ${fmtDate(o.updated_at)}`));
        if(o.order_id) {
          card.append(ce('p','pipeline-order',`Order ${o.erp_order?.nomor_order||'ERP'}${o.erp_order?.status?` · ${orderStatus(o.erp_order.status)}`:''}`));
          const a=ce('a','muted','Buka menu Penjualan di ERP'); a.href=ERP_ORDERS_URL; a.target='_blank'; a.rel='noopener'; card.append(a);
        }
        const actions=ce('div','card-actions');
        if(movable) actions.append(button('Ubah',()=>editOpportunityDialog(o)));
        if(movable && stage!=='lost') actions.append(button('Jadi Order',()=>convertDialog(o),'primary'));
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
  function opportunityDialog(prefill=null) {
    const box=ce('div'); const search=field('Cari kontak ERP (nama atau nomor)','text',prefill?.phone||''); const select=field('Kontak','select','', [['','Pilih kontak']]); const title=field('Judul peluang'); const amount=field('Estimasi nilai (Rp)','number','0');
    title.input.placeholder='Mis. Neon box toko 2x1 m'; amount.input.min='0';
    box.append(search.wrap,select.wrap,title.wrap,amount.wrap);
    let searchSeq=0, searchTimer;
    const runSearch=()=>action(async()=>{ const seq=++searchSeq,q=search.input.value.trim(); const rows=q ? await api(`/crm/contacts?search=${encodeURIComponent(q)}`) : state.contacts; if(seq!==searchSeq)return; select.input.replaceChildren(); const eligible=rows.filter(c=>c.phone_norm&&!c.ambiguous); const blank=ce('option','',rows.length&&!eligible.length?'Kontak ditemukan, nomor belum valid atau ambigu':'Pilih kontak'); blank.value=''; select.input.append(blank); eligible.slice(0,50).forEach(c=>{const o=ce('option','',`${c.name} · ${c.phone_norm}`);o.value=c.phone_norm;select.input.append(o);}); if(prefill && eligible.some(c=>c.phone_norm===prefill.phone)) select.input.value=prefill.phone; });
    search.input.addEventListener('input',()=>{ clearTimeout(searchTimer); searchTimer=setTimeout(runSearch,250); }); runSearch();
    dialog('Buat peluang dari kontak ERP',box,[button('Batal',closeDialog),button('Buat peluang',()=>action(async()=>{ if(!select.input.value) throw new Error('Pilih kontak dulu'); await post('/crm/opportunities',{phone:select.input.value,title:title.input.value,amount_estimate:amount.input.value});closeDialog();if(state.page==='pipeline') await loadPipeline(); else if(state.page==='contact') await renderContactPage();notice('Peluang dibuat');}),'primary')]);
  }
  $('new-opportunity').addEventListener('click',()=>action(async()=>{state.contacts=await api('/crm/contacts');opportunityDialog();}));
  function editOpportunityDialog(o,after=loadPipeline) {
    const title=field('Judul peluang','text',o.title), amount=field('Estimasi nilai (Rp)','number',String(Number(o.amount_estimate)||0)), stage=field('Tahap','select',o.stage,Object.entries(stages).filter(([v])=>v!=='deal'));
    amount.input.min='0';
    const box=ce('div'); box.append(title.wrap,amount.wrap,stage.wrap,ce('p','muted','Tahap Deal hanya lewat tombol "Jadi Order", supaya selalu ada draft order di ERP.'));
    dialog('Ubah peluang',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/opportunities/${o.id}`,{title:title.input.value,amount_estimate:amount.input.value===''?0:amount.input.value,stage:stage.input.value});closeDialog();await after();notice('Peluang diperbarui');}),'primary')]);
  }
  function convertDialog(o) { const box=ce('div');box.append(ce('p','',`Buat draft order ERP dari peluang “${o.title}”? Tahap akan berubah ke Deal hanya jika order berhasil dibuat.`));dialog('Jadi Order',box,[button('Batal',closeDialog),button('Buat draft ERP',()=>action(async()=>{const result=await post(`/crm/opportunities/${o.id}/convert`);closeDialog();await loadPipeline();notice(result.nomor_order?`Draft order ${result.nomor_order} dibuat di ERP`:'Draft order dibuat di ERP. Cek menu Penjualan.');}),'primary')]); }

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
        if(channelReady()) actions.append(button(c.scheduled_at?'Jadwalkan':'Kirim sekarang',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/send`);await loadCampaigns();}),'primary'));
        else actions.append(ce('span','badge disconnected','Menunggu kanal WhatsApp'));
      }
      if(['draft','pending_approval','approved'].includes(c.status) && manage) actions.append(button('Batalkan',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/cancel`);await loadCampaigns();}),'danger'));
      row.append(main,actions); return row;
    }));
    const tmpl=$('template-list'); if(!state.templates.length) empty(tmpl,'Belum ada template','Template adalah isi pesan yang dipakai campaign.'); else tmpl.replaceChildren(...state.templates.map(t=>{const row=ce('div','row'); const main=ce('div','row-main');main.append(ce('strong','',t.name),ce('small','template-body',t.body),ce('small','',`Provider: ${templateStatuses[t.provider_status]||t.provider_status}`));row.append(main);const locked=state.campaigns.some(c=>c.template_id===t.id&&!['draft','cancelled'].includes(c.status));if(manage&&t.provider_status==='not_submitted'&&!locked){const actions=ce('div','row-actions');actions.append(button('Edit',()=>templateDialog(t)));row.append(actions);}return row;}));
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
  const segmentOptions=[['all','Semua kontak opt-in'],['customer','Pelanggan opt-in'],['lead','Leads opt-in'],['lead_new','Leads baru opt-in'],['lead_contacted','Leads dihubungi opt-in']];
  const segmentValue=(f)=>f?.lead_status?`lead_${f.lead_status}`:f?.source?.length===1?f.source[0]:'all';
  const segmentFilter=(value)=>value==='all'?{source:['customer','lead']}:value.startsWith('lead_')?{source:['lead'],lead_status:value.slice(5)}:{source:[value]};
  function editCampaign(c) { const box=ce('div'),name=field('Nama campaign','text',c.name),segment=field('Segmentasi','select',segmentValue(c.audience_filter),segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local',c.scheduled_at?new Date(c.scheduled_at).toISOString().slice(0,16):'');box.append(name.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Edit draft campaign',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/campaigns/${c.id}`,{name:name.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); }
  $('new-campaign').addEventListener('click',()=>{const box=ce('div'),name=field('Nama campaign'),template=field('Template','select','',state.templates.map(t=>[t.id,t.name])),segment=field('Segmentasi','select','all',segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local');box.append(name.wrap,template.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Buat draft campaign',box,[button('Batal',closeDialog),button('Simpan draft',()=>action(async()=>{await post('/crm/campaigns',{name:name.input.value,template_id:template.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); });

  async function loadContacts() {state.contacts=await api(`/crm/contacts?search=${encodeURIComponent($('contact-search').value)}`);renderContacts();}
  const contactFilters={ all:()=>true, opted_in:c=>c.marketing_consent==='opted_in', review:c=>c.phone_norm&&c.ambiguous, invalid:c=>!c.phone_norm };
  function renderContacts() {
    const list=$('contact-list'), rows=state.contacts.filter(contactFilters[state.contactFilter]||contactFilters.all);
    document.querySelectorAll('#contact-filters .chip').forEach(chip=>{ const active=chip.dataset.filter===state.contactFilter; chip.classList.toggle('active',active); chip.setAttribute('aria-pressed',String(active)); });
    const count=$('contact-count'); count.replaceChildren(ce('span','',`Menampilkan ${rows.length} kontak`));
    if(state.contacts.length>=CONTACT_LIMIT) count.append(ce('span','warning',` · hanya ${CONTACT_LIMIT} kontak pertama yang dimuat, persempit pencarian`));
    if(!rows.length) return empty(list,'Kontak tidak ditemukan',state.contacts.length?'Tidak ada kontak di filter ini.':'');
    list.replaceChildren(...rows.map(c=>{const row=ce('button','row row-button');row.type='button';const main=ce('span','row-main');const rawPhone=c.customers[0]?.telepon||c.leads[0]?.whatsapp;main.append(ce('strong','',c.name),ce('small','',`${c.phone_norm||rawPhone||'Nomor belum diisi'} · ${c.customers.length} pelanggan · ${c.leads.length} lead`));const badges=ce('span','row-badges');badges.append(ce('span',`badge ${c.marketing_consent==='opted_in'?'ok':'neutral'}`,consentLabels[c.marketing_consent]||c.marketing_consent));if(!c.phone_norm) badges.append(ce('span','badge disconnected','Nomor belum valid'));else if(c.ambiguous) badges.append(ce('span','badge disconnected','Perlu tinjau'));row.append(main,badges);row.addEventListener('click',()=>action(()=>openContactPage(c.contact_key)));return row;}));
  }
  document.querySelectorAll('#contact-filters .chip').forEach(chip=>chip.addEventListener('click',()=>{ state.contactFilter=chip.dataset.filter; renderContacts(); }));
  // ── Profil kontak: semua yang diketahui CRM & ERP tentang satu nomor ──────
  async function openContactPage(key) {
    if(state.page!=='contact') state.contactFrom=state.page;
    state.contactKey=key; await loadPage('contact');
  }
  const stageBadge={ prospect:'neutral',quote:'neutral',negotiation:'disconnected',deal:'ok',lost:'neutral' };
  function profileCard(title,...children) { const card=ce('section','panel profile-card'); card.append(ce('h3','',title),...children); return card; }
  async function renderContactPage() {
    const key=state.contactKey, root=$('contact-page');
    const back=button(`← ${names[state.contactFrom]||'Kontak'}`,()=>action(()=>loadPage(state.contactFrom||'contacts'))); back.classList.add('profile-back');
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
      const box=ce('section','panel'); empty(box,'Kontak tidak ada di ERP',`${/^62\d+$/.test(key)?key:'Kontak ini'} belum tercatat sebagai pelanggan atau lead. Tambahkan di ERP supaya profilnya lengkap.`);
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
    if(conv) actions.append(button('Buka chat',()=>action(async()=>{ await loadPage('inbox'); await openConversation(conv.id); }),'primary'));
    if(c.phone_norm && !c.ambiguous && allowed('crm:pipeline_manage')) actions.append(button('Buat peluang',()=>opportunityDialog({phone:c.phone_norm})));
    if(c.phone_norm && c.marketing_consent==='opted_in' && allowed('crm:inbox_manage')) actions.append(button('Catat opt-out',()=>action(async()=>{ await post('/crm/consents/opt-out',{phone:c.phone_norm,reason:'Permintaan pelanggan dicatat CS'}); notice('Opt-out tercatat'); await renderContactPage(); }),'danger'));
    hero.append(avatar(c.name,c.phone_norm||key,'xl'),heroText,actions);

    const warnings=[];
    if(!c.phone_norm) warnings.push(ce('p','warning profile-warning','Nomor WhatsApp belum valid. Perbaiki di ERP supaya kontak ini bisa dipakai untuk chat, peluang, atau campaign.'));
    else if(c.ambiguous) warnings.push(ce('p','warning profile-warning','Nomor ini cocok ke beberapa rekaman ERP dengan nama berbeda. Rapikan data pelanggan/lead di ERP sebelum membuat peluang.'));

    // Peluang
    const oppList=ce('div','profile-list');
    if(!mine.length) oppList.append(ce('p','muted','Belum ada peluang untuk nomor ini.'));
    mine.forEach(o=>{
      const row=ce('div','profile-row'); const main=ce('div','row-main');
      main.append(ce('strong','',o.title),ce('small','',`${rupiah(o.amount_estimate)} · diperbarui ${fmtDate(o.updated_at)}${o.erp_order?.nomor_order?` · Order ${o.erp_order.nomor_order}`:''}`));
      row.append(main,ce('span',`badge ${stageBadge[o.stage]||'neutral'}`,stages[o.stage]||o.stage));
      if(!o.order_id && allowed('crm:pipeline_manage')) row.append(button('Ubah',()=>editOpportunityDialog(o,renderContactPage)));
      oppList.append(row);
    });
    // Order ERP
    const orderList=ce('div','profile-list');
    if(!c.orders.length) orderList.append(ce('p','muted','Belum ada order di ERP.'));
    c.orders.forEach(o=>{ const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',o.nomor_order),ce('small','',fmtDate(o.created_at))); row.append(main,ce('span','badge neutral',orderStatus(o.status))); orderList.append(row); });
    if(c.orders.length){ const a=ce('a','muted','Buka menu Penjualan di ERP'); a.href=ERP_ORDERS_URL; a.target='_blank'; a.rel='noopener'; orderList.append(a); }
    // Identitas ERP
    const ident=ce('div','profile-list');
    c.customers.forEach(x=>{ const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',x.nama),ce('small','',['Pelanggan',x.telepon,x.email].filter(Boolean).join(' · '))); row.append(main); ident.append(row); });
    c.leads.forEach(x=>{ const row=ce('div','profile-row'); const main=ce('div','row-main'); main.append(ce('strong','',x.nama),ce('small','',['Lead',x.status,x.whatsapp,x.created_at?fmtDate(x.created_at):null].filter(Boolean).join(' · '))); if(x.brief) main.append(ce('p','wa-brief',x.brief)); row.append(main); ident.append(row); });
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
    const grid=ce('div','profile-grid');
    const left=ce('div','profile-col'), right=ce('div','profile-col');
    left.append(profileCard(`Peluang (${mine.length})`,oppList),profileCard(`Order ERP (${c.orders.length})`,orderList));
    right.append(profileCard('Percakapan WhatsApp',chat),profileCard('Identitas di ERP',ident));
    grid.append(left,right);
    root.replaceChildren(back,hero,...warnings,grid);
  }
  let searchTimer; $('contact-search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>action(loadContacts),250);});

  async function bootstrap() {
    try {
      let session;
      try { session=await api('/crm/session'); }
      catch(e) { if(e.message.includes('Unauthorized')) { await post('/auth/refresh'); session=await api('/crm/session'); } else throw e; }
      state.user=session.user; $('user-name').textContent=session.user.name||''; $('login').hidden=true;$('app').hidden=false;
      const health=await api('/crm/health'); state.health=health;
      $('channel-badge').textContent=health.channel==='disconnected'?'WhatsApp belum terhubung':'WhatsApp terhubung';
      $('pilot-send').hidden=!health.pilot?.ready;
      $('new-opportunity').hidden=!allowed('crm:pipeline_manage');
      $('new-template').hidden=!allowed('crm:campaign_manage');
      $('new-campaign').hidden=!allowed('crm:campaign_manage');
      await loadPage(state.page);
    } catch(e) { $('app').hidden=true;$('login').hidden=false; if(!e.message.includes('Unauthorized')) $('login-error').textContent=e.message==='Failed to fetch'?'API CRM tidak dapat dijangkau. Coba lagi nanti.':e.message; }
  }
  $('login-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{ $('login-error').textContent='';try{await post('/auth/login',{email:$('login-email').value,password:$('login-password').value});$('login-password').value='';await bootstrap();}catch(error){$('login-error').textContent=error.message;}});});
  $('logout').addEventListener('click',()=>action(async()=>{await post('/auth/logout');location.reload();}));
  bootstrap();
})();
