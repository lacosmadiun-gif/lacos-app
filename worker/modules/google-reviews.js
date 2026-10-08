// GET /public/google-reviews — rating, jumlah ulasan, dan maks. 5 ulasan profil
// Google LACOS untuk beranda landing, lewat Places API (New) Place Details.
//
// Konfigurasi (Cloudflare):
//   GOOGLE_PLACES_KEY   secret  — API key Google Cloud, dibatasi ke Places API (New).
//                                 Tanpa ini rute membalas 503 dan landing memakai
//                                 ulasan cadangan yang tertulis di HTML.
//   GOOGLE_PLACE_ID     var     — opsional. Kalau kosong, ID dicari sekali lewat
//                                 Text Search (SKU "IDs only", tanpa biaya) memakai
//                                 GOOGLE_PLACE_QUERY lalu disimpan di cache edge.
//   GOOGLE_PLACE_QUERY  var     — opsional, default "LACOS Advertising Madiun".
//
// Kunci tidak pernah dikirim ke browser. Respons di-cache di edge supaya kuota
// Places tidak terpakai tiap kunjungan; teks ulasan diteruskan apa adanya
// (ketentuan Google melarang mengubah isi ulasan) beserta atribusi penulis.

const PLACES = 'https://places.googleapis.com/v1';
const DEFAULT_QUERY = 'LACOS Advertising Madiun';
const REVIEWS_TTL = 60 * 60 * 6;        // 6 jam
const PLACE_ID_TTL = 60 * 60 * 24 * 30; // Place ID boleh disimpan; 30 hari

const json = (body, status, headers, maxAge = 0) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    ...headers,
  },
});

// Alasan penolakan Google tanpa isi pesan mentah (pesan bisa memuat nomor project):
// cukup status + kode reason, mis. "403 PERMISSION_DENIED SERVICE_DISABLED".
async function googleError(stage, res) {
  let status = '', reason = '';
  try {
    const e = (await res.json())?.error || {};
    status = e.status || '';
    reason = (e.details || []).map(d => d.reason).filter(Boolean)[0] || '';
  } catch { }
  const err = new Error([stage, res.status, status, reason].filter(Boolean).join(' '));
  err.detail = [res.status, status, reason].filter(Boolean).join(' ');
  return err;
}

async function cached(key, ttl, load) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const req = new Request(`https://cache.internal/google-reviews/${encodeURIComponent(key)}`);
  if (cache) {
    const hit = await cache.match(req);
    if (hit) return hit.json();
  }
  const value = await load();
  if (cache && value != null) {
    await cache.put(req, new Response(JSON.stringify(value), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
    }));
  }
  return value;
}

async function resolvePlaceId(env, fetchImpl) {
  if (env.GOOGLE_PLACE_ID) return env.GOOGLE_PLACE_ID;
  const query = env.GOOGLE_PLACE_QUERY || DEFAULT_QUERY;
  return cached(`place-id:${query}`, PLACE_ID_TTL, async () => {
    const res = await fetchImpl(`${PLACES}/places:searchText`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY,
        'X-Goog-FieldMask': 'places.id',
      },
      body: JSON.stringify({ textQuery: query, languageCode: 'id', regionCode: 'ID' }),
    });
    if (!res.ok) throw await googleError('searchText', res);
    const data = await res.json();
    const id = data?.places?.[0]?.id;
    if (!id) throw Object.assign(new Error('Place tidak ditemukan'), { detail: 'PLACE_NOT_FOUND' });
    return id;
  });
}

export function normalizePlace(place) {
  const reviews = (place?.reviews || []).map(r => ({
    author: r.authorAttribution?.displayName || 'Pengguna Google',
    authorUrl: r.authorAttribution?.uri || null,
    photo: r.authorAttribution?.photoUri || null,
    rating: Number(r.rating) || 0,
    // Teks asli (originalText) lebih dulu — terjemahan otomatis Google bisa kaku.
    text: r.originalText?.text || r.text?.text || '',
    relativeTime: r.relativePublishTimeDescription || '',
    publishTime: r.publishTime || null,
  })).filter(r => r.text);
  return {
    rating: typeof place?.rating === 'number' ? place.rating : null,
    count: Number(place?.userRatingCount) || 0,
    url: place?.googleMapsUri || null,
    reviews,
  };
}

export async function handleGoogleReviews(env, pubCors, fetchImpl = fetch) {
  if (!env.GOOGLE_PLACES_KEY) {
    return json({ error: 'Ulasan Google belum dikonfigurasi' }, 503, pubCors);
  }
  try {
    const placeId = await resolvePlaceId(env, fetchImpl);
    const data = await cached(`details:${placeId}`, REVIEWS_TTL, async () => {
      const res = await fetchImpl(`${PLACES}/places/${encodeURIComponent(placeId)}?languageCode=id`, {
        headers: {
          'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY,
          'X-Goog-FieldMask': 'rating,userRatingCount,reviews,googleMapsUri',
        },
      });
      if (!res.ok) throw await googleError('details', res);
      return normalizePlace(await res.json());
    });
    return json(data, 200, pubCors, 60 * 30);
  } catch (e) {
    console.error('[google-reviews]', e?.message || e);
    return json({ error: 'Ulasan Google tidak tersedia', detail: e?.detail || null }, 502, pubCors);
  }
}
