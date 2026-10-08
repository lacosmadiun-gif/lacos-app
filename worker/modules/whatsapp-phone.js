// Satu aturan nomor WhatsApp untuk ERP dan CRM: "0812…", "62812…", "+62 812-…"
// menjadi "62812…"; selain itu null. Kontak CRM digabung per nomor hasil fungsi ini,
// jadi aturan yang berbeda di dua tempat berarti satu pelanggan terpecah dua.
export function normalizeWhatsapp(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  return /^62\d{8,13}$/.test(digits) ? digits : null;
}
