// Slip gaji sebagai PDF — dibuat di Worker untuk dikirim ke WhatsApp karyawan (slip-wa.js).
//
// Isinya SAMA dengan "Cetak Slip" di HR (frontend/modules/pages/hr.js: hrSlipParts,
// hrSlipSummary, hrSlipPrintHtml — bukti pembayaran upah beserta rinciannya, PP 36/2021).
// Worker tidak bisa menjalankan browser, jadi PDF-nya ditulis langsung: satu halaman A5
// melintang, font standar PDF Helvetica (tanpa font tertanam, tanpa library). Tes
// slip-gaji-wa.test.mjs mencocokkan slipParts/slipSummary dengan fungsi hr.js yang asli.

export const SLIP_COMPANY = 'Lacos Advertising';
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const num = (v) => Number(v) || 0;

/** 1600000 → 'Rp 1.600.000' (sama dengan idr() ERP). Tanpa Intl: locale id-ID tidak dijamin di Worker. */
export function slipIdr(n) {
  if (n == null) return '—';
  const v = Math.round(num(n));
  return `Rp ${v < 0 ? '-' : ''}${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** '2026-11-25' → '25 Nov 2026' (hrDate) */
export function slipTanggal(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split('-');
  const b = BULAN[Number(m) - 1];
  return y && b ? `${Number(d)} ${b} ${y}` : s;
}

/** Timestamp → tanggal WIB YYYY-MM-DD (hrWibDay) */
export function slipWibDay(ts) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

/** Timestamp → '26 Nov 2026, 18.35' WIB (hrDateTime, locale id-ID) */
export function slipWaktu(ts) {
  const d = new Date(new Date(ts).getTime() + 7 * 3600000);
  if (Number.isNaN(d.getTime())) return String(ts);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p2(d.getUTCHours())}.${p2(d.getUTCMinutes())}`;
}

/** 4 digit terakhir rekening — sisanya disamarkan (hrMask) */
export function slipMask(acc) {
  const s = String(acc || '').replace(/\s+/g, '');
  return s.length > 4 ? `•••• ${s.slice(-4)}` : s;
}

/** Slip sudah dibayar? payroll_items.paid_at, atau payrolls.paid_at untuk payroll lama yang lunas (hrSlipPaidAt) */
export function slipPaidAt(it, p) {
  return it?.paid_at || (p?.status === 'paid' ? p.paid_at : null) || null;
}

/** Rentang absensi beda dengan periode gaji (hrAttDiffers) */
export function slipAttDiffers(p) {
  return Boolean(p?.att_start && p?.att_end
    && (String(p.att_start).slice(0, 10) !== String(p.period_start).slice(0, 10)
      || String(p.att_end).slice(0, 10) !== String(p.period_end).slice(0, 10)));
}

/** Penghasilan & potongan — sama persis dengan hrSlipParts */
export function slipParts(it) {
  const pokok = num(it.basic_salary);
  const tunjangan = num(it.allowance);
  const lembur = num(it.overtime_pay);
  const insentif = num(it.spk_incentives);
  const reward = num(it.attendance_reward);
  const telat = num(it.late_deduction);
  // Slip sebelum 30 Sep 2026 belum memisahkan potongan mangkir dari telat.
  const absen = num(it.absence_deduction) || Math.max(0, num(it.attendance_deduction) - telat);
  const kasbon = num(it.loan_deduction);

  const earnings = [['Gaji Pokok', pokok], ['Tunjangan', tunjangan]];
  if (lembur) earnings.push([`Lembur (${num(it.overtime_hours)} jam)`, lembur]);
  if (insentif) earnings.push(['Insentif SPK Produksi', insentif]);
  if (reward) earnings.push(['Reward Kehadiran', reward]);

  const deductions = [];
  const hariPotong = num(it.unpaid_absent_days) + num(it.unpaid_leave_days);
  if (absen) deductions.push([`Tidak hadir / cuti tanpa gaji (${hariPotong} hari)`, absen]);
  if (telat) deductions.push([`Terlambat (${num(it.late_minutes)} menit)`, telat]);
  if (kasbon) deductions.push(['Cicilan Kasbon', kasbon]);

  return {
    earnings,
    deductions,
    gross: earnings.reduce((s, [, v]) => s + v, 0),
    totalDeduction: deductions.reduce((s, [, v]) => s + v, 0),
  };
}

/** Ringkasan kehadiran — sama persis dengan hrSlipSummary */
export function slipSummary(it) {
  const parts = [];
  if (it.expected_workdays) parts.push(`Hadir ${num(it.present_days)} dari ${it.expected_workdays} hari kerja`);
  if (it.leave_quota_used) parts.push(`kuota cuti terpakai ${it.leave_quota_used} hari`);
  const ratio = Number(it.prorate_ratio);
  if (ratio > 0 && ratio < 1) parts.push(`dibayar proporsional ${Math.round(ratio * 100)}%`);
  return parts.join(' · ');
}

/** '26 Okt 2026 – 25 Nov 2026' */
export function slipPeriode(p) {
  return `${slipTanggal(p?.period_start)} – ${slipTanggal(p?.period_end)}`;
}

/** Nama berkas yang terlihat di WhatsApp: 'Slip Gaji Defly 26 Okt-25 Nov 2026.pdf' */
export function slipFilename(it, p) {
  const [ys, ms, ds] = String(p?.period_start || '').slice(0, 10).split('-');
  const [ye, me, de] = String(p?.period_end || '').slice(0, 10).split('-');
  const awal = ys ? `${Number(ds)} ${BULAN[Number(ms) - 1]}${ys !== ye ? ` ${ys}` : ''}` : '';
  const akhir = ye ? `${Number(de)} ${BULAN[Number(me) - 1]} ${ye}` : '';
  const nama = String(it?.nama || 'Karyawan').replace(/[^\p{L}\p{N} .'-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Karyawan';
  return `Slip Gaji ${nama}${awal ? ` ${awal}-${akhir}` : ''}.pdf`;
}

// ── PDF minimal ────────────────────────────────────────────────────────────
// Font standar Helvetica (WinAnsiEncoding): lebar glyph kode 32–255 dari metrik AFM Adobe
// (per 1000 unit). Dipakai untuk rata kanan angka dan membungkus catatan.
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,0,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,0,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

// Unicode → byte WinAnsi (cp1252). Karakter di luar itu diganti padanan ASCII atau '?'.
const CP1252 = { '€':0x80, '‚':0x82, 'ƒ':0x83, '„':0x84, '…':0x85, '†':0x86, '‡':0x87, 'ˆ':0x88, '‰':0x89, 'Š':0x8A, '‹':0x8B,
  'Œ':0x8C, 'Ž':0x8E, '‘':0x91, '’':0x92, '“':0x93, '”':0x94, '•':0x95, '–':0x96, '—':0x97, '˜':0x98, '™':0x99, 'š':0x9A,
  '›':0x9B, 'œ':0x9C, 'ž':0x9E, 'Ÿ':0x9F };
const GANTI = { '→':'->', '←':'<-', '≤':'<=', '≥':'>=', '≠':'!=', ' ':' ', ' ':' ', ' ':' ' };

/** Teks → string byte WinAnsi (satu char = satu byte 0–255) */
export function winAnsi(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127) out += ' ';
    else if (c < 128 || (c >= 160 && c <= 255)) out += ch;
    else if (CP1252[ch]) out += String.fromCharCode(CP1252[ch]);
    else if (GANTI[ch]) out += GANTI[ch];
    else out += '?';
  }
  return out;
}

/** Lebar teks (pt) di font & ukuran itu */
export function textWidth(text, size, bold = false) {
  const w = bold ? W_BOLD : W_REG;
  let t = 0;
  for (const ch of winAnsi(text)) t += w[ch.charCodeAt(0) - 32] || 0;
  return (t * size) / 1000;
}

/** Bungkus teks ke beberapa baris selebar maxWidth (kata yang terlalu panjang dipotong paksa) */
export function wrapText(text, size, maxWidth, bold = false) {
  const lines = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxWidth) { line = next; continue; }
      if (line) lines.push(line);
      let w = word;
      while (textWidth(w, size, bold) > maxWidth && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && textWidth(w.slice(0, cut), size, bold) > maxWidth) cut -= 1;
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

const esc = (s) => winAnsi(s).replace(/[\\()]/g, (c) => `\\${c}`);
const f2 = (n) => (Math.round(n * 100) / 100).toString();

/**
 * Susun dokumen PDF 1.4 dari isi halaman (operator konten). Semua objek ditulis sebagai
 * byte Latin-1, jadi offset xref = indeks karakter.
 */
export function pdfDocument(pageContents, { width, height, title = '' } = {}) {
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null);
  const pagesId = add(null);
  const fReg = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  // Info memakai PDFDocEncoding, bukan WinAnsi ('–' jadi 'Œ') → judul ditulis UTF-16BE.
  const utf16 = (s) => `<FEFF${[...String(s)].map(ch => {
    const c = ch.codePointAt(0);
    const units = c > 0xffff ? [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)] : [c];
    return units.map(u => u.toString(16).toUpperCase().padStart(4, '0')).join('');
  }).join('')}>`;
  const info = add(`<< /Title ${utf16(title)} /Producer (Lacos ERP) /Creator (Lacos ERP HR) >>`);
  const kids = [];
  for (const content of pageContents) {
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f2(width)} ${f2(height)}] `
      + `/Resources << /Font << /F1 ${fReg} 0 R /F2 ${fBold} 0 R >> >> /Contents ${stream} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

// A5 melintang — sama dengan PDF slip yang pernah dikirim manual (26 Nov 2026).
const PAGE_W = 595.28;
const PAGE_H = 419.53;
const M = 36;
const GRAY = { muted: '0.333', note: '0.267', foot: '0.4', line: '0.867' };

/**
 * PDF slip gaji satu karyawan.
 * @param {{ item: object, payroll: object, employee?: object|null, generatedAt?: Date|string, company?: string, extraNotes?: string[] }} opts
 * @returns {Uint8Array}
 */
export function slipPdf({ item, payroll, employee = null, generatedAt = new Date(), company = SLIP_COMPANY, extraNotes = [] }) {
  const it = item || {};
  const p = payroll || {};
  const { earnings, deductions, gross, totalDeduction } = slipParts(it);
  const paidAt = slipPaidAt(it, p);
  const status = paidAt ? `Dibayar ${slipTanggal(slipWibDay(paidAt))}` : 'Belum dibayar';
  const notes = [...String(it.notes || '').split('\n'), ...extraNotes].map(s => s.trim()).filter(Boolean);
  const meta = [['Nama', it.nama || employee?.nama || 'Karyawan']];
  if (employee?.nik) meta.push(['NIK', employee.nik]);
  if (employee?.bank_name || employee?.bank_account) meta.push(['Rekening', `${employee.bank_name || ''} ${slipMask(employee.bank_account)}`.trim()]);
  const summary = slipSummary(it);
  if (summary) meta.push(['Kehadiran', summary]);
  if (slipAttDiffers(p)) meta.push(['Periode absensi', `${slipTanggal(p.att_start)} – ${slipTanggal(p.att_end)}`]);

  const pages = [];
  let ops = [];
  let y = PAGE_H - M;
  const right = PAGE_W - M;
  const text = (s, x, yy, size, { bold = false, gray = null, align = 'left' } = {}) => {
    const w = textWidth(s, size, bold);
    const xx = align === 'right' ? x - w : x;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${f2(size)} Tf ${gray ? `${gray} g` : '0 g'} ${f2(xx)} ${f2(yy)} Td (${esc(s)}) Tj ET`);
  };
  const rule = (x1, x2, yy, width, gray = '0') => ops.push(`${gray} G ${f2(width)} w ${f2(x1)} ${f2(yy)} m ${f2(x2)} ${f2(yy)} l S`);
  const room = (h) => {
    if (y - h >= M) return;
    pages.push(ops.join('\n'));
    ops = [];
    y = PAGE_H - M;
  };

  // Kepala: perusahaan + jenis slip | periode + status bayar
  text(company, M, y - 12, 13.5, { bold: true });
  text(`Slip Gaji ${p.pay_cycle === 'weekly' ? 'Mingguan' : 'Bulanan'}`, M, y - 25, 9, { gray: GRAY.muted });
  text(slipPeriode(p), right, y - 10, 9, { bold: true, align: 'right' });
  text(status, right, y - 22, 9, { gray: GRAY.muted, align: 'right' });
  y -= 33;
  rule(M, right, y, 1.5);
  y -= 16;

  // Identitas & kehadiran
  const labelW = Math.max(...meta.map(([k]) => textWidth(k, 9))) + 14;
  for (const [k, v] of meta) {
    const lines = wrapText(v, 9, right - M - labelW, true);
    room(12 * lines.length);
    text(k, M, y, 9, { gray: GRAY.muted });
    lines.forEach((ln, i) => text(ln, M + labelW, y - i * 11, 9, { bold: true }));
    y -= 11 * lines.length + 2;
  }
  y -= 8;

  // Dua kolom: penghasilan | potongan
  const gap = 18;
  const colW = (right - M - gap) / 2;
  const column = (x, title, rows, neg, totalLabel, total) => {
    let yy = y;
    text(title.toUpperCase(), x, yy, 7.5, { bold: true });
    yy -= 14;
    const all = [...rows.map(([l, v]) => [l, v, false]), [totalLabel, total, true]];
    for (const [label, value, isTotal] of all) {
      const amount = `${neg && value ? '-' : ''}${slipIdr(value)}`;
      const lines = wrapText(label, 9, colW - textWidth(amount, 9, isTotal) - 10, isTotal);
      lines.forEach((ln, i) => text(ln, x, yy - i * 11, 9, { bold: isTotal }));
      text(amount, x + colW, yy, 9, { bold: isTotal, align: 'right' });
      yy -= 11 * (lines.length - 1) + 6;
      rule(x, x + colW, yy, 0.6, GRAY.line);
      yy -= 11;
    }
    return yy;
  };
  const tinggiKolom = 14 + 17 * (Math.max(earnings.length, deductions.length || 1) + 1) + 20;
  room(tinggiKolom);
  const yKiri = column(M, 'Penghasilan', earnings, false, 'Total penghasilan', gross);
  const yKanan = column(M + colW + gap, 'Potongan', deductions.length ? deductions : [['Tidak ada potongan', 0]], true, 'Total potongan', totalDeduction);
  y = Math.min(yKiri, yKanan) - 2;

  // Diterima
  room(30);
  rule(M, right, y, 1.5);
  y -= 15;
  text('Diterima', M, y, 11.25, { bold: true });
  text(slipIdr(it.net_salary), right, y, 11.25, { bold: true, align: 'right' });
  y -= 16;

  // Catatan payroll
  for (const note of notes) {
    const lines = wrapText(note, 8.5, right - M - 14);
    room(10 * lines.length);
    text('•', M + 3, y, 8.5, { gray: GRAY.note });
    lines.forEach((ln, i) => text(ln, M + 14, y - i * 10, 8.5, { gray: GRAY.note }));
    y -= 10 * lines.length + 1;
  }

  room(24);
  y -= 12;
  text(`Dibuat dari sistem pada ${slipWaktu(generatedAt)}. Simpan slip ini sebagai bukti pembayaran upah.`, M, y, 7.5, { gray: GRAY.foot });
  pages.push(ops.join('\n'));

  return pdfDocument(pages, { width: PAGE_W, height: PAGE_H, title: `Slip Gaji ${it.nama || ''} ${slipPeriode(p)}` });
}
