// PUT /settings — siapa boleh menulis kolom apa.
//
// Dulu rute ini hanya menuntut "sudah login": akun mana pun (Produksi, Desain, CS)
// bisa mengubah margin harga kalkulator, tarif PPN, metode HPP, aturan absensi &
// payroll, atau kebijakan Inbox CRM dengan satu request. Kini hanya kolom yang
// punya penulis di UI yang diterima, masing-masing dengan izin halaman penulisnya.
//
// Kolom lain sengaja DITOLAK walau oleh admin: semuanya punya endpoint sendiri yang
// memvalidasi — dan sebagian mengunci (saklar HPP periodik baru boleh sehari sesudah
// opname terposting). Menulisnya lewat sini berarti melewati penjaga itu.

const number = (v) => typeof v === 'number' && Number.isFinite(v);
const url = (v) => v === null || (typeof v === 'string' && v.length <= 2000 && (v === '' || /^https?:\/\//i.test(v)));
const divisors = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 200
  && Object.entries(v).every(([k, n]) => k.length <= 100 && number(n) && n > 0);

export const SETTINGS_WRITABLE = {
  // Pengaturan ERP → margin & pembulatan harga kalkulator
  margin:     { perm: 'settings:manage', valid: (v) => number(v) && v >= 0 },
  margin1:    { perm: 'settings:manage', valid: (v) => number(v) && v >= 0 },
  margin2:    { perm: 'settings:manage', valid: (v) => number(v) && v >= 0 },
  margin3:    { perm: 'settings:manage', valid: (v) => number(v) && v >= 0 },
  pembulatan: { perm: 'settings:manage', valid: (v) => number(v) && v > 0 },
  // Katalog Publik → Neon Fonts (kalibrasi panjang LED per font, ikut menentukan harga neon)
  neon_font_divisors: { perm: 'katalog:edit_price', valid: divisors },
  // CMS → hero lacosindonesia.com. Izin eksak (index.js): dulu `marketing` hierarkis — kunci
  // `leads:view` pun cukup untuk mengganti video beranda.
  hero_video_url:        { perm: 'media:upload', valid: url },
  hero_video_mobile_url: { perm: 'media:upload', valid: url },
  hero_poster_url:       { perm: 'media:upload', valid: url },
};

// Untuk pesan galat: kolom ini diubah di mana.
const ELSEWHERE = [
  [/^ppn_rate$/, 'Pengaturan → PPN'],
  [/^hpp_/, 'Keuangan → Metode HPP'],
  [/^crm_policy$/, 'Pengaturan Inbox di CRM'],
  [/^(payroll_|overtime_|attendance_)/, 'HR → Pengaturan payroll & absensi'],
  [/^closing_/, 'Closing Harian → Pengingat (Admin)'],
];
const where = (key) => ELSEWHERE.find(([re]) => re.test(key))?.[1];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// body: isi PUT; current: baris settings sekarang; can(perm) → boolean.
// → { patch } (bisa kosong) atau { status, error }.
// Kolom yang nilainya SAMA dengan yang tersimpan dilewati (tanpa cek izin, tanpa
// ditulis), supaya klien yang mengirim balik objek hasil GET utuh tidak patah;
// yang berubah harus lolos aturan kolomnya.
export function settingsPatch(body, current, can) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 422, error: 'Isi permintaan harus objek JSON' };
  const patch = {};
  for (const [key, value] of Object.entries(body)) {
    if (current && Object.hasOwn(current, key) && same(current[key], value)) continue;
    const rule = SETTINGS_WRITABLE[key];
    if (!rule) {
      const hint = where(key);
      return { status: 422, error: `Kolom ${key} tidak bisa diubah lewat /settings${hint ? ` — ubah di ${hint}` : ''}` };
    }
    if (!can(rule.perm)) return { status: 403, error: `Forbidden — butuh izin ${rule.perm} untuk mengubah ${key}` };
    if (!rule.valid(value)) return { status: 422, error: `Nilai ${key} tidak valid` };
    patch[key] = value;
  }
  return { patch };
}
