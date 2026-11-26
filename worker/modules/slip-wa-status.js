// Status pengiriman slip gaji dari webhook Meta (Dualhook): sent → delivered → read, atau failed.
//
// Slip gaji SENGAJA tidak dicatat di crm_messages (isinya gaji; Inbox CRM dibaca CS & Desainer),
// jadi status yang wamid-nya tidak ditemukan di CRM dicocokkan ke payroll_slip_sends.
// Modul terpisah dari slip-wa.js supaya dualhook.js tidak mengimpor balik modul pengirimnya.

const STATUS = { sent:'sent', delivered:'delivered', read:'read', failed:'failed' };
// Hanya naik. 'uncertain' (jawaban kirim tidak jelas) dibetulkan oleh status apa pun dari Meta.
const FROM = {
  sent: ['queued', 'uncertain'],
  delivered: ['queued', 'sent', 'uncertain', 'failed'],
  read: ['queued', 'sent', 'delivered', 'uncertain', 'failed'],
  failed: ['queued', 'sent', 'uncertain'],
};
const WAMID = /^wamid\.[A-Za-z0-9+/=_-]{10,200}$/;
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';

/** @returns {Promise<boolean>} true kalau baris slip ditemukan & diperbarui */
export async function applySlipStatus(env, sbFetch, s) {
  const status = STATUS[String(s?.status || '').toLowerCase()];
  const wamid = String(s?.id || '');
  if (!status || !WAMID.test(wamid)) return false;
  const update = { status, updated_at: new Date().toISOString() };
  if (status === 'failed') {
    const e = Array.isArray(s.errors) ? s.errors[0] : null;
    update.error = clean(e?.error_data?.details || e?.title || e?.message || 'Gagal terkirim', 160);
    if (e?.code) update.error_code = clean(String(e.code), 20);
  }
  const res = await sbFetch(env, `/payroll_slip_sends?wamid=eq.${encodeURIComponent(wamid)}&status=in.(${FROM[status].join(',')})`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(update),
  });
  return Boolean(res?.ok && Array.isArray(res.data) && res.data.length);
}
