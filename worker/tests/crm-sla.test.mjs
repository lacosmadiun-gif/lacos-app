import test from 'node:test';
import assert from 'node:assert/strict';
import { crmPolicy, policyPatch, addWorkMinutes, workMinutesBetween, slaFor, triageState, calendarRange } from '../modules/crm/sla.js';

// 2026-10-05 = Senin. Semua jam ditulis WIB supaya mudah dibaca.
const wib = (s) => new Date(`${s}+07:00`).toISOString();
const P = crmPolicy({});

test('policy defaults: 15 min SLA, warn at 10, Mon–Sat 08:00–17:00, invalid values fall back',()=>{
  assert.deepEqual({ ...P, sla_since:undefined }, { sla_minutes:15, warn_minutes:10, work_start:'08:00', work_end:'17:00', workdays_per_week:6, auto_assign:true, sla_since:undefined, ai_enabled:false, ai_daily_limit:100 });
  const bad = crmPolicy({ sla_minutes:'x', warn_minutes:99, work_start:'25:00', work_end:'07:00', workdays_per_week:9, auto_assign:'ya', sla_since:'kemarin' });
  assert.equal(bad.sla_minutes,15); assert.equal(bad.warn_minutes,15,'warning never after the deadline');
  assert.equal(bad.work_start,'08:00'); assert.equal(bad.work_end,'17:00','end before start falls back');
  assert.equal(bad.workdays_per_week,6); assert.equal(bad.auto_assign,true); assert.equal(bad.sla_since,null);
  assert.deepEqual(policyPatch({ sla_minutes:30, work_start:'07:30', auto_assign:false }).out,{ sla_minutes:30, work_start:'07:30', auto_assign:false });
  assert.match(policyPatch({ sla_minutes:0 }).error,/sla_minutes/);
  assert.match(policyPatch({ work_end:'5 sore' }).error,/work_end/);
  assert.match(policyPatch({ workdays_per_week:6.5 }).error,/workdays_per_week/);
});

test('AI policy: off by default, only a real true turns it on, daily limit 1–1000',()=>{
  assert.equal(crmPolicy({ ai_enabled:'true' }).ai_enabled,false,'a string never enables paid calls');
  assert.equal(crmPolicy({ ai_enabled:true, ai_daily_limit:5000 }).ai_daily_limit,100);
  assert.deepEqual(policyPatch({ ai_enabled:true, ai_daily_limit:40 }).out,{ ai_enabled:true, ai_daily_limit:40 });
  assert.match(policyPatch({ ai_enabled:1 }).error,/ai_enabled/);
  assert.match(policyPatch({ ai_daily_limit:0 }).error,/ai_daily_limit/);
});

test('deadline inside working hours is plain wall-clock',()=>{
  assert.equal(addWorkMinutes(wib('2026-10-05T10:00:00'),15,P),wib('2026-10-05T10:15:00'));
  assert.deepEqual(slaFor(wib('2026-10-05T10:00:00'),P),{ sla_warn_at:wib('2026-10-05T10:10:00'), sla_due_at:wib('2026-10-05T10:15:00') });
});

test('the clock stops after 17:00 and resumes at 08:00 the next working day',()=>{
  assert.deepEqual(slaFor(wib('2026-10-05T16:55:00'),P),{ sla_warn_at:wib('2026-10-06T08:05:00'), sla_due_at:wib('2026-10-06T08:10:00') });
  assert.equal(addWorkMinutes(wib('2026-10-05T06:30:00'),15,P),wib('2026-10-05T08:15:00'),'before opening: counted from 08:00');
  assert.equal(addWorkMinutes(wib('2026-10-05T19:00:00'),15,P),wib('2026-10-06T08:15:00'),'after closing: next morning');
});

test('Sunday is skipped; a calendar holiday is skipped; a calendar workday counts',()=>{
  assert.equal(addWorkMinutes(wib('2026-10-10T16:50:00'),15,P),wib('2026-10-12T08:05:00'),'Saturday evening → Monday');
  assert.equal(addWorkMinutes(wib('2026-10-11T10:00:00'),15,P),wib('2026-10-12T08:15:00'),'Sunday message → Monday');
  const holiday = [{ calendar_date:'2026-10-06', day_type:'holiday' }];
  assert.equal(addWorkMinutes(wib('2026-10-05T16:55:00'),15,P,holiday),wib('2026-10-07T08:10:00'));
  const sundayWork = [{ calendar_date:'2026-10-11', day_type:'workday' }];
  assert.equal(addWorkMinutes(wib('2026-10-11T10:00:00'),15,P,sundayWork),wib('2026-10-11T10:15:00'));
  const five = crmPolicy({ workdays_per_week:5 });
  assert.equal(addWorkMinutes(wib('2026-10-09T16:55:00'),15,five),wib('2026-10-12T08:10:00'),'5-day week skips Saturday too');
});

test('working minutes between two moments (handle-time report)',()=>{
  assert.equal(workMinutesBetween(wib('2026-10-05T16:00:00'),wib('2026-10-06T09:00:00'),P),120);
  assert.equal(workMinutesBetween(wib('2026-10-10T16:00:00'),wib('2026-10-12T08:30:00'),P),90,'Sunday adds nothing');
  assert.equal(workMinutesBetween(wib('2026-10-05T12:00:00'),wib('2026-10-05T11:00:00'),P),0);
});

test('turns that started before sla_since get no SLA (imported history never shows as late)',()=>{
  const p = crmPolicy({ sla_since:wib('2026-10-05T12:00:00') });
  assert.equal(slaFor(wib('2026-10-05T11:59:00'),p),null);
  assert.ok(slaFor(wib('2026-10-05T12:00:00'),p));
  assert.equal(slaFor(null,P),null);
});

test('derived triage state: snooze and waiting-for-customer wake on a new inbound message',()=>{
  const now = Date.parse(wib('2026-10-05T12:00:00'));
  const base = { status:'open', waiting_since:null, last_inbound_at:wib('2026-10-05T09:00:00') };
  assert.deepEqual(triageState({ ...base, waiting_since:wib('2026-10-05T09:00:00') },now),{ awaiting:true, snoozed:false, waiting_customer:false });
  const snoozed = { ...base, snoozed_until:wib('2026-10-05T15:00:00'), snoozed_at:wib('2026-10-05T10:00:00') };
  assert.equal(triageState(snoozed,now).snoozed,true);
  assert.equal(triageState({ ...snoozed, last_inbound_at:wib('2026-10-05T11:00:00'), waiting_since:wib('2026-10-05T11:00:00') },now).snoozed,false,'customer wrote after snoozing');
  assert.equal(triageState(snoozed,Date.parse(wib('2026-10-05T15:01:00'))).snoozed,false,'snooze expired');
  const waiting = { ...base, waiting_customer_at:wib('2026-10-05T10:00:00') };
  assert.equal(triageState(waiting,now).waiting_customer,true);
  assert.deepEqual(triageState({ ...waiting, last_inbound_at:wib('2026-10-05T11:00:00'), waiting_since:wib('2026-10-05T11:00:00') },now),{ awaiting:true, snoozed:false, waiting_customer:false });
  assert.deepEqual(triageState({ ...base, status:'closed', waiting_since:wib('2026-10-05T09:00:00') },now),{ awaiting:false, snoozed:false, waiting_customer:false });
});

test('calendar range covers the oldest turn and the search horizon',()=>{
  const r = calendarRange([wib('2026-10-01T10:00:00')],Date.parse(wib('2026-10-05T10:00:00')));
  assert.equal(r.from,'2026-09-30');
  assert.ok(r.to >= '2026-11-15');
});
