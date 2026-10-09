// Kebijakan Inbox (settings.crm_policy) dan SLA balasan berbasis jam kerja.
// Fungsi murni: Worker menghitung tenggat ABSOLUT (sla_warn_at / sla_due_at),
// jadi frontend cukup membandingkan dengan jam — logika jam kerja tidak disalin.
// Hari kerja & libur memakai kalender perusahaan yang sama dengan absensi
// (attendance_calendar + workDates), bukan aturan kalender kedua.
import { workDates } from '../attendance-policy.js';
import { WIB_OFFSET_MS } from '../hr-common.js';

export const POLICY_DEFAULTS = Object.freeze({
  sla_minutes: 15,          // target balas, menit kerja
  warn_minutes: 10,         // peringatan sebelum lewat
  work_start: '08:00',      // WIB
  work_end: '17:00',
  workdays_per_week: 6,     // Senin–Sabtu
  auto_assign: true,
  sla_since: null,          // pesan sebelum ini tidak dihitung SLA-nya
  ai_enabled: false,        // asisten AI (Claude) — admin menyalakan di Pengaturan Inbox
  ai_daily_limit: 100,      // panggilan model per hari WIB, seluruh organisasi
});
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_MS = 864e5;
const SEARCH_DAYS = 45;     // libur panjang (Lebaran) tetap tertangani

const int = (v, min, max, fallback) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : fallback; };

// Nilai tersimpan → kebijakan lengkap. Nilai tak valid jatuh ke bawaan, tidak melempar.
export function crmPolicy(raw = {}) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const start = HHMM.test(p.work_start) ? p.work_start : POLICY_DEFAULTS.work_start;
  let end = HHMM.test(p.work_end) ? p.work_end : POLICY_DEFAULTS.work_end;
  if (end <= start) end = POLICY_DEFAULTS.work_end > start ? POLICY_DEFAULTS.work_end : '23:59';
  const sla = int(p.sla_minutes, 1, 1440, POLICY_DEFAULTS.sla_minutes);
  return {
    sla_minutes: sla,
    warn_minutes: Math.min(int(p.warn_minutes, 0, 1440, POLICY_DEFAULTS.warn_minutes), sla),
    work_start: start, work_end: end,
    workdays_per_week: int(p.workdays_per_week, 1, 7, POLICY_DEFAULTS.workdays_per_week),
    auto_assign: typeof p.auto_assign === 'boolean' ? p.auto_assign : POLICY_DEFAULTS.auto_assign,
    sla_since: typeof p.sla_since === 'string' && Number.isFinite(Date.parse(p.sla_since)) ? p.sla_since : null,
    ai_enabled: p.ai_enabled === true,
    ai_daily_limit: int(p.ai_daily_limit, 1, 1000, POLICY_DEFAULTS.ai_daily_limit),
  };
}

// Validasi PATCH /crm/settings: hanya kunci yang dikirim; error = pesan untuk 422.
export function policyPatch(body = {}) {
  const out = {};
  for (const k of ['sla_minutes', 'warn_minutes', 'workdays_per_week']) {
    if (body[k] === undefined) continue;
    const [min, max] = k === 'workdays_per_week' ? [1, 7] : [k === 'sla_minutes' ? 1 : 0, 1440];
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < min || n > max) return { error: `${k} harus bilangan bulat ${min}–${max}` };
    out[k] = n;
  }
  for (const k of ['work_start', 'work_end']) {
    if (body[k] === undefined) continue;
    if (!HHMM.test(body[k])) return { error: `${k} harus berformat JJ:MM` };
    out[k] = body[k];
  }
  for (const k of ['auto_assign', 'ai_enabled']) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== 'boolean') return { error: `${k} harus true/false` };
    out[k] = body[k];
  }
  if (body.ai_daily_limit !== undefined) {
    const n = Number(body.ai_daily_limit);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: 'ai_daily_limit harus bilangan bulat 1–1000' };
    out.ai_daily_limit = n;
  }
  return { out };
}

const wibDay = (ms) => new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 10);
// Jendela kerja [mulai, selesai) dalam ms UTC untuk tiap hari kerja di rentang.
function windows(fromMs, toMs, policy, calendar) {
  return workDates(wibDay(fromMs), wibDay(toMs), { workdaysPerWeek: policy.workdays_per_week }, calendar)
    .map(d => [Date.parse(`${d}T${policy.work_start}:00+07:00`), Date.parse(`${d}T${policy.work_end}:00+07:00`)]);
}

// Menit kerja di antara dua waktu (untuk laporan "waktu tangani").
export function workMinutesBetween(start, end, policy, calendar = []) {
  const s = Date.parse(start), e = Date.parse(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 0;
  let ms = 0;
  for (const [ws, we] of windows(s, e, policy, calendar)) ms += Math.max(0, Math.min(e, we) - Math.max(s, ws));
  return Math.round(ms / 60e3);
}

// Waktu absolut saat `minutes` menit kerja sudah berlalu sejak `start`.
// Pesan yang masuk di luar jam kerja mulai dihitung saat jam kerja berikutnya.
export function addWorkMinutes(start, minutes, policy, calendar = []) {
  const s = Date.parse(start);
  if (!Number.isFinite(s)) return null;
  let left = Math.max(0, minutes) * 60e3;
  for (const [ws, we] of windows(s, s + SEARCH_DAYS * DAY_MS, policy, calendar)) {
    const from = Math.max(ws, s);
    if (we <= from) continue;
    if (left <= we - from) return new Date(from + left).toISOString();
    left -= we - from;
  }
  return null;
}

// Tenggat untuk satu giliran pelanggan. null = tidak sedang menunggu balasan,
// atau gilirannya mulai sebelum sla_since (riwayat lama tidak diberi SLA).
export function slaFor(waitingSince, policy, calendar = []) {
  if (!waitingSince) return null;
  if (policy.sla_since && Date.parse(waitingSince) < Date.parse(policy.sla_since)) return null;
  const due = addWorkMinutes(waitingSince, policy.sla_minutes, policy, calendar);
  if (!due) return null;
  return { sla_warn_at: addWorkMinutes(waitingSince, policy.warn_minutes, policy, calendar), sla_due_at: due };
}

// Rentang kalender yang perlu dibaca untuk menghitung tenggat giliran-giliran ini.
export function calendarRange(waitingSinces, now = Date.now()) {
  const times = waitingSinces.map(t => Date.parse(t)).filter(Number.isFinite);
  const from = Math.min(now, ...times);
  return { from: wibDay(from - DAY_MS), to: wibDay(Math.max(now, ...times) + SEARCH_DAYS * DAY_MS) };
}

// State turunan (sama dengan komentar di migrasi crm_inbox_triase).
export function triageState(c, now = Date.now()) {
  const t = (v) => (v ? Date.parse(v) : NaN);
  const lastIn = t(c.last_inbound_at);
  const snoozed = c.status === 'open' && t(c.snoozed_until) > now && !(lastIn > t(c.snoozed_at));
  const waitingCustomer = c.status === 'open' && Number.isFinite(t(c.waiting_customer_at)) && !(lastIn > t(c.waiting_customer_at));
  const awaiting = c.status === 'open' && Boolean(c.waiting_since) && !snoozed;
  return { awaiting, snoozed, waiting_customer: waitingCustomer && !awaiting };
}
