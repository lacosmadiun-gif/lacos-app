import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';

// Aturan: order tidak bisa dikonfirmasi tanpa nomor WhatsApp pelanggan, dan nomor
// yang diketik di order mengisi master pelanggan yang masih kosong.
const ORDER='0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a';
const CUST='0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b';
const helpers={ ok:(body)=>({status:200,body}), err:(message,status)=>({status,body:{error:message}}), respond:(body,status)=>({status,body}) };
const stubs={ syncTrelloByOrderStatus:async()=>({}), trelloRenameCard:async()=>({}), trelloDeleteCard:async()=>({}), ensureTrelloCard:async()=>({}) };

function setup({ order={}, customer=null }={}) {
  const writes=[], reads=[];
  const row={ id:ORDER, status:'draft', order_type:'design_prod', nomor_order:'LCS-1', customer_nama:'Toko', customer_id:customer?CUST:null, customer_telp:null, trello_card_id:'t1', ...order };
  const sbFetch=async(_env,path,options={})=>{
    const method=options.method||'GET';
    if(method!=='GET'){ writes.push({path,method,body:options.body?JSON.parse(options.body):null}); }
    else reads.push(path);
    if(path.startsWith('/orders?id=eq.')&&method==='PATCH') return { ok:true, data:[{ ...row, ...JSON.parse(options.body) }] };
    if(path.startsWith('/orders?id=eq.')) return { ok:true, data:[row] };
    if(path.startsWith('/order_items?')) return { ok:true, data:[{ id:'i1' }] };
    if(path.startsWith('/customers?id=eq.')&&method==='GET') return { ok:true, data:customer?[customer]:[] };
    if(path==='/orders'&&method==='POST') return { ok:true, data:[{ id:ORDER, ...JSON.parse(options.body) }] };
    return { ok:true, data:[] };
  };
  const handler=createOrdersCoreHandler({ sbFetch, ...helpers, ...stubs });
  const call=(method,body,id=ORDER)=>handler(new Request(`https://api.test/orders${id?`/${id}`:''}`,{ method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }),{},'',id,{ userId:'u1', nama:'CS' },{ waitUntil(){} });
  return { call, writes, reads };
}
const orderPatch=(writes)=>writes.find(w=>w.method==='PATCH'&&w.path===`/orders?id=eq.${ORDER}`);

test('confirm without any WhatsApp number is refused (Produksi and Direct)',async()=>{
  for (const order_type of ['design_prod','direct']) {
    const { call, writes }=setup({ order:{ order_type }, customer:{ telepon:'' } });
    const r=await call('PUT',{ status:'confirmed' });
    assert.equal(r.status,422,order_type);
    assert.match(r.body.error,/nomor WhatsApp/);
    assert.equal(orderPatch(writes),undefined,'order is untouched');
  }
});

test('number only in the customer master is enough and is copied to the order',async()=>{
  const { call, writes }=setup({ customer:{ telepon:'0812 3456 7890' } });
  const r=await call('PUT',{ status:'confirmed' });
  assert.equal(r.status,200);
  assert.equal(orderPatch(writes).body.customer_telp,'0812 3456 7890');
});

test('number already on the order passes without reading the customer',async()=>{
  const { call, reads }=setup({ order:{ customer_telp:'+62 812-3456-7890' }, customer:{ telepon:null } });
  const r=await call('PUT',{ status:'confirmed' });
  assert.equal(r.status,200);
  assert.ok(!reads.some(p=>p.startsWith('/customers?')));
});

test('an invalid number does not count',async()=>{
  const { call }=setup({ order:{ customer_telp:'-' }, customer:{ telepon:'12345' } });
  assert.equal((await call('PUT',{ status:'confirmed' })).status,422);
});

test('number typed on the order fills a blank customer master, never overwrites',async()=>{
  const { call, writes }=setup({ customer:{ telepon:null } });
  const r=await call('PUT',{ customer_telp:'0812-3456-7890' });
  assert.equal(r.status,200);
  const wb=writes.find(w=>w.path.startsWith('/customers?'));
  assert.equal(wb.path,`/customers?id=eq.${CUST}&or=(telepon.is.null,telepon.eq.)`,'only when blank');
  assert.deepEqual(wb.body,{ telepon:'6281234567890' });
  const none=setup({ customer:{ telepon:null } });
  await none.call('PUT',{ customer_telp:'bukan nomor' });
  assert.ok(!none.writes.some(w=>w.path.startsWith('/customers?')),'invalid numbers are not written back');
});

test('creating an order already past the quote stage needs a number; drafts do not',async()=>{
  const { call }=setup();
  assert.equal((await call('POST',{ status:'confirmed', customer_id:null },null)).status,422);
  assert.equal((await call('POST',{ status:'confirmed', customer_telp:'081234567890' },null)).status,201);
  assert.equal((await call('POST',{ status:'draft' },null)).status,201);
});
