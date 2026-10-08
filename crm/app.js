(() => {
  'use strict';
  const API = ['localhost','127.0.0.1'].includes(location.hostname) ? 'http://localhost:8787' : 'https://api.lacosindonesia.com';
  const $ = (id) => document.getElementById(id);
  const state = { user:null, health:null, page:'inbox', conversations:[], opportunities:[], campaigns:[], templates:[], contacts:[], users:[], selectedConversation:null };
  const names = { inbox:'Inbox',pipeline:'Pipeline',campaign:'Campaign',contacts:'Kontak' };
  const stages = { prospect:'Prospek',quote:'Penawaran',negotiation:'Negosiasi',deal:'Deal',lost:'Gagal' };
  const campaignStatuses = { draft:'Draft',pending_approval:'Menunggu persetujuan',approved:'Disetujui',scheduled:'Terjadwal',sending:'Mengirim',completed:'Selesai',cancelled:'Dibatalkan',blocked:'Terblokir' };
  const recipientStatuses = { pending:'Menunggu',queued:'Dalam antrean',sent:'Terkirim',delivered:'Diterima',read:'Dibaca',failed:'Gagal',skipped:'Dilewati' };
  const templateStatuses = { not_submitted:'Belum diajukan',pending:'Menunggu',approved:'Disetujui',rejected:'Ditolak' };
  const ce = (tag, className = '', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const button = (label, fn, variant = '') => { const node = ce('button',`btn ${variant==='primary'?'btn-acc':variant==='danger'?'btn-danger':'btn-ghost'}`,label); node.type='button'; node.addEventListener('click',fn); return node; };
  function updateThemeUI() {
    const light=document.body.classList.contains('light');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#ffffff':'#0e0e12');
    $('theme-icon-sun').style.display=light?'none':'block';
    $('theme-icon-moon').style.display=light?'block':'none';
    $('theme-toggle').setAttribute('aria-label',light?'Gunakan tema gelap':'Gunakan tema terang');
    $('theme-toggle').title=light?'Gunakan tema gelap':'Gunakan tema terang';
  }
  updateThemeUI();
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
  function closeDialog() { $('dialog').close(); $('dialog-body').replaceChildren(); $('dialog-actions').replaceChildren(); }
  $('dialog-close').addEventListener('click',closeDialog);
  function dialog(title,body,actions=[]) { $('dialog-title').textContent=title; $('dialog-body').replaceChildren(body); $('dialog-actions').replaceChildren(...actions); $('dialog').showModal(); }
  function field(label,type='text',value='',options=null) {
    const wrap=ce('label','field'); wrap.append(ce('span','',label)); let input;
    if(type==='textarea') { input=ce('textarea'); input.value=value; }
    else if(type==='select') { input=ce('select'); for(const [v,t] of options||[]) { const o=ce('option','',t); o.value=v; input.append(o); } input.value=value; }
    else { input=ce('input'); input.type=type; input.value=value; }
    wrap.append(input); return {wrap,input};
  }
  function empty(container,title,description='') { container.replaceChildren(); const box=ce('div','empty-state'); box.append(ce('h3','',title),ce('p','',description)); container.append(box); }
  function action(task) { Promise.resolve().then(task).catch(e=>notice(e.message,true)); }

  async function loadPage(page) {
    state.page=page; document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==`page-${page}`);
    document.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
    $('page-title').textContent=names[page]; $('breadcrumb').textContent=names[page].toUpperCase();
    if(page==='inbox') await loadInbox();
    if(page==='pipeline') await loadPipeline();
    if(page==='campaign') await loadCampaigns();
    if(page==='contacts') await loadContacts();
  }
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>action(()=>loadPage(b.dataset.page))));

  async function loadInbox() {
    const [conversations,users,contacts]=await Promise.all([api('/crm/conversations'),api('/crm/users'),api('/crm/contacts')]);
    state.conversations=conversations; state.users=users; state.contacts=contacts; renderInbox();
  }
  function renderInbox() {
    const list=$('conversation-list'), q=$('conversation-search').value.toLowerCase(),filter=$('conversation-filter').value;
    const rows=state.conversations.filter(c=>{const contact=state.contacts.find(x=>x.phone_norm===c.phone_norm);return (!q||c.phone_norm.includes(q)||contact?.name.toLowerCase().includes(q)) && (filter==='all'||filter==='mine'&&c.assignee_id===state.user.id||c.status===filter);});
    if(!rows.length) return empty(list,'Tidak ada percakapan','Channel WhatsApp belum terhubung atau filter tidak memiliki hasil.');
    list.replaceChildren(...rows.map(c=>{
      const row=ce('button','row row-button'); row.type='button';
      const main=ce('span','row-main'); const contact=state.contacts.find(x=>x.phone_norm===c.phone_norm); main.append(ce('strong','',contact?.name||c.phone_norm),ce('small','',`${c.phone_norm} · ${fmtDate(c.updated_at)}`)); if(c.labels?.length)main.append(ce('small','',c.labels.join(', ')));
      row.append(main,ce('span',`badge ${c.status==='open'?'ok':'neutral'}`,c.status==='open'?'Terbuka':'Selesai'));
      row.addEventListener('click',()=>action(()=>openConversation(c.id))); return row;
    }));
  }
  async function openConversation(id) {
    const data=await api(`/crm/conversations/${id}`); state.selectedConversation=id;
    const contact=await api(`/crm/contacts/${data.conversation.phone_norm}`).catch(()=>null);
    const root=$('conversation-detail'); root.classList.remove('empty-state'); root.replaceChildren();
    const head=ce('div','detail-head'); head.append(ce('h3','',contact?.name||data.conversation.phone_norm),ce('span','muted',`${data.conversation.phone_norm} · ${data.conversation.status}`)); root.append(head);
    const body=ce('div','detail-body');
    if(contact){const context=ce('div','contact-context');context.append(ce('h4','','Konteks ERP'),ce('p','muted',`${contact.customers.length} pelanggan · ${contact.leads.length} lead · ${contact.orders.length} order · Izin promosi: ${contact.marketing_consent}`));if(contact.leads[0]?.brief)context.append(ce('p','',`Brief: ${contact.leads[0].brief}`));contact.orders.slice(0,5).forEach(o=>context.append(ce('p','muted',`${o.nomor_order} · ${o.status}`)));body.append(context);}
    body.append(ce('h4','','Pesan'));
    if(data.messages.length) data.messages.forEach(m=>{ const item=ce('div',`message ${m.direction}`,m.body||'[Media]'); item.append(ce('small','',`${fmtDate(m.created_at)} · ${m.status}`)); body.append(item); });
    else body.append(ce('p','muted','Belum ada pesan dari provider WhatsApp.'));
    body.append(ce('h4','','Catatan internal'));
    if(data.notes.length) data.notes.forEach(n=>body.append(ce('div','note',`${n.body} · ${fmtDate(n.created_at)}`)));
    else body.append(ce('p','muted','Belum ada catatan.'));
    if(data.attachments.length) { body.append(ce('h4','','Lampiran privat')); data.attachments.forEach(a=>{ const link=ce('a','',a.filename); link.href=`${API}/crm/attachments/${a.id}`; link.target='_blank'; link.rel='noopener'; const row=ce('div','row'); row.append(link,ce('small','',`${Math.ceil(a.byte_size/1024)} KB`)); body.append(row); }); }
    const controls=ce('div','detail-controls');
    const assignee=ce('select'); const blank=ce('option','','Belum ditugaskan'); blank.value=''; assignee.append(blank);
    state.users.forEach(u=>{ const o=ce('option','',u.nama); o.value=u.id; assignee.append(o); }); assignee.value=data.conversation.assignee_id||'';
    assignee.addEventListener('change',()=>action(async()=>{ await patch(`/crm/conversations/${id}`,{assignee_id:assignee.value||null}); notice('Penanggung jawab diperbarui'); await loadInbox(); await openConversation(id); }));
    controls.append(assignee);
    controls.append(button(data.conversation.status==='open'?'Tandai selesai':'Buka lagi',()=>action(async()=>{ await patch(`/crm/conversations/${id}`,{status:data.conversation.status==='open'?'closed':'open'}); await loadInbox(); await openConversation(id); })));
    if(allowed('crm:inbox_manage')) controls.append(button('Tambah catatan',()=>noteDialog(id)));
    if(allowed('crm:inbox_manage')) controls.append(button('Label',()=>labelDialog(id,data.conversation.labels||[])));
    if(allowed('crm:inbox_manage')) controls.append(button('Unggah lampiran',()=>attachmentDialog(id)));
    controls.append(button('Kirim pesan',()=>notice('Channel WhatsApp belum terhubung. Tidak ada pesan yang dikirim.',true),'primary'));
    body.append(controls); root.append(body);
  }
  function noteDialog(id) { const f=field('Catatan hanya terlihat oleh tim','textarea'); const box=ce('div'); box.append(f.wrap); dialog('Catatan internal',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{ await post(`/crm/conversations/${id}/notes`,{body:f.input.value}); closeDialog(); await openConversation(id); notice('Catatan tersimpan'); }),'primary')]); }
  function labelDialog(id,current) { const f=field('Label, pisahkan dengan koma','text',current.join(', '));const box=ce('div');box.append(f.wrap);dialog('Label percakapan',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/conversations/${id}`,{labels:f.input.value.split(',').map(x=>x.trim()).filter(Boolean)});closeDialog();await loadInbox();await openConversation(id);notice('Label diperbarui');}),'primary')]); }
  function attachmentDialog(id) { const f=field('PDF, gambar, atau teks hingga 10 MB','file'); const box=ce('div'); box.append(f.wrap); dialog('Lampiran privat',box,[button('Batal',closeDialog),button('Unggah',()=>action(async()=>{ const file=f.input.files?.[0]; if(!file) throw new Error('Pilih berkas dulu'); const form=new FormData(); form.append('file',file); await api(`/crm/conversations/${id}/attachments`,{method:'POST',body:form}); closeDialog(); await openConversation(id); notice('Lampiran tersimpan'); }),'primary')]); }
  $('conversation-search').addEventListener('input',renderInbox); $('conversation-filter').addEventListener('change',renderInbox);
  $('pilot-send').addEventListener('click',()=>{
    const f=field('Isi pesan uji','textarea');
    const box=ce('div');
    box.append(ce('p','warning',`Hanya ke nomor uji ${state.health?.pilot?.recipient}. Jalur QR Kirimi tidak resmi; cek dashboard sebelum mengulang jika respons tidak pasti.`),f.wrap);
    dialog('Pilot Kirimi',box,[button('Batal',closeDialog),button('Kirim satu pesan',()=>action(async()=>{
      const result=await post('/crm/pilot/send',{message:f.input.value});
      closeDialog(); notice(`Kirimi menerima pesan uji (${result.status}). Periksa penerimaan di HP.`);
    }),'primary')]);
  });

  async function loadPipeline() { state.opportunities=await api('/crm/opportunities'); renderPipeline(); }
  function renderPipeline() {
    const board=$('pipeline-board'); board.replaceChildren();
    Object.entries(stages).forEach(([stage,label])=>{
      const col=ce('div','pipeline-column'); col.append(ce('h3','',`${label} · ${state.opportunities.filter(o=>o.stage===stage).length}`));
      state.opportunities.filter(o=>o.stage===stage).forEach(o=>{
        const card=ce('div','pipeline-card'); card.append(ce('strong','',o.title),ce('p','',`${o.phone_norm} · ${rupiah(o.amount_estimate)}`));
        if(o.order_id) { const a=ce('a','muted','Lihat draft order di ERP'); a.href='https://app.lacosindonesia.com/'; a.target='_blank'; a.rel='noopener'; card.append(a); }
        if(!o.order_id && allowed('crm:pipeline_manage')) card.append(button('Ubah tahap',()=>stageDialog(o)));
        if(!o.order_id && stage!=='lost' && allowed('crm:pipeline_manage')) card.append(button('Jadi Order',()=>convertDialog(o),'primary'));
        col.append(card);
      }); board.append(col);
    });
  }
  function opportunityDialog() {
    const box=ce('div'); const search=field('Cari kontak ERP (nama atau nomor)'); const select=field('Kontak','select','', [['','Pilih kontak']]); const title=field('Judul peluang'); const amount=field('Estimasi nilai','number','0');
    box.append(search.wrap,select.wrap,title.wrap,amount.wrap);
    let searchSeq=0;
    search.input.addEventListener('input',()=>action(async()=>{ const seq=++searchSeq,q=search.input.value.trim(); const rows=q ? await api(`/crm/contacts?search=${encodeURIComponent(q)}`) : state.contacts; if(seq!==searchSeq)return; select.input.replaceChildren(); const eligible=rows.filter(c=>c.phone_norm&&!c.ambiguous); const blank=ce('option','',rows.length&&!eligible.length?'Kontak ditemukan, nomor belum valid atau ambigu':'Pilih kontak'); blank.value=''; select.input.append(blank); eligible.slice(0,50).forEach(c=>{const o=ce('option','',`${c.name} · ${c.phone_norm}`);o.value=c.phone_norm;select.input.append(o);}); })); search.input.dispatchEvent(new Event('input'));
    dialog('Buat peluang dari kontak ERP',box,[button('Batal',closeDialog),button('Buat peluang',()=>action(async()=>{ await post('/crm/opportunities',{phone:select.input.value,title:title.input.value,amount_estimate:amount.input.value});closeDialog();await loadPipeline();notice('Peluang dibuat');}),'primary')]);
  }
  $('new-opportunity').addEventListener('click',()=>action(async()=>{state.contacts=await api('/crm/contacts');opportunityDialog();}));
  function stageDialog(o) { const f=field('Tahap','select',o.stage,Object.entries(stages).filter(([v])=>!['deal'].includes(v))); const box=ce('div');box.append(f.wrap);dialog('Ubah tahap peluang',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/opportunities/${o.id}`,{stage:f.input.value});closeDialog();await loadPipeline();}),'primary')]); }
  function convertDialog(o) { const box=ce('div');box.append(ce('p','',`Buat draft order ERP dari peluang “${o.title}”? Tahap akan berubah ke Deal hanya jika order berhasil dibuat.`));dialog('Jadi Order',box,[button('Batal',closeDialog),button('Buat draft ERP',()=>action(async()=>{const result=await post(`/crm/opportunities/${o.id}/convert`);closeDialog();await loadPipeline();notice(`Draft order ERP dibuat: ${result.order_id}`);}),'primary')]); }

  async function loadCampaigns() { const [campaigns,templates]=await Promise.all([api('/crm/campaigns'),api('/crm/templates')]); state.campaigns=campaigns;state.templates=templates;renderCampaigns(); }
  function renderCampaigns() {
    const list=$('campaign-list'); if(!state.campaigns.length) empty(list,'Belum ada campaign','Buat template terlebih dahulu.'); else list.replaceChildren(...state.campaigns.map(c=>{
      const row=ce('div','row'); const main=ce('div','row-main'); main.append(ce('strong','',c.name),ce('small','',`Status: ${campaignStatuses[c.status]||c.status} · ${c.audience_count} audiens · ${fmtDate(c.created_at)}`)); if(c.scheduled_at) main.append(ce('small','',`Rencana jadwal: ${fmtDate(c.scheduled_at)} (belum dijadwalkan kirim)`));
      const actions=ce('div','row-actions'); actions.append(button('Pratinjau',()=>action(()=>previewCampaign(c))));
      actions.append(button('Status penerima',()=>action(()=>recipientDialog(c))));
      if(c.status==='draft' && c.created_by===state.user.id && allowed('crm:campaign_manage')) actions.append(button('Edit',()=>editCampaign(c)));
      if(c.status==='draft' && c.created_by===state.user.id && allowed('crm:campaign_manage')) actions.append(button('Ajukan',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/submit`);await loadCampaigns();notice('Campaign menunggu persetujuan admin lain');})));
      if(c.status==='pending_approval' && c.created_by!==state.user.id && allowed('crm:campaign_approve')) actions.append(button('Setujui',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/approve`);await loadCampaigns();notice('Disetujui; pengiriman tetap menunggu provider');}),'primary'));
      if(c.status==='approved' && allowed('crm:campaign_manage')) actions.append(button(c.scheduled_at?'Jadwalkan':'Kirim sekarang',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/send`);await loadCampaigns();}),'primary'));
      if(['draft','pending_approval','approved'].includes(c.status) && allowed('crm:campaign_manage')) actions.append(button('Batalkan',()=>action(async()=>{await post(`/crm/campaigns/${c.id}/cancel`);await loadCampaigns();}),'danger'));
      row.append(main,actions); return row;
    }));
    const tmpl=$('template-list'); if(!state.templates.length) empty(tmpl,'Belum ada template'); else tmpl.replaceChildren(...state.templates.map(t=>{const row=ce('div','row'); const main=ce('div','row-main');main.append(ce('strong','',t.name),ce('small','',t.body),ce('small','',`Provider: ${templateStatuses[t.provider_status]||t.provider_status}`));row.append(main);return row;}));
  }
  async function previewCampaign(c) { const data=await api(`/crm/campaigns/${c.id}/preview`);const box=ce('div');box.append(ce('p','',`${data.count} kontak dengan izin promosi aktif.`),ce('p','warning',data.cost_note));if(data.recipients.length){const ul=ce('ul');data.recipients.slice(0,20).forEach(r=>ul.append(ce('li','',`${r.name} · ${r.phone_norm}`)));box.append(ul);}box.append(ce('p','muted','Tidak ada pengiriman atau antrean yang dibuat.'));dialog(`Pratinjau: ${c.name}`,box,[button('Tutup',closeDialog)]); }
  async function recipientDialog(c) { const rows=await api(`/crm/campaigns/${c.id}/recipients`);const box=ce('div');if(!rows.length) box.append(ce('p','muted','Belum ada penerima. Channel belum terhubung dan tidak ada antrean pengiriman.'));else rows.forEach(r=>{const item=ce('div','row');const main=ce('div','row-main');main.append(ce('strong','',r.phone_norm),ce('small','',`${recipientStatuses[r.status]||r.status} · ${fmtDate(r.updated_at)}`));if(r.error)main.append(ce('small','warning',r.error));item.append(main);box.append(item);});dialog(`Status penerima: ${c.name}`,box,[button('Tutup',closeDialog)]); }
  $('new-template').addEventListener('click',()=>{ const box=ce('div'),name=field('Nama template'),body=field('Isi pesan','textarea');box.append(name.wrap,body.wrap,ce('p','muted','Template masih lokal CRM sampai provider terhubung dan menyetujuinya.'));dialog('Buat template',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await post('/crm/templates',{name:name.input.value,body:body.input.value});closeDialog();await loadCampaigns();}),'primary')]); });
  const segmentOptions=[['all','Semua kontak opt-in'],['customer','Pelanggan opt-in'],['lead','Leads opt-in'],['lead_new','Leads baru opt-in'],['lead_contacted','Leads dihubungi opt-in']];
  const segmentValue=(f)=>f?.lead_status?`lead_${f.lead_status}`:f?.source?.length===1?f.source[0]:'all';
  const segmentFilter=(value)=>value==='all'?{source:['customer','lead']}:value.startsWith('lead_')?{source:['lead'],lead_status:value.slice(5)}:{source:[value]};
  function editCampaign(c) { const box=ce('div'),name=field('Nama campaign','text',c.name),segment=field('Segmentasi','select',segmentValue(c.audience_filter),segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local',c.scheduled_at?new Date(c.scheduled_at).toISOString().slice(0,16):'');box.append(name.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Edit draft campaign',box,[button('Batal',closeDialog),button('Simpan',()=>action(async()=>{await patch(`/crm/campaigns/${c.id}`,{name:name.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); }
  $('new-campaign').addEventListener('click',()=>{const box=ce('div'),name=field('Nama campaign'),template=field('Template','select','',state.templates.map(t=>[t.id,t.name])),segment=field('Segmentasi','select','all',segmentOptions),schedule=field('Rencana waktu kirim (opsional)','datetime-local');box.append(name.wrap,template.wrap,segment.wrap,schedule.wrap,ce('p','warning','Jadwal hanya disimpan sebagai rencana. Pengiriman belum aktif.'));dialog('Buat draft campaign',box,[button('Batal',closeDialog),button('Simpan draft',()=>action(async()=>{await post('/crm/campaigns',{name:name.input.value,template_id:template.input.value,audience_filter:segmentFilter(segment.input.value),scheduled_at:schedule.input.value?new Date(schedule.input.value).toISOString():null});closeDialog();await loadCampaigns();}),'primary')]); });

  async function loadContacts() {state.contacts=await api(`/crm/contacts?search=${encodeURIComponent($('contact-search').value)}`);renderContacts();}
  function renderContacts() {const list=$('contact-list');if(!state.contacts.length) return empty(list,'Kontak tidak ditemukan');list.replaceChildren(...state.contacts.map(c=>{const row=ce('button','row row-button');row.type='button';const main=ce('span','row-main');const rawPhone=c.customers[0]?.telepon||c.leads[0]?.whatsapp;main.append(ce('strong','',c.name),ce('small','',`${c.phone_norm||rawPhone||'Nomor belum diisi'} · ${c.customers.length} pelanggan · ${c.leads.length} lead`));row.append(main,ce('span',`badge ${c.marketing_consent==='opted_in'?'ok':'neutral'}`,c.marketing_consent==='opted_in'?'Opt-in promosi':'Tanpa opt-in'));if(!c.phone_norm) row.append(ce('span','badge disconnected','Nomor belum valid'));else if(c.ambiguous) row.append(ce('span','badge disconnected','Perlu tinjau'));row.addEventListener('click',()=>action(()=>contactDialog(c.contact_key)));return row;})); }
  async function contactDialog(key) {const c=await api(`/crm/contacts/${encodeURIComponent(key)}`);const box=ce('div','contact-detail');const dl=ce('dl');for(const [label,value] of [['Nomor WhatsApp',c.phone_norm||c.customers[0]?.telepon||c.leads[0]?.whatsapp||'Belum diisi'],['Pelanggan',c.customers.map(x=>x.nama).join(', ')||'—'],['Lead',c.leads.map(x=>x.nama).join(', ')||'—'],['Izin promosi',c.marketing_consent]]){dl.append(ce('dt','',label),ce('dd','',value));}box.append(dl);if(!c.phone_norm)box.append(ce('p','warning','Nomor WhatsApp belum valid. Kontak ini belum dapat dipakai untuk peluang atau campaign.'));else if(c.ambiguous)box.append(ce('p','warning','Ada beberapa rekaman atau nama berbeda pada nomor ini. Tinjau sebelum membuat peluang.'));box.append(ce('h3','',`Order ERP (${c.orders.length})`));const ul=ce('ul');c.orders.forEach(o=>ul.append(ce('li','',`${o.nomor_order} · ${o.status}`)));box.append(ul);const actions=[button('Tutup',closeDialog)];if(c.phone_norm&&c.marketing_consent==='opted_in'&&allowed('crm:inbox_manage'))actions.push(button('Catat opt-out',()=>action(async()=>{await post('/crm/consents/opt-out',{phone:c.phone_norm,reason:'Permintaan pelanggan dicatat CS'});closeDialog();await loadContacts();notice('Opt-out tercatat');}),'danger'));dialog(c.name,box,actions);}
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
      await loadPage(state.page);
    } catch(e) { $('app').hidden=true;$('login').hidden=false; if(!e.message.includes('Unauthorized')) $('login-error').textContent=e.message==='Failed to fetch'?'API CRM tidak dapat dijangkau. Coba lagi nanti.':e.message; }
  }
  $('login-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{ $('login-error').textContent='';try{await post('/auth/login',{email:$('login-email').value,password:$('login-password').value});$('login-password').value='';await bootstrap();}catch(error){$('login-error').textContent=error.message;}});});
  $('logout').addEventListener('click',()=>action(async()=>{await post('/auth/logout');location.reload();}));
  bootstrap();
})();
