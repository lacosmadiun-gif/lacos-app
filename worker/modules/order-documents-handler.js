import { validateDeps } from './contracts.js';

export function createOrderDocumentsHandler({ sbFetch, ok, err, respond, insertTimeline }) {
  validateDeps('createOrderDocumentsHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  const ALLOWED_DOC_TYPES = new Set(['sph', 'spk']);

  function cleanDocType(value) {
    const type = String(value || 'sph').trim().toLowerCase();
    return ALLOWED_DOC_TYPES.has(type) ? type : null;
  }

  function makeDocNumber(type, order, version) {
    const prefix = type === 'sph' ? 'SPH' : type.toUpperCase();
    const orderNo = String(order?.nomor_order || order?.id || 'ORDER').replace(/[^a-zA-Z0-9_-]/g, '-');
    return `${prefix}-${orderNo}-V${version}`;
  }

  async function nextVersion(env, orderId, docType) {
    const q = `/order_documents?order_id=eq.${orderId}&doc_type=eq.${encodeURIComponent(docType)}&select=version&order=version.desc&limit=1`;
    const res = await sbFetch(env, q);
    if (!res.ok) return null;
    const latest = Array.isArray(res.data) ? res.data[0] : null;
    return (Number(latest?.version) || 0) + 1;
  }

  async function handleOrderDocuments(request, env, origin, orderId, documentId, user) {
    const method = request.method;

    if (method === 'GET' && !documentId) {
      const url = new URL(request.url);
      const rawType = url.searchParams.get('type');
      const docType = rawType ? cleanDocType(rawType) : null;
      if (rawType && !docType) return err('Tipe dokumen tidak didukung', 400, origin);
      const filter = docType ? `&doc_type=eq.${encodeURIComponent(docType)}` : '';
      const q = `/order_documents?order_id=eq.${orderId}${filter}&order=doc_type.asc,version.desc`;
      const { ok: o, data } = await sbFetch(env, q);
      if (!o) return err('Gagal ambil dokumen order', 500, origin);
      return ok(data || [], origin);
    }

    if (method === 'POST' && !documentId) {
      let body;
      try {
        body = await request.json();
      } catch {
        return err('Body tidak valid', 400, origin);
      }

      const docType = cleanDocType(body?.doc_type || body?.type || 'sph');
      if (!docType) return err('Tipe dokumen tidak didukung', 400, origin);

      const dataSnapshot = body?.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ? body.data
        : null;
      if (!dataSnapshot) return err('Data snapshot wajib berupa object', 400, origin);

      const orderRes = await sbFetch(env, `/orders?id=eq.${orderId}&select=id,nomor_order,status&limit=1`);
      const order = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);

      const userName = user?.nama || user?.email || 'Unknown';
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const version = await nextVersion(env, orderId, docType);
        if (!version) return err('Gagal menentukan versi dokumen', 500, origin);
        const docNumber = String(body?.doc_number || '').trim() || makeDocNumber(docType, order, version);
        const now = new Date().toISOString();
        const status = body?.status === 'sent' ? 'sent' : 'generated';
        const payload = {
          order_id: orderId,
          doc_type: docType,
          version,
          doc_number: docNumber,
          title: String(body?.title || '').trim() || (docType === 'sph' ? 'Surat Penawaran Harga' : docNumber),
          status,
          data: {
            ...dataSnapshot,
            doc_type: docType,
            doc_number: docNumber,
            nomor_sph: docType === 'sph' ? docNumber : dataSnapshot.nomor_sph,
            version,
            sph_version: docType === 'sph' ? version : dataSnapshot.sph_version,
            created_by: dataSnapshot.created_by || userName,
            snapshot_created_at: now,
          },
          created_by_user_id: user?.userId || null,
          created_by_name: userName,
          sent_at: status === 'sent' ? now : null,
        };

        const ins = await sbFetch(env, '/order_documents', {
          method: 'POST',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify(payload),
        });
        if (ins.ok) {
          const saved = Array.isArray(ins.data) ? ins.data[0] : ins.data;
          if (insertTimeline) {
            await insertTimeline(
              env,
              orderId,
              user || {},
              docType === 'sph' ? 'SPH dibuat' : 'Dokumen dibuat',
              order.status || null,
              order.status || null,
              saved?.doc_number || docNumber,
            );
          }
          return respond(saved, 201, origin);
        }
        lastError = ins.data;
      }

      try {
        console.error('[order-document-insert-failed]', JSON.stringify({ orderId, docType, lastError }));
      } catch {
        console.error('[order-document-insert-failed]', orderId, docType, lastError);
      }
      return err('Gagal simpan dokumen order', 500, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  }

  return { handleOrderDocuments };
}
