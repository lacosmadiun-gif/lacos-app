import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsPatch, SETTINGS_WRITABLE } from '../modules/settings-guard.js';

const current = { id:1, margin:30, margin1:20, margin2:25, margin3:30, pembulatan:1000, neon_font_divisors:{ Arial:1.2 },
  hero_video_url:null, hero_video_mobile_url:null, hero_poster_url:null, ppn_rate:12, hpp_method:'perpetual', hpp_periodic_since:null,
  crm_policy:{ sla_minutes:15 }, overtime_rate_per_hour:25000, attendance_grace_minutes:5, calc_box_params:{ cutting_rate:4000 } };
const as = (...perms) => (perm) => perms.includes('all') || perms.includes(perm);

test('each UI writer keeps working with its own permission',()=>{
  assert.deepEqual(settingsPatch({ margin:35, pembulatan:500, margin1:0 },current,as('settings:manage')),{ patch:{ margin:35, pembulatan:500, margin1:0 } });
  assert.deepEqual(settingsPatch({ neon_font_divisors:{ Arial:1.25, Pacifico:0.9 } },current,as('katalog:edit_price')),{ patch:{ neon_font_divisors:{ Arial:1.25, Pacifico:0.9 } } });
  assert.deepEqual(settingsPatch({ hero_poster_url:'https://cdn.lacosindonesia.com/p.jpg' },current,as('media:upload')),{ patch:{ hero_poster_url:'https://cdn.lacosindonesia.com/p.jpg' } });
  assert.deepEqual(settingsPatch({ hero_video_url:null },{ ...current, hero_video_url:'https://x.test/v.mp4' },as('media:upload')).patch,{ hero_video_url:null },'clearing the hero video is allowed');
  assert.deepEqual(settingsPatch({ margin:40, hero_video_url:'' },current,as('all')).patch,{ margin:40, hero_video_url:'' });
});

test('logged in is no longer enough: other roles get 403 per column',()=>{
  const cs = as('crm:view','orders:view');
  for (const body of [{ margin:0 },{ pembulatan:1 },{ neon_font_divisors:{ Arial:9 } },{ hero_video_url:'https://x.test/v.mp4' }]) {
    const r = settingsPatch(body,current,cs);
    assert.equal(r.status,403,JSON.stringify(body)); assert.equal(r.patch,undefined);
  }
  const mixed = settingsPatch({ hero_poster_url:'https://x.test/p.jpg', margin:5 },current,as('media:upload'));
  assert.equal(mixed.status,403,'one forbidden column refuses the whole request'); assert.match(mixed.error,/settings:manage.*margin/);
  // Audit 26 Nov 2026: izin eksak — kunci lain dari modul yang sama tidak cukup (dulu `leads:view`
  // lolos sebagai `marketing` dan bisa mengganti video beranda).
  for (const [body, perm] of [[{ hero_video_url:'https://x.test/v.mp4' },'leads:view'],[{ neon_font_divisors:{ Arial:9 } },'katalog:view']]) {
    assert.equal(settingsPatch(body,current,as(perm)).status,403,`${perm} → ${Object.keys(body)[0]}`);
  }
});

test('columns with their own endpoint are refused even for admins, with a pointer',()=>{
  const admin = as('all');
  const cases = [[{ ppn_rate:11 },/PPN/],[{ hpp_method:'periodic' },/Metode HPP/],[{ hpp_periodic_since:'2026-11-01' },/Metode HPP/],
    [{ crm_policy:{ ai_enabled:true } },/Inbox di CRM/],[{ overtime_rate_per_hour:1 },/payroll/],[{ closing_reminder_time:'17:00' },/Closing Harian/],[{ attendance_grace_minutes:60 },/absensi/],
    [{ calc_box_params:{ cutting_rate:1 } },/calc_box_params tidak bisa diubah/],[{ is_admin:true },/is_admin tidak bisa diubah/],[{ id:2 },/id tidak bisa/]];
  for (const [body, re] of cases) { const r = settingsPatch(body,current,admin); assert.equal(r.status,422,JSON.stringify(body)); assert.match(r.error,re); }
});

test('a client echoing the whole GET object still saves its own column',()=>{
  const r = settingsPatch({ ...current, margin:33 },current,as('settings:manage'));
  assert.deepEqual(r,{ patch:{ margin:33 } },'unchanged columns ignored, only the edit is written');
  assert.equal(settingsPatch({ ...current, ppn_rate:11, margin:33 },current,as('all')).status,422,'a changed protected column is not silently written');
  assert.deepEqual(settingsPatch({ ...current },current,as('crm:view')),{ patch:{} },'an unchanged echo writes nothing and needs no permission');
  assert.deepEqual(settingsPatch({ margin:30 },current,as('crm:view')),{ patch:{} },'re-saving the same value is a no-op, not a 403');
});

test('values are validated before they reach the database',()=>{
  const admin = as('all');
  for (const body of [{ margin:-1 },{ margin:'30' },{ margin:Infinity },{ pembulatan:0 },{ neon_font_divisors:{ Arial:0 } },{ neon_font_divisors:{ Arial:'1.2' } },
    { neon_font_divisors:[1,2] },{ neon_font_divisors:null },{ hero_video_url:'javascript:alert(1)' },{ hero_poster_url:42 }])
    assert.equal(settingsPatch(body,current,admin).status,422,JSON.stringify(body));
  for (const body of [null,[],'margin'])
    assert.equal(settingsPatch(body,current,admin).status,422);
  assert.deepEqual(Object.keys(SETTINGS_WRITABLE).sort(),['hero_poster_url','hero_video_mobile_url','hero_video_url','margin','margin1','margin2','margin3','neon_font_divisors','pembulatan']);
});
