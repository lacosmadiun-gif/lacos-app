// Notifikasi saat status order berubah: baris in-app + push ke HP.
//
// Penerima dicari lewat roles.kind (design / cutting / production / cs), BUKAN app_users.role:
// kolom teks lama itu berisi campuran kind dan nama peran ("Production", "Admin"), jadi
// pencocokan `role=eq.production` melewatkan user Production sama sekali.
//
// Baris in-app ditulis DULU, baru push. Broadcast realtime `order_changed` membuat klien
// langsung mengambil ulang /notifications; kalau barisnya baru ditulis setelah push
// (yang bisa makan detik), bell klien tertinggal satu event.
import { sendPushToMany } from './web-push.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// `cadangan`: dipakai kalau belum ada satu pun pengguna aktif berkategori `kind`. Antrean
// cetak/cutting punya kategori sendiri sejak 2026-10-22; sampai akun operator mesin dipindah
// ke peran itu, tim produksi yang menerima — notifikasinya tidak boleh hilang ke bell kosong.
export const ORDER_NOTIF_TRIGGERS = {
  confirmed:              { kind: 'design',     title: 'Order Baru Perlu Didesain' },
  revision_requested:     { kind: 'design',     title: 'Revisi Diminta' },
  ready_for_production:   { kind: 'cutting',    cadangan: 'production', title: 'File Siap Dicetak/Cutting' },
  ready_for_assembly:     { kind: 'production', title: 'Siap Dirakit' },
  production_done:        { kind: 'cs',         title: 'Produksi Selesai' },
  installation_scheduled: { kind: 'production', title: 'Jadwal Pemasangan' },
};

export async function notifyOrderStatus({ sbFetch, env, orderId, order, newStatus, sendPush = sendPushToMany }) {
  const trigger = ORDER_NOTIF_TRIGGERS[newStatus];
  if (!trigger) return null;
  const body = `${order?.nomor_order || orderId} · ${order?.customer_nama || 'Walk-in'}`;

  const kinds = trigger.cadangan ? [trigger.kind, trigger.cadangan] : [trigger.kind];

  // Order yang sudah ditugaskan ke orang dengan kind yang cocok → notifikasi pribadi.
  let target = { user_id: null, role_tag: trigger.kind };
  let recipients = [];
  const assignedId = order?.assigned_user_id;
  if (assignedId && UUID_RE.test(assignedId)) {
    const { data } = await sbFetch(env, `/app_users?id=eq.${assignedId}&select=id,active,roles(kind)&limit=1`);
    const au = Array.isArray(data) ? data[0] : null;
    if (au && au.active !== false && kinds.includes(au.roles?.kind)) {
      recipients = [assignedId];
      target = { user_id: assignedId, role_tag: null };
    }
  }
  if (!recipients.length) {
    const { data } = await sbFetch(env, '/app_users?active=eq.true&select=id,roles(kind)');
    const users = Array.isArray(data) ? data : [];
    const kind = kinds.find(k => users.some(u => u.roles?.kind === k)) || trigger.kind;
    target = { user_id: null, role_tag: kind };
    recipients = users.filter(u => u.roles?.kind === kind).map(u => u.id);
  }

  const ins = await sbFetch(env, '/notifications', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ ...target, title: trigger.title, body, type: 'order', ref_id: orderId, read: false }),
  });
  if (!ins.ok) console.warn('[notif] gagal simpan notifikasi order:', ins.status, typeof ins.data === 'string' ? ins.data : JSON.stringify(ins.data));

  if (recipients.length) {
    const { data: subs } = await sbFetch(env, `/push_subscriptions?user_id=in.(${recipients.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`);
    if (Array.isArray(subs) && subs.length) {
      await sendPush(subs, { title: trigger.title, body, tag: `order-${orderId}`, url: `/?order=${orderId}` }, env, sbFetch, { app: 'erp' });
    }
  }
  return { target, recipients };
}
