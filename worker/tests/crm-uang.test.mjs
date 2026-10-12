// Angka penjualan di CRM hanya untuk izin penjualan/keuangan — aturan yang sama dengan uang
// order ERP. Desainer yang membantu di Inbox (crm:view + crm:inbox_manage) menerima kontak,
// peluang, dan order tanpa angkanya; Laporan ditolak. Data sintetis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrmHandler } from '../modules/crm/handler.js';

const USER_ID='11111111-1111-4111-8111-111111111111';
const CUSTOMER='abababab-abab-4bab-8bab-abababababab';
const OPP_ID='99999999-9999-4999-8999-999999999999';
const ORDER_ID='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const DESAINER=['crm:view','crm:inbox_manage'];
const helpers={ok:(body)=>({status:200,body}),err:(message,status)=>({status,body:{error:message}}),respond:(body,status)=>({status,body})};
const request=(path,method='GET',body)=>new Request(`https://api.lacosindonesia.com${path}`,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
const ago=(d)=>new Date(Date.now()-d*864e5).toISOString();

function crm(permissions, extra=()=>null) {
  const writes=[];
  const sbFetch=async(_env,path,options={})=>{
    if(options.method && options.method!=='GET') writes.push({path,body:options.body?JSON.parse(options.body):null});
    if(path.startsWith(`/app_users?id=eq.${USER_ID}`)) return {ok:true,data:[{id:USER_ID,active:true,role:'design',roles:{kind:'design',nama:'Designer',permissions}}]};
    const hit=extra(path,options); if(hit) return {ok:true,data:hit};
    if(path.startsWith('/customers?')) return {ok:true,data:[{id:CUSTOMER,nama:'Toko Senja',telepon:'081200000001'}]};
    if(path.startsWith('/leads?')||path.startsWith('/crm_marketing_consents?')) return {ok:true,data:[]};
    if(path.startsWith('/orders?')) return {ok:true,data:[
      {id:ORDER_ID,customer_id:CUSTOMER,nomor_order:'INV-1',status:'done',created_at:ago(40),diskon:0,diskon_flat:0},
      {id:'o2',customer_id:CUSTOMER,nomor_order:'INV-2',status:'in_production',created_at:ago(5),diskon:0,diskon_flat:0}]};
    if(path.startsWith('/order_items?')&&path.includes('select=order_id')) return {ok:true,data:[{order_id:ORDER_ID,qty:2,harga_satuan:1000000},{order_id:'o2',qty:1,harga_satuan:500000}]};
    if(path.startsWith('/order_items?')) return {ok:true,data:[{id:'i1',tipe:'produk',nama:'Neon',qty:2,harga_satuan:1000000,satuan:'pcs'}]};
    if(path.startsWith('/order_payments?')) return {ok:true,data:[{order_id:ORDER_ID,nominal:2000000},{order_id:'o2',nominal:100000}]};
    if(path.startsWith('/order_documents?')) return {ok:true,data:[{doc_number:'SPH-INV-1-V1',version:1}]};
    if(path.startsWith('/crm_opportunities?')) return {ok:true,data:[{id:OPP_ID,title:'Neon box',stage:'quote',amount_estimate:4500000,order_id:ORDER_ID,phone_norm:'6281200000001',erp_order:{status:'negotiation',nomor_order:'INV-1'}}]};
    if(path.startsWith('/crm_audit?entity_type=eq.opportunity')) return {ok:true,data:[{id:1,action:'erp_order_created',details:{nomor_order:'INV-1',total:2000000,items:1}},{id:2,action:'opportunity_updated',details:{amount_estimate:4500000,title:'Neon box'}}]};
    return {ok:true,data:[]};
  };
  const handler=createCrmHandler({sbFetch,...helpers});
  return { run:(req)=>handler(req,{},'',{userId:USER_ID,role:'design',permissions,nama:'D'}), writes };
}
const money=/lifetime_total|outstanding|"paid"|"total"|amount_estimate|harga_satuan|SPH-/;

test('designer sees the customer profile, opportunities and orders without any money',async()=>{
  const r=await crm(DESAINER).run(request('/crm/contacts/6281200000001'));
  assert.equal(r.status,200);
  assert.deepEqual(r.body.orders.map(o=>o.nomor_order).sort(),['INV-1','INV-2']);
  assert.equal(r.body.value.orders,2);
  assert.equal(r.body.value.repeat,true);
  assert.doesNotMatch(JSON.stringify(r.body),money);
  const sales=await crm(['crm:view','penjualan']).run(request('/crm/contacts/6281200000001'));
  assert.equal(sales.body.value.lifetime_total,2500000);
  assert.equal(sales.body.opportunities[0].amount_estimate,4500000);
});

test('contact list value segments hide money and rank by order count instead',async()=>{
  const r=await crm(DESAINER).run(request('/crm/contacts?with=value&segment=repeat'));
  assert.equal(r.status,200);
  assert.equal(r.body[0].value.orders,2);
  assert.doesNotMatch(JSON.stringify(r.body),money);
});

test('pipeline, activity and the ERP order view carry no amounts, prices or SPH',async()=>{
  const {run}=crm(DESAINER);
  const list=await run(request('/crm/opportunities'));
  assert.equal(list.body[0].title,'Neon box');
  assert.equal('amount_estimate' in list.body[0],false);
  const activity=await run(request(`/crm/opportunities/${OPP_ID}/activity`));
  assert.deepEqual(activity.body.map(a=>a.details),[{nomor_order:'INV-1',items:1},{title:'Neon box'}]);
  const order=await run(request(`/crm/opportunities/${OPP_ID}/erp-order`));
  assert.equal(order.body.order.nomor_order,'INV-1');
  assert.deepEqual(order.body.items,[{id:'i1',tipe:'produk',nama:'Neon',qty:2,satuan:'pcs'}]);
  assert.deepEqual(order.body.documents,[]);
  assert.doesNotMatch(JSON.stringify([list.body,activity.body,order.body]),money);
});

test('reports are refused; quotes cannot be priced; a hidden amount is never overwritten',async()=>{
  const pipeline=['crm:view','crm:inbox_manage','crm:pipeline_manage'];
  const {run,writes}=crm(pipeline);
  assert.equal((await run(request('/crm/reports?days=30'))).status,403);
  assert.equal((await run(request(`/crm/opportunities/${OPP_ID}/erp-order`,'POST',{items:[{name:'X',qty:1,unit:'pcs',unit_price:1}]}))).status,403);
  const only=await run(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{amount_estimate:0}));
  assert.equal(only.status,422);   // satu-satunya perubahan diabaikan → tidak ada perubahan
  await run(request(`/crm/opportunities/${OPP_ID}`,'PATCH',{title:'Neon box 2 sisi',amount_estimate:0}));
  const patch=writes.find(w=>w.path===`/crm_opportunities?id=eq.${OPP_ID}`);
  assert.equal(patch.body.title,'Neon box 2 sisi');
  assert.equal('amount_estimate' in patch.body,false);
  assert.equal(writes.some(w=>w.path.startsWith('/orders')),false);
});

test('any sales or finance key — or payables:view, which implies finance in ERP — shows the money',async()=>{
  for (const perms of [['crm:view','penjualan:view'],['crm:view','keuangan'],['crm:view','payables:view'],['all']]) {
    const r=await crm(perms).run(request(`/crm/opportunities/${OPP_ID}/erp-order`));
    assert.equal(r.body.order.total,2000000,perms.join(','));   // 2 × 1.000.000, item order INV-1
    assert.equal(r.body.documents.length,1,perms.join(','));
  }
});
