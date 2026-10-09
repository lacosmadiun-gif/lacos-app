'use strict';

// Minimal Web Push implementation — RFC 8030 + RFC 8291 (aes128gcm)
// Menggunakan Web Crypto API saja, tanpa external library.

function b64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function b64urlDecode(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - s.length % 4) % 4;
  return Uint8Array.from(atob(s + '='.repeat(pad)), c => c.charCodeAt(0));
}

// HKDF-SHA-256 (RFC 5869)
async function hkdf(salt, ikm, info, length) {
  const saltKey = await crypto.subtle.importKey('raw', salt, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prk     = new Uint8Array(await crypto.subtle.sign('HMAC', saltKey, ikm));
  const prkKey  = await crypto.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const out = new Uint8Array(length);
  let offset = 0, counter = 1, prev = new Uint8Array(0);
  while (offset < length) {
    const block = new Uint8Array([...prev, ...info, counter++]);
    prev = new Uint8Array(await crypto.subtle.sign('HMAC', prkKey, block));
    const take = Math.min(prev.length, length - offset);
    out.set(prev.slice(0, take), offset);
    offset += take;
  }
  return out;
}

// Enkripsi payload ke format aes128gcm (RFC 8291)
async function encryptPayload(payload, p256dhB64, authB64) {
  const enc = new TextEncoder();
  const subscriberPub = b64urlDecode(p256dhB64); // 65 bytes uncompressed EC point
  const authSecret    = b64urlDecode(authB64);    // 16 bytes

  // Generate ephemeral sender key pair
  const senderKey = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const senderPub = new Uint8Array(await crypto.subtle.exportKey('raw', senderKey.publicKey)); // 65 bytes

  // Import subscriber public key
  const subKey = await crypto.subtle.importKey('raw', subscriberPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);

  // ECDH shared secret
  const ecdhBits  = await crypto.subtle.deriveBits({ name: 'ECDH', public: subKey }, senderKey.privateKey, 256);
  const ecdhBytes = new Uint8Array(ecdhBits);

  // IKM = HKDF(salt=authSecret, ikm=ecdhBytes, info="WebPush: info\x00" || subscriberPub || senderPub, L=32)
  const keyInfoPrefix = enc.encode('WebPush: info\x00');
  const keyInfo = new Uint8Array(keyInfoPrefix.length + 65 + 65);
  keyInfo.set(keyInfoPrefix);
  keyInfo.set(subscriberPub, keyInfoPrefix.length);
  keyInfo.set(senderPub, keyInfoPrefix.length + 65);
  const ikm = await hkdf(authSecret, ecdhBytes, keyInfo, 32);

  // Random salt (16 bytes)
  const salt = crypto.getRandomValues(new Uint8Array(16));

  // CEK = HKDF(salt, ikm, "Content-Encoding: aes128gcm\x00\x01", 16)
  const cekInfo   = new Uint8Array([...enc.encode('Content-Encoding: aes128gcm\x00'), 0x01]);
  const cek       = await hkdf(salt, ikm, cekInfo, 16);

  // NONCE = HKDF(salt, ikm, "Content-Encoding: nonce\x00\x01", 12)
  const nonceInfo = new Uint8Array([...enc.encode('Content-Encoding: nonce\x00'), 0x01]);
  const nonce     = await hkdf(salt, ikm, nonceInfo, 12);

  // AES-128-GCM encrypt: plaintext || 0x02 (padding delimiter, single record)
  const aesKey    = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const plaintext = new Uint8Array([...enc.encode(JSON.stringify(payload)), 0x02]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));

  // Build body: salt(16) | rs(4 BE) | keylen(1) | senderPub(65) | ciphertext
  const body = new Uint8Array(16 + 4 + 1 + 65 + ciphertext.length);
  const view = new DataView(body.buffer);
  body.set(salt, 0);
  view.setUint32(16, 4096, false); // record size
  body[20] = 65;                   // sender public key length
  body.set(senderPub, 21);
  body.set(ciphertext, 86);
  return body;
}

// Buat VAPID JWT (ES256) + Authorization header value
async function vapidAuth(endpoint, privB64, pubB64, subject) {
  const url      = new URL(endpoint);
  const audience = `${url.protocol}//${url.host}`;
  const enc      = new TextEncoder();

  const header  = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64url(enc.encode(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 43200, // 12h
    sub: subject,
  })));
  const input = `${header}.${payload}`;

  // Import private key via JWK (d = raw 32-byte scalar, x/y dari public key)
  const pubBytes = b64urlDecode(pubB64); // 65 bytes: 0x04 || x(32) || y(32)
  const jwk = {
    kty: 'EC', crv: 'P-256',
    d: privB64,
    x: b64url(pubBytes.slice(1, 33)),
    y: b64url(pubBytes.slice(33, 65)),
  };
  const privKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig     = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privKey, enc.encode(input));
  const jwt     = `${input}.${b64url(sig)}`;
  return `vapid t=${jwt}, k=${pubB64}`;
}

// Kirim satu push notification ke satu subscription
export async function sendWebPush(subscription, payload, env) {
  const { endpoint, p256dh, auth } = subscription;
  const privKey = env.VAPID_PRIVATE_KEY;
  const pubKey  = env.VAPID_PUBLIC_KEY;
  const subject = env.VAPID_SUBJECT || 'mailto:lacosmadiun@gmail.com';

  if (!privKey || !pubKey) {
    console.warn('[push] VAPID keys not configured');
    return { ok: false, error: 'VAPID not configured' };
  }

  try {
    const [body, authHeader] = await Promise.all([
      encryptPayload(payload, p256dh, auth),
      vapidAuth(endpoint, privKey, pubKey, subject),
    ]);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type':     'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        'Authorization':    authHeader,
        'TTL':              '86400',
      },
      body,
    });

    // 410 Gone / 404 = subscription expired
    if (res.status === 410 || res.status === 404) return { ok: false, expired: true };
    return { ok: res.ok, status: res.status };
  } catch (e) {
    console.error('[push] sendWebPush error:', e);
    return { ok: false, error: e.message };
  }
}

// ERP dan CRM berbagi tabel push_subscriptions. Tanpa pemilihan, user yang mengaktifkan
// notifikasi di kedua aplikasi (terpasang berdua di HP / dua tab) menerima tiap push dua
// kali. Aturan per user, berjenjang:
//   1. langganan aplikasi tujuan;
//   2. kalau tidak ada: langganan lama tanpa `app` (NULL — klien sebelum kolom ini ada,
//      belum dibuka ulang; bisa ERP bisa CRM);
//   3. kalau tidak ada juga: langganan aplikasi lain (supaya push tidak hilang — service
//      worker-nya membaca `app` di payload untuk membuka aplikasi yang benar).
export function choosePushTargets(subscriptions, app) {
  if (!app) return subscriptions || [];
  const byUser = new Map();
  for (const sub of subscriptions || []) {
    const key = sub.user_id || `_${sub.id || sub.endpoint}`;
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(sub);
  }
  const out = [];
  for (const subs of byUser.values()) {
    const own = subs.filter(s => s.app === app);
    const unknown = subs.filter(s => !s.app);
    out.push(...(own.length ? own : unknown.length ? unknown : subs));
  }
  return out;
}

// Kirim ke banyak subscriptions, auto-cleanup yang expired.
// Penghapusan di-await: kalau tidak, ia bisa terpotong begitu waitUntil pemanggil selesai.
// opts.app ('erp' | 'crm'): pilih langganan aplikasi itu (choosePushTargets) dan ikut
// dikirim di payload supaya service worker aplikasi lain tahu ke mana harus membuka.
export async function sendPushToMany(subscriptions, payload, env, sbFetch, opts = {}) {
  const targets = choosePushTargets(subscriptions, opts.app);
  if (!targets.length) return { sent: 0, expired: 0, failed: 0 };
  const body = opts.app ? { ...payload, app: opts.app } : payload;
  const results = await Promise.allSettled(
    targets.map(sub => sendWebPush(sub, body, env).then(r => ({ sub, r })))
  );
  const done = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  const expiredIds = done.filter(v => v.r?.expired).map(v => v.sub.id).filter(Boolean);
  const failed = done.filter(v => !v.r?.ok && !v.r?.expired);
  // 401/403 = kunci VAPID tidak cocok, 413 = payload kebesaran, 429 = dibatasi layanan push.
  if (failed.length) console.warn('[push] gagal kirim:', failed.map(v => v.r?.status || v.r?.error).join(', '));
  await Promise.allSettled(expiredIds.map(id => sbFetch(env, `/push_subscriptions?id=eq.${id}`, { method: 'DELETE' })));
  return { sent: done.filter(v => v.r?.ok).length, expired: expiredIds.length, failed: failed.length + results.length - done.length };
}
