// Uji UI CRM dengan SELURUH https://api.lacosindonesia.com/** dicegat fixture —
// tidak ada request ke API produksi, tidak ada data nyata yang berubah.
//
//   PW=$(npm root -g)/playwright node crm/tools/check-crm.mjs [folder-screenshot]
//
// File crm/ disajikan dari disk lewat ctx.route di https://crm.test (tanpa
// server lokal). Di host selain localhost, app.js memakai API produksi — jadi
// semua panggilan API pasti lewat mock di bawah; yang tidak di-mock dijawab
// 404, tidak pernah diteruskan ke luar.
//
// Memeriksa: Inbox (gaya WhatsApp), Pipeline (drag & drop, penawaran ERP),
// follow-up, kontak + nilai pelanggan, daftar kerja nomor WA, impor kontak,
// laporan, notifikasi, sidebar/laci, ciutkan menu & daftar chat (desktop),
// tanpa scroll samping di 375–1440 px,
// dua tema. Keluar dengan kode 1 kalau ada FAIL atau error console yang
// tidak ada di ALLOWED_ERRORS.
//
// Fixture di bawah BERMUTASI sepanjang jalan (nomor tersimpan, kontak baru),
// jadi urutan blok bermakna — tambahkan skenario baru di akhir.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
// PNG polos sintetis untuk fixture media (repo tidak menyimpan gambar contoh).
function crc32(buf) { let crc=0xffffffff; for(const b of buf){ let c=(crc^b)&0xff; for(let k=0;k<8;k++) c=c&1?0xedb88320^(c>>>1):c>>>1; crc=(crc>>>8)^c; } return (crc^0xffffffff)>>>0; }
function solidPng(w,h,[r,g,b]) {
  const raw=Buffer.alloc((w*3+1)*h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const o=y*(w*3+1)+1+x*3; raw[o]=r; raw[o+1]=g; raw[o+2]=b; }
  const chunk=(type,data)=>{ const len=Buffer.alloc(4); len.writeUInt32BE(data.length); const td=Buffer.concat([Buffer.from(type),data]); const crc=Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len,td,crc]); };
  const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(w,0); ihdr.writeUInt32BE(h,4); ihdr[8]=8; ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const { chromium } = require(process.env.PW || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FIX = path.join(HERE, 'fixtures');
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const ORIGIN = 'https://crm.test';
const BASE = `${ORIGIN}/`;
const API = 'https://api.lacosindonesia.com';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
// Respons gagal yang memang bagian skenario — browser tetap mencatatnya sebagai
// error console. Error console lain = gagal.
// 4×4 PNG hijau — cukup untuk membuktikan foto menutupi inisial.
const AVATAR_PNG='iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGPQ6w6HIwbiOAC3sxEBvcZG2wAAAABJRU5ErkJggg==';
const AVATAR_FILES=['6281234567002'];
const ALLOWED_ERRORS = [
  // profil untuk nomor chat yang belum jadi kontak
  /status of 404 .*\/crm\/contacts\/6289900011122$/,
  // chat dari nomor yang belum jadi kontak, hanya punya nama WhatsApp
  /status of 404 .*\/crm\/contacts\/6289911122233$/,
  // nomor yang sudah dipakai pelanggan lain ditolak
  /status of 409 .*\/crm\/customers\/[0-9a-f-]+\/phone$/,
  // chat yang sudah diambil orang lain saat menekan "Ambil"
  /status of 409 .*\/crm\/conversations\/[0-9a-f-]+\/claim$/,
  // batas pemakaian asisten AI (skenario sengaja)
  /status of 429 .*\/crm\/ai$/,
  // deep link #inbox?c= ke chat yang tidak ada
  /status of 404 .*\/crm\/conversations\/00000000-0000-4000-8000-000000009999$/,
  // pilot Kirimi: hasil kirim yang belum pasti (skenario sengaja)
  /status of 502 .*\/crm\/conversations\/[0-9a-f-]+\/send$/,
  // foto profil WhatsApp yang berkasnya hilang → kembali ke inisial (skenario sengaja)
  /status of 404 .*\/crm\/avatars\/6281234567005\?v=/,
];
const ME='11111111-1111-4111-8111-111111111111', OTHER='22222222-2222-4222-8222-222222222222';
const id=(n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const now=Date.parse('2026-10-08T03:00:00Z'), ago=(h)=>new Date(now-h*3600e3).toISOString();
const contacts=[
  {contact_key:'6281234567001',phone_norm:'6281234567001',name:'Toko Kopi Senja',customers:[{id:id(101),nama:'Toko Kopi Senja',telepon:'081234567001'}],leads:[],marketing_consent:'opted_in',ambiguous:false},
  {contact_key:'6281234567002',phone_norm:'6281234567002',name:'Budi Santoso',customers:[],leads:[{id:id(201),nama:'Budi Santoso',whatsapp:'081234567002',status:'new',created_at:ago(30),brief:'Neon flex nama cafe 120x40 cm'}],marketing_consent:'unknown',ambiguous:false},
  {contact_key:'6281234567003',phone_norm:'6281234567003',name:'CV Maju Jaya',customers:[{id:id(102),nama:'CV Maju Jaya',telepon:'081234567003'}],leads:[{id:id(202),nama:'Pak Rahmat',whatsapp:'081234567003',status:'contacted',created_at:ago(200)}],marketing_consent:'opted_in',ambiguous:true},
  {contact_key:`customer-${id(103)}`,phone_norm:null,name:'Klinik Sehat Madiun',customers:[{id:id(103),nama:'Klinik Sehat Madiun',telepon:'-'}],leads:[],marketing_consent:'unknown',ambiguous:false},
  {contact_key:'6281234567005',phone_norm:'6281234567005',name:'Rumah Makan Pecel Bu Darmi',customers:[{id:id(104),nama:'Rumah Makan Pecel Bu Darmi',telepon:'081234567005'}],leads:[],marketing_consent:'opted_out',ambiguous:false},
];
const opps=[
  {id:id(301),title:'Neon box logo 2x1 m',stage:'prospect',phone_norm:'6281234567002',amount_estimate:4500000,order_id:null,updated_at:ago(5),lead:{nama:'Budi Santoso'},customer:null,owner_id:ME,owner:{nama:'Sari CS'},erp_order:null},
  {id:id(302),title:'Huruf timbul akrilik fasad',stage:'quote',phone_norm:'6281234567001',amount_estimate:12750000,order_id:id(902),updated_at:ago(30),customer:{nama:'Toko Kopi Senja'},lead:null,owner_id:ME,owner:{nama:'Sari CS'},erp_order:{nomor_order:'INV-20261001-003',status:'negotiation'}},
  {id:id(303),title:'Signage indoor 3 titik',stage:'negotiation',phone_norm:'6281234567005',amount_estimate:8200000,order_id:null,updated_at:ago(24*9),customer:{nama:'Rumah Makan Pecel Bu Darmi'},lead:null,owner:null,erp_order:null},
  {id:id(304),title:'Neon flex menu board',stage:'deal',phone_norm:'6281234567001',amount_estimate:3100000,order_id:id(901),updated_at:ago(72),customer:{nama:'Toko Kopi Senja'},lead:null,owner_id:OTHER,owner:{nama:'Admin'},erp_order:{nomor_order:'LCS-2610-0042',status:'design_in_progress'}},
  {id:id(305),title:'Billboard jalan raya',stage:'lost',phone_norm:'6281234567002',amount_estimate:0,order_id:null,updated_at:ago(200),lead:{nama:'Budi Santoso'},customer:null,owner:null,erp_order:null},
];
const templates=[
  {id:id(401),name:'Promo Ramadan',body:'Halo {{nama}}, ada diskon 15% untuk neon box selama Ramadan.\nBalas pesan ini untuk konsultasi gratis.',provider_status:'not_submitted'},
  {id:id(402),name:'Follow-up penawaran',body:'Halo {{nama}}, penawaran kami masih berlaku sampai akhir bulan.',provider_status:'approved'},
];
const campaigns=[
  {id:id(501),name:'Ramadan 2027 – pelanggan',template_id:id(401),status:'draft',audience_count:0,created_by:ME,created_at:ago(3),scheduled_at:ago(-200),audience_filter:{source:['customer']}},
  {id:id(502),name:'Follow-up leads Oktober',template_id:id(402),status:'pending_approval',audience_count:2,created_by:ME,created_at:ago(20),audience_filter:{source:['lead']}},
  {id:id(503),name:'Reaktivasi pelanggan lama',template_id:id(402),status:'approved',audience_count:1,created_by:OTHER,created_at:ago(60),audience_filter:{source:['customer']}},
];
const conversations=[
  {id:id(601),phone_norm:'6281234567002',status:'open',assignee_id:ME,labels:['neon','prioritas'],updated_at:ago(1),last_body:'Kalau ukuran 150x50 bisa juga kak? Sekalian minta contoh warnanya ya',last_direction:'inbound',last_status:'received',last_created_at:ago(0.2),unread:2},
  {id:id(602),phone_norm:'6281234567001',status:'open',assignee_id:OTHER,labels:[],updated_at:ago(26),last_body:'Siap kak, desainnya kami kirim besok pagi',last_direction:'outbound',last_status:'read',last_created_at:ago(26),unread:0},
  {id:id(603),phone_norm:'6281234567005',status:'closed',assignee_id:null,labels:['selesai'],updated_at:ago(120),last_body:'Terima kasih, pesanan sudah diterima 🙏',last_direction:'inbound',last_status:'received',last_created_at:ago(120),unread:0},
  {id:id(604),phone_norm:'6289900011122',status:'open',assignee_id:null,labels:[],updated_at:ago(400),last_body:null,last_kind:'media',last_direction:'inbound',last_status:'received',last_created_at:ago(400),unread:1},
];
const msg=(n,dir,body,h,status)=>({id:id(700+n),direction:dir,kind:'text',body,status:status||(dir==='inbound'?'received':'read'),created_at:ago(h)});
const details={
  [id(601)]:{conversation:conversations[0],messages:[
    msg(1,'inbound','Halo kak, mau tanya harga neon flex 120x40 cm buat nama cafe',27),
    msg(2,'outbound','Halo kak Budi 👋 untuk 120x40 cm mulai Rp 1.450.000 sudah termasuk adaptor dan pemasangan area Madiun.',26.5),
    msg(3,'outbound','Boleh dikirim logo atau tulisan yang diinginkan?',26.4),
    msg(4,'inbound','Ini kak tulisannya "Senja Coffee", warna putih hangat',3),
    msg(5,'outbound','Siap, kami buatkan mockup dulu ya kak',2.5,'delivered'),
    msg(6,'inbound','Oke kak ditunggu',0.4),
    msg(7,'inbound','Kalau ukuran 150x50 bisa juga kak? Sekalian minta contoh warnanya ya',0.2),
  ],notes:[{id:id(801),body:'Minta kirim contoh desain sebelum Jumat. Customer sensitif harga, tawarkan opsi akrilik 3 mm.',author:{nama:'Sari CS'},created_at:ago(2.4)}],attachments:[{id:id(851),filename:'mockup-senja-coffee-v1.pdf',mime_type:'application/pdf',byte_size:842000,created_at:ago(2)}]},
  [id(602)]:{conversation:conversations[1],messages:[msg(11,'inbound','Desainnya kapan jadi kak?',27),msg(12,'outbound','Siap kak, desainnya kami kirim besok pagi',26)],notes:[],attachments:[]},
  [id(603)]:{conversation:conversations[2],messages:[msg(21,'inbound','Terima kasih, pesanan sudah diterima 🙏',120)],notes:[],attachments:[]},
  [id(604)]:{conversation:conversations[3],messages:[{id:id(731),direction:'inbound',kind:'media',body:null,status:'received',created_at:ago(400)}],notes:[],attachments:[]},
};
const orders=[
  {id:id(904),nomor_order:'LCS-2610-0050',status:'negotiation',created_at:ago(30),total:3200000,paid:0},
  {id:id(901),nomor_order:'LCS-2610-0042',status:'design_in_progress',created_at:ago(72),total:6000000,paid:3000000},
  {id:id(902),nomor_order:'LCS-2609-0031',status:'done',created_at:ago(24*40),total:8450000,paid:8450000},
  {id:id(905),nomor_order:'LCS-2608-0020',status:'cancelled',created_at:ago(24*70),total:2500000,paid:0},
  {id:id(903),nomor_order:'LCS-2607-0012',status:'done',created_at:ago(24*90),total:4000000,paid:0},
];
const valueOf={
  '6281234567001':{orders:3,quotes_in_erp:1,cancelled:1,lifetime_total:18450000,paid:11450000,outstanding:7000000,first_order_at:ago(24*90),last_order_at:ago(72),days_since_last_order:3,repeat:true},
  '6281234567003':{orders:2,quotes_in_erp:0,cancelled:0,lifetime_total:7200000,paid:7200000,outstanding:0,first_order_at:ago(24*500),last_order_at:ago(24*250),days_since_last_order:250,repeat:true},
  [`customer-${id(103)}`]:{orders:0,quotes_in_erp:1,cancelled:0,lifetime_total:0,paid:0,outstanding:0,first_order_at:null,last_order_at:null,days_since_last_order:null,repeat:false},
  '6281234567005':{orders:1,quotes_in_erp:0,cancelled:0,lifetime_total:1450000,paid:1450000,outstanding:0,first_order_at:ago(24*20),last_order_at:ago(24*20),days_since_last_order:20,repeat:false},
};

const quickReplies={available:true,items:[
  {id:id(951),shortcut:'harga',body:'Halo kak {nama}, neon flex mulai Rp 1.450.000 untuk 120x40 cm, sudah termasuk adaptor.'},
  {id:id(952),shortcut:'alamat',body:'Workshop Lacos: Jl. Contoh No. 1, Madiun. Buka Senin–Sabtu 08.00–17.00.'},
]};
const H=3600e3, at=(ms)=>new Date(Date.now()+ms).toISOString();
const tasks=()=>[
  {id:id(1001),entity_type:'crm_conversation',entity_id:id(601),title:'Kirim mockup Senja Coffee',status:'todo',due_at:at(-3*H),assigned_user_id:ME,assignee:{nama:'Sari CS'},entity:{type:'crm_conversation',id:id(601),phone_norm:'6281234567002',title:null,name:null}},
  {id:id(1002),entity_type:'crm_opportunity',entity_id:id(302),title:'Telepon soal penawaran huruf timbul',status:'todo',due_at:at(Math.min(2*H,(new Date().setUTCHours(23,30,0,0)-Date.now()))),assigned_user_id:ME,assignee:{nama:'Sari CS'},entity:{type:'crm_opportunity',id:id(302),phone_norm:'6281234567001',title:'Huruf timbul akrilik fasad',name:null}},
  {id:id(1003),entity_type:'crm_lead',entity_id:id(201),title:'Tanya ukuran pasti',status:'todo',due_at:at(50*H),assigned_user_id:OTHER,assignee:{nama:'Dewi CS'},description:'Customer minta dihubungi setelah jam 3',entity:{type:'crm_lead',id:id(201),phone_norm:'6281234567002',title:null,name:'Budi Santoso'}},
];
const report={days:30,since:at(-30*24*H),generated_at:at(0),features:{inbox_reads:true,quick_replies:true,opportunity_details:true},
  pipeline:{open_count:3,open_value:25450000,quiet_count:1,stages:[{stage:'prospect',count:1,value:4500000},{stage:'quote',count:1,value:12750000},{stage:'negotiation',count:1,value:8200000},{stage:'deal',count:4,value:21300000},{stage:'lost',count:2,value:6000000}]},
  period:{created:9,won:4,won_value:21300000,lost:2,win_rate:4/6},
  lost_reasons:[{key:'Harga terlalu mahal',count:1,value:4000000},{key:'Tidak ada respons',count:1,value:2000000}],
  sources:[{key:'whatsapp',count:4,value:18000000},{key:'instagram',count:3,value:9000000},{key:'Belum diisi',count:2,value:3000000}],
  owners:[{owner_id:ME,name:'Sari CS',open:2,open_value:17250000,won:3,won_value:18200000,lost:1},{owner_id:OTHER,name:'Admin',open:0,open_value:0,won:1,won_value:3100000,lost:1},{owner_id:null,name:'Tanpa owner',open:1,open_value:8200000,won:0,won_value:0,lost:0}],
  weeks:[0,1,2,3,4,5,6,7].map(i=>({week_start:new Date(Date.now()-(7-i)*7*24*H).toISOString().slice(0,10),created:[1,0,2,1,3,2,1,2][i],won:[0,0,1,0,1,1,0,1][i],won_value:[0,0,5e6,0,4e6,9e6,0,3.1e6][i]})),
  quotes:{drafted:{count:1,value:4500000},waiting:{count:2,value:18602500},stale:{count:1,value:10402500,days:14},top_waiting:[{opportunity_id:id(302),order_id:id(902),nomor_order:'INV-20261001-003',status:'negotiation',title:'Huruf timbul akrilik fasad',total:10402500,sph_number:'SPH-INV-20261001-003-V1',days_waiting:16},{opportunity_id:id(301),order_id:id(904),nomor_order:'INV-20261006-001',status:'negotiation',title:'Neon box logo 2x1 m',total:8200000,sph_number:'SPH-INV-20261006-001-V1',days_waiting:3}]},
  inbox:{open:3,unassigned:1,awaiting_reply:2},tasks:{open:3,overdue:1,overdue_by:[{name:'Sari CS',count:1}]}};
const quoteRow={id:id(1101),opportunity_id:id(302),quote_number:'PNW-2610-0007',version:1,status:'sent',items:[{product_id:id(1201),name:'Huruf timbul akrilik',qty:12,unit:'huruf',unit_price:850000,line_total:10200000,spec:'akrilik 3 mm, LED putih'},{product_id:null,name:'Pemasangan',qty:1,unit:'paket',unit_price:750000,line_total:750000}],subtotal:10950000,discount_pct:5,discount_amount:547500,ppn_rate:0,ppn_amount:0,total:10402500,valid_until:new Date(Date.now()+10*864e5).toISOString().slice(0,10),sent_at:new Date(Date.now()-16*864e5).toISOString(),created_at:new Date(Date.now()-17*864e5).toISOString(),notes:'Harga sudah termasuk desain.',terms:['Harga berlaku sampai tanggal yang tercantum pada dokumen.','Produksi dimulai setelah DP 50%.']};
const catalog={ppn_rate:0.12,max_discount_pct:10,items:[{id:id(1201),nama:'Huruf timbul akrilik',kode_produk:'HT-01',harga_jual:850000,satuan:'huruf',pricing_model:'letter'},{id:id(1202),nama:'Neon box 2 sisi',kode_produk:'NB-02',harga_jual:1200000,satuan:'m²',pricing_model:'area'},{id:id(1203),nama:'Neon flex custom',kode_produk:'NF-01',harga_jual:95000,satuan:'cm',pricing_model:'neon'}]};
let pendingQuotes=[];
const ATTACH={
  [id(1801)]:{type:'image/png',name:'mockup-logo.png',body:solidPng(240,160,[205,35,44])},
  [id(1802)]:{type:'application/pdf',name:'penawaran-neon.pdf',body:Buffer.from('%PDF-1.4\n% contoh\n')},
  [id(1803)]:{type:'image/png',name:'stiker.png',body:solidPng(96,96,[250,200,40])},
  [id(1804)]:{type:'application/octet-stream',name:'desain-neon.cdr',body:Buffer.from('RIFF0000CDRvrsn')},
};
const normPhone=(raw)=>{ let d=String(raw||'').replace(/\D/g,''); if(d.startsWith('0')) d='62'+d.slice(1); return /^62\d{8,13}$/.test(d)?d:null; };
function setPhone(customerId,phone) {
  const c=contacts.find(x=>x.customers[0]?.id===customerId); if(!c) return null;
  const oldKey=c.contact_key; c.phone_norm=phone; c.contact_key=phone; c.customers[0].telepon=phone; if(valueOf[oldKey]) valueOf[phone]=valueOf[oldKey];
  return c;
}
export async function mockApi(page,{permissions,log,quick=quickReplies,features={inbox_reads:true,quick_replies:true,opportunity_details:true,quotes:true},bodies=[],role='cs',triage=null,search=null,ai=null,testChannel=null,pilot=null,send=null,health=null,reply=null,money=true,avatars={},channel=null,tpl=null}) {
  await page.route(`${API}/**`, async route=>{
    const req=route.request(), u=new URL(req.url()), p=u.pathname, m=req.method();
    log.push(`${m} ${p}`);
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true'},body:JSON.stringify(body)});
    if(m==='OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET,POST,PATCH','Access-Control-Allow-Headers':'Content-Type'}});
    // money: pengguna CRM di skenario ini = CS/admin, yang di produksi juga memegang modul penjualan
    // (angka uang terlihat). Skenario Desainer mematikannya.
    if(p==='/crm/session') return json({user:{id:ME,name:'Sari CS',role,permissions:money?[...permissions,'penjualan']:permissions}});
    if(p==='/crm/health') return json({channel:'disconnected',features,...(testChannel?{test_channel:testChannel}:{}),...(pilot?{pilot}:{}),...(health||{})});
    // Pilot Kirimi: send(convId, body) → {status, body}; null = rute tidak dipakai skenario.
    const sendM=p.match(/^\/crm\/conversations\/([0-9a-f-]+)\/send$/);
    if(send && sendM && m==='POST') { const b=JSON.parse(req.postData()); bodies.push({path:p,method:m,body:b}); const r=send(sendM[1],b.body,b); return json(r.body,r.status); }
    if(send && p==='/crm/pilot/send' && m==='POST') { const b=JSON.parse(req.postData()); bodies.push({path:p,method:m,body:b}); const r=send(null,b.message,b); return json(r.body,r.status); }
    // Template WhatsApp (di luar 24 jam): tpl.list(conv, refresh) → daftar; tpl.send(conv, body) → {status, body}.
    const tplM=p.match(/^\/crm\/conversations\/([0-9a-f-]+)\/(templates|template)$/);
    if(tpl && tplM && tplM[2]==='templates' && m==='GET') { log.push(`TPL LIST${u.searchParams.get('refresh')?' refresh':''}`); return json(tpl.list(tplM[1],Boolean(u.searchParams.get('refresh')))); }
    if(tpl && tplM && tplM[2]==='template' && m==='POST') { const b=JSON.parse(req.postData()); bodies.push({path:p,method:m,body:b}); const r=tpl.send(tplM[1],b); return json(r.body,r.status); }
    // Lampiran privat: unduh sebagai blob (gelembung media) dan unggah multipart.
    const attGet=p.match(/^\/crm\/attachments\/([0-9a-f-]+)$/);
    if(attGet && m==='GET') { log.push(`ATTGET ${attGet[1]}`); const a=ATTACH[attGet[1]]; if(!a) return json({error:'Lampiran tidak ditemukan'},404);
      return route.fulfill({status:200,body:a.body,headers:{'Content-Type':a.type,'Content-Disposition':`attachment; filename="${a.name}"; filename*=UTF-8''${encodeURIComponent(a.name)}`,
        'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Credentials':'true','Access-Control-Expose-Headers':'Content-Disposition'}}); }
    if(/^\/crm\/conversations\/[0-9a-f-]+\/attachments$/.test(p) && m==='POST') { log.push(`UPLOAD ${p}`); return json({id:id(1801),filename:'mockup.png',mime_type:'image/png',byte_size:1200},201); }
    // Status kanal Dualhook (admin) + proses event tersimpan: replay() → hasil tiap panggilan.
    if(channel && p==='/crm/channel/status') return json(channel.status);
    if(channel && p==='/crm/channel/replay' && m==='POST') { log.push('REPLAY'); return json(channel.replay()); }
    // Foto profil WhatsApp (Whapi): peta nomor → versi; berkasnya hanya ada untuk AVATAR_FILES.
    if(p==='/crm/avatars') return json({avatars});
    const avatarM=p.match(/^\/crm\/avatars\/(\d+)$/);
    if(avatarM && m==='GET') { log.push(`AVATAR ${avatarM[1]} v=${u.searchParams.get('v')}`); return AVATAR_FILES.includes(avatarM[1])
      ? route.fulfill({status:200,contentType:'image/png',headers:{'Cache-Control':'private, max-age=31536000, immutable'},body:Buffer.from(AVATAR_PNG,'base64')})
      : json({error:'Foto profil tidak ada'},404); }
    if(p==='/crm/tasks' && m==='GET') return json(u.searchParams.get('status')==='done'?[{...tasks()[0],id:id(1009),status:'done',completed_at:at(-5*H),title:'Kirim daftar harga'}]:tasks());
    if(m!=='GET' && req.postData()) bodies.push({path:p,method:m,body:JSON.parse(req.postData())});
    // Triase (Fase 1): daftar v2 + tenggat, pengguna CRM, pengaturan Inbox, ambil chat.
    if(triage) {
      if(p==='/crm/conversations') return json(triage.rows());
      if(p==='/crm/users' && u.searchParams.get('scope')==='crm') return json([{id:ME,nama:'Sari CS',can_inbox:true},{id:OTHER,nama:'Dewi CS',can_inbox:true},{id:id(1401),nama:'Pemantau',can_inbox:false}]);
      if(p==='/crm/settings' && m==='GET') return json(triage.settings);
      if(p==='/crm/settings' && m==='PATCH') { Object.assign(triage.settings.policy,JSON.parse(req.postData())); return json(triage.settings); }
      if(p==='/crm/conversations/bulk' && m==='POST') return json({updated:JSON.parse(req.postData()).ids.length});
      if(p.endsWith('/claim') && m==='POST') return p.includes(id(604))?json({error:'Chat ini sudah diambil Dewi CS'},409):json({id:p.split('/')[3],assignee_id:ME});
      if(p==='/notifications' && m==='GET') return json(triage.notifs);
      if(p==='/crm/reports') return json({...report,features,inbox:{...report.inbox,triage:triage.report}});
    }
    if(p==='/crm/search') { const q=u.searchParams.get('q'); log.push(`SEARCH ${q}`); return json(search?search(q):{available:true,terms:[],results:[]}); }
    if(p==='/crm/ai' && m==='POST') { const b=JSON.parse(req.postData()); log.push(`AI ${b.task}${'text' in b?' paste':''}`);
      const r=ai?ai(b):{status:503,body:{error:'Asisten AI dimatikan.'}}; await new Promise(res=>setTimeout(res,120)); return json(r.body,r.status||200); }
    if(p==='/crm/catalog') return json(catalog);
    if(p.endsWith('/erp-order') && m==='GET') return p.includes(id(302))?json({order:{id:id(902),nomor_order:'INV-20261001-003',status:'negotiation',diskon:5,tax_ppn:false,total:10402500,paid:0},items:[{id:'i1',tipe:'produk',nama:'Huruf timbul akrilik',qty:12,satuan:'huruf',harga_satuan:850000},{id:'i2',tipe:'custom',nama:'Pemasangan',qty:1,satuan:'paket',harga_satuan:750000}],documents:[{doc_number:'SPH-INV-20261001-003-V1',version:1,created_at:new Date(Date.now()-16*864e5).toISOString()}]}):json({error:'Belum ada order ERP untuk peluang ini'},404);
    if(p.endsWith('/erp-order') && m==='POST') { await new Promise(r=>setTimeout(r,150)); return json({order_id:id(903),nomor_order:'INV-20261009-004',total:2612500},201); }
    if(p.endsWith('/confirm') && m==='POST') { await new Promise(r=>setTimeout(r,150)); return json({order_id:id(902),nomor_order:'INV-20261001-003',stage:'deal'}); }
    if(p==='/notifications' && m==='GET') return json([
      {id:id(1301),user_id:ME,type:'crm_followup',title:'Follow-up terlambat',body:'Kirim mockup Senja Coffee',ref_id:id(1001),read:false,created_at:at(-H)},
      {id:id(1302),user_id:ME,type:'crm_lead',title:'Lead baru dari website',body:'Budi Santoso · 081234567002 · Neon flex nama cafe',ref_id:id(201),read:false,created_at:at(-2*H)},
      {id:id(1303),user_id:ME,type:'crm_digest',title:'Follow-up hari ini',body:'1 terlambat, 1 jatuh tempo hari ini',ref_id:'x',read:true,created_at:at(-5*H)},
      {id:id(1304),user_id:OTHER,type:'crm_lead',title:'Bukan milik saya',body:'x',ref_id:'y',read:false,created_at:at(-H)},
      {id:id(1305),user_id:ME,type:'order',title:'Order ERP',body:'bukan CRM',ref_id:'z',read:false,created_at:at(-H)}]);
    if(p.startsWith('/notifications/') && m==='POST') return json({});
    if(p==='/push/vapid-public-key') return json({public_key:'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'});
    if(p==='/crm/leads/summary') return json({new_count:1,oldest_new_at:ago(30),stale_count:1});
    if(p.startsWith('/crm/leads/') && m==='PATCH') { await new Promise(r=>setTimeout(r,150)); return json({}); }
    if(p==='/crm/reports') return json({...report,days:Number(u.searchParams.get('days'))||30,features,lost_reasons:features.opportunity_details?report.lost_reasons:null,sources:features.opportunity_details?report.sources:null});
    if(p.endsWith('/activity')) return json([{id:1,action:'task_created',details:{title:'Telepon soal penawaran',due_at:at(2*H)},created_at:at(-H),actor:{nama:'Sari CS'}},{id:2,action:'opportunity_updated',details:{stage:'quote',amount_estimate:12750000,source:'instagram'},created_at:at(-20*H),actor:{nama:'Sari CS'}},{id:3,action:'opportunity_created',details:{},created_at:at(-30*H),actor:{nama:'Sari CS'}}]);
    if(p==='/crm/leads' && m==='POST') { await new Promise(r=>setTimeout(r,200)); return json({id:id(299),nama:'Rina',contact_key:'6281234567001'},201); }
    if(p==='/crm/erp-quotes/pending') return json({items:pendingQuotes,count:pendingQuotes.length});
    const phoneM=p.match(/^\/crm\/customers\/([^/]+)\/phone$/);
    if(phoneM && m==='PATCH') { const b=JSON.parse(req.postData()); const n=normPhone(b.phone);
      if(!n) return json({error:'Nomor WhatsApp tidak valid (contoh 0812xxxxxxx)'},422);
      if(contacts.some(c=>c.phone_norm===n)) return json({error:`Nomor ini sudah dipakai pelanggan ${contacts.find(c=>c.phone_norm===n).name}`},409);
      const c=setPhone(phoneM[1],n); return json({customer:c.customers[0],phone:n,contact_key:n,orders_filled:1}); }
    if(p==='/crm/customers/phones' && m==='POST') { const items=JSON.parse(req.postData()).items;
      const results=items.map(it=>{ const n=normPhone(it.phone); if(n==='6281277778888') return {customer_id:it.customer_id,ok:false,error:'Nomor ini sudah dipakai pelanggan Toko Lain'}; setPhone(it.customer_id,n); return {customer_id:it.customer_id,ok:true,phone:n,orders_filled:0}; });
      return json({saved:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length,results}); }
    if(p==='/crm/users') return json([{id:ME,nama:'Sari CS'},{id:OTHER,nama:'Dewi CS'}]);
    if(p==='/crm/contacts') { const q=(u.searchParams.get('search')||'').toLowerCase(); log.push(`CONTACTS ${u.search}`);
      let rows=contacts.filter(c=>!q||c.name.toLowerCase().includes(q)||c.phone_norm?.includes(q));
      if(u.searchParams.get('with')==='value') { rows=rows.map(c=>c.customers.length?{...c,value:valueOf[c.contact_key]}:c); const seg=u.searchParams.get('segment');
        if(seg==='repeat') rows=rows.filter(c=>c.value?.repeat); if(seg==='dormant') rows=rows.filter(c=>c.value?.orders>0&&c.value.days_since_last_order>=180);
        if(seg) rows.sort((a,b)=>b.value.lifetime_total-a.value.lifetime_total); }
      return json(rows); }
    if(p.startsWith('/crm/contacts/')) { const c=contacts.find(x=>x.contact_key===decodeURIComponent(p.split('/').pop())); return c?json({...c,orders:c.customers.length&&valueOf[c.contact_key]?.orders?orders:(valueOf[c.contact_key]?.quotes_in_erp?[{id:id(990),nomor_order:'LCS-2610-0060',status:'negotiation',created_at:ago(48),total:2750000,paid:0}]:[]),value:c.customers.length?valueOf[c.contact_key]||null:null,
      opportunities:opps.filter(o=>c.phone_norm&&o.phone_norm===c.phone_norm&&!['deal','lost'].includes(o.stage))}):json({error:'Kontak tidak ditemukan'},404); }
    if(p==='/crm/conversations') return json(conversations);
    if(p.startsWith('/crm/conversations/') && m==='GET') { const d=details[p.split('/')[3]]; if(!d) return json({error:'Percakapan tidak ditemukan'},404);
      const before=u.searchParams.get('before'); if(before) log.push(`DETAIL before ${before}`);
      // Sama dengan threadPage Worker: 200 item terbaru (pesan + catatan) sebelum kursor, urut naik.
      const all=[...d.messages.map(x=>['m',x]),...d.notes.map(x=>['n',x])].filter(([,x])=>!before||x.created_at<before).sort((a,b)=>b[1].created_at.localeCompare(a[1].created_at));
      const win=all.slice(0,200), more=all.length>200, pick=k=>win.filter(x=>x[0]===k).map(x=>x[1]).reverse();
      // reply: jalur balas + jendela 24 jam (Worker replyFor), hanya di halaman terbaru.
      const r=reply&&!before?reply(p.split('/')[3]):null;
      return json({conversation:d.conversation,messages:pick('m'),notes:pick('n'),has_more:more,before:more?win.at(-1)[1].created_at:null,...(before?{}:{attachments:d.attachments}),...(r?{reply:r}:{})}); }
    if(p==='/crm/opportunities' && m==='POST') { const b=JSON.parse(req.postData()); const o={id:id(306),title:b.title,stage:'prospect',phone_norm:b.phone,amount_estimate:Number(b.amount_estimate)||0,order_id:null,updated_at:at(0),owner_id:ME,owner:{nama:'Sari CS'},customer:null,lead:null,erp_order:null};
      opps.push(o); return json(o,201); }
    if(p.endsWith('/read') && m==='POST') return json({read:true});
    if(p==='/crm/opportunities' && m==='GET') return json(opps);
    if(p.startsWith('/crm/opportunities/') && m==='PATCH') { await new Promise(r=>setTimeout(r,400)); return json({}); }
    if(p==='/crm/templates') return json(templates);
    if(p==='/crm/quick-replies' && m==='GET') return json(quick);
    if(p==='/crm/campaigns') return json(campaigns);
    if(m!=='GET') { await new Promise(r=>setTimeout(r,400)); return json({}); }
    return json({error:'not mocked'},404);
  });
}

const browser=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{});
const errors=[]; const checks=[];
const check=(name,cond)=>{ checks.push(`${cond?'PASS':'FAIL'} ${name}`); };
// Dropdown = .csel (csel.js); <select> asli tersembunyi tapi tetap sumber nilai.
// Pilih lewat UI seperti user: klik trigger, klik item yang teksnya persis sama.
async function pick(page,selectSel,text){
  await page.locator(selectSel).first().locator('xpath=..').locator(':scope > .csel-trigger').click();
  await page.locator('.csel-dd.open .csel-item').filter({hasText:new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`)}).click();
}
const cselLabel=(page,selectSel)=>page.locator(selectSel).first().locator('xpath=..').locator('.csel-val').textContent();
const shot=(page,name,opts={})=>OUT?page.screenshot({path:path.join(OUT,name),...opts}):null;
function serve(route) {
  const u=decodeURIComponent(new URL(route.request().url()).pathname);
  let f=path.join(ROOT,u);
  if(!f.startsWith(ROOT+path.sep)||!fs.existsSync(f)||fs.statSync(f).isDirectory()) f=path.join(ROOT,'index.html');
  return route.fulfill({status:200,body:fs.readFileSync(f),headers:{'content-type':TYPES[path.extname(f)]||'text/plain'}});
}
// Satu pintu untuk SEMUA context: file CRM dari disk, font Google dikosongkan,
// service worker diblok, error console dicatat dengan label skenario.
async function newContext({width,theme='dark',label=`${width}/${theme}`,init}={}) {
  const ctx=await browser.newContext({viewport:{width,height:width<500?812:860},deviceScaleFactor:width<500?2:1,serviceWorkers:'block'});
  await ctx.route(`${ORIGIN}/**`,serve);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:200,contentType:'text/css',body:''}));
  await ctx.addInitScript(t=>{ try{localStorage.setItem('theme',t)}catch{} },theme);
  if(init) await ctx.addInitScript(init);
  const page=await ctx.newPage();
  page.on('console',msg=>{ if(msg.type()!=='error') return; const line=`${msg.text()} ${msg.location().url}`; if(!ALLOWED_ERRORS.some(re=>re.test(line))) errors.push(`${label}: ${line}`); });
  page.on('pageerror',e=>errors.push(`${label}: ${e.message}`));
  // Bukti "tidak ada yang lolos keluar": host lain = error, bukan sekadar asumsi.
  page.on('request',req=>{ const h=new URL(req.url()).host; if(!/^(crm\.test|api\.lacosindonesia\.com|fonts\.(googleapis|gstatic)\.com)$/.test(h)&&!req.url().startsWith('data:')) errors.push(`${label}: request keluar ke ${req.url()}`); });
  return {ctx,page};
}
async function open(width,theme,permissions=['crm:view','crm:inbox_manage','crm:pipeline_manage','crm:campaign_manage'],quick,features,bodies) {
  const {ctx,page}=await newContext({width,theme}); const log=[];
  await page.addInitScript(()=>{ window.__printed=0; window.print=()=>{ window.__printed++; }; });
  await mockApi(page,{permissions,log,...(quick?{quick}:{}),...(features?{features}:{}),...(bodies?{bodies}:{})});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(300);
  return {page,ctx,log};
}
const goto=async(page,name)=>{ const item=page.locator(`.nav-item[data-page="${name}"]`); if(!(await item.isVisible())) { await page.click('#nav-toggle'); await page.waitForTimeout(300); } await item.click(); await page.waitForTimeout(350); };

for (const width of [375,1280]) for (const theme of ['dark','light']) {
  const {page,ctx}=await open(width,theme);
  await shot(page,`inbox-list-${width}-${theme}.png`,{fullPage:width<500});
  await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
  await shot(page,`inbox-chat-${width}-${theme}.png`);
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  await shot(page,`inbox-info-${width}-${theme}.png`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  if(width<500){ await page.click('.wa-back'); await page.waitForTimeout(300); }
  for (const name of ['pipeline','tasks','reports','campaign','contacts']) { await goto(page,name); await page.waitForTimeout(150); await shot(page,`${name}-${width}-${theme}.png`,{fullPage:true}); }
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`no horizontal page scroll at ${width}/${theme} (scrollWidth=${sw})`, sw<=width);
  await ctx.close();
}

// Behaviour checks at 1280 dark
{
  const {page,ctx,log}=await open(1280,'dark');
  // Double click on Simpan in "Ubah peluang" sends one PATCH
  await goto(page,'pipeline');
  await page.click('.pipeline-card >> text=Ubah');
  await page.fill('#dialog-body input[type=text]','Neon box logo 2x1 m (revisi)');
  const save=page.locator('#dialog-actions button',{hasText:'Simpan'});
  await save.dblclick(); await page.waitForTimeout(900);
  check('double click on Simpan sends exactly one PATCH', log.filter(l=>l.startsWith('PATCH /crm/opportunities/')).length===1);
  check('converted opportunity shows ERP order number', await page.locator('.pipeline-card', {hasText:'LCS-2610-0042'}).count()===1);
  check('converted opportunity has no edit/convert buttons', await page.locator('.pipeline-card', {hasText:'LCS-2610-0042'}).locator('.card-actions button').count()===0);
  await goto(page,'inbox');
  check('unread badge on unread chat', (await page.locator('.wa-row.unread .wa-unread').first().textContent())==='2');
  check('unread filter chip shows count', (await page.locator('#conversation-filters [data-filter="unread"]').textContent()).includes('2'));
  await page.click('#conversation-filters [data-filter="unread"]');
  check('unread filter shows only unread chats', await page.locator('#conversation-list .wa-row').count()===2);
  await page.click('#conversation-filters [data-filter="all"]');
  check('outbound preview shows read ticks', await page.locator('.wa-row .wa-ticks.read').count()===1);
  check('media preview label', (await page.locator('#conversation-list').textContent()).includes('Media'));
  await page.click('#conversation-list .wa-row >> nth=0'); await page.waitForTimeout(400);
  check('opening chat marks it read on server', log.some(l=>l==='POST /crm/conversations/'+id(601)+'/read'));
  check('opening chat clears its unread badge', await page.locator('.wa-row.active .wa-unread').count()===0);
  check('day separators rendered', await page.locator('.wa-day').count()>=2);
  check('bubbles grouped (tail only on first of a run)', await page.locator('.wa-msg.out.tail').count()<await page.locator('.wa-msg.out').count());
  check('note appears inline in thread with author', (await page.locator('.wa-note .wa-note-head').first().textContent()).includes('Sari CS'));
  const atBottom=await page.evaluate(()=>{const t=document.getElementById('wa-thread');return t.scrollHeight-t.scrollTop-t.clientHeight<4;});
  check('thread opens scrolled to latest message', atBottom);
  check('reply mode disabled while channel disconnected', await page.locator('.wa-mode',{hasText:'Balas'}).isDisabled());
  check('composer defaults to internal note mode', await page.locator('.wa-mode.active').textContent()==='Catatan internal');
  const ta=page.locator('.wa-composer textarea');
  await ta.fill('baris satu'); await ta.press('Shift+Enter'); await ta.type('baris dua');
  check('Shift+Enter inserts newline without sending', (await ta.inputValue()).includes('\n') && !log.some(l=>l.endsWith('/notes')));
  await ta.press('Enter'); await page.waitForTimeout(700);
  check('Enter saves the note once', log.filter(l=>l==='POST /crm/conversations/'+id(601)+'/notes').length===1);
  await page.click('.wa-chat-who'); await page.waitForTimeout(250);
  check('info panel opens from header', await page.locator('#conversation-info').isVisible());
  await page.click('#conversation-info >> text=Ubah label'); await page.focus('#dialog-body input'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  check('Enter in single-input dialog keeps it open', await page.evaluate(()=>document.getElementById('dialog').open));
  await page.click('#dialog-close');
  check('info shows private attachment', (await page.locator('#conversation-info').textContent()).includes('mockup-senja-coffee-v1.pdf'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('Escape closes info panel', await page.locator('#conversation-info').isHidden());
  // Campaign: approved campaign shows waiting badge, not a send button
  await goto(page,'campaign');
  check('no send button while channel disconnected', await page.locator('#campaign-list button',{hasText:/Kirim sekarang|Jadwalkan/}).count()===0);
  check('approved campaign shows waiting badge', await page.locator('#campaign-list .badge',{hasText:'Menunggu kanal WhatsApp'}).count()===1);
  check('campaign row shows template name', await page.locator('#campaign-list small',{hasText:'Template: Promo Ramadan'}).count()===1);
  check('only unsubmitted template is editable', await page.locator('#template-list button',{hasText:'Edit'}).count()===1);
  // Contacts filters
  await goto(page,'contacts');
  const countFor=async f=>{ await page.click(`#contact-filters [data-filter="${f}"]`); await page.waitForTimeout(250); return page.locator('#contact-list .row-button').count(); };
  check('filter opt-in', await countFor('opted_in')===2);
  check('filter perlu tinjau', await countFor('review')===1);
  await page.click('#contact-filters [data-filter="invalid"]'); await page.waitForTimeout(300);
  check('filter nomor belum valid', await page.locator('#contact-list .phone-row').count()===1);
  check('filter semua', await countFor('all')===5);
  check('default contact list does not ask for value', !log.find(l=>l.startsWith('CONTACTS')).includes('with=value') && log.filter(l=>l.startsWith('CONTACTS ')&&l.includes('with=value')).every(l=>/with=value(&segment=|$)/.test(l)));
  check('repeat chip loads value segment from server', await countFor('repeat')===2 && log.includes('CONTACTS ?search=&with=value&segment=repeat'));
  const repeatText=(await page.locator('#contact-list').textContent()).replace(/\s/g,' ');
  check('repeat rows sorted by value with summary line', repeatText.indexOf('Toko Kopi Senja')<repeatText.indexOf('CV Maju Jaya') && repeatText.includes('Rp 18,5 jt · 3 order · terakhir 3 hari lalu'));
  check('outstanding shown as badge', repeatText.includes('Sisa Rp 7 jt'));
  check('count says pelanggan sorted by value', (await page.locator('#contact-count').textContent()).includes('urut nilai order terbesar'));
  await shot(page,`contacts-repeat-1280-dark.png`,{fullPage:true});
  check('dormant chip lists customers idle > 6 months', await countFor('dormant')===1 && (await page.locator('#contact-list').textContent()).includes('terakhir 8 bulan lalu'));
  check('back to Semua reloads without value', await countFor('all')===5 && !(await page.locator('#contact-list').textContent()).includes('order · terakhir'));
  check('no raw consent values', !(await page.locator('#contact-list').textContent()).match(/opted_in|opted_out|unknown/));
  // Contact page -> Buat peluang prefills contact
  await page.click('#contact-list .row-button >> text=Toko Kopi Senja'); await page.waitForTimeout(500);
  check('contact list opens profile page', await page.locator('#page-contact').isVisible() && (await page.locator('#contact-page h2').textContent())==='Toko Kopi Senja');
  check('profile lists opportunities for that number', await page.locator('#contact-page .profile-card',{hasText:'Peluang (2)'}).count()===1);
  check('profile shows conversation with last message', (await page.locator('#contact-page').textContent()).includes('Siap kak, desainnya kami kirim besok pagi'));
  check('nav keeps Kontak active on profile', await page.locator('.nav-item.active').getAttribute('data-page')==='contacts');
  const valueCard=page.locator('#contact-page .profile-card',{hasText:'Nilai pelanggan'});
  check('profile shows customer value card with 4 tiles', await valueCard.count()===1 && await valueCard.locator('.stat-tile').count()===4);
  const vt=(await valueCard.textContent()).replace(/\s/g,' ');
  check('value tiles: total, paid, outstanding, last order', vt.includes('Rp 18,5 jt') && vt.includes('3 order · repeat') && vt.includes('Rp 11,5 jt') && vt.includes('62% dari total') && vt.includes('Rp 7 jt') && vt.includes('3 hari lalu'));
  check('outstanding tile flagged', await valueCard.locator('.stat-tile.attention').count()===1);
  check('excluded quotes/cancelled explained', vt.includes('1 penawaran (draft/negosiasi) dan 1 order batal tidak dihitung.'));
  check('full rupiah on hover', await valueCard.locator('.stat-value').first().getAttribute('title')==='Rp 18.450.000'.replace(' ','\u00a0'));
  const ordersCard=page.locator('#contact-page .profile-card',{hasText:'Order ERP (5)'});
  const ot=(await ordersCard.textContent()).replace(/\s/g,' ');
  check('order rows carry ERP label, total and payment badge', ot.includes('Lunas') && ot.includes('DP 50%') && ot.includes('Belum bayar') && ot.includes('Dibatalkan') && ot.includes('penawaran Rp 3.200.000') && ot.includes('Rp 8.450.000'));
  check('unpaid finished order flagged amber', await ordersCard.locator('.badge.disconnected',{hasText:'Belum bayar'}).count()===1);
  check('order number links to the ERP order', (await ordersCard.locator('a.profile-link').first().getAttribute('href')).endsWith(`?order=${id(904)}#penjualan`));
  await shot(page,`contact-page-1280-dark.png`,{fullPage:true});
  await page.click('#contact-page >> text=Buat peluang'); await page.waitForTimeout(700);
  check('Buat peluang from contact preselects that contact', await page.locator('#dialog-body select >> nth=0').inputValue()==='6281234567001');
  check('preselected contact shown on the dropdown label', (await cselLabel(page,'#dialog-body select')).includes('6281234567001'));
  await shot(page,`opportunity-prefill-1280-dark.png`);
  await page.click('#dialog-close');
  await page.click('#contact-page .profile-back'); await page.waitForTimeout(400);
  check('profile back returns to contact list', await page.locator('#page-contacts').isVisible());
  // Pipeline: drag & drop + filters
  await goto(page,'pipeline');
  log.length=0;
  await page.dragAndDrop('.pipeline-card:has-text("Neon box logo") >> nth=0','.pipeline-column[data-stage="negotiation"]'); await page.waitForTimeout(700);
  check('drag to another stage sends one PATCH with that stage', log.filter(l=>l.startsWith('PATCH /crm/opportunities/')).length===1);
  check('dragged card moves to target column immediately', await page.locator('.pipeline-column[data-stage="negotiation"] .pipeline-card',{hasText:'Neon box logo'}).count()===1);
  await page.dragAndDrop('.pipeline-card:has-text("Huruf timbul") >> nth=0','.pipeline-column[data-stage="deal"]'); await page.waitForTimeout(300);
  check('drop on Deal opens the ERP confirm dialog instead of patching', await page.evaluate(()=>document.getElementById('dialog').open) && (await page.locator('#dialog-title').textContent())==='Konfirmasi order');
  await page.click('#dialog-close');
  check('converted card is not draggable', await page.locator('.pipeline-card',{hasText:'LCS-2610-0042'}).getAttribute('draggable')===null);
  await page.fill('#pipeline-search','kopi'); await page.waitForTimeout(300);
  check('pipeline search filters cards', await page.locator('.pipeline-card').count()===2);
  await page.fill('#pipeline-search',''); await pick(page,'#pipeline-owner','Tanpa owner'); await page.waitForTimeout(200);
  check('owner filter "Tanpa owner"', await page.locator('.pipeline-card').count()===2);
  check('owner dropdown label follows the pick', (await cselLabel(page,'#pipeline-owner'))==='Tanpa owner');
  await pick(page,'#pipeline-owner','Semua owner');
  await shot(page,`pipeline-toolbar-1280-dark.png`);
  await page.click('.pipeline-card >> nth=0 >> .pipeline-contact'); await page.waitForTimeout(500);
  check('pipeline contact name opens profile', await page.locator('#page-contact').isVisible());
  // Quick replies. Tunggu chat benar-benar terbuka (POST …/read dikirim sesudah renderChat), bukan
  // jeda tetap: di runner CI yang lambat, mengetik sebelum chat selesai dirender = composer diganti
  // di tengah ketikan dan popup balasan cepat hilang.
  await goto(page,'inbox');
  await Promise.all([page.waitForRequest(r=>r.method()==='POST' && /\/crm\/conversations\/[0-9a-f-]+\/read$/.test(r.url())),
    page.click('#conversation-list .wa-row >> nth=0')]);
  await page.waitForTimeout(100);
  const qta=page.locator('.wa-composer textarea');
  await qta.fill(''); await qta.type('Siap kak. /ha'); await page.waitForTimeout(150);
  check('typing /ha shows quick reply popup', await page.locator('.wa-qr').isVisible() && await page.locator('.wa-qr-item').count()===1);
  await shot(page,`quick-reply-popup-1280-dark.png`);
  await qta.press('Enter'); await page.waitForTimeout(150);
  const qv=await qta.inputValue();
  check('Enter inserts reply with first name and does not send', qv.startsWith('Siap kak. Halo kak Budi, neon flex') && !log.some(l=>l.endsWith('/notes')));
  await qta.type(' /zzz'); await page.waitForTimeout(100);
  check('unknown shortcut shows empty hint', (await page.locator('.wa-qr').textContent()).includes('Tidak ada pintasan'));
  await qta.press('Escape'); await page.waitForTimeout(100);
  check('Escape closes popup but keeps the chat open', await page.locator('.wa-qr').isHidden() && await page.locator('.wa-chat-head').isVisible());
  await page.click('#quick-replies-btn'); await page.waitForTimeout(400);
  check('quick reply manager lists items', (await page.locator('#dialog-body').textContent()).includes('/alamat'));
  await shot(page,`quick-reply-manager-1280-dark.png`);
  await page.click('#dialog-close');
  // Inbox info -> profile; number without ERP record
  await page.click('#conversation-list .wa-row >> nth=3'); await page.waitForTimeout(400);
  await page.click('.wa-chat-who'); await page.click('#conversation-info >> text=Simpan sebagai lead'); await page.waitForTimeout(300);
  check('unknown number: lead dialog prefilled with the chat number', (await page.locator('#dialog-body input[type=tel]').inputValue())==='6289900011122');
  await page.click('#dialog-close');
  await ctx.close();
}
// Quick replies while the migration is missing
{
  const {page,ctx}=await open(1280,'dark',undefined,{available:false,items:[]});
  await page.click('#conversation-list .wa-row'); await page.waitForTimeout(400);
  await page.locator('.wa-composer textarea').type('/');  await page.waitForTimeout(100);
  check('missing migration: popup explains instead of failing', (await page.locator('.wa-qr').textContent()).includes('migrasi'));
  await ctx.close();
}
for (const width of [1024,1440]) {
  const {page,ctx}=await open(width,'dark');
  await page.click('#conversation-list .wa-row'); await page.waitForTimeout(400);
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  await shot(page,`inbox-info-${width}-dark.png`);
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`no horizontal page scroll at ${width} with info open`, sw<=width);
  await ctx.close();
}
// Read-only CS (no manage permissions)
{
  const {page,ctx}=await open(375,'dark',['crm:view']);
  await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
  check('mobile: chat opens fullscreen', await page.evaluate(()=>{const r=document.getElementById('conversation-detail').getBoundingClientRect();return r.top===0&&r.width===innerWidth&&r.height===innerHeight;}));
  check('view-only: composer locked', await page.locator('.wa-composer.locked').count()===1 && await page.locator('.wa-composer textarea').count()===0);
  await shot(page,`inbox-viewonly-375-dark.png`);
  await page.click('.wa-chat-who'); await page.waitForTimeout(250);
  check('view-only: no assignee select', await page.locator('#conversation-info select').count()===0);
  check('view-only: no status toggle', await page.locator('#conversation-info button',{hasText:/Tandai selesai|Buka lagi/}).count()===0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.goBack(); await page.waitForTimeout(300);
  check('mobile: browser back returns to chat list', await page.locator('#conversation-detail').isHidden() && await page.locator('#conversation-list').isVisible());
  await goto(page,'pipeline');
  check('view-only: no Buat peluang button', await page.locator('#new-opportunity').isHidden());
  check('view-only: no card actions', await page.locator('.pipeline-card .card-actions button').count()===0);
  await goto(page,'campaign');
  check('view-only: no create buttons', await page.locator('#new-campaign').isHidden() && await page.locator('#new-template').isHidden());
  await ctx.close();
}
// Draft survives a re-render of the chat
{
  const {ctx,page}=await newContext({width:1280,label:'draft'}); const log=[];
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(300);
  await page.click('#conversation-list .wa-row'); await page.waitForTimeout(400);
  await page.locator('.wa-composer textarea').fill('draf belum selesai');
  await page.click('.wa-mode >> text=Catatan internal'); await page.waitForTimeout(100);
  await page.click('.wa-chat-who'); await page.waitForTimeout(200);
  await page.click('#conversation-info >> text=Tandai selesai'); await page.waitForTimeout(900);
  check('draft survives chat re-render after an edit', (await page.locator('.wa-composer textarea').inputValue())==='draf belum selesai');
  await ctx.close();
}
{
  const {ctx,page}=await newContext({width:375,label:'contact-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log:[]});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(300);
  await goto(page,'contacts'); await page.waitForTimeout(300);
  await page.click('#contact-list .row-button >> text=Toko Kopi Senja'); await page.waitForTimeout(500);
  await shot(page,`contact-page-375-dark.png`,{fullPage:true});
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`contact page fits 375 (scrollWidth=${sw})`, sw<=375);
  await page.click('#contact-page .profile-back'); await page.waitForTimeout(300);
  await page.click('#contact-list .row-button >> text=Klinik Sehat Madiun'); await page.waitForTimeout(500);
  check('customer with only a quote explains it', (await page.locator('#contact-page').textContent()).includes('Belum ada order berjalan. 1 penawaran masih draft/negosiasi di ERP.'));
  await page.click('#contact-page .profile-back'); await page.waitForTimeout(300);
  await page.click('#contact-list .row-button >> text=Budi Santoso'); await page.waitForTimeout(500);
  check('lead-only contact has no value card', await page.locator('#contact-page .profile-card',{hasText:'Nilai pelanggan'}).count()===0);
  await page.click('#contact-page .profile-back'); await page.waitForTimeout(300);
  await page.click('#contact-filters [data-filter="dormant"]'); await page.waitForTimeout(400);
  await shot(page,`contacts-dormant-375-dark.png`,{fullPage:true});
  const sw2=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`dormant list fits 375 (scrollWidth=${sw2})`, sw2<=375);
  await ctx.close();
}

// ── CRM proper: follow-up, lead, detail peluang, laporan ──
{
  const {page,ctx,log}=await open(1280,'dark');
  check('nav badge counts my overdue + today follow-ups', (await page.locator('#tasks-badge').textContent())==='2');
  await goto(page,'tasks'); await page.waitForTimeout(300);
  check('tasks page opens on Hari ini with 1 row', await page.locator('#task-list .task-row').count()===1);
  check('filter chips carry counts', (await page.locator('#task-filters [data-filter="overdue"]').textContent())==='Terlambat · 1');
  await page.click('#task-filters [data-filter="overdue"]'); await page.waitForTimeout(300);
  check('overdue row is marked overdue', await page.locator('#task-list .task-row.overdue').count()===1);
  log.length=0; await page.click('#task-list .task-check'); await page.waitForTimeout(500);
  check('checking a follow-up PATCHes status done', log.includes('PATCH /crm/tasks/'+id(1001)));
  await pick(page,'#task-scope','Semua tim'); await page.click('#task-filters [data-filter="upcoming"]'); await page.waitForTimeout(300);
  check('team scope shows colleague follow-ups', (await page.locator('#task-list').textContent()).includes('Dewi CS'));
  await page.click('#task-filters [data-filter="done"]'); await page.waitForTimeout(300);
  check('done tab loads completed follow-ups', (await page.locator('#task-list').textContent()).includes('Kirim daftar harga'));
  await shot(page,`tasks-done-1280-dark.png`);
  // follow-up from chat
  await goto(page,'inbox'); await page.click('#conversation-list .wa-row >> nth=0'); await page.waitForTimeout(400);
  await page.click('.wa-chat-head [aria-label="Tambah follow-up"]'); await page.waitForTimeout(200);
  await page.click('.due-presets >> text=Besok 09.00');
  const dueVal=await page.locator('#dialog-body input[type=datetime-local]').inputValue();
  check('preset fills tomorrow 09:00', dueVal.endsWith('T09:00'));
  await shot(page,`followup-dialog-1280-dark.png`);
  log.length=0; await page.click('#dialog-actions >> text=Simpan'); await page.waitForTimeout(500);
  check('follow-up from chat POSTs to /crm/tasks', log.includes('POST /crm/tasks'));
  await page.click('.wa-chat-who'); await page.waitForTimeout(250);
  check('info panel lists the chat follow-up', (await page.locator('#conversation-info').textContent()).includes('Kirim mockup Senja Coffee'));
  await page.keyboard.press('Escape');
  // missing contact -> save as lead
  await page.click('#conversation-list .wa-row >> nth=3'); await page.waitForTimeout(400); await page.click('.wa-chat-who'); await page.waitForTimeout(250);
  check('chat with unknown number offers "Simpan sebagai lead"', await page.locator('#conversation-info >> text=Simpan sebagai lead').count()===1);
  await page.keyboard.press('Escape');
  // pipeline: lost reason + detail
  await goto(page,'pipeline');
  check('pipeline board fits 1280 without sideways scroll', await page.evaluate(()=>{const b=document.getElementById('pipeline-board');return b.scrollWidth<=b.clientWidth+1;}));
  check('card shows next follow-up chip', await page.locator('.pipeline-card',{hasText:'Huruf timbul'}).locator('.due-chip').count()>=1);
  await page.dragAndDrop('.pipeline-card:has-text("Signage indoor") >> nth=0','.pipeline-column[data-stage="lost"]'); await page.waitForTimeout(300);
  check('drop on Gagal asks for a reason', (await page.locator('#dialog-title').textContent())==='Tandai gagal');
  log.length=0; await page.click('#dialog-actions >> text=Tandai gagal'); await page.waitForTimeout(200);
  check('reason is required before saving', await page.evaluate(()=>document.getElementById('dialog').open) && !log.some(l=>l.startsWith('PATCH')));
  await pick(page,'#dialog-body select','Harga terlalu mahal'); await page.click('#dialog-actions >> text=Tandai gagal'); await page.waitForTimeout(500);
  check('lost with reason PATCHes once', log.filter(l=>l.startsWith('PATCH /crm/opportunities/')).length===1);
  await page.click('.pipeline-card .pipeline-title >> text=Huruf timbul akrilik fasad'); await page.waitForTimeout(400);
  check('opportunity detail shows activity timeline', (await page.locator('#dialog-body .timeline').textContent()).includes('Follow-up dibuat'));
  check('activity text is human readable', (await page.locator('#dialog-body .timeline').textContent()).includes('sumber Instagram'));
  await shot(page,`opportunity-detail-1280-dark.png`);
  await page.click('#dialog-actions >> text=Ubah'); await page.waitForTimeout(200);
  check('edit dialog has source + target closing', await page.locator('#dialog-body select').count()>=2 && await page.locator('#dialog-body input[type=date]').count()===1);
  await page.click('#dialog-close');
  // add lead
  await goto(page,'contacts'); await page.click('#new-lead'); await page.waitForTimeout(150);
  await page.fill('#dialog-body input[type=text]','Rina'); await page.fill('#dialog-body input[type=tel]','081300001111');
  log.length=0; await page.click('#dialog-actions >> text=Simpan lead'); await page.waitForTimeout(900);
  check('add lead POSTs and opens the new profile', log.includes('POST /crm/leads') && await page.locator('#page-contact').isVisible());
  check('profile shows follow-up card', (await page.locator('#contact-page').textContent()).includes('Follow-up ('));
  // reports
  await goto(page,'reports'); await page.waitForTimeout(400);
  check('reports: eight KPI tiles (with quotes)', await page.locator('#reports .stat-tile').count()===8);
  check('reports: win rate rendered', (await page.locator('.stat-tile >> nth=2').textContent()).includes('67%'));
  check('reports: 8 trend weeks', await page.locator('.trend-group').count()===8);
  await page.hover('.trend-group >> nth=6'); await page.waitForTimeout(100);
  check('reports: hover shows tooltip with both series', await page.locator('.viz-tip').isVisible() && (await page.locator('.viz-tip').textContent()).includes('peluang baru'));
  await page.focus('.hbar-row >> nth=1'); await page.waitForTimeout(100);
  check('reports: keyboard focus shows the same tooltip', (await page.locator('.viz-tip').textContent()).includes('Penawaran'));
  await page.click('.trend >> text=Tampilkan tabel');
  check('reports: trend has a table view', await page.locator('.trend table').isVisible() && await page.locator('.trend table tbody tr').count()===8);
  await page.click('#report-range [data-days="90"]'); await page.waitForTimeout(400);
  check('reports: period filter refetches', log.some(l=>l==='GET /crm/reports'));
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`reports fit 1280 (scrollWidth=${sw})`, sw<=1280);
  await ctx.close();
}
// Without the details migration
{
  const {page,ctx}=await open(375,'light',undefined,undefined,{inbox_reads:false,quick_replies:false,opportunity_details:false});
  await goto(page,'reports'); await page.waitForTimeout(400);
  check('no-migration reports explain missing breakdowns', (await page.locator('#reports').textContent()).includes('migrasi detail peluang'));
  await shot(page,`reports-nomigration-375-light.png`,{fullPage:true});
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`reports fit 375 (scrollWidth=${sw})`, sw<=375);
  await goto(page,'pipeline');
  await page.click('.pipeline-card >> nth=0 >> text=Ubah'); await page.waitForTimeout(200);
  check('no-migration edit dialog hides source/target fields', await page.locator('#dialog-body input[type=date]').count()===0);
  await page.click('#dialog-close');
  await page.dragAndDrop('.pipeline-card:has-text("Signage indoor") >> nth=0','.pipeline-column[data-stage="lost"]'); await page.waitForTimeout(400);
  check('no-migration drop on Gagal moves directly', await page.evaluate(()=>!document.getElementById('dialog').open));
  await ctx.close();
}
// ── Batch 3: triase lead + pipeline diam ──
{
  const {page,ctx,log}=await open(1280,'dark');
  check('contacts nav badge shows new leads', (await page.locator('#contacts-badge').textContent())==='1');
  await goto(page,'contacts');
  check('Lead baru chip carries the count', (await page.locator('#contact-filters [data-filter="new"]').textContent())==='Lead baru · 1');
  await page.click('#contact-filters [data-filter="new"]');
  check('Lead baru filter lists only new leads', await page.locator('#contact-list .row-button').count()===1);
  check('stale lead flagged', (await page.locator('#contact-list').textContent()).includes('Belum dihubungi > 24 jam'));
  await page.click('#contact-list .row-button'); await page.waitForTimeout(500);
  check('profile shows Indonesian lead status', (await page.locator('#contact-page').textContent()).includes('Lead · Baru'));
  log.length=0; await page.click('#contact-page >> text=Tandai sudah dihubungi'); await page.waitForTimeout(600);
  check('mark contacted PATCHes the lead', log.includes('PATCH /crm/leads/'+id(201)));
  await page.click('#contact-page >> text=Tutup lead'); await page.waitForTimeout(150);
  await page.fill('#dialog-body textarea','Sudah beli di tempat lain'); log.length=0;
  await page.click('#dialog-actions >> text=Tutup lead'); await page.waitForTimeout(600);
  check('close lead PATCHes once', log.filter(l=>l.startsWith('PATCH /crm/leads/')).length===1);
  await shot(page,`lead-profile-1280-dark.png`,{fullPage:true});
  await goto(page,'pipeline');
  check('quiet opportunity flagged "Diam N hari"', await page.locator('.pipeline-card .due-chip',{hasText:/^Diam \d+ hari$/}).count()>=1);
  await pick(page,'#pipeline-focus','Terbengkalai (diam ≥ 7 hari)'); await page.waitForTimeout(200);
  const quietCards=await page.locator('.pipeline-card').count();
  check('Terbengkalai focus keeps only quiet cards', quietCards>=1 && quietCards<5);
  await pick(page,'#pipeline-focus','Semua peluang');
  await goto(page,'reports'); await page.waitForTimeout(300);
  check('reports show Peluang terbengkalai tile', (await page.locator('#reports').textContent()).includes('Peluang terbengkalai'));
  await ctx.close();
}
for (const width of [800,1024]) {
  const {page,ctx}=await open(width,'dark'); await goto(page,'pipeline');
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`pipeline toolbar fits ${width} (scrollWidth=${sw})`, sw<=width);
  await shot(page,`pipeline-toolbar-${width}-dark.png`);
  await ctx.close();
}
// ── Batch 3: penawaran = draft order ERP + SPH ERP ──
{
  const bodies=[];
  const {page,ctx,log}=await open(1280,'dark',undefined,undefined,undefined,bodies);
  await goto(page,'pipeline');
  const linked=page.locator('.pipeline-card',{hasText:'Huruf timbul'});
  check('linked card shows ERP order + status', (await linked.textContent()).includes('Penawaran INV-20261001-003 · Negosiasi'));
  check('linked card deep-links to the ERP order', (await linked.locator('a').getAttribute('href'))===`https://app.lacosindonesia.com/?order=${id(902)}#penjualan`);
  check('linked open order offers Konfirmasi, not Buat penawaran', await linked.locator('.card-actions button',{hasText:'Konfirmasi'}).count()===1 && await linked.locator('.card-actions button',{hasText:'Buat penawaran'}).count()===0);
  await page.click('.pipeline-card .pipeline-title >> text=Huruf timbul akrilik fasad'); await page.waitForTimeout(400);
  const detail=(await page.locator('#dialog-body').textContent()).replace(/\s/g,' ');
  check('detail shows ERP items, total and SPH version', detail.includes('Huruf timbul akrilik') && detail.includes('Rp 10.402.500') && detail.includes('SPH-INV-20261001-003-V1'));
  await shot(page,`erp-order-detail-1280-dark.png`);
  log.length=0; await page.click('#dialog-actions >> text=Konfirmasi order'); await page.waitForTimeout(200);
  await page.click('#dialog-actions >> text=Konfirmasi order'); await page.waitForTimeout(500);
  check('confirm goes through /confirm', log.includes('POST /crm/opportunities/'+id(302)+'/confirm'));
  await page.click('.pipeline-card .pipeline-title >> text=Neon box logo 2x1 m'); await page.waitForTimeout(400);
  check('unlinked detail explains next step', (await page.locator('#dialog-body').textContent()).includes('Buat draft order ERP untuk mulai SPH'));
  await page.click('#dialog-actions >> text=Buat penawaran'); await page.waitForTimeout(400);
  check('editor opens wide', await page.evaluate(()=>document.querySelector('.dialog-shell').classList.contains('wide')));
  await page.fill('.quote-pick input','neon box'); await page.waitForTimeout(100);
  await page.click('.quote-result >> text=Neon box 2 sisi');
  await page.fill('.quote-item >> nth=0 >> input >> nth=1','200'); await page.fill('.quote-item >> nth=0 >> input >> nth=2','100'); await page.waitForTimeout(100);
  check('area item: 200×100 cm becomes 2 m²', (await page.locator('.quote-item >> nth=0 >> input[type=number] >> nth=2').inputValue())==='2');
  await page.click('#dialog-body >> text=Tambah item kustom');
  await page.fill('.quote-item >> nth=1 >> input >> nth=0','Pemasangan'); await page.fill('.quote-item >> nth=1 >> input[type=number] >> nth=1','350000');
  await page.fill('.quote-settings input[type=number]','15'); await page.waitForTimeout(100);
  check('discount above 10% warns', (await page.locator('.quote-totals').textContent()).includes('Diskon maksimal 10%'));
  await page.fill('.quote-settings input[type=number]','5'); await page.waitForTimeout(100);
  check('live total = (2×1.200.000 + 350.000) − 5%', (await page.locator('.quote-total-row.grand').textContent()).replace(/\s/g,' ').includes('2.612.500'));
  await shot(page,`erp-order-editor-1280-dark.png`);
  await page.click('#dialog-actions >> text=Buat draft order ERP'); await page.waitForTimeout(900);
  const created=bodies.find(b=>b.path.endsWith('/erp-order'));
  check('POST erp-order carries 2 items, dims and 5% discount', created && created.body.items.length===2 && created.body.items[0].panjang==='200' && created.body.discount_pct===5 && created.body.ppn===false && !('valid_until' in created.body));
  check('success tells CS to continue the SPH in ERP', (await page.locator('#notice').textContent()).includes('Lanjutkan SPH di ERP'));
  await page.keyboard.press('Escape');
  await goto(page,'reports'); await page.waitForTimeout(400);
  check('reports: waiting SPH tile + ERP-linked table', (await page.locator('#reports').textContent()).includes('Penawaran menunggu') && await page.locator('#reports table a',{hasText:'INV-20261001-003'}).count()===1);
  await ctx.close();
}
{
  const {page,ctx}=await open(375,'light');
  await goto(page,'pipeline');
  await page.click('.pipeline-card .pipeline-title >> text=Neon box logo 2x1 m'); await page.waitForTimeout(400);
  await page.click('#dialog-actions >> text=Buat penawaran'); await page.waitForTimeout(400);
  await page.fill('.quote-pick input','huruf'); await page.click('.quote-result >> nth=0'); await page.waitForTimeout(150);
  check('letter product shows calculator hint', (await page.locator('.quote-item').textContent()).includes('Kalkulator ERP'));
  check('editor fits 375 without sideways scroll', await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1;}));
  await shot(page,`erp-order-editor-375-light.png`);
  await ctx.close();
}
// ── Batch 3: notifikasi ──
{
  const {page,ctx,log}=await open(1280,'dark');
  check('bell shows unread dot', await page.locator('#notif-dot').isVisible());
  await page.click('#notif-btn'); await page.waitForTimeout(300);
  const items=page.locator('#notif-panel .notif-item');
  check('panel lists only my crm_* notifications', await items.count()===3 && !(await page.locator('#notif-panel').textContent()).includes('Bukan milik saya') && !(await page.locator('#notif-panel').textContent()).includes('Order ERP'));
  check('unread items marked', await page.locator('#notif-panel .notif-item.unread').count()===2);
  await shot(page,`notif-panel-1280-dark.png`);
  log.length=0; await items.first().click(); await page.waitForTimeout(600);
  check('click follow-up notification opens Tugas and marks read', await page.locator('#page-tasks').isVisible() && log.includes('POST /notifications/'+id(1301)+'/read'));
  check('panel closes after navigating', await page.locator('#notif-panel').isHidden());
  check('URL hash follows the page', await page.evaluate(()=>location.hash)==='#tasks');
  await page.click('#notif-btn'); await page.waitForTimeout(200);
  await page.locator('#notif-panel .notif-item',{hasText:'Lead baru'}).click(); await page.waitForTimeout(600);
  check('lead notification opens Kontak filtered on Lead baru', await page.locator('#page-contacts').isVisible() && await page.locator('#contact-filters .chip.active').getAttribute('data-filter')==='new');
  await page.click('#notif-btn'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  check('Escape closes the panel', await page.locator('#notif-panel').isHidden());
  check('push toggle offered when supported', (await page.locator('#push-toggle').textContent())==='Aktifkan notifikasi' && await page.locator('#push-toggle').isVisible());
  await ctx.close();
}
{
  const {ctx,page}=await newContext({width:375,label:'no-push',init:()=>{ delete window.PushManager; }});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[]});
  await page.goto(BASE+'#contacts?filter=new'); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(600);
  check('deep link #contacts?filter=new lands on filtered Kontak', await page.locator('#page-contacts').isVisible() && await page.locator('#contact-filters .chip.active').getAttribute('data-filter')==='new');
  check('push toggle hidden when push is unsupported (non-iOS)', await page.locator('#push-toggle').isHidden());
  await ctx.close();
}
// Langganan yang sudah ada dikirim ulang saat boot bertanda app 'crm' — worker memilih
// langganan per aplikasi, jadi user yang memasang ERP dan CRM tidak menerima push dobel.
{
  const {ctx,page}=await newContext({width:1280,label:'push-resync',init:()=>{
    Object.defineProperty(Notification,'permission',{get:()=>'granted'});
    const sub={endpoint:'https://push.test/crm-1',getKey:()=>new Uint8Array([1,2,3]).buffer,unsubscribe:async()=>true};
    const reg={pushManager:{getSubscription:async()=>sub,subscribe:async()=>sub}};
    Object.defineProperty(navigator.serviceWorker,'ready',{get:()=>Promise.resolve(reg)});
    navigator.serviceWorker.register=async()=>reg;
  }});
  const bodies=[];
  await mockApi(page,{permissions:['crm:view'],log:[],bodies});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(600);
  const subs=bodies.filter(b=>b.method==='POST'&&b.path==='/push/subscribe');
  check('push: existing subscription re-sent on boot tagged app crm', subs.length===1 && subs[0].body.app==='crm' && subs[0].body.endpoint==='https://push.test/crm-1');
  check('push toggle offers turning off when subscribed', (await page.locator('#push-toggle').textContent())==='Matikan notifikasi');
  await ctx.close();
}
// ── Nomor WA: daftar kerja, impor kontak, tautkan chat, catatan Pipeline ──
{
  contacts.push(
    {contact_key:`customer-${id(105)}`,phone_norm:null,name:'Bengkel Jaya Motor',customers:[{id:id(105),nama:'Bengkel Jaya Motor',telepon:null}],leads:[],marketing_consent:'unknown',ambiguous:false},
    {contact_key:`customer-${id(106)}`,phone_norm:null,name:'Hendra Wijaya',customers:[{id:id(106),nama:'Hendra Wijaya',telepon:null}],leads:[],marketing_consent:'unknown',ambiguous:false},
  );
  valueOf[`customer-${id(105)}`]={orders:2,quotes_in_erp:1,cancelled:0,lifetime_total:5400000,paid:5400000,outstanding:0,first_order_at:ago(24*60),last_order_at:ago(24*5),days_since_last_order:5,repeat:true};
  valueOf[`customer-${id(106)}`]={orders:1,quotes_in_erp:0,cancelled:0,lifetime_total:950000,paid:950000,outstanding:0,first_order_at:ago(24*30),last_order_at:ago(24*30),days_since_last_order:30,repeat:false};
  pendingQuotes=[{order_id:'a',nomor_order:'LCS-2610-0060',reason:'no_phone'},{order_id:'b',nomor_order:'LCS-2610-0061',reason:'no_phone'},{order_id:'c',nomor_order:'LCS-2610-0062',reason:'ambiguous'}];
  const bodies=[];
  const {page,ctx,log}=await open(1280,'dark',undefined,undefined,undefined,bodies);
  await goto(page,'pipeline'); await page.waitForTimeout(300);
  const note=(await page.locator('#pipeline-notice').textContent()||'').replace(/\s/g,' ');
  check('pipeline notes ERP quotes that could not be imported', await page.locator('#pipeline-notice').isVisible() && note.includes('3 penawaran ERP belum masuk Pipeline: 2 nomor WA pelanggan kosong, 1 nomornya dipakai lebih dari satu pelanggan.'));
  await shot(page,`pipeline-erp-pending-1280-dark.png`);
  await page.click('#pipeline-notice >> text=Lengkapi nomor WA'); await page.waitForTimeout(500);
  check('notice opens the phone worklist (page)', await page.locator('#page-contacts').isVisible());
  check('notice opens the phone worklist (chip)', await page.locator('#contact-filters .chip.active').getAttribute('data-filter')==='invalid');
  check('notice opens the phone worklist (value load)', log.includes('CONTACTS ?search=&with=value'));
  const rows=page.locator('#contact-list .phone-row');
  check('worklist: customers without number, open quotes first', await rows.count()===3 && (await rows.nth(0).textContent()).includes('Bengkel Jaya Motor') && (await rows.nth(1).textContent()).includes('Klinik Sehat Madiun'));
  check('worklist row explains why it matters', (await rows.nth(0).textContent()).includes('1 penawaran terbuka · 2 order · terakhir 5 hari lalu') && (await rows.nth(0).textContent()).includes('Belum masuk Pipeline'));
  check('worklist count line', (await page.locator('#contact-count').textContent()).includes('3 pelanggan tanpa nomor WA'));
  await rows.nth(0).locator('input').fill('0812-3456-7001'); await rows.nth(0).locator('button[type=submit]').click(); await page.waitForTimeout(300);
  check('number used by someone else is refused with their name', (await page.locator('#notice').textContent()).includes('sudah dipakai pelanggan Toko Kopi Senja') && await rows.count()===3);
  await shot(page,`phone-worklist-1280-dark.png`,{fullPage:true});
  // Impor kontak HP (vCard)
  await page.click('#import-contacts'); await page.waitForTimeout(200);
  await page.setInputFiles('#dialog-body input[type=file]',path.join(FIX,'kontak.vcf')); await page.waitForTimeout(500);
  const imp=page.locator('#dialog-body .import-row');
  check('import: candidates per customer without number', await imp.count()===3);
  const impText=(await page.locator('#dialog-body').textContent()).replace(/\s/g,' ');
  check('import: exact name preselected, similar left for review', await imp.filter({hasText:'Bengkel Jaya Motor'}).locator('input[type=checkbox]').isChecked() && !(await imp.filter({hasText:'Hendra Wijaya'}).locator('input[type=checkbox]').isChecked()) && impText.includes('(mirip)'));
  check('import: number already used elsewhere cannot be picked', await imp.filter({hasText:'Klinik Sehat Madiun'}).locator('input[type=checkbox]').isDisabled() && impText.includes('6281234567001 sudah dipakai Toko Kopi Senja'));
  check('import: file stays in the browser (no upload before saving)', !log.some(l=>l.startsWith('POST /crm/customers/phones')));
  await imp.filter({hasText:'Hendra Wijaya'}).locator('input[type=checkbox]').check();
  check('import: save button counts checked pairs', (await page.locator('#dialog-actions .btn-acc').textContent())==='Simpan 2 nomor');
  await shot(page,`import-contacts-1280-dark.png`);
  await page.click('#dialog-actions .btn-acc'); await page.waitForTimeout(600);
  const sent=bodies.find(b=>b.path==='/crm/customers/phones');
  check('import: only the checked pairs are sent', sent && sent.body.items.length===2 && sent.body.items.every(i=>Object.keys(i).sort().join()==='customer_id,phone'));
  const res=(await page.locator('#dialog-body').textContent()).replace(/\s/g,' ');
  check('import: per-row result summary', res.includes('1 nomor tersimpan, 1 gagal.') && res.includes('Hendra Wijaya: Nomor ini sudah dipakai pelanggan Toko Lain'));
  await page.click('#dialog-close'); await page.waitForTimeout(300);
  check('worklist refreshes after import', await rows.count()===2 && !(await page.locator('#contact-list').textContent()).includes('Bengkel Jaya Motor'));
  // CSV Google Contacts: dua nomor untuk satu nama -> tidak dicentang otomatis
  await page.click('#import-contacts'); await page.waitForTimeout(200);
  await page.setInputFiles('#dialog-body input[type=file]',path.join(FIX,'kontak.csv')); await page.waitForTimeout(500);
  const hen=page.locator('#dialog-body .import-row',{hasText:'Hendra Wijaya'});
  check('import CSV: two numbers for one name -> pick manually', await hen.locator('option').count()===2 && !(await hen.locator('input[type=checkbox]').isChecked()));
  await page.click('#dialog-close');
  // Saran tautkan di dialog lead
  await page.click('#new-lead'); await page.waitForTimeout(200);
  await page.fill('#dialog-body input >> nth=0','Pak Hendra Wijaya'); await page.waitForTimeout(450);
  check('lead dialog suggests linking an old customer instead', await page.locator('.lead-hint').isVisible() && (await page.locator('.lead-hint').textContent()).includes('Mungkin pelanggan lama: Hendra Wijaya'));
  await shot(page,`lead-hint-1280-dark.png`);
  await page.click('#dialog-close');
  // Profil tanpa nomor: isi langsung
  await page.click('#contact-list .phone-row >> text=Klinik Sehat Madiun'); await page.waitForTimeout(500);
  check('profile without number offers an inline form', await page.locator('#contact-page .profile-phone input[type=tel]').count()===1);
  await shot(page,`profile-phone-1280-dark.png`,{fullPage:true});
  await page.fill('#contact-page .profile-phone input','0812 5555 0000'); await page.click('#contact-page .profile-phone button[type=submit]'); await page.waitForTimeout(600);
  check('saved number reopens the profile on the number', await page.locator('#contact-page .profile-phone').count()===0 && (await page.locator('#contact-page .profile-hero').textContent()).includes('6281255550000'));
  // Chat dari nomor tak dikenal -> tautkan ke pelanggan lama
  await goto(page,'inbox'); await page.click('#conversation-list .wa-row >> nth=3'); await page.waitForTimeout(400); await page.click('.wa-chat-who'); await page.waitForTimeout(250);
  await page.click('#conversation-info >> text=Pelanggan lama? Tautkan'); await page.waitForTimeout(400);
  check('link dialog lists customers without number', (await page.locator('#dialog-body .link-option').count())===1 && (await page.locator('#dialog-body').textContent()).includes('Hendra Wijaya'));
  await shot(page,`link-customer-1280-dark.png`);
  await page.click('#dialog-body .link-option'); await page.waitForTimeout(600);
  const link=bodies.find(b=>b.path===`/crm/customers/${id(106)}/phone`);
  check('linking saves the chat number to that customer (source chat)', link && link.body.phone==='6289900011122' && link.body.source==='chat');
  check('chat now shows the linked profile', (await page.locator('#conversation-info').textContent()).includes('Lihat profil kontak'));
  await ctx.close();
}
{
  pendingQuotes=[];
  const {page,ctx}=await open(375,'light');
  await goto(page,'pipeline'); await page.waitForTimeout(300);
  check('no pending ERP quotes -> no notice', await page.locator('#pipeline-notice').isHidden());
  contacts.push({contact_key:`customer-${id(107)}`,phone_norm:null,name:'Warung Makan Sederhana Bu Tini',customers:[{id:id(107),nama:'Warung Makan Sederhana Bu Tini',telepon:null}],leads:[],marketing_consent:'unknown',ambiguous:false});
  await goto(page,'contacts'); await page.click('#contact-filters [data-filter="invalid"]'); await page.waitForTimeout(400);
  await shot(page,`phone-worklist-375-light.png`,{fullPage:true});
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`phone worklist fits 375 (scrollWidth=${sw})`, sw<=375);
  await page.click('#import-contacts'); await page.waitForTimeout(200);
  await page.setInputFiles('#dialog-body input[type=file]',path.join(FIX,'kontak.vcf')); await page.waitForTimeout(500);
  await shot(page,`import-contacts-375-light.png`);
  const dw=await page.evaluate(()=>{ const d=document.querySelector('#dialog'); return d.scrollWidth<=d.clientWidth+1; });
  check('import dialog fits 375', dw);
  await ctx.close();
}
// ── Sidebar: desktop rapi, ponsel = laci ──
for (const theme of ['dark','light']) {
  const {page,ctx}=await open(1280,theme); await page.waitForTimeout(400);
  check(`[${theme}] desktop: sidebar visible, menu button hidden`, await page.locator('#sidebar').isVisible() && await page.locator('#nav-toggle').isHidden());
  check(`[${theme}] desktop: account block shows name, role, initials`, (await page.locator('#user-name').textContent())==='Sari CS' && (await page.locator('#user-role').textContent())==='CS' && (await page.locator('#account-avatar').textContent())==='SC');
  const xs=await page.evaluate(()=>[...document.querySelectorAll('#sidebar .nav-item:not([hidden]) .nav-icon')].map(el=>Math.round(el.getBoundingClientRect().left)));
  check(`[${theme}] desktop: every menu icon on one left edge (${[...new Set(xs)].join(',')})`, xs.length>=7 && new Set(xs).size===1);
  const badgeRight=await page.evaluate(()=>{ const b=document.getElementById('tasks-badge').getBoundingClientRect(), i=document.querySelector('.nav-item[data-page="tasks"]').getBoundingClientRect(); return Math.round(i.right-b.right); });
  check(`[${theme}] desktop: badge sits at the right edge (${badgeRight}px)`, badgeRight>=8 && badgeRight<=16);
  check(`[${theme}] desktop: active item marked for screen readers`, await page.locator('.nav-item[aria-current="page"]').count()===1);
  check(`[${theme}] desktop: logout is a labelled button`, (await page.locator('#logout').getAttribute('aria-label'))==='Keluar');
  await shot(page,`nav-1280-${theme}.png`);
  await ctx.close();
}
for (const theme of ['dark','light']) {
  const {page,ctx,log}=await open(375,theme); await page.waitForTimeout(500);
  check(`[${theme}] mobile: drawer closed, menu button shown`, await page.locator('#sidebar').isHidden() && await page.locator('#nav-toggle').isVisible());
  check(`[${theme}] mobile: dot on menu button when badges are waiting`, await page.locator('#nav-dot').isVisible());
  const top=await page.evaluate(()=>Math.round(document.querySelector('.page:not([hidden])').getBoundingClientRect().top));
  check(`[${theme}] mobile: content starts right under one header (${top}px)`, top<=100);
  await shot(page,`nav-closed-375-${theme}.png`);
  await page.click('#nav-toggle'); await page.waitForTimeout(350);
  check(`[${theme}] mobile: drawer opens with backdrop`, await page.locator('#sidebar').isVisible() && await page.locator('#nav-backdrop').isVisible() && (await page.locator('#nav-toggle').getAttribute('aria-expanded'))==='true');
  check(`[${theme}] mobile: focus moves into the drawer`, await page.evaluate(()=>document.getElementById('sidebar').contains(document.activeElement)));
  await shot(page,`nav-drawer-375-${theme}.png`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  check(`[${theme}] mobile: Escape closes and returns focus`, await page.locator('#sidebar').isHidden() && await page.evaluate(()=>document.activeElement?.id==='nav-toggle'));
  await page.click('#nav-toggle'); await page.waitForTimeout(300); await page.mouse.click(360,400); await page.waitForTimeout(350);
  check(`[${theme}] mobile: tapping outside closes`, await page.locator('#sidebar').isHidden());
  await page.click('#nav-toggle'); await page.waitForTimeout(300); await page.click('.nav-item[data-page="reports"]'); await page.waitForTimeout(500);
  check(`[${theme}] mobile: picking a menu item navigates and closes`, await page.locator('#page-reports').isVisible() && await page.locator('#sidebar').isHidden());
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[${theme}] mobile: no sideways scroll (${sw})`, sw<=375);
  await ctx.close();
}
// Dropdown design system (.csel) menggantikan <select> native.
for (const [width,theme] of [[1280,'dark'],[375,'light']]) {
  const {page,ctx}=await open(width,theme); await page.waitForTimeout(400);
  const nativeVisible=async()=>page.evaluate(()=>[...document.querySelectorAll('select')].filter(s=>{ const r=s.getBoundingClientRect(); return !s.classList.contains('csel-src') && r.width>2 && r.height>2; }).length);
  for (const name of ['pipeline','tasks']) { await goto(page,name); await page.waitForTimeout(200); }
  check(`[csel ${width}] no visible native select on pages`, await nativeVisible()===0 && await page.locator('.csel-trigger').count()>=3);
  await goto(page,'pipeline'); await page.waitForTimeout(200);
  const trig=page.locator('#pipeline-focus-trigger');
  check(`[csel ${width}] trigger is a labelled combobox`, (await trig.getAttribute('role'))==='combobox' && (await trig.getAttribute('aria-label'))==='Fokus' && (await trig.getAttribute('aria-expanded'))==='false');
  await trig.click(); await page.waitForTimeout(100);
  const dd=page.locator('.csel-dd.open');
  const box=await dd.boundingBox();
  check(`[csel ${width}] panel opens inside the viewport`, box && box.x>=0 && box.x+box.width<=width && (await dd.locator('.csel-item').count())===4);
  check(`[csel ${width}] current option marked active`, (await dd.locator('.csel-item.active').textContent())==='Semua peluang');
  await shot(page,`csel-pipeline-${width}-${theme}.png`);
  await page.mouse.click(5,5); await page.waitForTimeout(100);
  check(`[csel ${width}] click outside closes`, await page.locator('.csel-dd.open').count()===0 && (await trig.getAttribute('aria-expanded'))==='false');
  // Keyboard: ↓ buka, ↓ sorot berikutnya, Enter pilih → event change sampai ke app.js.
  await trig.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  check(`[csel ${width}] keyboard picks and fires change`, await page.locator('#pipeline-focus').inputValue()==='quiet' && (await cselLabel(page,'#pipeline-focus')).startsWith('Terbengkalai') && await page.locator('.pipeline-card').count()<5 && await page.evaluate(()=>document.activeElement?.classList.contains('csel-trigger')));
  await pick(page,'#pipeline-focus','Semua peluang');
  // Kode yang menulis select.value langsung → label ikut.
  await page.evaluate(()=>{ document.getElementById('pipeline-focus').value='late_task'; });
  check(`[csel ${width}] programmatic .value updates label`, (await cselLabel(page,'#pipeline-focus'))==='Follow-up terlambat');
  await page.evaluate(()=>{ const s=document.getElementById('pipeline-focus'); s.value='all'; s.dispatchEvent(new Event('change')); });
  // Dialog <dialog> (top layer): panel harus ikut di dalamnya dan bisa diklik.
  await page.click('#new-opportunity'); await page.waitForTimeout(500);
  const ctrig=page.locator('#dialog-body .csel-trigger').first();
  await ctrig.click(); await page.waitForTimeout(100);
  const inDialog=await page.evaluate(()=>{ const dd=document.querySelector('.csel-dd.open'); const it=dd?.querySelector('.csel-item:not([aria-disabled])'); if(!it) return false; const r=it.getBoundingClientRect(); return dd.parentElement.id==='dialog' && document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===it; });
  check(`[csel ${width}] panel inside <dialog> is on top and clickable`, inDialog);
  await shot(page,`csel-dialog-${width}-${theme}.png`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check(`[csel ${width}] Escape closes only the panel, not the dialog`, await page.locator('.csel-dd.open').count()===0 && await page.evaluate(()=>document.getElementById('dialog').open));
  // Opsi kontak dibangun ulang saat mengetik → panel ikut berubah.
  await page.fill('#dialog-body input[type=text] >> nth=0','Budi'); await page.waitForTimeout(500);
  await ctrig.click(); await page.waitForTimeout(100);
  const names=await page.locator('.csel-dd.open .csel-item').allTextContents();
  check(`[csel ${width}] rebuilt options show in the panel (${names.length})`, names.length>=1 && names.slice(1).every(n=>/budi/i.test(n)));
  if(names.length>1){ await page.locator('.csel-dd.open .csel-item').nth(1).click(); check(`[csel ${width}] picking a contact sets the select`, (await page.locator('#dialog-body select').first().inputValue())!==''); }
  await page.click('#dialog-close'); await page.waitForTimeout(150);
  check(`[csel ${width}] closing the dialog leaves no stray panel`, await page.locator('.csel-dd').count()===0);
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[csel ${width}] no sideways scroll (${sw})`, sw<=width);
  await ctx.close();
}
// ── Inbox Fase 0: chat panjang, konteks pelanggan, peluang → draft order, deep link ──
{
  // Chat panjang: 260 pesan + 2 catatan. Dulu Worker mengirim 200 item TERTUA.
  const long=Array.from({length:260},(_,i)=>msg(2000+i,i%3?'inbound':'outbound',`Pesan ke-${i+1}`,(260-i)*0.5));
  details[id(602)]={...details[id(602)],messages:long,notes:[{id:id(811),body:'Catatan lama dari minggu lalu',author:{nama:'Sari CS'},created_at:ago(125)},{id:id(812),body:'Sudah ditelepon, minta revisi warna',author:{nama:'Sari CS'},created_at:ago(2.25)}]};
  const {ctx,page}=await newContext({width:1280,label:'inbox-fase0'}); const log=[];
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log});
  await page.goto(`${BASE}#inbox?c=${id(602)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  const texts=()=>page.locator('#wa-thread .wa-text').allTextContents();
  const items=()=>page.locator('#wa-thread .wa-msg, #wa-thread .wa-note').count();
  check('deep link #inbox?c= opens that chat', (await page.locator('.wa-chat-head').textContent()).includes('Toko Kopi Senja'));
  check('first page = 200 newest items, ascending', await items()===200 && (await texts()).at(-1)==='Pesan ke-260' && (await texts())[0]!=='Pesan ke-1');
  check('newest note is in the first page', (await page.locator('#wa-thread').textContent()).includes('Sudah ditelepon'));
  check('older history offered', await page.locator('.wa-load-older').isVisible());
  check('chat opens at the bottom', await page.evaluate(()=>{const t=document.getElementById('wa-thread');return t.scrollHeight-t.scrollTop-t.clientHeight<4;}));
  check('hash keeps the open chat', await page.evaluate(()=>location.hash)===`#inbox?c=${id(602)}`);
  await page.evaluate(()=>{ document.getElementById('wa-thread').scrollTop=0; });
  await shot(page,'inbox-load-older-1280-dark.png');
  const anchor=(await texts())[0];
  await page.click('.wa-load-older'); await page.waitForTimeout(500);
  check('older page requested with the cursor', log.some(l=>l.startsWith('DETAIL before ')));
  check('all 262 items after loading older, oldest first', await items()===262 && (await texts())[0]==='Pesan ke-1');
  check('no more "load older" once history is complete', await page.locator('.wa-load-older').count()===0);
  check('reading position kept (no jump to top or bottom)', await page.evaluate(a=>{ const t=document.getElementById('wa-thread'); const el=[...t.querySelectorAll('.wa-text')].find(x=>x.textContent===a); const r=el.getBoundingClientRect(), b=t.getBoundingClientRect(); return t.scrollTop>0 && r.bottom>b.top && r.top<b.bottom; },anchor));
  // Pesan baru mendorong item lama keluar dari halaman terbaru; yang sudah dimuat tidak boleh hilang.
  details[id(602)].messages=[...long,msg(2300,'inbound','Pesan baru setelah dimuat',0.05)];
  await page.locator('.wa-composer textarea').fill('catatan uji'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
  check('refresh merges by id: new message shown, older pages kept', await items()===263 && (await texts())[0]==='Pesan ke-1' && (await texts()).at(-1)==='Pesan baru setelah dimuat');

  // Konteks pelanggan di panel info
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  const info=page.locator('#conversation-info');
  check('context: customer value tiles', await info.locator('.wa-value .stat-tile').count()===4 && (await info.textContent()).includes('Sisa tagihan'));
  check('context: open opportunities only (deal hidden)', await info.locator('.wa-info-section',{hasText:'Peluang terbuka (1)'}).count()===1 && !(await info.textContent()).includes('Neon flex menu board'));
  check('context: last 3 orders + link to the rest', await info.locator('.wa-info-section',{hasText:'Order terakhir'}).locator('.profile-row').count()===3 && (await info.textContent()).includes('Lihat 5 order di profil'));
  await shot(page,'inbox-context-1280-dark.png');
  log.length=0;
  await info.locator('.profile-link',{hasText:'Huruf timbul akrilik fasad'}).click(); await page.waitForTimeout(500);
  check('opportunity from the panel opens its detail', (await page.locator('#dialog-title').textContent())==='Huruf timbul akrilik fasad');
  await page.click('#dialog-close'); await page.waitForTimeout(150);

  // Peluang baru dari chat → langsung susun draft order
  await info.locator('button',{hasText:'Buat peluang'}).click(); await page.waitForTimeout(600);
  check('new opportunity from chat preselects the chat contact', await page.locator('#dialog-body select >> nth=0').inputValue()==='6281234567001');
  await page.fill('#dialog-body input[type=text] >> nth=1','Papan nama cabang 2'); await page.fill('#dialog-body input[type=number] >> nth=0','3500000');
  await page.click('#dialog-actions button:has-text("Buat peluang")'); await page.waitForTimeout(600);
  check('after creating: offer to continue to a draft order', (await page.locator('#dialog-title').textContent())==='Lanjut ke penawaran?');
  check('panel refreshed with the new opportunity', await info.locator('.wa-info-section',{hasText:'Peluang terbuka (2)'}).count()===1);
  await page.click('#dialog-actions button:has-text("Lanjut buat draft order")'); await page.waitForTimeout(500);
  check('continue opens the ERP draft order editor for it', (await page.locator('#dialog-title').textContent())==='Penawaran · Papan nama cabang 2');
  await page.click('#dialog-body button:has-text("Tambah item kustom")'); await page.waitForTimeout(150);
  await page.fill('.quote-item input[type=text] >> nth=0','Papan nama akrilik'); await page.fill('.quote-item input[type=number] >> nth=1','3500000');
  await page.click('#dialog-actions button:has-text("Buat draft order ERP")'); await page.waitForTimeout(800);
  check('draft order posted for the new opportunity', log.includes(`POST /crm/opportunities/${id(306)}/erp-order`));
  check('then its detail opens', (await page.locator('#dialog-title').textContent())==='Papan nama cabang 2');
  check('whole flow from Inbox never runs the ERP sync list', !log.includes('GET /crm/opportunities'));
  await page.click('#dialog-close'); await page.waitForTimeout(150);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('closing the chat drops ?c= from the hash', await page.evaluate(()=>location.hash)==='#inbox');
  await ctx.close();
}
{
  const {ctx,page}=await newContext({width:375,theme:'light',label:'inbox-fase0-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log:[]});
  await page.goto(`${BASE}#inbox?c=00000000-0000-4000-8000-000000009999`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  check('unknown chat in deep link: list stays, hash cleaned', await page.locator('#conversation-list .wa-row').count()>0 && await page.evaluate(()=>location.hash)==='#inbox' && await page.locator('#notice').isVisible());
  await page.goto(`${BASE}#inbox?c=${id(602)}`); await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800);
  check('[375] deep link opens the chat full screen', await page.locator('.wa.chat-open').count()===1 && await page.locator('.wa-load-older').isVisible());
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  await shot(page,'inbox-context-375-light.png',{fullPage:false});
  const sw=await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.getElementById('conversation-info').scrollWidth));
  check(`[375] context panel fits without sideways scroll (${sw})`, sw<=375);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.goBack(); await page.waitForTimeout(300);
  check('[375] back button returns to the list', await page.locator('.wa.chat-open').count()===0 && await page.evaluate(()=>location.hash)==='#inbox');
  await ctx.close();
}
// ── Tombol/gestur kembali (Android = history.back) ──
// page.goBack() = gestur geser-kembali. Tiap lapisan harus tertutup satu per
// satu, dari Inbox baru keluar, dan menutup lewat tombol UI tidak boleh
// meninggalkan entri history yang membuat gestur berikutnya "mati".
// Chromium Android juga menutup <dialog> modal lewat CloseWatcher TANPA
// menyentuh history; di desktop jalur yang sama dipicu tombol Escape.
{
  const ui=(page)=>page.evaluate(()=>({
    page:document.querySelector('.page:not([hidden])')?.id?.replace('page-',''),
    drawer:document.body.classList.contains('nav-open'),
    chat:document.getElementById('wa').classList.contains('chat-open'),
    info:!document.getElementById('conversation-info').hidden,
    dialog:document.getElementById('dialog').open,
    notif:!document.getElementById('notif-panel').hidden,
    depth:history.state?.depth??null,
    hash:location.hash,
  }));
  const chatHash=(u)=>/^#inbox\?c=[0-9a-f-]{36}$/.test(u.hash||'');
  const inApp=(page)=>page.url().startsWith(ORIGIN);
  // Hasil gestur dibaca SEBELUM pemulihan: kalau terlempar keluar, catat
  // {left:true} lalu masuk lagi supaya skenario berikutnya tetap jalan.
  const back=async(page)=>{
    await page.goBack({waitUntil:'commit'}).catch(()=>{}); await page.waitForTimeout(400);
    if(inApp(page)) return {...await ui(page),left:false};
    await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(400);
    return {left:true};
  };
  const is=(u,want)=>!u.left && Object.entries(want).every(([k,v])=>u[k]===v);
  let u;
  // hash = tautan langsung: halaman dibuka DARI LUAR (tab/PWA baru), bukan
  // perubahan hash di dokumen yang sudah terbuka.
  const fresh=async(width,hash='')=>{
    if(!hash) return open(width,'dark');
    const {ctx,page}=await newContext({width,theme:'dark'}); await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage','crm:campaign_manage'],log:[]});
    await page.goto(BASE+hash); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
    return {page,ctx};
  };

  for (const width of [375]) {
    const tag=`[back ${width}]`;
    let {page,ctx}=await fresh(width);
    // Laci menu
    await page.click('#nav-toggle'); await page.waitForTimeout(250);
    u=await back(page);
    check(`${tag} closes the menu drawer, stays on Inbox`, is(u,{page:'inbox',drawer:false}));
    // Halaman lain → kembali ke Inbox, bukan keluar
    await goto(page,'pipeline');
    u=await back(page);
    check(`${tag} from Pipeline returns to Inbox`, is(u,{page:'inbox',drawer:false}));
    await goto(page,'tasks'); await goto(page,'reports');
    u=await back(page);
    check(`${tag} Tasks → Reports → back lands on Inbox (start page), not Tasks`, is(u,{page:'inbox'}));
    // Chat → info → profil kontak, lalu mundur satu per satu
    await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
    await page.click('.wa-chat-who'); await page.waitForTimeout(300);
    await page.click('#conversation-info .link-button'); await page.waitForTimeout(600);
    check(`${tag} profile opened from chat info`, is(await ui(page),{page:'contact'}));
    u=await back(page);
    check(`${tag} profile → back returns to the chat with info open`, is(u,{page:'inbox',chat:true,info:true}));
    u=await back(page);
    check(`${tag} info → back closes only the info panel`, is(u,{page:'inbox',chat:true,info:false}));
    u=await back(page);
    check(`${tag} chat → back returns to the chat list`, is(u,{page:'inbox',chat:false}));
    // Tombol kembali di kepala chat tidak meninggalkan entri sisa
    await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
    await page.click('.wa-back'); await page.waitForTimeout(400);
    check(`${tag} header back button leaves no stale history entry`, is(await ui(page),{chat:false,depth:0}));
    // Kontak → profil → kembali ke daftar kontak
    await goto(page,'contacts');
    await page.click('#contact-list .row-button'); await page.waitForTimeout(600);
    u=await back(page);
    check(`${tag} contact profile → back returns to Contacts`, is(u,{page:'contacts'}));
    // Dialog: gestur kembali menutup dialog, halaman tetap
    await goto(page,'pipeline');
    await page.click('.pipeline-card >> text=Ubah'); await page.waitForTimeout(300);
    u=await back(page);
    check(`${tag} dialog → back closes it and stays on Pipeline`, is(u,{page:'pipeline',dialog:false}));
    // Escape = jalur CloseWatcher Android: dialog tertutup tanpa history; gestur berikutnya tidak boleh mati
    if((await ui(page)).page!=='pipeline') await goto(page,'pipeline');
    await page.click('.pipeline-card >> text=Ubah'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check(`${tag} Escape closes the dialog and drops its history entry`, is(await ui(page),{page:'pipeline',dialog:false,depth:1}));
    await page.click('.pipeline-card >> text=Ubah'); await page.waitForTimeout(300);
    await page.locator('#dialog-actions button',{hasText:'Batal'}).click(); await page.waitForTimeout(400);
    check(`${tag} Batal closes the dialog and drops its history entry`, is(await ui(page),{page:'pipeline',dialog:false,depth:1}));
    u=await back(page);
    check(`${tag} after closing dialogs, one back returns to Inbox`, is(u,{page:'inbox'}));
    // Panel notifikasi
    if((await ui(page)).page!=='inbox') await goto(page,'inbox');
    await page.click('#notif-btn'); await page.waitForTimeout(300);
    u=await back(page);
    check(`${tag} notification panel → back closes it`, is(u,{page:'inbox',notif:false}));
    await page.click('#notif-btn'); await page.waitForTimeout(300);
    await page.locator('#notif-panel .notif-item').first().click(); await page.waitForTimeout(600);
    const viaNotif=(await ui(page)).page;
    u=await back(page);
    check(`${tag} page opened from a notification → back returns to Inbox (${viaNotif})`, viaNotif!=='inbox' && is(u,{page:'inbox',notif:false}));
    // Dari Inbox, kembali = keluar (tidak ada entri hantu)
    check(`${tag} Inbox sits at the bottom of the stack`, (await ui(page)).depth===0);
    u=await back(page);
    check(`${tag} back on Inbox leaves the CRM`, u.left===true);
    await ctx.close();

    // Chat dibuka dari halaman lain: sekali kembali pulang ke halaman asal
    pendingQuotes=[{order_id:'a',nomor_order:'LCS-2610-0060',reason:'no_phone'}];
    ({page,ctx}=await fresh(width));
    await goto(page,'tasks');
    await page.click('#task-filters [data-filter="overdue"]'); await page.waitForTimeout(200);
    await page.locator('#task-list .link-button',{hasText:'Chat ·'}).first().click(); await page.waitForTimeout(700);
    u=await ui(page);
    check(`${tag} chat opened from Tasks (hash #inbox?c=)`, is(u,{page:'inbox',chat:true}) && chatHash(u));
    u=await back(page);
    check(`${tag} chat from Tasks → back returns to Tasks (#tasks)`, is(u,{page:'tasks',chat:false,hash:'#tasks'}));
    // Dialog yang berganti isi (detail peluang → Ubah) tetap satu lapisan
    await goto(page,'pipeline');
    await page.locator('.pipeline-card .pipeline-title').first().click(); await page.waitForTimeout(500);
    const d1=(await ui(page)).depth;
    await page.locator('#dialog-actions button,#dialog-body button',{hasText:/^Ubah$/}).first().click(); await page.waitForTimeout(400);
    check(`${tag} dialog replaced in place keeps one history entry`, is(await ui(page),{dialog:true,depth:d1}));
    u=await back(page);
    check(`${tag} replaced dialog → back closes it, Pipeline stays`, is(u,{page:'pipeline',dialog:false}));
    // Tautan dari isi halaman (Pipeline → "Lengkapi nomor WA" → Kontak) → kembali ke Pipeline, bukan Inbox
    const drill=page.locator('#pipeline-notice button').first();
    check(`${tag} Pipeline notice links to Contacts`, await drill.count()===1);
    await drill.click(); await page.waitForTimeout(600);
    check(`${tag} drill-down opens Contacts`, is(await ui(page),{page:'contacts'}));
    u=await back(page);
    check(`${tag} drill-down → back returns to Pipeline`, is(u,{page:'pipeline'}));
    // Muat ulang di tengah tumpukan: kembali tetap turun satu tingkat
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(600);
    check(`${tag} reload keeps the page`, is(await ui(page),{page:'pipeline'}));
    u=await back(page);
    check(`${tag} after reload, back returns to Inbox`, is(u,{page:'inbox'}));
    await ctx.close();

    // Muat ulang saat chat layar penuh terbuka: chat dibuka lagi, dan kembali
    // menutupnya (bukan gestur "mati" di entri chat yang lama)
    ({page,ctx}=await fresh(width));
    await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
    u=await ui(page);
    check(`${tag} reload with a chat open reopens it`, is(u,{page:'inbox',chat:true}) && chatHash(u));
    u=await back(page);
    check(`${tag} after reload, back closes the chat`, is(u,{page:'inbox',chat:false,hash:'#inbox'}));
    u=await back(page);
    check(`${tag} …and the next back leaves from Inbox (no dead entry left behind)`, u.left===true);
    await ctx.close();

    // Tautan langsung (#tasks dari notifikasi push / bookmark): kembali → Inbox dulu
    ({page,ctx}=await fresh(width,'#tasks'));
    check(`${tag} deep link opens Tasks`, is(await ui(page),{page:'tasks'}));
    u=await back(page);
    check(`${tag} deep link → back lands on Inbox, not out of the app`, is(u,{page:'inbox'}));
    await ctx.close();
  }

  // Desktop: chat & info bukan lapisan (berdampingan), dialog & halaman tetap
  {
    const tag='[back 1280]';
    const {page,ctx}=await fresh(1280);
    await page.click('#conversation-list .wa-row'); await page.waitForTimeout(500);
    u=await ui(page);
    check(`${tag} opening a chat side-by-side adds no history entry (hash #inbox?c=)`, u.depth===0 && chatHash(u));
    await goto(page,'pipeline');
    await page.click('.pipeline-card >> text=Ubah'); await page.waitForTimeout(300);
    u=await back(page);
    check(`${tag} dialog → back closes it`, is(u,{page:'pipeline',dialog:false}));
    u=await back(page);
    check(`${tag} Pipeline → back returns to Inbox with the chat still open`, is(u,{page:'inbox',chat:true}) && chatHash(u));
    await ctx.close();
  }
}

// ── Inbox Fase 1: triase, SLA, ambil, tunda, pengaturan ─────────────────────
// Waktu relatif ke jam ASLI browser: badge SLA membandingkan tenggat dengan Date.now().
const M=60e3;
function triageFixture() {
  details[id(606)]={conversation:{id:id(606),phone_norm:'6281234567003',status:'open',assignee_id:OTHER,labels:[]},messages:[msg(61,'inbound','Oke kak, saya tanya bos dulu ya',2)],notes:[],attachments:[]};
  const base={labels:[],last_direction:'inbound',last_status:'received',snoozed_until:null,snoozed_at:null,waiting_customer_at:null,handled_at:null,sla_warn_at:null,sla_due_at:null};
  return {
    rows:()=>[
      {...base,id:id(601),phone_norm:'6281234567002',status:'open',assignee_id:ME,unread:2,last_body:'Kalau ukuran 150x50 bisa juga kak?',last_created_at:at(-12*M),last_inbound_at:at(-12*M),waiting_since:at(-20*M),sla_warn_at:at(-10*M),sla_due_at:at(-5*M)},
      {...base,id:id(602),phone_norm:'6281234567001',status:'open',assignee_id:null,unread:1,last_body:'Desainnya kapan jadi kak?',last_created_at:at(-11*M),last_inbound_at:at(-11*M),waiting_since:at(-11*M),sla_warn_at:at(-1*M),sla_due_at:at(4*M)},
      {...base,id:id(603),phone_norm:'6281234567005',status:'closed',assignee_id:null,unread:0,last_body:'Terima kasih 🙏',last_created_at:at(-120*60*M),last_inbound_at:at(-120*60*M),waiting_since:null},
      {...base,id:id(604),phone_norm:'6289900011122',status:'open',assignee_id:null,unread:1,last_body:null,last_kind:'media',last_created_at:at(-3*60*M),last_inbound_at:at(-3*60*M),waiting_since:at(-3*60*M),snoozed_until:at(2*60*M),snoozed_at:at(-60*M)},
      {...base,id:id(606),phone_norm:'6281234567003',status:'open',assignee_id:OTHER,unread:0,last_body:'Oke kak, saya tanya bos dulu ya',last_created_at:at(-2*60*M),last_inbound_at:at(-2*60*M),waiting_since:null,waiting_customer_at:at(-30*M)},
    ],
    settings:{available:true,policy:{sla_minutes:15,warn_minutes:10,work_start:'08:00',work_end:'17:00',workdays_per_week:6,auto_assign:true,sla_since:at(-7*24*60*M)},
      members:[{user_id:ME,enabled:true,last_assigned_at:null}],users:[{id:ME,nama:'Sari CS'},{id:OTHER,nama:'Dewi CS'}]},
    notifs:[{id:id(1311),user_id:ME,type:'crm_sla',title:'Chat lewat SLA',body:'6281234567002 menunggu balasan sejak 10.40 WIB',ref_id:`${id(601)}@${at(-20*M)}`,read:false,created_at:at(-5*M)},
      {id:id(1312),user_id:ME,type:'crm_message',title:'Chat dari 6281234567001',body:'Desainnya kapan jadi kak?',ref_id:`${id(602)}@${at(-11*M)}`,read:false,created_at:at(-11*M)}],
    report:{awaiting:2,late:1,handled:{count:6,avg_minutes:12,within_sla:5/6},by_agent:[{name:'Sari CS',awaiting:1,late:1,handled:4,avg_minutes:14,within_sla:0.75},{name:'Belum ditugaskan',awaiting:1,late:0,handled:0,avg_minutes:null,within_sla:null},{name:'Dewi CS',awaiting:0,late:0,handled:2,avg_minutes:8,within_sla:1}]},
  };
}
const TRIAGE_FEATURES={inbox_reads:true,quick_replies:true,opportunity_details:true,quotes:true,inbox_triage:true};
{
  const fx=triageFixture(), bodies=[], log=[];
  const {ctx,page}=await newContext({width:1280,label:'triage-1280'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log,bodies,features:TRIAGE_FEATURES,triage:fx,role:'admin'});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  const chipText=f=>page.locator(`#conversation-filters [data-filter="${f}"]`).textContent();
  const names=()=>page.locator('#conversation-list .wa-row-name').allTextContents();
  check('[triage] default view is "Perlu dibalas" with its count', (await page.locator('#conversation-filters .chip.active').getAttribute('data-filter'))==='needs' && (await chipText('needs'))==='Perlu dibalas · 2');
  check('[triage] counts on Belum ditugaskan and Ditunda', (await chipText('unassigned'))==='Belum ditugaskan · 2' && (await chipText('snoozed'))==='Ditunda · 1');
  check('[triage] longest waiting first', JSON.stringify(await names())===JSON.stringify(['Budi Santoso','Toko Kopi Senja']));
  const late=page.locator('.wa-row',{hasText:'Budi Santoso'}).locator('.wa-sla.late'), warn=page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).locator('.wa-sla.warn');
  check('[triage] SLA badges carry text, not just colour', (await late.textContent())==='Lewat SLA' && (await warn.textContent())==='Segera balas');
  check('[triage] row label announces the SLA state', (await page.locator('.wa-row',{hasText:'Budi Santoso'}).getAttribute('aria-label')).includes('Lewat target balas'));
  await shot(page,'triage-list-1280-dark.png');
  await pick(page,'#conversation-sort','Terbaru'); await page.waitForTimeout(150);
  check('[triage] sort by latest activity flips the order', JSON.stringify(await names())===JSON.stringify(['Toko Kopi Senja','Budi Santoso']));
  await page.click('#conversation-filters [data-filter="snoozed"]'); await page.waitForTimeout(150);
  // Nomor 628990…122 sudah ditautkan ke "Hendra Wijaya" oleh skenario daftar kerja nomor WA di atas.
  check('[triage] Ditunda lists the snoozed chat with a pill', JSON.stringify(await names())===JSON.stringify(['Hendra Wijaya']) && (await page.locator('.wa-row .wa-pill').first().textContent())==='Ditunda');
  await page.click('#conversation-filters [data-filter="waiting"]'); await page.waitForTimeout(150);
  check('[triage] Menunggu pelanggan lists the right chat', JSON.stringify(await names())===JSON.stringify(['CV Maju Jaya']));
  await page.click('#conversation-filters [data-filter="needs"]'); await page.waitForTimeout(150);

  // Chat yang belum ditugaskan & hampir lewat: Ambil + Sudah dibalas di HP
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  const bar=page.locator('.wa-triage');
  check('[triage] chat shows waiting state with the SLA badge', (await bar.textContent()).includes('Menunggu balasan sejak') && await bar.locator('.wa-sla.warn').count()===1);
  check('[triage] Ambil and Sudah dibalas di HP offered', await bar.locator('button',{hasText:'Ambil'}).count()===1 && await bar.locator('button',{hasText:'Sudah dibalas di HP'}).count()===1);
  await shot(page,'triage-chat-1280-dark.png');
  log.length=0; bodies.length=0;
  await bar.locator('button',{hasText:'Ambil'}).click(); await page.waitForTimeout(600);
  check('[triage] Ambil posts a claim', log.includes(`POST /crm/conversations/${id(602)}/claim`) && (await page.locator('#notice').textContent()).includes('milik Anda'));
  await page.locator('.wa-triage button',{hasText:'Sudah dibalas di HP'}).click(); await page.waitForTimeout(700);
  check('[triage] "Sudah dibalas di HP" sends handled:true', bodies.some(b=>b.path===`/crm/conversations/${id(602)}`&&b.method==='PATCH'&&b.body.handled===true));

  // Panel info: penanggung jawab hanya yang boleh menangani Inbox; tunda & menunggu pelanggan
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  const opts=await page.locator('#conversation-info select').first().locator('option').allTextContents();
  check('[triage] assignee list = CRM users who can handle the inbox', JSON.stringify(opts)===JSON.stringify(['Belum ditugaskan','Sari CS','Dewi CS']));
  bodies.length=0;
  await page.locator('#conversation-info button',{hasText:'Menunggu pelanggan'}).click(); await page.waitForTimeout(700);
  check('[triage] "Menunggu pelanggan" sends waiting_customer:true', bodies.some(b=>b.body.waiting_customer===true));
  await page.locator('#conversation-info button',{hasText:'Tunda…'}).click(); await page.waitForTimeout(300);
  check('[triage] snooze dialog offers 3 presets + custom', await page.locator('.snooze-presets .btn').count()===3 && await page.locator('#dialog-body input[type="datetime-local"]').count()===1);
  await shot(page,'triage-snooze-1280-dark.png');
  bodies.length=0;
  await page.locator('.snooze-presets .btn',{hasText:'Besok 09.00'}).click(); await page.waitForTimeout(700);
  const snooze=bodies.find(b=>b.body.snoozed_until);
  check('[triage] "Besok 09.00" snoozes until tomorrow 09:00 local', snooze && new Date(snooze.body.snoozed_until).getHours()===9 && new Date(snooze.body.snoozed_until).getDate()===new Date(Date.now()+864e5).getDate() && !(await page.evaluate(()=>document.getElementById('dialog').open)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);

  // Ambil yang kalah cepat → pesan jelas, daftar disegarkan
  await page.click('#conversation-filters [data-filter="snoozed"]'); await page.waitForTimeout(150);
  await page.locator('.wa-row').first().click(); await page.waitForTimeout(500);
  check('[triage] snoozed chat shows until when, with Batal tunda', (await page.locator('.wa-triage').textContent()).includes('Ditunda sampai') && await page.locator('.wa-triage button',{hasText:'Batal tunda'}).count()===1);
  await page.locator('.wa-triage button',{hasText:'Ambil'}).click(); await page.waitForTimeout(600);
  check('[triage] losing a claim race says who has it', (await page.locator('#notice').textContent()).includes('Dewi CS') && await page.locator('#notice').evaluate(n=>n.classList.contains('error')));

  // Pengaturan Inbox (admin)
  check('[triage] settings button visible for admin', await page.locator('#inbox-settings-btn').isVisible());
  await page.click('#inbox-settings-btn'); await page.waitForTimeout(400);
  check('[triage] settings prefilled from policy', (await page.locator('#dialog-body input[type="number"]').first().inputValue())==='15' && (await page.locator('#dialog-body input[type="time"]').first().inputValue())==='08:00');
  await shot(page,'triage-settings-1280-dark.png');
  bodies.length=0;
  await page.fill('#dialog-body input[type="number"] >> nth=0','20');
  await page.locator('#dialog-body .check-field',{hasText:'Bagikan chat baru'}).locator('input').uncheck();
  await page.locator('#dialog-body .inbox-members .check-field',{hasText:'Dewi CS'}).locator('input').check();
  await page.click('#dialog-actions button:has-text("Simpan")'); await page.waitForTimeout(600);
  const saved=bodies.find(b=>b.path==='/crm/settings');
  check('[triage] settings PATCH carries policy + members', saved && saved.body.sla_minutes===20 && saved.body.auto_assign===false && JSON.stringify(saved.body.members)===JSON.stringify([ME,OTHER]) && !('reset_sla_since' in saved.body));

  // Notifikasi chat membuka chat-nya
  await page.click('#notif-btn'); await page.waitForTimeout(300);
  await page.locator('#notif-panel .notif-item',{hasText:'Chat lewat SLA'}).click(); await page.waitForTimeout(700);
  check('[triage] SLA notification opens that chat', (await page.locator('.wa-chat-head').textContent()).includes('Budi Santoso') && await page.evaluate(()=>location.hash)===`#inbox?c=${id(601)}`);

  // Laporan
  await goto(page,'reports'); await page.waitForTimeout(400);
  const card=page.locator('.report-card',{hasText:'Inbox & SLA'});
  check('[triage] report: Inbox & SLA card with per-agent rows', await card.count()===1 && await card.locator('tbody tr').count()===3 && (await card.textContent()).includes('83% tepat SLA'));
  check('[triage] report KPI mentions late chats', (await page.locator('.stat-tile',{hasText:'Chat menunggu balasan'}).textContent()).includes('1 lewat SLA'));
  await shot(page,'triage-report-1280-dark.png',{fullPage:true});
  await ctx.close();
}
{
  const fx=triageFixture();
  const {ctx,page}=await newContext({width:375,theme:'light',label:'triage-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],features:TRIAGE_FEATURES,triage:fx});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  check('[triage 375] settings hidden for non-admin', await page.locator('#inbox-settings-btn').isHidden());
  await shot(page,'triage-list-375-light.png');
  let sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[triage 375] list without sideways scroll (${sw})`, sw<=375);
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  await shot(page,'triage-chat-375-light.png');
  const barBox=await page.locator('.wa-triage').boundingBox();
  sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[triage 375] triage bar fits the screen (${sw})`, sw<=375 && barBox && barBox.x>=0 && barBox.x+barBox.width<=375.5);
  await ctx.close();
}
// ── Inbox Fase 2: @mention, aksi massal, pintasan keyboard ─────────────────
const COLLAB_FEATURES={...TRIAGE_FEATURES,inbox_collab:true};
{
  const fx=triageFixture(), bodies=[], log=[];
  details[id(602)].notes=[{id:id(821),body:'@Dewi CS tolong cek harga akrilik',mentions:[OTHER],author:{nama:'Sari CS'},created_at:at(-30*M)}];
  fx.notifs.push({id:id(1313),user_id:ME,type:'crm_mention',title:'Dewi CS menyebut Anda',body:'@Sari CS cek CV Maju Jaya',ref_id:`${id(606)}@note:${id(822)}`,read:false,created_at:at(-2*M)});
  const {ctx,page}=await newContext({width:1280,label:'collab-1280'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log,bodies,features:COLLAB_FEATURES,triage:fx,role:'admin'});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);

  // @mention di catatan
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  check('[collab] mentioned name highlighted in the note', (await page.locator('.wa-note .wa-mention').first().textContent())==='@Dewi CS');
  const ta=page.locator('.wa-composer textarea');
  check('[collab] note composer hints at @', (await ta.getAttribute('placeholder')).includes('@ sebut rekan'));
  await ta.click(); await ta.type('Halo @de'); await page.waitForTimeout(150);
  const picker=page.locator('.wa-composer .wa-qr:not([hidden])');
  check('[collab] @ opens the people picker without the author', (await picker.locator('.wa-qr-item').allTextContents()).join('|')==='@Dewi CS');
  await shot(page,'collab-mention-1280-dark.png');
  await ta.press('Enter'); await ta.type('tolong cek'); await page.waitForTimeout(100);
  check('[collab] picking inserts the full name', (await ta.inputValue())==='Halo @Dewi CS tolong cek');
  bodies.length=0; await ta.press('Enter'); await page.waitForTimeout(700);
  const sent=bodies.find(b=>b.path===`/crm/conversations/${id(602)}/notes`);
  check('[collab] note carries the picked id', sent && JSON.stringify(sent.body.mentions)===JSON.stringify([OTHER]));
  await ta.type('@de'); await page.keyboard.press('Enter'); await page.keyboard.press('Control+A'); await ta.type('tanpa sebut siapa pun');
  bodies.length=0; await ta.press('Enter'); await page.waitForTimeout(700);
  const plain=bodies.find(b=>b.path===`/crm/conversations/${id(602)}/notes`);
  check('[collab] deleting the @name drops the mention', plain && !('mentions' in plain.body));
  await ta.type('lihat @agus besok'); await page.waitForTimeout(150);
  check('[collab] typing after @ with no match keeps the picker closed', await page.locator('.wa-composer .wa-qr:not([hidden])').count()===0);
  await ta.fill('');

  // Pintasan keyboard
  await page.locator('.wa-thread').click({position:{x:5,y:5}}); await page.keyboard.press('k'); await page.waitForTimeout(600);
  check('[collab] K opens the previous chat in the filtered list', (await page.locator('.wa-chat-head').textContent()).includes('Budi Santoso'));
  await page.keyboard.press('Shift+Slash'); await page.waitForTimeout(250);
  check('[collab] ? shows the shortcut list', (await page.locator('#dialog-title').textContent())==='Pintasan keyboard' && await page.locator('.shortcut-list kbd').count()>=10);
  await shot(page,'collab-shortcuts-1280-dark.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.locator('.wa-composer textarea').click(); await page.keyboard.type('jk'); await page.waitForTimeout(300);
  check('[collab] shortcuts ignored while typing', (await page.locator('.wa-chat-head').textContent()).includes('Budi Santoso') && (await page.locator('.wa-composer textarea').inputValue())==='jk');
  await page.locator('.wa-composer textarea').fill('');
  await page.locator('.wa-thread').click({position:{x:5,y:5}});
  bodies.length=0; await page.keyboard.press('e'); await page.waitForTimeout(700);
  check('[collab] E closes the open chat', bodies.some(b=>b.path===`/crm/conversations/${id(601)}`&&b.method==='PATCH'&&b.body.status==='closed'));
  await page.keyboard.press('/'); await page.waitForTimeout(100);
  check('[collab] / focuses the chat search', await page.evaluate(()=>document.activeElement?.id)==='conversation-search');
  await page.locator('#conversation-search').blur();

  // Aksi massal
  await page.click('#select-mode-btn'); await page.waitForTimeout(200);
  check('[collab] select mode: checkboxes + bulk bar, actions off until something is picked', await page.locator('.wa-row .wa-check').count()===2 && await page.locator('#bulk-bar').isVisible() && await page.locator('#bulk-bar button',{hasText:'Tugaskan'}).isDisabled());
  await page.locator('.wa-row').nth(0).click(); await page.locator('.wa-row').nth(1).click(); await page.waitForTimeout(150);
  check('[collab] row click selects instead of opening', (await page.locator('#bulk-bar strong').textContent())==='2 dipilih' && await page.locator('.wa-row.picked').count()===2);
  await shot(page,'collab-bulk-1280-dark.png');
  await page.locator('#bulk-bar button',{hasText:'Tugaskan'}).click(); await page.waitForTimeout(300);
  await pick(page,'#dialog-body select','Dewi CS');
  bodies.length=0; await page.click('#dialog-actions button:has-text("Tugaskan")'); await page.waitForTimeout(700);
  const bulk=bodies.find(b=>b.path==='/crm/conversations/bulk');
  check('[collab] one bulk POST assigns both chats', bulk && bulk.body.action==='assign' && bulk.body.assignee_id===OTHER && bulk.body.ids.length===2 && bodies.filter(b=>b.path==='/crm/conversations/bulk').length===1);
  check('[collab] select mode ends after the action', await page.locator('#bulk-bar').isHidden() && (await page.locator('#notice').textContent()).includes('2 chat ditugaskan'));
  await page.click('#select-mode-btn'); await page.locator('#bulk-bar .link-button',{hasText:'Pilih semua'}).click(); await page.waitForTimeout(100);
  await page.locator('#bulk-bar button',{hasText:'Label'}).click(); await page.waitForTimeout(250);
  await page.fill('#dialog-body input >> nth=0','vip, prioritas'); await page.fill('#dialog-body input >> nth=1','lama');
  bodies.length=0; await page.click('#dialog-actions button:has-text("Simpan")'); await page.waitForTimeout(700);
  const lab=bodies.find(b=>b.path==='/crm/conversations/bulk');
  check('[collab] bulk labels add/remove', lab && lab.body.action==='labels' && JSON.stringify(lab.body.add)===JSON.stringify(['vip','prioritas']) && JSON.stringify(lab.body.remove)===JSON.stringify(['lama']));
  await page.click('#select-mode-btn'); await page.waitForTimeout(100); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('[collab] Escape leaves select mode', await page.locator('#bulk-bar').isHidden() && (await page.locator('#select-mode-btn').textContent())==='Pilih');

  // Notifikasi mention membuka chat-nya
  await page.click('#notif-btn'); await page.waitForTimeout(300);
  await page.locator('#notif-panel .notif-item',{hasText:'menyebut Anda'}).click(); await page.waitForTimeout(700);
  check('[collab] mention notification opens that chat', await page.evaluate(()=>location.hash)===`#inbox?c=${id(606)}`);
  await ctx.close();
}
{
  const fx=triageFixture();
  const {ctx,page}=await newContext({width:375,theme:'light',label:'collab-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],features:COLLAB_FEATURES,triage:fx});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.click('#select-mode-btn'); await page.locator('.wa-row').first().click(); await page.waitForTimeout(200);
  await shot(page,'collab-bulk-375-light.png');
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[collab 375] bulk bar fits without sideways scroll (${sw})`, sw<=375 && await page.locator('#bulk-bar').isVisible());
  await ctx.close();
}
{
  // Tanpa migrasi kolaborasi: tidak ada picker @ dan tombol Label massal.
  const fx=triageFixture();
  const {ctx,page}=await newContext({width:1280,label:'collab-off'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],features:TRIAGE_FEATURES,triage:fx});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(400);
  await page.locator('.wa-composer textarea').type('@de'); await page.waitForTimeout(150);
  check('[collab off] no @ picker before the migration', await page.locator('.wa-composer .wa-qr:not([hidden])').count()===0);
  await page.locator('.wa-composer textarea').fill('');
  await page.click('#select-mode-btn'); await page.waitForTimeout(150);
  check('[collab off] bulk bar without Label', await page.locator('#bulk-bar button',{hasText:'Label'}).count()===0 && await page.locator('#bulk-bar button',{hasText:'Tugaskan'}).count()===1);
  await ctx.close();
}
// ── Inbox Fase 3: cari isi pesan ────────────────────────────────────────────
const SEARCH_FEATURES={...COLLAB_FEATURES,inbox_search:true};
// Cuplikan memuat markup sungguhan: harus tampil sebagai teks, tidak pernah jadi elemen.
const XSS='<img src=x onerror="window.__xss=1">';
const searchHits=()=>({available:true,terms:['akrilik'],results:[
  {kind:'note',id:id(801),conversation_id:id(601),phone_norm:'6281234567002',created_at:ago(2.4),direction:null,snippet:'Customer sensitif harga, tawarkan opsi \u0002akrilik\u0003 3 mm.'},
  {kind:'message',id:id(2704),conversation_id:id(602),phone_norm:'6281234567001',created_at:ago(128),direction:'inbound',snippet:`\u0002Pesan\u0003 ke-5 ${XSS} \u0002akrilik\u0003`},
]});
function longThread602() {
  details[id(602)]={...details[id(602)],messages:Array.from({length:260},(_,i)=>msg(2000+i,i%3?'inbound':'outbound',`Pesan ke-${i+1}`,(260-i)*0.5)),notes:[]};
}
{
  longThread602();
  const fx=triageFixture(), log=[];
  const {ctx,page}=await newContext({width:1280,label:'search-1280'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,features:SEARCH_FEATURES,triage:fx,search:searchHits});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  const searches=()=>log.filter(l=>l.startsWith('SEARCH '));
  check('[search] placeholder mentions message content', (await page.locator('#conversation-search').getAttribute('placeholder')).includes('isi pesan'));
  await page.locator('#conversation-search').type('ak'); await page.waitForTimeout(450);
  check('[search] under 3 letters: no content search', searches().length===0);
  await page.locator('#conversation-search').type('rilik',{delay:30}); await page.waitForTimeout(500);
  check('[search] debounced: one request for the whole word', JSON.stringify(searches())===JSON.stringify(['SEARCH akrilik']));
  const found=page.locator('#conversation-list .wa-found');
  check('[search] "Di isi pesan" lists both hits', (await found.locator('.wa-found-head').textContent())==='Di isi pesan · 2' && await found.locator('.wa-found-row').count()===2);
  check('[search] no name match → only the content section, no empty state', await page.locator('#conversation-list > .wa-row').count()===0 && await page.locator('#conversation-list .empty-state').count()===0);
  check('[search] matched words marked', JSON.stringify(await found.locator('mark').allTextContents())===JSON.stringify(['akrilik','Pesan','akrilik']));
  check('[search] snippet markup stays text (no element, no script)', await page.locator('#conversation-list img').count()===0 && await page.evaluate(()=>window.__xss)===undefined && (await found.locator('.wa-found-row').nth(1).textContent()).includes('<img src=x'));
  check('[search] note hit labelled', (await found.locator('.wa-found-row').nth(0).locator('.wa-pill').textContent())==='Catatan' && (await found.locator('.wa-found-row').nth(0).textContent()).includes('Budi Santoso'));
  await shot(page,'search-results-1280-dark.png');

  // Lompat ke pesan lama: halaman pertama hanya 200 terbaru, "Pesan ke-5" ada di halaman sebelumnya.
  await found.locator('.wa-found-row').nth(1).click(); await page.waitForTimeout(900);
  const target=page.locator(`[data-item-id="${id(2704)}"]`);
  check('[search] jump loads the older page through the before cursor', log.some(l=>l.startsWith('DETAIL before')) && await target.count()===1);
  const inView=await page.evaluate(sel=>{ const el=document.querySelector(sel), t=document.getElementById('wa-thread'); if(!el||!t) return false; const a=el.getBoundingClientRect(), b=t.getBoundingClientRect(); return a.top>=b.top && a.bottom<=b.bottom; },`[data-item-id="${id(2704)}"]`);
  check('[search] jumped message scrolled into view and highlighted', inView && (await target.getAttribute('class')).includes('wa-hit') && (await target.textContent()).includes('Pesan ke-5'));
  await shot(page,'search-jump-1280-dark.png');
  check('[search] results stay after opening a chat', await found.locator('.wa-found-row').count()===2);
  await found.locator('.wa-found-row').nth(0).click(); await page.waitForTimeout(700);
  check('[search] note hit opens its chat and highlights the note', (await page.locator('.wa-chat-head').textContent()).includes('Budi Santoso') && (await page.locator(`[data-item-id="${id(801)}"]`).getAttribute('class')).includes('wa-hit'));

  // Nama dan isi pesan sekaligus: baris chat dulu, hasil isi pesan di bawahnya.
  await page.locator('#conversation-search').fill('senja'); await page.waitForTimeout(500);
  const order=await page.evaluate(()=>[...document.getElementById('conversation-list').children].map(x=>x.classList.contains('wa-found')?'found':x.classList.contains('wa-row')?'row':'other'));
  check('[search] name matches first, content section last', order[0]==='row' && order.at(-1)==='found' && searches().at(-1)==='SEARCH senja');
  await page.locator('#conversation-search').fill(''); await page.waitForTimeout(400);
  check('[search] clearing the box hides the content section', await page.locator('#conversation-list .wa-found').count()===0);
  await ctx.close();
}
{
  longThread602();
  const fx=triageFixture(), log=[];
  const {ctx,page}=await newContext({width:375,theme:'light',label:'search-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,features:SEARCH_FEATURES,triage:fx,search:searchHits});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.locator('#conversation-search').fill('akrilik'); await page.waitForTimeout(600);
  await shot(page,'search-results-375-light.png',{fullPage:true});
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[search 375] results fit without sideways scroll (${sw})`, sw<=375 && await page.locator('.wa-found-row').count()===2);
  await page.locator('.wa-found-row').nth(1).click(); await page.waitForTimeout(900);
  const box=await page.locator(`[data-item-id="${id(2704)}"]`).boundingBox();
  check('[search 375] chat opens full screen on the jumped message', box && box.y>=0 && box.y+box.height<=812 && await page.locator('body.wa-fullscreen').count()===1);
  await shot(page,'search-jump-375-light.png');
  await page.click('.wa-back'); await page.waitForTimeout(400);
  check('[search 375] back returns to the results', await page.locator('.wa-found-row').count()===2 && (await page.locator('#conversation-search').inputValue())==='akrilik');
  await ctx.close();
}
{
  // Tanpa migrasi: tidak ada permintaan cari; Worker lama/fungsi hilang → available:false.
  const fx=triageFixture(), log=[];
  const {ctx,page}=await newContext({width:1280,label:'search-off'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,features:COLLAB_FEATURES,triage:fx,search:searchHits});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.locator('#conversation-search').fill('akrilik'); await page.waitForTimeout(500);
  check('[search off] no content search before the migration', !log.some(l=>l.startsWith('SEARCH')) && (await page.locator('#conversation-search').getAttribute('placeholder'))==='Cari nama atau nomor' && await page.locator('#conversation-list .empty-state').count()===1);
  await ctx.close();
  const log2=[];
  const second=await newContext({width:1280,label:'search-unavailable'});
  await mockApi(second.page,{permissions:['crm:view','crm:inbox_manage'],log:log2,features:SEARCH_FEATURES,triage:triageFixture(),search:()=>({available:false,terms:['akrilik'],results:[]})});
  await second.page.goto(BASE); await second.page.waitForSelector('#app:not([hidden])'); await second.page.waitForTimeout(500);
  await second.page.locator('#conversation-search').fill('akrilik'); await second.page.waitForTimeout(500);
  await second.page.locator('#conversation-search').fill('neon box'); await second.page.waitForTimeout(500);
  check('[search unavailable] stops asking and shows the plain empty state', log2.filter(l=>l.startsWith('SEARCH')).length===1 && await second.page.locator('#conversation-list .wa-found').count()===0 && await second.page.locator('#conversation-list .empty-state').count()===1);
  await second.ctx.close();
}
// ── Inbox Fase 4: asisten AI ────────────────────────────────────────────────
const AI_FEATURES={...SEARCH_FEATURES,ai:true,ai_key:true};
// Jawaban Worker yang sudah dibentuk (shapeResult/mapExtract); harga = harga katalog.
function aiReplies(b) {
  if(b.text!==undefined && b.text.includes('limit')) return { status:429, body:{ error:'Batas 30 panggilan AI per jam tercapai. Coba lagi nanti.' } };
  const base={ task:b.task, cached:false, fallback:false, served_model:'claude-opus-5-5', truncated:false, run_id:id(1501), created_at:at(0) };
  if(b.task==='ringkas') return { body:{ ...base, cached:b.text===undefined?false:true, result:{ ringkasan:`Pelanggan minta neon box 120x40 ${XSS}`, kebutuhan:['Neon box 120x40 cm','Warna putih hangat'], langkah_berikut:['Kirim mockup sebelum Jumat'] } } };
  if(b.task==='balas') return { body:{ ...base, result:{ balasan:'Halo kak, untuk ukuran 150x50 harganya [harga]. Mockup kami kirim besok ya kak 🙏', dipakai:['harga'], perlu_dicek:['Harga neon box 150x50'] } } };
  return { body:{ ...base, result:{ judul:'Neon box Kopi Senja', tenggat:'2026-10-20', lokasi:'Madiun', total:Math.round(0.96*1200000), items:[
    { product_id:id(1202), name:'Neon box 2 sisi', detail:'neon box · 120×40 cm · 2 sisi', qty:0.96, unit:'m²', unit_price:1200000, pricing_model:'area', panjang:120, lebar:40, from_catalog:true },
    { product_id:null, name:'Pemasangan', detail:'lantai 2', qty:1, unit:'pcs', unit_price:0, pricing_model:null, panjang:null, lebar:null, from_catalog:false } ] } } };
}
const clipboardStub=()=>{ window.__copied=null; Object.defineProperty(navigator,'clipboard',{ configurable:true, value:{ writeText:async(t)=>{ window.__copied=t; } } }); };
{
  // Fitur mati: tanpa tombol di daftar maupun di kepala chat.
  const {ctx,page}=await newContext({width:1280,label:'ai-off'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],features:SEARCH_FEATURES,triage:triageFixture()});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(400);
  check('[ai off] no AI buttons before the switch is on', await page.locator('#ai-paste-btn').isHidden() && await page.locator('[aria-label="Asisten AI"]').count()===0);
  await ctx.close();
}
{
  longThread602();
  const fx=triageFixture(), bodies=[], log=[];
  const {ctx,page}=await newContext({width:1280,label:'ai-1280',init:clipboardStub});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log,bodies,features:AI_FEATURES,triage:fx,ai:aiReplies});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  check('[ai] paste button in the chat list header', await page.locator('#ai-paste-btn').isVisible());
  await page.locator('.wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  await page.click('[aria-label="Asisten AI"]'); await page.waitForTimeout(250);
  check('[ai] chat dialog offers the three tasks', (await page.locator('#dialog-title').textContent())==='Asisten AI' && JSON.stringify(await page.locator('.ai-tasks button').allTextContents())===JSON.stringify(['Ringkas','Draf balasan','Ekstrak pesanan']));
  check('[ai] dialog says the chat goes to Anthropic', (await page.locator('.ai-foot').textContent()).includes('Anthropic'));

  // Ringkas: isi dari model tetap teks; Simpan sebagai catatan = satu POST catatan.
  await page.locator('.ai-tasks button',{hasText:'Ringkas'}).click(); await page.waitForTimeout(30);
  check('[ai] waiting state locks the task buttons', await page.locator('.ai-wait').count()===1 && await page.locator('.ai-tasks button:disabled').count()===3);
  await page.waitForTimeout(400);
  check('[ai] summary rendered as text, model markup never becomes an element', (await page.locator('.ai-summary').textContent()).includes('<img src=x') && await page.locator('#dialog img').count()===0 && await page.evaluate(()=>window.__xss)===undefined);
  check('[ai] summary lists shown', await page.locator('.ai-list li').count()===3);
  check('[ai] request carries the chat id, not text', bodies.some(b=>b.path==='/crm/ai'&&b.body.task==='ringkas'&&b.body.conversation_id===id(602)&&!('text' in b.body)));
  await shot(page,'ai-summary-1280-dark.png');
  bodies.length=0; await page.locator('.ai-actions button',{hasText:'Simpan sebagai catatan'}).click(); await page.waitForTimeout(600);
  const note=bodies.find(b=>b.path===`/crm/conversations/${id(602)}/notes`);
  check('[ai] save summary → one internal note', note && note.body.body.startsWith('Ringkasan AI: Pelanggan minta neon box') && note.body.body.includes('\n- Kirim mockup sebelum Jumat') && bodies.filter(b=>b.path.endsWith('/notes')).length===1);

  // Draf balasan: hanya Salin selama WA belum tersambung.
  await page.click('[aria-label="Asisten AI"]'); await page.waitForTimeout(200);
  await page.locator('.ai-tasks button',{hasText:'Draf balasan'}).click(); await page.waitForTimeout(500);
  check('[ai] reply draft editable, gaps flagged', (await page.locator('.ai-draft').inputValue()).includes('[harga]') && (await page.locator('.ai-out .warning').textContent()).includes('Cek dulu') && (await page.locator('.ai-out').textContent()).includes('/harga'));
  check('[ai] no "insert into reply" while WhatsApp is disconnected', await page.locator('.ai-actions button',{hasText:'Masukkan'}).count()===0);
  await page.locator('.ai-draft').fill('Halo kak, disunting CS'); await page.locator('.ai-actions button',{hasText:'Salin'}).click(); await page.waitForTimeout(150);
  check('[ai] copy takes the edited draft', await page.evaluate(()=>window.__copied)==='Halo kak, disunting CS');

  // Ekstrak → peluang → draft order berisi item dengan harga katalog.
  await page.locator('.ai-tasks button',{hasText:'Ekstrak pesanan'}).click(); await page.waitForTimeout(500);
  check('[ai] extracted items: catalog vs custom, catalog total', await page.locator('.ai-item').count()===2 && (await page.locator('.ai-item').nth(1).textContent()).includes('Kustom') && (await page.locator('.ai-total').textContent()).includes('1.152.000'));
  await shot(page,'ai-extract-1280-dark.png');
  await page.locator('.ai-actions button',{hasText:'Buat peluang + draft order'}).click(); await page.waitForTimeout(600);
  check('[ai] opportunity dialog prefilled from the extraction', (await page.locator('#dialog-title').textContent()).includes('Buat peluang') && (await page.locator('#dialog-body input >> nth=1').inputValue())==='Neon box Kopi Senja' && (await page.locator('#dialog-body input[type=number]').first().inputValue())==='1152000' && (await page.locator('#dialog-body select').first().inputValue())==='6281234567001');
  await page.click('#dialog-actions button:has-text("Buat peluang")'); await page.waitForTimeout(700);
  check('[ai] next step mentions the prepared items', (await page.locator('#dialog-body').textContent()).includes('2 item dari asisten AI'));
  await page.click('#dialog-actions button:has-text("Lanjut buat draft order")'); await page.waitForTimeout(700);
  const firstPrice=await page.locator('.quote-item').first().locator('input[type=number]').last().inputValue();
  check('[ai] draft order starts with the extracted items at catalog prices', await page.locator('.quote-item').count()===2 && firstPrice==='1200000' && (await page.locator('.quote-item').first().locator('input').first().inputValue()).startsWith('Neon box 2 sisi — '));
  await shot(page,'ai-draft-order-1280-dark.png');
  await page.click('#dialog-actions button:has-text("Batal")'); await page.waitForTimeout(200);

  // Tempel percakapan dari kepala daftar.
  await page.click('#ai-paste-btn'); await page.waitForTimeout(200);
  check('[ai] paste dialog has the text box', (await page.locator('#dialog-title').textContent()).includes('tempel percakapan') && await page.locator('#dialog-body textarea').count()===1);
  log.length=0; await page.locator('.ai-tasks button',{hasText:'Ringkas'}).click(); await page.waitForTimeout(200);
  check('[ai] empty paste is refused locally (no paid call)', (await page.locator('.ai-result .warning').textContent()).includes('Tempel percakapannya dulu') && !log.some(l=>l.startsWith('AI ')));
  await page.locator('#dialog-body textarea').fill('Pelanggan: kak saya mau neon box 120x40\nTim: siap kak');
  await page.locator('.ai-tasks button',{hasText:'Ringkas'}).click(); await page.waitForTimeout(500);
  check('[ai] pasted text sent as text; cached answer marked', log.includes('AI ringkas paste') && (await page.locator('.ai-meta').textContent()).includes('Dari cache'));
  await page.locator('#dialog-body textarea').fill('Pelanggan: test limit kak, tolong dibantu ya');
  await page.locator('.ai-tasks button',{hasText:'Ringkas'}).click(); await page.waitForTimeout(500);
  check('[ai] limit error shown in the dialog', (await page.locator('.ai-result .warning').textContent()).includes('Batas 30 panggilan'));
  await page.click('#dialog-actions button:has-text("Tutup")');
  await ctx.close();
}
{
  // 375 px: hasil ekstraksi tanpa scroll samping.
  const fx=triageFixture();
  const {ctx,page}=await newContext({width:375,theme:'light',label:'ai-375'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:pipeline_manage'],log:[],features:AI_FEATURES,triage:fx,ai:aiReplies});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.click('#ai-paste-btn'); await page.waitForTimeout(250);
  await page.locator('#dialog-body textarea').fill('Pelanggan: mau neon box 120x40 dua sisi, dipasang lantai 2 ya kak');
  await page.locator('.ai-tasks button',{hasText:'Ekstrak pesanan'}).click(); await page.waitForTimeout(500);
  await shot(page,'ai-extract-375-light.png');
  const sw=await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.querySelector('#dialog')?.scrollWidth||0));
  check(`[ai 375] extraction fits without sideways scroll (${sw})`, sw<=375 && await page.locator('.ai-item').count()===2);
  await ctx.close();
}
{
  // Pengaturan Inbox (admin): saklar + batas harian + pemakaian; tanpa kunci → peringatan.
  const fx=triageFixture(), bodies=[];
  fx.settings={...fx.settings, policy:{...fx.settings.policy, ai_enabled:false, ai_daily_limit:100}, ai_key:false, ai_usage:{ today_calls:3, today_cost_usd:0.21, month_calls:40, month_cost_usd:2.8 }};
  const {ctx,page}=await newContext({width:1280,label:'ai-settings'});
  await mockApi(page,{permissions:['all'],log:[],bodies,features:{...SEARCH_FEATURES,ai:false,ai_key:false},triage:fx,role:'admin'});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.click('#inbox-settings-btn'); await page.waitForTimeout(400);
  const txt=await page.locator('#dialog-body').textContent();
  check('[ai settings] section shows usage and the missing-key warning', txt.includes('Asisten AI') && txt.includes('Hari ini 3 panggilan') && txt.includes('CRM_ANTHROPIC_API_KEY'));
  await page.locator('#dialog-body label.check-field',{hasText:'Asisten AI (Claude)'}).locator('input').check();
  await page.locator('#dialog-body label.field',{hasText:'Batas panggilan per hari'}).locator('input').fill('40');
  await page.click('#dialog-actions button:has-text("Simpan")'); await page.waitForTimeout(700);
  const saved=bodies.find(b=>b.path==='/crm/settings'&&b.method==='PATCH');
  check('[ai settings] switch + daily limit saved', saved && saved.body.ai_enabled===true && saved.body.ai_daily_limit===40);
  await ctx.close();
}
{
  // Desktop: menu & daftar chat bisa diciutkan sendiri-sendiri, diingat sesudah muat ulang.
  const {page,ctx}=await open(1280,'light');
  const width=sel=>page.locator(sel).evaluate(el=>Math.round(el.getBoundingClientRect().width));
  const chatBefore=await width('#conversation-detail');
  await page.click('#nav-collapse'); await page.waitForTimeout(350);
  check(`[ciut] menu jadi deretan ikon 64px, daftar chat tetap tampil (${await width('#sidebar')})`, await width('#sidebar')===64 && await page.locator('#wa-list').isVisible());
  check('[ciut] label menu tetap jadi nama tombol; tombol berubah "Lebarkan menu"', (await page.getByRole('button',{name:'Pipeline',exact:true}).count())===1 && await page.locator('#nav-collapse').getAttribute('aria-expanded')==='false' && (await page.locator('#nav-collapse .nav-label').textContent())==='Lebarkan menu');
  await page.hover('.nav-item[data-page="pipeline"]');
  check('[ciut] tooltip nama menu saat disorot', await page.locator('.nav-item[data-page="pipeline"]').getAttribute('title')==='Pipeline');
  await page.click('.nav-item[data-page="pipeline"]'); await page.waitForTimeout(350);
  check('[ciut] menu ikon tetap bisa pindah halaman', await page.locator('#page-pipeline').isVisible());
  await page.click('.nav-item[data-page="inbox"]'); await page.waitForTimeout(350);
  const unreadRows=await page.$$eval('#conversation-list .wa-row .wa-unread',els=>els.reduce((n,e)=>n+(Number(e.textContent)||0),0));
  await page.click('#wa-list-collapse'); await page.waitForTimeout(250);
  const chatAfter=await width('#conversation-detail');
  check(`[ciut] daftar chat jadi rel 52px, percakapan melebar (${chatBefore} → ${chatAfter})`, !(await page.locator('#wa-list').isVisible()) && await width('#wa-rail')===52 && chatAfter>chatBefore+400);
  check('[ciut] fokus pindah ke tombol buka di rel', await page.evaluate(()=>document.activeElement?.id)==='wa-list-expand');
  const railTxt=await page.locator('#wa-rail-unread').textContent(), railLabel=await page.locator('#wa-list-expand').getAttribute('aria-label');
  check(`[ciut] rel menunjukkan jumlah belum dibaca (${railTxt})`, unreadRows>0 && railTxt===String(unreadRows) && railLabel.includes(`${unreadRows} pesan belum dibaca`));
  // Rel ala Telegram: avatar tiap chat di daftar (urutan sama), badge belum dibaca, klik = buka chat.
  const railChats=page.locator('#wa-rail-chats .wa-rail-chat');
  const railNames=await railChats.evaluateAll(els=>els.map(e=>e.getAttribute('aria-label').split(',')[0]));
  check(`[ciut] rel berisi avatar semua chat di daftar (${railNames.length})`, railNames.length===4 && railNames[0]==='Budi Santoso');
  check('[ciut] badge belum dibaca di avatar rel', await railChats.nth(0).locator('.wa-unread').textContent()==='2' && (await railChats.nth(0).getAttribute('title')).includes('2 pesan belum dibaca'));
  await railChats.nth(1).click(); await page.waitForTimeout(500);
  check('[ciut] klik avatar membuka chat itu dan menyorotnya', (await page.locator('.wa-chat-head').textContent()).includes('Toko Kopi Senja')
    && await railChats.nth(1).getAttribute('aria-current')==='true' && await page.locator('#wa-rail-chats .wa-rail-chat.active').count()===1);
  await shot(page,'ciut-rel-avatar-1280.png');
  await page.keyboard.press('/'); await page.waitForTimeout(200);
  check('[ciut] "/" membuka daftar lagi dan fokus ke cari', await page.locator('#wa-list').isVisible() && await page.evaluate(()=>document.activeElement?.id)==='conversation-search');
  await page.click('#wa-list-collapse'); await page.waitForTimeout(200);
  await page.evaluate(()=>document.activeElement.blur()); await page.keyboard.press('j'); await page.waitForTimeout(500);
  check('[ciut] J tetap membuka chat walau daftar diciutkan', await page.locator('.wa-chat-head').isVisible());
  await page.click('.wa-chat-who'); await page.waitForTimeout(300);
  check('[ciut] info kontak di samping: rel 52px + percakapan + info 340px', await width('#wa-rail')===52 && await width('#conversation-info')===340);
  await shot(page,'ciut-menu-daftar-1280.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(300);
  check('[ciut] dua pilihan diingat sesudah muat ulang', await page.evaluate(()=>document.body.classList.contains('nav-mini') && document.getElementById('wa').classList.contains('list-collapsed')));
  await page.click('#nav-collapse'); await page.click('#wa-list-expand'); await page.waitForTimeout(350);
  check('[ciut] dilebarkan lagi: menu 200px, daftar tampil, tooltip menu dilepas', await width('#sidebar')===200 && await page.locator('#wa-list').isVisible() && await page.locator('.nav-item[data-page="pipeline"]').getAttribute('title')===null);
  await ctx.close();
}
{
  // HP: pilihan ciut dari desktop tidak berlaku — menu tetap laci, daftar chat tetap tampil.
  const {ctx,page}=await newContext({width:375,label:'ciut-375',init:()=>{ try{ localStorage.setItem('crm.navMini','1'); localStorage.setItem('crm.chatListMini','1'); }catch{} }});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[]});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(300);
  check('[ciut 375] daftar chat tampil, rel & tombol ciut tersembunyi', await page.locator('#wa-list').isVisible() && !(await page.locator('#wa-rail').isVisible()) && !(await page.locator('#wa-list-collapse').isVisible()));
  await page.click('#nav-toggle'); await page.waitForTimeout(300);
  check('[ciut 375] laci menu berlabel penuh, tanpa tombol ciutkan', await page.locator('.nav-item[data-page="pipeline"] .nav-label').isVisible() && !(await page.locator('#nav-collapse').isVisible()));
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[ciut 375] tanpa scroll samping (${sw})`, sw<=375);
  await ctx.close();
}
// ── Pilot Kirimi: chat nomor uji dibalas dari Inbox, chat lain tetap catatan ──
{
  const bodies=[], log=[]; let mode='ok', n=0;
  const send=(conv,body,extra={})=>{
    const target=conv||id(601);
    if(mode==='uncertain') { details[target].messages.push(msg(990,'outbound',body,0,'failed')); return {status:502,body:{error:'Hasil kirim Kirimi belum pasti. Cek HP nomor uji sebelum mengirim ulang.'}}; }
    const row={...msg(980+n++,'outbound',body||null,0,'sent'),...(extra.attachment_id?{kind:'media',attachment_id:extra.attachment_id,media_type:'image'}:{})};
    details[target].messages.push(row); return {status:201,body:{...row,conversation_id:target}};
  };
  // Media dari nomor uji (webhook Kirimi → kind media + lampiran tertaut): gambar ber-caption, PDF, stiker.
  details[id(601)].messages.push(
    {id:id(1700),direction:'inbound',kind:'media',body:'Ini contoh logonya',status:'received',created_at:ago(0.12),attachment_id:id(1801),media_type:'image'},
    {id:id(1701),direction:'inbound',kind:'media',body:null,status:'received',created_at:ago(0.11),attachment_id:id(1802),media_type:'document'},
    {id:id(1702),direction:'inbound',kind:'media',body:null,status:'received',created_at:ago(0.1),attachment_id:id(1803),media_type:'sticker'});
  // Nomor yang belum jadi kontak ERP: tampil dengan nama profil WhatsApp-nya (wa_name).
  conversations.push({id:id(605),phone_norm:'6289911122233',wa_name:'Rina Florist',status:'open',assignee_id:null,labels:[],updated_at:ago(0.05),last_body:'Halo kak',last_direction:'inbound',last_status:'received',last_created_at:ago(0.05),unread:1});
  details[id(605)]={conversation:conversations.at(-1),messages:[msg(1750,'inbound','Halo kak',0.05)],notes:[],attachments:[]};
  const {ctx,page}=await newContext({width:1280,label:'kirimi'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:campaign_approve'],log,bodies,role:'admin',send,
    testChannel:{provider:'kirimi_qr',numbers:['6281234567002'],max_text:1200},
    pilot:{provider:'kirimi_qr',ready:true,recipients:['6281234567002','6281234567001'],recipient:'6281234567002'}});
  await page.goto(`${BASE}#inbox?c=${id(601)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  check('[kirimi] badge says test WhatsApp', (await page.locator('#channel-badge').textContent()).includes('WhatsApp uji'));
  check('[kirimi] test-number chat opens in reply mode', await page.locator('.wa-mode.active').textContent()==='Balas' && !(await page.locator('.wa-mode',{hasText:'Balas'}).isDisabled()));
  check('[kirimi] composer says replies go via Kirimi', (await page.locator('.wa-composer-note').textContent()).includes('Kirimi'));
  await page.waitForTimeout(400);
  const captioned=page.locator('#wa-thread .wa-bubble.has-media',{hasText:'Ini contoh logonya'});
  check('[kirimi] image shows inside its bubble with the caption', await captioned.count()===1
    && await captioned.locator('.wa-img').evaluate(img=>img.complete && img.naturalWidth===240));
  check('[kirimi] PDF shows as a named file in its bubble', (await page.locator('#wa-thread .wa-doc').textContent()).includes('penawaran-neon.pdf'));
  check('[kirimi] sticker shows without a bubble background', await page.locator('#wa-thread .wa-bubble.sticker .wa-img').count()===1
    && await page.locator('#wa-thread .wa-bubble.sticker').evaluate(b=>getComputedStyle(b).backgroundColor==='rgba(0, 0, 0, 0)'));
  await captioned.locator('.wa-img').click(); await page.waitForTimeout(250);
  check('[kirimi] clicking an image opens it large', await page.evaluate(()=>document.getElementById('dialog').open) && await page.locator('#dialog-body .media-view img').count()===1);
  await page.click('#dialog-actions button:has-text("Tutup")'); await page.waitForTimeout(150);
  await shot(page,'kirimi-media-1280-dark.png');
  // Emoji: sisipkan di posisi kursor; Escape menutup panel tanpa menutup chat.
  await page.click('.wa-emoji-btn');
  check('[kirimi] emoji panel opens', await page.locator('.wa-emoji').isVisible());
  await page.locator('.wa-emoji button').first().click();
  check('[kirimi] emoji inserted into the reply', (await page.locator('.wa-composer textarea').inputValue()).includes('😊'));
  await page.locator('.wa-composer textarea').press('Escape'); await page.waitForTimeout(150);
  check('[kirimi] Escape closes the emoji panel, chat stays open', !(await page.locator('.wa-emoji').isVisible()) && await page.locator('.wa-chat-head').isVisible());
  await page.locator('.wa-composer textarea').fill('');
  // Lampiran: pilih berkas → pratinjau → kirim dengan keterangan (unggah dulu, lalu kirim attachment_id).
  await page.setInputFiles('.wa-composer input[type=file]',{name:'mockup.png',mimeType:'image/png',buffer:solidPng(120,80,[30,120,200])});
  check('[kirimi] staged attachment previewed before sending', (await page.locator('.wa-staged').textContent()).includes('mockup.png'));
  await page.locator('.wa-composer textarea').fill('Ini mockupnya'); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
  const sentFile=bodies.find(b=>b.path===`/crm/conversations/${id(601)}/send` && b.body.attachment_id);
  check('[kirimi] attachment uploaded, then sent with its caption', log.some(l=>l.startsWith('UPLOAD')) && sentFile?.body.attachment_id===id(1801) && sentFile.body.body==='Ini mockupnya');
  check('[kirimi] preview cleared and the sent image shows in the thread', await page.locator('.wa-staged').count()===0
    && await page.locator('#wa-thread .wa-msg.out .wa-bubble.has-media .wa-img').count()===1);
  await page.locator('.wa-composer textarea').fill('Halo dari CRM'); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const posted=bodies.filter(b=>b.path===`/crm/conversations/${id(601)}/send` && !b.body.attachment_id);
  check('[kirimi] reply posted to /send once', posted.length===1 && posted[0].body.body==='Halo dari CRM');
  check('[kirimi] sent reply shows with a tick; composer cleared', (await page.locator('#wa-thread .wa-text').allTextContents()).at(-1)==='Halo dari CRM'
    && await page.locator('#wa-thread .wa-ticks.sent').count()>=1 && await page.locator('.wa-composer textarea').inputValue()==='');
  mode='uncertain';
  await page.locator('.wa-composer textarea').fill('Pesan ragu'); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  check('[kirimi] uncertain send keeps the text and shows the failed row', await page.locator('.wa-composer textarea').inputValue()==='Pesan ragu'
    && await page.locator('#wa-thread .wa-ticks.failed').count()===1);
  await shot(page,'kirimi-reply-1280-dark.png');
  await page.locator('#conversation-list .wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  check('[kirimi] non-test chat keeps reply disabled', await page.locator('.wa-mode',{hasText:'Balas'}).isDisabled() && await page.locator('.wa-mode.active').textContent()==='Catatan internal');
  mode='ok';
  await page.click('#pilot-send'); await page.waitForTimeout(250);
  check('[kirimi] pilot dialog offers every test number', await page.locator('#dialog-body select option').count()===2);
  await page.locator('#dialog-body textarea').fill('Mulai tes dari CRM');
  await page.click('#dialog-actions button:has-text("Kirim")'); await page.waitForTimeout(900);
  const pilotBody=bodies.find(b=>b.path==='/crm/pilot/send');
  check('[kirimi] pilot message goes to the chosen number', pilotBody?.body.to==='6281234567002' && pilotBody.body.message==='Mulai tes dari CRM');
  check('[kirimi] pilot message opens its chat', (await page.locator('.wa-chat-head').textContent()).includes('Budi Santoso')
    && (await page.locator('#wa-thread .wa-text').allTextContents()).includes('Mulai tes dari CRM'));
  const rina=page.locator('#conversation-list .wa-row',{hasText:'Rina Florist'});
  check('[kirimi] number without ERP contact is listed by its WhatsApp name', await rina.count()===1);
  await rina.click(); await page.waitForTimeout(500);
  check('[kirimi] chat header shows the WhatsApp name with the number', (await page.locator('.wa-chat-head').textContent()).includes('Rina Florist')
    && (await page.locator('.wa-chat-head').textContent()).includes('6289911122233'));
  await ctx.close();
}
// ── Kepala daftar chat dengan SEMUA tombol (admin, triase, AI, pilot Kirimi) ──
// Panel info terbuka = kolom daftar 300–360px. Dulu tombol teks "Kirim pesan uji"
// mendorong kepala daftar (dan kotak cari, Urutkan) melewati batas kolom.
for (const width of [1280,1440,1920]) {
  const fx=triageFixture();
  const {ctx,page}=await newContext({width,label:`kepala-daftar-${width}`});
  await mockApi(page,{permissions:['all'],log:[],features:AI_FEATURES,triage:fx,role:'admin',ai:aiReplies,
    testChannel:{provider:'kirimi_qr',numbers:['6281234567002'],max_text:1200},
    pilot:{provider:'kirimi_qr',ready:true,recipients:['6281234567002'],recipient:'6281234567002'}});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  const spill=()=>page.evaluate(()=>{ const list=document.querySelector('.wa-list').getBoundingClientRect();
    return Math.max(0,...[...document.querySelectorAll('.wa-list-head *')].filter(el=>el.offsetParent&&(!el.closest('.chips')||el.classList.contains('chips')))
      .map(el=>el.getBoundingClientRect().right-list.right)); });
  const visible=await page.evaluate(()=>['pilot-send','ai-paste-btn','quick-replies-btn','inbox-settings-btn','select-mode-btn'].filter(id=>!document.getElementById(id).hidden).length);
  check(`[kepala ${width}] semua tombol tampil (${visible}/5)`, visible===5);
  const closed=await spill();
  await page.click('#conversation-list .wa-row >> nth=0'); await page.waitForTimeout(400);
  await page.click('.wa-chat-who'); await page.waitForTimeout(350);
  const open=await spill();
  check(`[kepala ${width}] isi kepala daftar tetap di dalam kolom (info tertutup ${closed.toFixed(1)}px, terbuka ${open.toFixed(1)}px)`, closed<=0.5 && open<=0.5);
  if(width===1920) await shot(page,'kepala-daftar-info-1920-dark.png');
  if(width===1440) {
    // Inbox = topbar ringkas (tanpa eyebrow), area chat mengisi layar tanpa gulir halaman.
    const bar=()=>page.evaluate(()=>({h:document.querySelector('.topbar').getBoundingClientRect().height,
      eyebrow:getComputedStyle(document.querySelector('.topbar .eyebrow')).display,
      waBottom:document.querySelector('.wa')?.getBoundingClientRect().bottom,vh:innerHeight,scroll:document.documentElement.scrollHeight}));
    const inbox=await bar();
    check(`[kepala inbox] topbar ringkas (${Math.round(inbox.h)}px, eyebrow ${inbox.eyebrow}); chat mengisi layar tanpa gulir`,
      inbox.h<=56 && inbox.eyebrow==='none' && inbox.waBottom<=inbox.vh && inbox.scroll<=inbox.vh+1);
    await shot(page,'inbox-topbar-ringkas-1440-dark.png');
    await goto(page,'pipeline');
    const other=await bar();
    check(`[kepala inbox] halaman lain tetap topbar biasa (${Math.round(other.h)}px, eyebrow ${other.eyebrow})`, other.eyebrow==='block' && other.h>inbox.h);
  }
  await ctx.close();
}
// ── Kanal resmi: nomor kantor (WABA Coexistence lewat Kirimi), jendela 24 jam ──
{
  const bodies=[], log=[];
  const inMin=(m)=>new Date(Date.now()+m*60e3).toISOString();
  // 601 terbuka lama, 602 tutup < 3 jam lagi, 603 sudah lewat 24 jam.
  const replies={
    [id(601)]:{via:'kirimi_waba',open:true,until:inMin(23*60),reason:null},
    [id(602)]:{via:'kirimi_waba',open:true,until:inMin(90),reason:null},
    [id(603)]:{via:'kirimi_waba',open:false,until:ago(96),reason:'Sudah lewat 24 jam sejak pesan terakhir pelanggan. WhatsApp hanya mengizinkan template dari CRM; balas dari WA Business di HP.'},
  };
  details[id(601)].messages.push({id:id(1760),direction:'outbound',kind:'text',body:'Pesan yang ditolak WhatsApp',status:'failed',created_at:ago(0.01),error:'Re-engagement message',error_code:'131047'});
  // File CorelDraw yang dikirim sebagai link unduhan (WhatsApp resmi tidak menerima .cdr).
  details[id(601)].messages.push({id:id(1761),direction:'outbound',kind:'media',body:'File desainnya kak',status:'sent',created_at:ago(0.02),attachment_id:id(1804),media_type:'link'});
  (details[id(601)].attachments||=[]).push({id:id(1804),filename:'desain-neon.cdr',mime_type:'application/octet-stream',byte_size:4194304,created_at:ago(0.02)});
  const send=(conv,body)=>{ const row=msg(1770+bodies.length,'outbound',body,0,'sent'); details[conv].messages.push(row); return {status:201,body:{...row,conversation_id:conv}}; };
  const {ctx,page}=await newContext({width:1280,label:'waba'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage','crm:campaign_manage'],log,bodies,send,
    health:{channel:'connected',provider:'kirimi_waba',can_send:true,campaigns:false,reply:{max_text:4096,max_caption:1024,window_hours:24}},
    reply:(conv)=>replies[conv]||{via:'kirimi_waba',open:false,until:null,reason:'Pelanggan belum pernah menulis ke nomor kantor sejak CRM tersambung. Mulai chat dari WA Business di HP.'}});
  await page.goto(`${BASE}#inbox?c=${id(601)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  const badge=page.locator('#channel-badge');
  check('[waba] badge: WhatsApp kantor terhubung (hijau)', (await badge.textContent()).includes('WhatsApp kantor terhubung') && (await badge.getAttribute('class')).includes('ok'));
  check('[waba] chat inside the window opens in reply mode without a warning', await page.locator('.wa-mode.active').textContent()==='Balas' && await page.locator('.wa-composer-note').count()===0);
  const failedTick=page.locator('#wa-thread .wa-msg',{hasText:'Pesan yang ditolak WhatsApp'}).locator('.wa-ticks.failed');
  check('[waba] a failed message explains why (Meta code translated)', (await failedTick.getAttribute('title')).includes('lewat 24 jam sejak pesan terakhir pelanggan'));
  await page.locator('.wa-composer textarea').fill('Siap kak, kami cek dulu'); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  check('[waba] reply posted to /send', bodies.some(b=>b.path===`/crm/conversations/${id(601)}/send` && b.body.body==='Siap kak, kami cek dulu'));
  const cdrBubble=page.locator('#wa-thread .wa-msg.out',{hasText:'File desainnya kak'}).locator('.wa-doc');
  check('[waba] CorelDraw sent as a link: file name + "link unduhan" in its bubble', (await cdrBubble.textContent()).includes('desain-neon.cdr')
    && (await cdrBubble.textContent()).includes('link unduhan'));
  check('[waba] documents are not downloaded just by opening the chat', !log.includes(`ATTGET ${id(1804)}`));
  await cdrBubble.click(); await page.waitForTimeout(400);
  check('[waba] clicking the file downloads it', log.includes(`ATTGET ${id(1804)}`));
  check('[waba] file picker takes any file', !(await page.locator('.wa-composer input[type=file]').getAttribute('accept')));
  await page.setInputFiles('.wa-composer input[type=file]',{name:'desain-baru.cdr',mimeType:'application/octet-stream',buffer:Buffer.from('RIFF0000CDRvrsn')});
  check('[waba] a .cdr is staged and says it goes as a download link', (await page.locator('.wa-staged').textContent()).includes('link unduhan'));
  await shot(page,'waba-cdr-staged-1280-dark.png');
  await page.locator('.wa-composer textarea').fill('Revisi desain kak'); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  const cdrSent=bodies.find(b=>b.path===`/crm/conversations/${id(601)}/send` && b.body.attachment_id);
  check('[waba] .cdr uploaded, then sent with its caption', log.some(l=>l.startsWith('UPLOAD')) && cdrSent?.body.body==='Revisi desain kak');
  await shot(page,'waba-reply-1280-dark.png');
  await page.locator('#conversation-list .wa-row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(500);
  check('[waba] window closing within 3 hours is announced with its time', /Jendela balas 24 jam tutup (besok )?pukul \d{2}\.\d{2}/.test(await page.locator('.wa-composer-note').textContent()));
  await page.locator('#conversation-list .wa-row',{hasText:'Pecel Bu Darmi'}).click(); await page.waitForTimeout(500);
  const replyBtn=page.locator('.wa-mode',{hasText:'Balas'});
  check('[waba] after 24 hours: reply disabled, composer on internal note', await replyBtn.isDisabled() && await page.locator('.wa-mode.active').textContent()==='Catatan internal');
  check('[waba] after 24 hours: the reason says to reply from the office phone', (await page.locator('.wa-composer-note').textContent()).includes('balas dari WA Business di HP')
    && (await replyBtn.getAttribute('title')).includes('lewat 24 jam'));
  await shot(page,'waba-window-closed-1280-dark.png');
  await goto(page,'campaign'); await page.waitForTimeout(400);
  check('[waba] campaigns stay unsendable even with the office channel live', await page.locator('button',{hasText:'Kirim sekarang'}).count()===0
    && await page.locator('.badge',{hasText:'Kirim campaign belum tersedia'}).count()>0);
  await ctx.close();
}
// ── Desainer di CRM: Inbox & konteks pelanggan tanpa angka penjualan, tanpa Laporan ──
{
  const {ctx,page}=await newContext({width:1280,label:'desainer'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],role:'design',money:false});
  await page.goto(`${BASE}#inbox?c=${id(602)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  // Mock sengaja tetap mengirim angka (Worker yang menyaringnya); UI pun tidak boleh menggambar "Rp".
  const rp=()=>page.evaluate(()=>(document.querySelector('main')||document.body).innerText.match(/Rp\s?\d/g)?.length||0);
  check('[desainer] menu Laporan tersembunyi', await page.locator('.nav-item[data-page="reports"]').isHidden());
  await page.click('.wa-chat-who'); await page.waitForTimeout(500);
  check('[desainer] konteks pelanggan di Inbox: jumlah order tampil, tanpa angka Rp', (await page.locator('#conversation-info').textContent()).includes('Order') && await rp()===0);
  await shot(page,'desainer-inbox-1280-dark.png');
  await goto(page,'contacts'); await page.waitForTimeout(400);
  check('[desainer] daftar kontak tanpa angka Rp', await rp()===0);
  await page.locator('#contact-list .row',{hasText:'Toko Kopi Senja'}).click(); await page.waitForTimeout(600);
  check('[desainer] profil kontak: tanpa Total order/Sudah dibayar/Sisa tagihan, tanpa Rp', await page.locator('#contact-page .stat-label',{hasText:'Sisa tagihan'}).count()===0 && await rp()===0);
  await goto(page,'pipeline'); await page.waitForTimeout(500);
  check('[desainer] Pipeline tanpa nilai peluang', await page.locator('.pipeline-amount').count()===0 && await rp()===0 && /^\d+ peluang/.test(await page.locator('#pipeline-summary').textContent()));
  await page.goto(`${BASE}#reports`); await page.waitForTimeout(700);
  check('[desainer] tautan #reports dialihkan ke Inbox', await page.locator('#page-inbox').isVisible() && !(await page.locator('#page-reports').isVisible()));
  await ctx.close();
}
// ── Foto profil WhatsApp (Whapi): menutupi inisial, rusak = inisial, tidak berkedip saat polling ──
{
  const {ctx,page}=await newContext({width:1280,label:'foto'});
  const log=[];
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,avatars:{'6281234567002':'0123456789abcdef','6281234567005':'fedcba9876543210'}});
  // Tiap <img> foto yang disisipkan dicatat: sudah siap tampil saat masuk DOM atau belum.
  await page.addInitScript(()=>{ window.__fotoBaru=[]; new MutationObserver(list=>{ for(const r of list) for(const n of r.addedNodes) if(n.nodeType===1)
    for(const img of n.matches?.('.wa-avatar-img')?[n]:n.querySelectorAll?.('.wa-avatar-img')||[]) window.__fotoBaru.push(img.complete&&img.naturalWidth>0); })
    .observe(document,{childList:true,subtree:true}); });
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800);
  const row=(name)=>page.locator('#conversation-list .wa-row',{hasText:name});
  const foto=await row('Budi Santoso').locator('.wa-avatar-img').evaluate(img=>({src:img.getAttribute('src'),w:img.naturalWidth,cover:getComputedStyle(img).objectFit,
    size:img.getBoundingClientRect().width===img.parentElement.getBoundingClientRect().width}));
  check(`[foto] chat bernomor berfoto menampilkan foto WhatsApp (${foto.w}px, ${foto.src.slice(0,15)}…)`, foto.w===128 && foto.src.startsWith('data:image/jpeg') && foto.cover==='cover' && foto.size);
  check('[foto] chat tanpa foto tetap inisial', await row('Toko Kopi Senja').locator('.wa-avatar-img').count()===0 && (await row('Toko Kopi Senja').locator('.wa-avatar').textContent())==='TK');
  check('[foto] berkas foto hilang (404) → kembali ke inisial', await row('Pecel Bu Darmi').locator('.wa-avatar-img').count()===0 && (await row('Pecel Bu Darmi').locator('.wa-avatar').textContent())==='RM');
  check('[foto] peta foto dimuat sekali saat buka, bukan tiap polling', log.filter(l=>l==='GET /crm/avatars').length===1);
  // Polling daftar (8 detik) menggambar ulang baris: foto yang sama harus langsung siap, tanpa kedip inisial.
  await page.evaluate(()=>{ window.__fotoBaru=[]; });
  await page.waitForFunction(()=>window.__fotoBaru.length>0,null,{timeout:12000}).catch(()=>{});
  const ulang=await page.evaluate(()=>window.__fotoBaru);
  check(`[foto] digambar ulang oleh polling: foto langsung tampil (${ulang.join(',')})`, ulang.length>0 && ulang.every(Boolean));
  check('[foto] tiap foto diunduh sekali dengan versinya, termasuk yang gagal (tidak diulang tiap polling)', log.filter(l=>l.startsWith('AVATAR')).join('|')==='AVATAR 6281234567002 v=0123456789abcdef|AVATAR 6281234567005 v=fedcba9876543210'
    || log.filter(l=>l.startsWith('AVATAR')).sort().join('|')==='AVATAR 6281234567002 v=0123456789abcdef|AVATAR 6281234567005 v=fedcba9876543210');
  await row('Budi Santoso').click(); await page.waitForTimeout(500);
  check('[foto] kepala chat memakai foto yang sama', await page.locator('.wa-chat-head .wa-avatar-img').count()===1);
  await page.click('#wa-list-collapse'); await page.waitForTimeout(250);
  check('[foto] rel avatar (daftar diciutkan) memakai foto', await page.locator('#wa-rail-chats .wa-rail-chat').first().locator('.wa-avatar-img').count()===1);
  await shot(page,'foto-profil-rel-1280.png');
  await ctx.close();
}
// ── Nomor kantor lewat Dualhook (pengganti Kirimi): kanal resmi yang sama + balasan dari HP ──
{
  details[id(601)].messages.push({id:id(1790),direction:'outbound',kind:'text',body:'Dibalas dari HP kantor',status:'sent',created_at:ago(0.005),via:'wa_app'});
  const {ctx,page}=await newContext({width:1280,label:'dualhook'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log:[],
    health:{channel:'connected',provider:'dualhook',can_send:true,campaigns:false,reply:{max_text:4096,max_caption:1024,window_hours:24}},
    reply:()=>({via:'dualhook',open:true,until:new Date(Date.now()+20*3600e3).toISOString(),reason:null})});
  await page.goto(`${BASE}#inbox?c=${id(601)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  const badge=page.locator('#channel-badge');
  check('[dualhook] badge: WhatsApp kantor terhubung, tooltip menyebut Dualhook', (await badge.textContent()).includes('WhatsApp kantor terhubung') && (await badge.getAttribute('title')).includes('Dualhook'));
  check('[dualhook] chat dalam jendela 24 jam terbuka di mode Balas', await page.locator('.wa-mode.active').textContent()==='Balas');
  const echo=page.locator('#wa-thread .wa-msg.out',{hasText:'Dibalas dari HP kantor'});
  check('[dualhook] balasan yang diketik di HP kantor bertanda "HP"', await echo.locator('.wa-via').textContent()==='HP' && (await echo.locator('.wa-via').getAttribute('title')).includes('HP kantor'));
  check('[dualhook] balasan dari CRM tanpa tanda HP', await page.locator('#wa-thread .wa-msg.out .wa-via').count()===1);
  const accept=await page.evaluate(()=>{ const i=document.querySelector('input[type=file]'); return i?.accept||null; });
  check(`[dualhook] lampiran: file apa pun (yang ditolak WhatsApp jadi link unduhan) — ${accept}`, !accept);
  await shot(page,'dualhook-echo-hp-1280.png');
  await ctx.close();
}
// ── Admin: status nomor kantor (Dualhook) + proses riwayat tersimpan di Pengaturan Inbox ──
{
  const fx=triageFixture(), log=[];
  const replies=[{done:5,failed:0,invalid:0,more:true},{done:2,failed:0,invalid:1,more:false}];
  const {ctx,page}=await newContext({width:1280,label:'dualhook-admin'});
  await mockApi(page,{permissions:['all'],log,features:TRIAGE_FEATURES,triage:fx,role:'admin',
    health:{channel:'connected',provider:'dualhook',can_send:true,campaigns:false,reply:{max_text:4096,max_caption:1024,window_hours:24}},
    channel:{ status:{ inbound_ready:true, send_ready:false, missing:['CRM_DUALHOOK_API_KEY'],
      storage:{ 'pending/history':{count:6,newest:ago(1)}, 'pending/large':{count:1,newest:ago(1)}, 'pending/account_update':{count:2,newest:ago(1)} },
      seen:{ at:ago(0.1), field:'messages', waba_id:'2600000000000001', phone_number_id:'2600000000000002' }, ids_match:true },
      replay:()=>replies.shift()||{done:0,failed:0,invalid:0,more:false} }});
  await page.goto(BASE); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(500);
  await page.click('#inbox-settings-btn'); await page.waitForTimeout(500);
  const body=page.locator('#dialog-body');
  check('[dualhook admin] Pengaturan Inbox shows the office channel section with missing secrets', (await body.textContent()).includes('WhatsApp kantor (Dualhook)') && (await body.locator('.warning').first().textContent()).includes('CRM_DUALHOOK_API_KEY'));
  check('[dualhook admin] only importable stores are listed', (await body.locator('.channel-store').textContent())==='Riwayat chat: 6 · Riwayat (potongan besar): 1');
  await shot(page,'dualhook-admin-settings-1280-dark.png');
  await body.getByRole('button',{name:'Proses yang tersimpan'}).click(); await page.waitForTimeout(700);
  check('[dualhook admin] "Proses yang tersimpan" repeats until done and reports the total', log.filter(l=>l==='REPLAY').length===2 && (await body.locator('.channel-store').textContent())==='Selesai: 7 diproses, 1 dilewati.');
  await ctx.close();
}
// ── Template WhatsApp untuk chat di luar jendela 24 jam (bentuk respons = Worker wa-templates.js) ──
{
  const TPL_COST={currency:'IDR',marketing:586,utility:357,as_of:'2026-07',note:'Perkiraan tarif Meta per pesan terkirim, belum PPN. Tagihan resmi di Meta Business Suite.'};
  const LANJUT={id:id(1901),name:'lanjut_pesanan',wa_name:'lanjut_pesanan',language:'id',category:'utility',sendable:true,why:null,
    header:'Pesanan {{1}}',body:'Halo {{1}}, pesanan {{2}} sudah siap diambil di toko.',footer:'Lacos Indonesia',buttons:['Lihat order','Terima kasih'],
    params:[{key:'header.1',label:'Judul {{1}}',example:'INV-20261113-001',max:60},{key:'body.1',label:'Isi {{1}}',example:'Budi',max:1024},
      {key:'body.2',label:'Isi {{2}}',example:'INV-20261113-001',max:1024},{key:'button.0',label:'Akhiran link tombol “Lihat order”',example:'abc123',max:2000,prefix:'https://lacosindonesia.com/o/'}]};
  const PROMO={id:id(1902),name:'promo_akhir_tahun',wa_name:'promo_akhir_tahun',language:'id',category:'marketing',sendable:false,
    why:'Template marketing hanya untuk kontak yang setuju menerima promosi (opt-in).',header:'',body:'Diskon akhir tahun 10% untuk neon box.',footer:'',buttons:[],params:[]};
  const SAPA={id:id(1903),name:'sapa_kembali',wa_name:'sapa_kembali',language:'id',category:'utility',sendable:true,why:null,header:'',
    body:'Halo {{nama}}, kami lanjutkan pertanyaan Anda soal {{produk}} ya.',footer:'',buttons:[],
    params:[{key:'body.nama',label:'nama',example:'Budi',max:1024},{key:'body.produk',label:'produk',example:'neon box',max:1024}]};
  const list=(templates,mode='on')=>({mode,cost:TPL_COST,synced_at:ago(0.1),sync_error:null,allow:{marketing:false,utility:true},window:{open:false,until:ago(96),blocks:false},templates});
  const closed={via:'dualhook',open:false,until:ago(96),reason:'Sudah lewat 24 jam sejak pesan terakhir pelanggan. WhatsApp hanya mengizinkan template dari CRM; balas dari WA Business di HP.'};
  const health=(mode,numbers)=>({channel:'connected',provider:'dualhook',can_send:true,campaigns:false,reply:{max_text:4096,max_caption:1024,window_hours:24},
    templates:{mode,cost:TPL_COST,...(numbers?{numbers}:{})}});
  const bodies=[], log=[];
  const send=(conv,b)=>{ const row={id:id(1950),direction:'outbound',kind:'template',body:'Pesanan INV-7\n\nHalo Sari, pesanan INV-7 sudah siap diambil di toko.\n\nLacos Indonesia',status:'sent',created_at:new Date().toISOString()};
    details[conv].messages.push(row); return {status:201,body:{...row,conversation_id:conv}}; };
  const {ctx,page}=await newContext({width:1280,label:'template'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,bodies,features:{inbox_reads:true,quick_replies:true,opportunity_details:true,quotes:true,wa_templates:true},
    health:health('on'),reply:()=>closed,tpl:{list:()=>list([LANJUT,PROMO,SAPA]),send}});
  await page.goto(`${BASE}#inbox?c=${id(603)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  const cta=page.locator('#wa-template-btn');
  check('[template] outside 24h: "Kirim template" replaces the dead end', await cta.isVisible() && (await cta.textContent()).trim()==='Kirim template');
  check('[template] the free alternative (WA Business on the office phone) is still offered', (await page.locator('.wa-template-cta').textContent()).includes('Atau balas dari WA Business di HP kantor'));
  check('[template] free-form reply stays disabled', await page.locator('.wa-mode',{hasText:'Balas'}).isDisabled());
  await shot(page,'template-cta-1280.png');
  await cta.click(); await page.waitForTimeout(400);
  const items=page.locator('#dialog-body .tpl-item');
  check('[template] picker lists the approved templates with their category', await items.count()===3 && (await items.first().textContent()).includes('Utilitas'));
  const promo=items.filter({hasText:'promo akhir tahun'});
  check('[template] marketing without opt-in is shown but disabled, with the reason', await promo.isDisabled() && (await promo.textContent()).includes('opt-in'));
  await items.filter({hasText:'lanjut pesanan'}).click(); await page.waitForTimeout(200);
  const inputs=page.locator('#dialog-body input[data-param]');
  check('[template] one field per variable (header, body ×2, URL button)', await inputs.count()===4);
  check('[template] send disabled until every variable is filled', await page.locator('#tpl-send').isDisabled());
  const cost=await page.locator('#dialog-body .tpl-cost').textContent();
  check(`[template] cost warning with the per-message estimate (${cost.slice(0,60)}…)`, /Berbayar: template utilitas ± Rp\s?357 per pesan terkirim/.test(cost));
  for (const [k,v] of [['header.1','INV-7'],['body.1','Sari'],['body.2','INV-7'],['button.0','x9']]) await page.fill(`#dialog-body input[data-param="${k}"]`,v);
  const preview=page.locator('#dialog-body .tpl-preview');
  check('[template] live preview shows exactly what the customer gets', (await preview.locator('.tpl-preview-head').textContent())==='Pesanan INV-7'
    && (await preview.locator('.tpl-preview-body').textContent())==='Halo Sari, pesanan INV-7 sudah siap diambil di toko.'
    && (await preview.textContent()).includes('Lihat order'));
  await shot(page,'template-dialog-1280.png');
  await page.click('#tpl-send'); await page.waitForTimeout(600);
  const sent=bodies.find(b=>b.path===`/crm/conversations/${id(603)}/template`);
  check('[template] POSTs the template id and the variables', JSON.stringify(sent?.body)===JSON.stringify({template_id:id(1901),params:{'header.1':'INV-7','body.1':'Sari','body.2':'INV-7','button.0':'x9'}}));
  check('[template] dialog closes and the message appears labelled "Template"', !(await page.locator('#dialog').evaluate(d=>d.open))
    && await page.locator('#wa-thread .wa-msg.out',{hasText:'Halo Sari'}).locator('.wa-via').textContent()==='Template');
  await shot(page,'template-sent-1280.png');
  await ctx.close();
}
// ── Template mode uji (nomor tim saja) di HP + daftar kosong ──
{
  const log=[];
  const {ctx,page}=await newContext({width:375,label:'template-uji'});
  await mockApi(page,{permissions:['crm:view','crm:inbox_manage'],log,features:{inbox_reads:true,quick_replies:true,opportunity_details:true,quotes:true,wa_templates:true},
    health:{channel:'connected',provider:'dualhook',can_send:true,campaigns:false,reply:{max_text:4096,max_caption:1024,window_hours:24},
      templates:{mode:'test',numbers:['6281234567005'],cost:{currency:'IDR',marketing:586,utility:357}}},
    reply:()=>({via:'dualhook',open:false,until:ago(96),reason:'Sudah lewat 24 jam sejak pesan terakhir pelanggan.'}),
    tpl:{list:()=>({mode:'test',cost:{},synced_at:null,sync_error:null,allow:{marketing:false,utility:true},window:{open:false,until:null,blocks:false},templates:[]}),send:()=>({status:500,body:{}})}});
  await page.goto(`${BASE}#inbox?c=${id(603)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  check('[template uji] the team test number gets "Kirim template (uji)"', await page.locator('#wa-template-btn').count()===1
    && (await page.locator('#wa-template-btn').textContent()).trim()==='Kirim template (uji)');
  await page.click('#wa-template-btn'); await page.waitForTimeout(400);
  check('[template uji] no approved template yet: says where to submit one', (await page.locator('#dialog-body').textContent()).includes('Belum ada template yang disetujui Meta')
    && (await page.locator('#dialog-body').textContent()).includes('Dualhook'));
  await page.locator('#dialog-body button',{hasText:'Muat ulang dari WhatsApp'}).click(); await page.waitForTimeout(400);
  check('[template uji] "Muat ulang dari WhatsApp" asks the Worker to re-sync', log.includes('TPL LIST refresh'));
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);
  check(`[template uji] no horizontal scroll at 375 with the dialog open (${sw})`, sw<=375);
  await shot(page,'template-uji-375.png');
  await page.goto('about:blank'); await page.goto(`${BASE}#inbox?c=${id(601)}`); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(700);
  check('[template uji] a customer chat gets no template button in test mode', await page.locator('#wa-template-btn').count()===0
    && (await page.locator('.wa-composer-note').textContent()).includes('Sudah lewat 24 jam'));
  await ctx.close();
}
await browser.close();
console.log(checks.join('\n'));
console.log(errors.length?`CONSOLE ERRORS:\n${errors.join('\n')}`:'no console errors');
const failed=checks.filter(c=>c.startsWith('FAIL')).length;
console.log(`\n${checks.length-failed}/${checks.length} lolos${errors.length?`, ${errors.length} error console`:''}`);
process.exitCode=failed||errors.length?1:0;
