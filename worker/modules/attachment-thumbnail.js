// Use Trello-generated previews only. Never decode/fallback to the original here.
export function selectAttachmentPreview(previews, maxEdge = 640) {
  const safe = (Array.isArray(previews) ? previews : []).filter(p => {
    const width = Number(p.width), height = Number(p.height);
    if (!(width > 0 && height > 0) || Math.max(width, height) > maxEdge) return false;
    try {
      const url = new URL(p.url);
      return url.protocol === 'https:' && ['trello.com', 'api.trello.com', 'trello-attachments.s3.amazonaws.com', 'd2k1ftgv7pobq7.cloudfront.net'].includes(url.hostname);
    } catch { return false; }
  });
  return safe.sort((a, b) => Number(b.width) * Number(b.height) - Number(a.width) * Number(a.height))[0] || null;
}

export async function serveAttachmentThumbnail(request, env, orderId, attachmentId, sbFetch) {
  if (!env.TRELLO_API_KEY || !env.TRELLO_API_TOKEN) return new Response(null, { status: 503 });
  const mode = new URL(request.url).searchParams.get('thumbnail');
  const edge = mode === 'preview' ? 1600 : 640;
  const cacheKey = new Request(new URL(`/orders/${orderId}/attachments/${attachmentId}/image?thumbnail=${mode === 'preview' ? 'preview' : '1'}`, request.url));
  const cache = globalThis.caches?.default;
  const hit = await cache?.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const [attRes, orderRes] = await Promise.all([
    sbFetch(env, `/order_attachments?id=eq.${attachmentId}&order_id=eq.${orderId}&is_deleted=eq.false&select=trello_attachment_id&limit=1`),
    sbFetch(env, `/orders?id=eq.${orderId}&select=trello_card_id&limit=1`),
  ]);
  const att = Array.isArray(attRes.data) ? attRes.data[0] : null;
  const order = Array.isArray(orderRes.data) ? orderRes.data[0] : null;
  if (!attRes.ok || !orderRes.ok || !att?.trello_attachment_id || !order?.trello_card_id) {
    return new Response(null, { status: 404 });
  }
  const apiUrl = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(order.trello_card_id)}/attachments/${encodeURIComponent(att.trello_attachment_id)}`);
  apiUrl.searchParams.set('key', env.TRELLO_API_KEY);
  apiUrl.searchParams.set('token', env.TRELLO_API_TOKEN);
  apiUrl.searchParams.set('fields', 'previews');
  const metaRes = await fetch(apiUrl);
  if (!metaRes.ok) return new Response(null, { status: 502 });
  const metadata = await metaRes.json();
  const preview = selectAttachmentPreview(metadata.previews, edge);
  if (!preview) {
    // A valid attachment without a generated preview is not a missing resource.
    // Serve a tiny, static placeholder rather than falling back to a huge original.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="140" y="30" width="40" height="40" rx="4"/><circle cx="151" cy="41" r="3"/><path d="m140 63 12-12 9 9 8-8 11 11"/></g><text x="160" y="104" text-anchor="middle" font-family="sans-serif" font-size="13" fill="currentColor">Pratinjau tidak tersedia</text><text x="160" y="126" text-anchor="middle" font-family="sans-serif" font-size="11" fill="currentColor">File asli tersedia lewat tombol unduh</text></svg>';
    const placeholder = new Response(svg, { headers: {
      'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff',
      'X-Attachment-Preview': 'unavailable',
    } });
    if (cache) await cache.put(cacheKey, placeholder.clone()).catch(() => {});
    return placeholder;
  }
  const image = await fetch(preview.url, {
    headers: { Authorization: `OAuth oauth_consumer_key="${env.TRELLO_API_KEY}", oauth_token="${env.TRELLO_API_TOKEN}"` },
  });
  if (!image.ok || !/^image\//i.test(image.headers.get('Content-Type') || '')) {
    return new Response(null, { status: 502 });
  }
  const response = new Response(image.body, { headers: {
    'Content-Type': image.headers.get('Content-Type'),
    'Cache-Control': 'public, max-age=3600',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
  } });
  if (cache) await cache.put(cacheKey, response.clone()).catch(() => {});
  return response;
}
