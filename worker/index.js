import opentype from 'opentype.js';
import { serveAttachmentThumbnail } from './modules/attachment-thumbnail.js';
import { handleGoogleReviews } from './modules/google-reviews.js';
import { TIMELINE_ACTIVE_STATUSES } from './modules/workflow.js';
import { createTimelineHandlers } from './modules/timeline-handlers.js';
import { createOrderPaymentHandler } from './modules/order-payment-handler.js';
import { createOrdersCoreHandler } from './modules/orders-core-handler.js';
import { createOrderMaterialAuditHandler } from './modules/order-material-audit-handler.js';
import { createPembukuanHandler } from './modules/pembukuan-handler.js';
import { createPurchaseHandler } from './modules/purchase-handler.js';
import { createHutangHandler } from './modules/hutang-handler.js';
import { createFinanceHandler } from './modules/finance/handler.ts';
import { createAttendanceHandler, createAdmsPushHandler } from './modules/attendance-handler.js';
import { createMediaHandler } from './modules/media-handler.js';
import { createPortfolioHandler } from './modules/portfolio-handler.js';
import { createArticlesHandler } from './modules/articles-handler.js';
import { createPdfTemplatesHandler } from './modules/pdf-templates-handler.js';
import { createOrderDocumentsHandler } from './modules/order-documents-handler.js';
import { createTaskHandler } from './modules/task-handler.js';
import { createLabelsHandler } from './modules/labels-handler.js';
import { createNotificationsHandler } from './modules/notifications-handler.js';
import { createPushHandler } from './modules/push-handler.js';
import { createHrHandler } from './modules/hr-handler.js';
import { createPayrollHandler } from './modules/payroll-handler.js';
import { createToolsHandler } from './modules/tools-handler.js';
import { createStockCountHandler } from './modules/stock-count-handler.js';
import { createHttpHelpers } from './modules/http.js';
import { composeProtectedRoutes } from './modules/router-compose.js';
import { getTrelloStatusConfig } from './modules/trello-workflow.js';
import { createCrmHandler } from './modules/crm/handler.js';
import { createCrmAi } from './modules/crm/ai.js';
import { settingsPatch } from './modules/settings-guard.js';
import { disconnectedCrmProvider } from './modules/crm/provider.js';
import { handleCrmDualhookWebhook } from './modules/crm/dualhook-webhook.js';
import { handleCrmKirimiWebhook } from './modules/crm/kirimi-webhook.js';
import { handleCrmKirimiWabaWebhook } from './modules/crm/kirimi-waba-webhook.js';
import { handleCrmMediaLink } from './modules/crm/kirimi-waba.js';
import { handleSlipMediaLink } from './modules/slip-wa.js';
import { handleCrmShortFile } from './modules/crm/file-links.js';
import { runCrmReminders } from './modules/crm/reminders.js';
import { createSubscriptionsHandler, runSubscriptionReminders } from './modules/subscriptions-handler.js';
import { runPenyusutan } from './modules/aset-tetap.js';
import { createClosingHarianHandler, runClosingReminders } from './modules/closing-harian-handler.js';
import { runAutoPost, autoPostPerluJalan } from './modules/auto-post.js';
import { runIndexNow, indexNowPerluJalan } from './modules/indexnow.js';
import { runLeaveQuotaReset, isUuid, hasExactPerm } from './modules/hr-common.js';
import { runSelfieRetensi } from './modules/absen-selfie.js';
import { createStokMutasiHandler } from './modules/stok-mutasi-handler.js';
import { guardRequest } from './modules/input-guard.js';
import { createTrelloProxyImage } from './modules/trello-proxy.js';
import { periksaIzinTulis } from './modules/izin-tulis.js';

/**
 * Database App — Cloudflare Worker v2
 *
 * Improvements vs v1:
 * - Auth pakai httpOnly cookie (bukan sessionStorage)
 * - Rate limiting pada endpoint login
 * - Refresh token mechanism
 * - Token revocation via KV store
 * - Proper CORS untuk Cloudflare Pages
 *
 * Env vars (set via wrangler secret):
 *   SUPABASE_URL     = https://xxxx.supabase.co
 *   SUPABASE_KEY     = service_role key
 *   APP_SECRET       = random string min 32 char
 *
 * KV Namespace (buat di dashboard Cloudflare):
 *   SESSIONS         = untuk revoked tokens & rate limiting
 */

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────
const ACCESS_TOKEN_TTL  = 60 * 60 * 8;        // 8 jam (detik)
const REFRESH_TOKEN_TTL = 60 * 60 * 24 * 30; // 30 hari (detik)
const LOGIN_MAX_ATTEMPTS = 5;                 // max gagal login
const LOGIN_WINDOW_SEC   = 60 * 5;           // per 5 menit

// ─────────────────────────────────────────────────────────────────────────────
// CORS
// ─────────────────────────────────────────────────────────────────────────────
function getAllowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  // Semua localhost diizinkan — di production tidak ada request dari localhost
  if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) return origin;
  const allowed = [
    'https://database-app-csk-dt8.pages.dev',
    'https://staging.database-app-csk-dt8.pages.dev',
    'https://app.lacosindonesia.com',
    'https://crm.lacosindonesia.com',
    'https://cms.lacosindonesia.com',
    'https://lacosindonesia.com',
    'https://www.lacosindonesia.com',
    'https://localhost',        // Capacitor Android (androidScheme: 'https')
    'capacitor://localhost',    // Capacitor iOS / fallback
  ].filter(Boolean);
  return allowed.includes(origin) ? origin : '';
}

function corsHeaders(allowedOrigin) {
  if (!allowedOrigin) return {};
  return {
    'Access-Control-Allow-Origin':      allowedOrigin,
    'Access-Control-Allow-Methods':     'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':     'Content-Type, Authorization, X-Lacos-Auth-Fallback, X-Lacos-Refresh-Token',
    'Access-Control-Allow-Credentials': 'true',   // wajib untuk cookie
    'Access-Control-Max-Age':           '86400',
  };
}

const { respond, ok, err } = createHttpHelpers({ corsHeaders });

// ─────────────────────────────────────────────────────────────────────────────
// CRYPTO HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function hmacSign(payload, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(payload)
  );
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function makeToken(payload, secret, ttlSec) {
  const data = btoa(JSON.stringify({
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
    jti: crypto.randomUUID(), // unique per token, bisa direvoke
  })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const sig = await hmacSign(data, secret);
  return `${data}.${sig}`;
}

async function verifyToken(token, secret) {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expected = await hmacSign(data, secret);
    if (expected !== sig) return null;
    const pad = (s) => s.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice((s.length + 2) % 4 || 4);
    const payload = JSON.parse(atob(pad(data)));
    if (Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function getCookie(request, name) {
  const cookies = request.headers.get('Cookie') || '';
  const match = cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function getBearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function wantsBearerAuth(request) {
  return (request.headers.get('X-Lacos-Auth-Fallback') || '').toLowerCase() === 'bearer';
}

function cookieSecurityAttrs(origin, requestUrl = '') {
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  const isSameSiteApi = /^https:\/\/api\.lacosindonesia\.com(?:\/|$)/.test(requestUrl);
  return (isLocal || isSameSiteApi) ? (isLocal ? 'SameSite=Lax' : 'Secure; SameSite=Lax') : 'Secure; SameSite=None';
}

function makeCookieHeader(name, value, maxAge, clear = false, session = false, origin = '', requestUrl = '') {
  const securityAttrs = cookieSecurityAttrs(origin, requestUrl);
  if (clear) {
    return `${name}=; Path=/; HttpOnly; ${securityAttrs}; Max-Age=0`;
  }
  // session=true → tidak ada Max-Age, cookie hilang saat browser ditutup
  const maxAgePart = session ? '' : `; Max-Age=${maxAge}`;
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; ${securityAttrs}${maxAgePart}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// RATE LIMITING (pakai KV)
// Setiap put harus sertakan expirationTtl — tanpanya CF KV akan buat entry permanent
// ─────────────────────────────────────────────────────────────────────────────
async function checkRateLimit(env, email) {
  if (!env.SESSIONS) return false;
  const key = `ratelimit:${email}`;
  const { value: raw } = await env.SESSIONS.getWithMetadata(key);
  const attempts = raw ? parseInt(raw) : 0;
  if (attempts >= LOGIN_MAX_ATTEMPTS) return true;
  await env.SESSIONS.put(key, String(attempts + 1), { expirationTtl: LOGIN_WINDOW_SEC });
  return false;
}

async function clearRateLimit(env, email) {
  if (!env.SESSIONS) return;
  await env.SESSIONS.delete(`ratelimit:${email}`);
}

async function getRateLimitAttempts(env, email) {
  if (!env.SESSIONS) return 0;
  const raw = await env.SESSIONS.get(`ratelimit:${email}`);
  return raw ? parseInt(raw) : 0;
}

// Rate limit endpoint PUBLIK (tanpa auth) berbasis IP — cegah spam/flood form.
// Return true = sudah lewat batas (harus ditolak). KV tidak ada → tidak memblokir.
async function checkPublicRateLimit(env, request, bucket, max, windowSec) {
  if (!env.SESSIONS) return false;
  const ip = request.headers.get('CF-Connecting-IP')
    || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim()
    || 'unknown';
  const key = `publicrl:${bucket}:${ip}`;
  const raw = await env.SESSIONS.get(key);
  const attempts = raw ? parseInt(raw) : 0;
  if (attempts >= max) return true;
  await env.SESSIONS.put(key, String(attempts + 1), { expirationTtl: windowSec });
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// TOKEN REVOCATION (pakai KV)
// ─────────────────────────────────────────────────────────────────────────────
async function revokeToken(env, jti, ttlSec) {
  if (!env.SESSIONS) return;
  await env.SESSIONS.put(`revoked:${jti}`, '1', { expirationTtl: ttlSec });
}

async function isRevoked(env, jti) {
  if (!env.SESSIONS) return false;
  const val = await env.SESSIONS.get(`revoked:${jti}`);
  return val !== null;
}

// ─────────────────────────────────────────────────────────────────────────────
// NEON FONT CALC — server-side opentype path tracing
// ─────────────────────────────────────────────────────────────────────────────
const _NEON_FONT_MAP = {
  'Sacramento':    'Sacramento',
  'GreatVibes':    'Great+Vibes',
  'PinyonScript':  'Pinyon+Script',
  'AlexBrush':     'Alex+Brush',
  'Allura':        'Allura',
  'DancingScript': 'Dancing+Script',
  'Raleway':       'Raleway:200',
  'JosefinSans':   'Josefin+Sans:100',
  'Montserrat':    'Montserrat:200',
  'Poppins':       'Poppins:100',
  'Nunito':        'Nunito:200',
  'Outfit':        'Outfit:200',
};
const _neonFontCache = new Map(); // key → opentype.Font (per isolate lifetime)

async function _loadNeonFontServer(key) {
  if (_neonFontCache.has(key)) return _neonFontCache.get(key);
  const family = _NEON_FONT_MAP[key];
  if (!family) throw new Error('Unknown font key: ' + key);
  const cssRes = await fetch(`https://fonts.googleapis.com/css?family=${family}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; U; Android 2.2; en-us; Nexus One Build/FRF91) AppleWebKit/533.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/533.1' },
  });
  const css = await cssRes.text();
  const urlMatch = css.match(/url\(['"]?([^'")\s]+)['"]?\)/i);
  if (!urlMatch) throw new Error('Font URL not found');
  const fontRes = await fetch(urlMatch[1]);
  const buf = await fontRes.arrayBuffer();
  const font = opentype.parse(buf);
  _neonFontCache.set(key, font);
  return font;
}

function _neonCapHeight(otFont) {
  const cap = otFont.tables?.os2?.sCapHeight;
  if (cap > 0) return cap;
  const gH = otFont.charToGlyph('H');
  if (gH && gH.yMax > 0) return gH.yMax;
  return otFont.ascender || otFont.unitsPerEm * 0.72;
}

function _quadLen(p0, p1, p2, n = 12) {
  let len = 0, px = p0.x, py = p0.y;
  for (let i = 1; i <= n; i++) {
    const t = i / n, mt = 1 - t;
    const x = mt*mt*p0.x + 2*mt*t*p1.x + t*t*p2.x;
    const y = mt*mt*p0.y + 2*mt*t*p1.y + t*t*p2.y;
    const dx = x-px, dy = y-py; len += Math.sqrt(dx*dx+dy*dy); px=x; py=y;
  }
  return len;
}

function _cubicLen(p0, p1, p2, p3, n = 12) {
  let len = 0, px = p0.x, py = p0.y;
  for (let i = 1; i <= n; i++) {
    const t = i / n, mt = 1 - t;
    const x = mt*mt*mt*p0.x + 3*mt*mt*t*p1.x + 3*mt*t*t*p2.x + t*t*t*p3.x;
    const y = mt*mt*mt*p0.y + 3*mt*mt*t*p1.y + 3*mt*t*t*p2.y + t*t*t*p3.y;
    const dx = x-px, dy = y-py; len += Math.sqrt(dx*dx+dy*dy); px=x; py=y;
  }
  return len;
}

function _glyphPathLen(glyph) {
  const cmds = glyph.path?.commands;
  if (!cmds?.length) return 0;
  let len = 0, cx = 0, cy = 0, sx = 0, sy = 0;
  for (const cmd of cmds) {
    if      (cmd.type === 'M') { cx=cmd.x; cy=cmd.y; sx=cx; sy=cy; }
    else if (cmd.type === 'L') { const dx=cmd.x-cx,dy=cmd.y-cy; len+=Math.sqrt(dx*dx+dy*dy); cx=cmd.x; cy=cmd.y; }
    else if (cmd.type === 'Q') { len+=_quadLen({x:cx,y:cy},{x:cmd.x1,y:cmd.y1},{x:cmd.x,y:cmd.y}); cx=cmd.x; cy=cmd.y; }
    else if (cmd.type === 'C') { len+=_cubicLen({x:cx,y:cy},{x:cmd.x1,y:cmd.y1},{x:cmd.x2,y:cmd.y2},{x:cmd.x,y:cmd.y}); cx=cmd.x; cy=cmd.y; }
    else if (cmd.type === 'Z') { cx=sx; cy=sy; }
  }
  return len;
}

function _computeNeonLine(text, otFont, heightCm, divisor) {
  const capH = _neonCapHeight(otFont);
  const scale = heightCm / capH;
  let totalPath = 0;
  for (const char of [...text]) {
    const g = otFont.charToGlyph(char);
    if (g) totalPath += _glyphPathLen(g);
  }
  return (totalPath * scale) / divisor;
}

function _getNeonBoundsCm(text, otFont, heightCm) {
  const scale = heightCm / _neonCapHeight(otFont);
  let maxY = 0, w = 0;
  for (const char of [...text]) {
    const g = otFont.charToGlyph(char);
    if (!g) continue;
    w += (g.advanceWidth || 0) * scale;
    if (g.yMax > maxY) maxY = g.yMax;
  }
  return { w, h: maxY * scale };
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPABASE HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function sbFetch(env, path, options = {}) {
  const url = `${env.SUPABASE_URL}/rest/v1${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type':  'application/json',
      'apikey':        env.SUPABASE_KEY,
      'Authorization': `Bearer ${env.SUPABASE_KEY}`,
      'Prefer':        'return=representation',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data, headers: res.headers };
}

// CRM membuat & mengubah order lewat handler ERP yang sama (nomor, guard transisi,
// Trello, timeline), bukan menulis tabel orders sendiri. Dibungkus arrow supaya
// handleOrders (didefinisikan di bawah) baru dibaca saat dipanggil.
const handleCrm = createCrmHandler({ sbFetch, ok, err, respond, provider: disconnectedCrmProvider,
  ai: createCrmAi(),
  erp: {
    orders: (request, env, id, user, ctx) => handleOrders(request, env, '', id, user, ctx),
    orderItems: (request, env, orderId) => handleOrderItems(request, env, '', orderId, undefined),
  },
});

const { handleOrderTimeline, handleTimelineOrders } = createTimelineHandlers({
  sbFetch,
  ok,
  err,
  timelineStatuses: TIMELINE_ACTIVE_STATUSES,
});

const handleOrderPayments = createOrderPaymentHandler({
  sbFetch,
  ok,
  err,
  respond,
  hasPermission,
});

const handleOrders = createOrdersCoreHandler({
  sbFetch,
  ok,
  err,
  respond,
  syncTrelloByOrderStatus,
  trelloRenameCard,
  trelloDeleteCard,
  ensureTrelloCard: ensureOrderTrelloCard,
});

const handleOrderMaterialAudit = createOrderMaterialAuditHandler({ sbFetch, ok, err });

const handlePembukuan = createPembukuanHandler({
  sbFetch,
  ok,
  err,
  respond,
  hasPermission,
});

const handlePurchases = createPurchaseHandler({
  sbFetch,
  ok,
  err,
  respond,
});

const handleHutang = createHutangHandler({
  sbFetch,
  ok,
  err,
  respond,
});

const handleFinance = createFinanceHandler({
  sbFetch,
  ok,
  err,
  hasPermission,
});

const handleAttendance = createAttendanceHandler({
  sbFetch,
  ok,
  err,
  respond,
});

const handleAdmsPush = createAdmsPushHandler({ sbFetch });

const { handleMediaUpload, handleMediaDelete, handleMediaList, handleMediaReindexOcr } = createMediaHandler({ ok, err });
const { handlePortfolio }     = createPortfolioHandler({ sbFetch, ok, err });
const { handleArticles, publishScheduledArticles } = createArticlesHandler({ sbFetch, ok, err });
const { handlePdfTemplates }  = createPdfTemplatesHandler({ sbFetch, ok, err });
const { handleOrderDocuments } = createOrderDocumentsHandler({ sbFetch, ok, err, respond, insertTimeline });

const handleTasks     = createTaskHandler({ sbFetch, ok, err, respond, trelloEnsureChecklist, trelloAddCheckItem, trelloSetCheckItemState, trelloDeleteCheckItem });
const handleLabels    = createLabelsHandler({ sbFetch, ok, err });
const { handleNotifications, handleNotificationRead } = createNotificationsHandler({ sbFetch, ok, err, corsHeaders });
const { handlePush } = createPushHandler({ sbFetch, ok, err });
// Data HR memuat gaji, KTP, dan rekening bank, jadi tiap rute di dalamnya
// menjaga izinnya sendiri. Modul HR/payroll/absensi memakai pengecekan izin
// EKSAK dari modules/hr-common.js, bukan hasPermission di bawah: hasPermission
// memberi izin anak kepada pemegang izin induk, dan untuk HR itu berarti
// "lihat rekap gaji" ikut bisa mengunci & membayar gaji.
const { handleHr }      = createHrHandler({ sbFetch, ok, err, respond });
const { handlePayroll } = createPayrollHandler({ sbFetch, ok, err, respond });
const handleTools       = createToolsHandler({ sbFetch, ok, err, respond, hasPermission });
const handleStockCounts = createStockCountHandler({ sbFetch, ok, err, respond, hasPermission });
const { handleSubscriptions, handleSubscriptionCharges } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
const handleClosingHarian = createClosingHarianHandler({ sbFetch, ok, err, respond });
const handleStokMutasi = createStokMutasiHandler({ sbFetch, ok, err, respond });

async function sbSignIn(env, email, password) {
  const url = `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': env.SUPABASE_KEY },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTH MIDDLEWARE
// ─────────────────────────────────────────────────────────────────────────────
async function requireAuth(request, env) {
  const token = getCookie(request, 'access_token') || getBearerToken(request);
  if (!token) return null;

  const payload = await verifyToken(token, env.APP_SECRET);
  if (!payload || payload.type !== 'access') return null;

  // Cek apakah token sudah di-revoke
  if (payload.jti && await isRevoked(env, payload.jti)) return null;

  return payload;
}

// ─────────────────────────────────────────────────────────────────────────────
// ROUTE HANDLERS
// ─────────────────────────────────────────────────────────────────────────────

// POST /auth/login
async function handleLogin(request, env, origin) {
  let email, password;
  try {
    ({ email, password } = await request.json());
  } catch {
    return err('Request tidak valid', 400, origin);
  }

  if (!email || !password) {
    return err('Email dan password wajib diisi', 400, origin);
  }

  // Rate limit per email (bukan IP — office bisa share IP yang sama)
  const blocked = await checkRateLimit(env, email);
  if (blocked) {
    return new Response(
      JSON.stringify({ error: `Terlalu banyak percobaan login. Coba lagi dalam ${LOGIN_WINDOW_SEC / 60} menit.`, retryAfter: LOGIN_WINDOW_SEC }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': String(LOGIN_WINDOW_SEC), ...corsHeaders(origin) } },
    );
  }

  const { ok: signedIn, data } = await sbSignIn(env, email, password);
  if (!signedIn || !data.user) {
    const attempts = await getRateLimitAttempts(env, email);
    const remaining = Math.max(0, LOGIN_MAX_ATTEMPTS - attempts);
    if (remaining > 0) {
      return err(`Email atau password salah. Sisa percobaan: ${remaining}`, 401, origin);
    }
    return new Response(
      JSON.stringify({ error: `Terlalu banyak percobaan login. Coba lagi dalam ${LOGIN_WINDOW_SEC / 60} menit.`, retryAfter: LOGIN_WINDOW_SEC }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': String(LOGIN_WINDOW_SEC), ...corsHeaders(origin) } },
    );
  }

  // Login berhasil — reset rate limit
  await clearRateLimit(env, email);

  // Ambil role + nama + permissions dari app_users JOIN roles
  const { data: appUserData } = await sbFetch(env, `/app_users?id=eq.${data.user.id}&select=*,roles(id,nama,permissions,kind)`);
  const appUser = Array.isArray(appUserData) ? appUserData[0] : null;

  // Default-deny: harus ada record app_users yang aktif
  if (!appUser || appUser.active === false) {
    return err('Akun Anda belum disetujui oleh Admin atau telah dinonaktifkan. Silakan hubungi Admin.', 403, origin);
  }

  const role         = appUser.roles?.nama || appUser.role || 'cs';
  const roleCategory = appUser.roles?.kind || null;
  const nama         = appUser.nama || data.user.email;
  const avatar_url   = appUser.avatar_url || null;
  const is_onboarded = appUser.is_onboarded !== false;
  const permissions  = appUser.roles?.permissions || appUser.role_permissions || resolveDefaultPermissions(role);

  // Buat access token (8 jam) + refresh token (7 hari)
  const [accessToken, refreshToken] = await Promise.all([
    makeToken({ userId: data.user.id, email: data.user.email, role, roleCategory, nama, permissions, avatar_url, is_onboarded, type: 'access' }, env.APP_SECRET, ACCESS_TOKEN_TTL),
    makeToken({ userId: data.user.id, email: data.user.email, role, roleCategory, nama, permissions, avatar_url, is_onboarded, type: 'refresh' }, env.APP_SECRET, REFRESH_TOKEN_TTL),
  ]);

  const body = { ok: true, id: data.user.id, email: data.user.email, role, roleCategory, nama, permissions, avatar_url, is_onboarded };
  if (wantsBearerAuth(request)) {
    body.authMode = 'bearer';
    body.accessToken = accessToken;
    body.refreshToken = refreshToken;
  }

  return respond(
    body,
    200,
    origin,
    {
      'Set-Cookie': [
        makeCookieHeader('access_token',  accessToken,  ACCESS_TOKEN_TTL, false, false, origin, request.url),
        makeCookieHeader('refresh_token', refreshToken, REFRESH_TOKEN_TTL, false, false, origin, request.url),
      ],
    }
  );
}

// POST /auth/register — pendaftaran mandiri (pending verifikasi admin)
async function handleRegister(request, env, origin) {
  // Peran TIDAK dipilih pendaftar (audit 26 Nov 2026): dulu `role_id` kiriman klien disimpan apa
  // adanya, termasuk Admin, dan satu klik "Setujui" memberi akses penuh. Admin memilih peran saat
  // menyetujui (PUT /users/:id menolak mengaktifkan akun tanpa peran).
  let email, password, nama, avatar_url;
  try {
    ({ email, password, nama, avatar_url } = await request.json());
  } catch {
    return err('Request tidak valid', 400, origin);
  }

  if (!email || !password || !nama) {
    return err('Email, password, dan nama wajib diisi', 400, origin);
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanNama  = nama.trim();

  if (password.length < 6) {
    return err('Password minimal 6 karakter', 400, origin);
  }

  // Rate limit check
  const blocked = await checkRateLimit(env, cleanEmail);
  if (blocked) {
    return new Response(
      JSON.stringify({ error: `Terlalu banyak percobaan registrasi. Coba lagi dalam 5 menit.`, retryAfter: 300 }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '300', ...corsHeaders(origin) } }
    );
  }

  // Buat akun di Supabase Auth (via Service Role API)
  const authRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': env.SUPABASE_KEY,
      'Authorization': `Bearer ${env.SUPABASE_KEY}`
    },
    body: JSON.stringify({
      email: cleanEmail,
      password: password,
      email_confirm: true,
      user_metadata: { nama: cleanNama }
    })
  });

  if (!authRes.ok) {
    const errBody = await authRes.json().catch(() => ({}));
    const msg = errBody.msg || errBody.message || errBody.error_description || 'Gagal mendaftarkan akun';
    return err(msg, authRes.status || 400, origin);
  }

  const newUser = await authRes.json();
  const userId = newUser.id || newUser.user?.id;
  if (!userId) return err('Gagal mendapatkan ID pengguna baru', 500, origin);

  // Buat record di app_users berstatus active: false (Pending Admin Verification)
  //
  // `role` WAJIB diisi. Kolomnya masih TEXT NOT NULL tanpa default — sisa skema
  // awal (20260505193103); CHECK-nya sudah dibuang 2026-06-02 tapi NOT NULL-nya
  // tidak pernah. Mekanisme peran yang sebenarnya sekarang role_id -> roles
  // .permissions, dan SEMUA pembacaan kolom lama ini sudah ber-fallback
  // `|| 'cs'` (lihat baris 486, 622, 711, 873) — jadi 'cs' di sini konsisten
  // dengan yang dianggap default di tempat lain, bukan pemberian hak akses:
  // active:false membuat akunnya belum bisa dipakai sampai admin menyetujui.
  //
  // Tanpa baris ini INSERT-nya selalu gagal not-null violation, dan SETIAP
  // pendaftaran mandiri berakhir 500. Terverifikasi di skema produksi.
  const initialRole = 'cs';

  const { ok: appOk, status: appStatus, data: appData } = await sbFetch(env, '/app_users', {
    method: 'POST',
    body: JSON.stringify({
      id: userId,
      nama: cleanNama,
      role: initialRole,
      role_id: null,  // dipilih admin saat menyetujui
      active: false, // Wajib disetujui Admin
      avatar_url: avatar_url || null
    })
  });

  if (!appOk) {
    // Akun auth SUDAH terbuat di langkah sebelumnya. Kalau dibiarkan, emailnya
    // terkunci permanen: daftar ulang ditolak 422 "email sudah terdaftar",
    // sedangkan login juga gagal karena profilnya tidak ada. Persis inilah yang
    // menjebak dua akun di produksi sebelum perbaikan ini — urutan 500 lalu
    // 422 berulang di log. Jadi akun auth-nya dibatalkan supaya bisa dicoba
    // lagi; gagalnya penghapusan sengaja tidak menutupi error aslinya.
    await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: { 'apikey': env.SUPABASE_KEY, 'Authorization': `Bearer ${env.SUPABASE_KEY}` }
    }).catch(() => {});

    // Alasannya SELALU dicatat. sbFetch sudah mengembalikan status + body sejak
    // awal; handler ini yang membuangnya (`const { ok: appOk }`), sehingga
    // kegagalan not-null di atas tampil sebagai 500 kosong tanpa petunjuk apa
    // pun. Tetap tidak dikirim ke klien: endpoint ini tanpa autentikasi, dan
    // pesan PostgREST membocorkan bentuk skema.
    console.error('register: insert app_users gagal', appStatus, JSON.stringify(appData));
    return err('Gagal membuat profil pengguna', 500, origin);
  }

  return ok({
    ok: true,
    pending: true,
    message: 'Pendaftaran berhasil! Akun Anda sedang dalam proses verifikasi oleh Admin.'
  }, origin);
}

// POST /auth/refresh
async function handleRefresh(request, env, origin) {
  const refreshToken = getCookie(request, 'refresh_token') || (request.headers.get('X-Lacos-Refresh-Token') || '').trim();
  if (!refreshToken) return err('Refresh token tidak ada', 401, origin);

  const payload = await verifyToken(refreshToken, env.APP_SECRET);
  if (!payload || payload.type !== 'refresh') {
    return err('Refresh token tidak valid atau expired', 401, origin);
  }

  if (payload.jti && await isRevoked(env, payload.jti)) {
    return err('Refresh token sudah direvoke', 401, origin);
  }

  // Re-fetch app_users — biar perubahan active/role berlaku tanpa perlu re-login
  const { data: auData } = await sbFetch(env, `/app_users?id=eq.${payload.userId}&select=active,role,nama,roles(id,nama,permissions,kind)`);
  const au = Array.isArray(auData) ? auData[0] : null;
  if (!au || au.active === false) {
    return respond({ error: 'Akun dinonaktifkan' }, 403, origin, {
      'Set-Cookie': [
        makeCookieHeader('access_token',  '', 0, true, false, origin, request.url),
        makeCookieHeader('refresh_token', '', 0, true, false, origin, request.url),
      ],
    });
  }

  const freshRole         = au.roles?.nama || au.role || payload.role || 'cs';
  const freshRoleCategory = au.roles?.kind || payload.roleCategory || null;
  const freshNama         = au.nama || payload.nama || payload.email;
  const freshPerms        = au.roles?.permissions || resolveDefaultPermissions(freshRole);

  // Buat access token baru dengan data fresh dari DB
  const newAccessToken = await makeToken(
    {
      userId:       payload.userId,
      email:        payload.email,
      role:         freshRole,
      roleCategory: freshRoleCategory,
      nama:         freshNama,
      permissions:  freshPerms,
      type:         'access',
    },
    env.APP_SECRET,
    ACCESS_TOKEN_TTL
  );

  const body = {
    ok:           true,
    email:        payload.email,
    userId:       payload.userId,
    role:         freshRole,
    roleCategory: freshRoleCategory,
    nama:         freshNama,
    permissions:  freshPerms,
  };
  if (wantsBearerAuth(request) || request.headers.get('X-Lacos-Refresh-Token')) {
    body.authMode = 'bearer';
    body.accessToken = newAccessToken;
  }

  return respond(
    body,
    200,
    origin,
    { 'Set-Cookie': makeCookieHeader('access_token', newAccessToken, ACCESS_TOKEN_TTL, false, false, origin, request.url) }
  );
}

// POST /auth/logout
async function handleLogout(request, env, origin) {
  // Revoke kedua token
  const accessToken  = getCookie(request, 'access_token') || getBearerToken(request);
  const refreshToken = getCookie(request, 'refresh_token') || (request.headers.get('X-Lacos-Refresh-Token') || '').trim();

  const tasks = [];
  if (accessToken) {
    const p = await verifyToken(accessToken, env.APP_SECRET).catch(() => null);
    if (p?.jti) tasks.push(revokeToken(env, p.jti, ACCESS_TOKEN_TTL));
  }
  if (refreshToken) {
    const p = await verifyToken(refreshToken, env.APP_SECRET).catch(() => null);
    if (p?.jti) tasks.push(revokeToken(env, p.jti, REFRESH_TOKEN_TTL));
  }
  await Promise.all(tasks);

  return respond(
    { ok: true },
    200,
    origin,
    {
      'Set-Cookie': [
        makeCookieHeader('access_token',  '', 0, true, false, origin, request.url),
        makeCookieHeader('refresh_token', '', 0, true, false, origin, request.url),
      ],
    }
  );
}

// GET /auth/me — cek session aktif
async function handleMe(request, env, origin) {
  const payload = await requireAuth(request, env);
  if (!payload) return err('Unauthorized', 401, origin);

  let au = null;
  try {
    const { ok: o, data: auData } = await sbFetch(env, `/app_users?id=eq.${payload.userId}&select=*`);
    if (o && Array.isArray(auData) && auData.length > 0) {
      au = auData[0];
    }
  } catch {}

  if (au && au.active === false) {
    return err('Akun dinonaktifkan. Hubungi admin.', 403, origin);
  }

  return ok({
    userId:       payload.userId,
    email:        payload.email,
    role:         payload.role || 'cs',
    roleCategory: payload.roleCategory ?? null,
    nama:         au?.nama || payload.nama || payload.email,
    avatar_url:   au?.avatar_url || payload.avatar_url || null,
    is_onboarded: au ? (au.is_onboarded !== false) : true,
    permissions:  payload.permissions || resolveDefaultPermissions(payload.role || 'cs'),
  }, origin);
}

// POST /users/profile — update profile nama & avatar_url, set is_onboarded = true
async function handleProfileUpdate(request, env, origin, user) {
  let nama, avatar_url;
  try {
    ({ nama, avatar_url } = await request.json());
  } catch {
    return err('Request tidak valid', 400, origin);
  }
  const patch = {};
  if (nama && nama.trim()) patch.nama = nama.trim();
  if (avatar_url) patch.avatar_url = avatar_url;

  // Coba update dengan is_onboarded = true lebih dulu
  let patchFull = { ...patch, is_onboarded: true };
  let { ok: o } = await sbFetch(env, `/app_users?id=eq.${user.userId}`, {
    method: 'PATCH',
    body: JSON.stringify(patchFull),
  });

  // Jika gagal (karena kolom is_onboarded belum ada di DB), fallback update nama & avatar saja
  if (!o && Object.keys(patch).length > 0) {
    const resFallback = await sbFetch(env, `/app_users?id=eq.${user.userId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    o = resFallback.ok;
  }

  if (!o) return err('Gagal update profil', 500, origin);
  return ok({ ok: true, is_onboarded: true, nama: patch.nama || user.nama, avatar_url: patch.avatar_url || null }, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// PERMISSION HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Fallback permissions berdasarkan role string (untuk token lama yang belum ada permissions) */
function resolveDefaultPermissions(role) {
  const map = {
    admin:      ['all'],
    cs:         ['dashboard','penjualan','timeline','timeline_cs_actions','pelanggan','produk','calc','katalog','tasks'],
    design:     ['dashboard','timeline','timeline_design_actions','produk','calc','tasks'],
    production: ['dashboard','timeline','timeline_production_actions','pengadaan','database','supplier','tasks'],
  };
  return map[role] || map['cs'];
}

const CHILD_IMPLIES_PARENT = {
  'penjualan:view': 'penjualan',
  'penjualan:see_financial_summary': 'penjualan:view',
  'penjualan:create': 'penjualan',
  'penjualan:set_custom_deadline': 'penjualan:create',
  'penjualan:edit': 'penjualan',
  'penjualan:discount': 'penjualan:edit',
  'penjualan:price_override': 'penjualan:edit',
  'penjualan:change_cs': 'penjualan:edit',
  'penjualan:delete': 'penjualan',
  'penjualan:void': 'penjualan:delete',
  'penjualan:payments': 'penjualan',
  'penjualan:refund': 'penjualan:payments',
  'penjualan:documents': 'penjualan',
  'penjualan:print_sph': 'penjualan:documents',
  'penjualan:export': 'penjualan',
  'timeline:view': 'timeline',
  'timeline:cs_actions': 'timeline:view',
  'timeline:design_actions': 'timeline:view',
  'timeline:upload_proof': 'timeline:design_actions',
  'timeline:approve_design': 'timeline:design_actions',
  'timeline:revision_request': 'timeline:cs_actions',
  'timeline:production_actions': 'timeline:view',
  'timeline:spk_manage': 'timeline:production_actions',
  'timeline:production_photo': 'timeline:production_actions',
  'timeline:material_audit': 'timeline:production_actions',
  'timeline:checklist_edit': 'timeline:view',
  'timeline:set_deadline': 'timeline:checklist_edit',
  'timeline:print_spk': 'timeline:view',
  'timeline:upload_attachment': 'timeline:view',
  'timeline:reopen': 'timeline:view',
  'timeline_cs_actions': 'timeline:cs_actions',
  'timeline_design_actions': 'timeline:design_actions',
  'timeline_production_actions': 'timeline:production_actions',
  'tasks': 'timeline:checklist_edit',
  'database:view': 'database',
  'database:see_hpp': 'database:view',
  'database:create': 'database',
  'database:edit': 'database',
  'database:edit_price': 'database:edit',
  'database:stock_adjust': 'database',
  'database:stock_in': 'database:stock_adjust',
  'database:stock_out': 'database:stock_adjust',
  'supplier:view': 'supplier',
  'supplier:manage': 'supplier:view',
  'supplier:prices': 'supplier:manage',
  'calc:view': 'calc',
  'calc:see_hpp': 'calc:view',
  'calc:edit_margin': 'calc:view',
  'calc:save_product': 'calc:view',
  'calc:save_template': 'calc:view',
  'produk:view': 'produk',
  'produk:create': 'produk:view',
  'produk:edit': 'produk:view',
  'produk:delete': 'produk:view',
  'katalog:view': 'katalog',
  'katalog:edit_price': 'katalog:view',
  'keuangan:view': 'keuangan',
  'keuangan:see_laba': 'keuangan:view',
  'keuangan:see_cashflow': 'keuangan:view',
  'keuangan:transactions_view': 'keuangan:view',
  'keuangan:transactions_create': 'keuangan:transactions_view',
  'keuangan:cash_in': 'keuangan:transactions_view',
  'keuangan:cash_out': 'keuangan:transactions_view',
  'keuangan:journal_manage': 'keuangan:view',
  'keuangan:journal_post': 'keuangan:journal_manage',
  'keuangan:journal_edit': 'keuangan:journal_manage',
  'keuangan:period_closing': 'keuangan:view',
  'pengadaan:view': 'pengadaan',
  'pengadaan:create': 'pengadaan:view',
  'pengadaan:approve': 'pengadaan:view',
  'payables:view': 'keuangan',
  'payables:pay': 'payables:view',
  'pelanggan:view': 'pelanggan',
  'pelanggan:manage': 'pelanggan:view',
  'pelanggan:export': 'pelanggan:view',
  'pelanggan:piutang_aging': 'pelanggan:view',
  // Absensi & HR: semua kunci langsung di bawah modulnya (tidak berjenjang).
  // hasPermission memberi izin anak kepada pemegang izin induk; dengan jenjang
  // lama, "lihat absensi diri" ikut memberi "kelola absensi semua orang" dan
  // "lihat rekap gaji" ikut memberi "kunci & bayar gaji". Harus sinkron dengan
  // CHILD_IMPLIES_PARENT di frontend/modules/core/app-runtime.js.
  'absensi:view': 'absensi',
  'absensi:manage_all': 'absensi',
  'absensi:view_payroll': 'absensi',
  'absensi:edit_clock': 'absensi',
  'user_manager:manage': 'user_manager',
  'user_manager:roles': 'user_manager:manage',
  'settings:manage': 'settings',
  'settings:print_format': 'settings:manage',
  'marketing:view': 'marketing',
  'marketing:see_budget': 'marketing:view',
  'marketing:leads_manage': 'marketing:view',
  'marketing:leads_assign': 'marketing:leads_manage',
  'marketing:leads_export': 'marketing:leads_manage',
  'marketing:campaign_manage': 'marketing:view',
  'marketing:vouchers': 'marketing:campaign_manage',
  'portfolio': 'marketing',
  'portfolio:view': 'marketing',
  'portfolio:manage': 'portfolio:view',
  'blog': 'marketing',
  'blog:view': 'marketing',
  'blog:manage': 'blog:view',
  'media': 'marketing',
  'media:view': 'marketing',
  'media:upload': 'media:view',
  'leads': 'marketing',
  'leads:view': 'marketing',
  'hr:view': 'hr',
  'hr:employee_manage': 'hr',
  'hr:payroll_view': 'hr',
  'hr:payroll_process': 'hr',
  'hr:leave_manage': 'hr',
  'hr:overtime_manage': 'hr',
  'hr:loan_manage': 'hr',
  'hr:kpi_view': 'hr',
};

/** Cek apakah payload punya permission tertentu */
function hasPermission(payload, perm) {
  const perms = payload?.permissions || resolveDefaultPermissions(payload?.role || 'cs');
  if (!perms || !Array.isArray(perms)) return false;
  if (perms.includes('all')) return true;
  if (perms.includes(perm)) return true;

  if (!perm.includes(':')) {
    const hasChild = perms.some(p => p.startsWith(perm + ':') || CHILD_IMPLIES_PARENT[p] === perm);
    if (hasChild) return true;
  }

  const parent = CHILD_IMPLIES_PARENT[perm];
  if (parent && perms.includes(parent)) return true;

  return false;
}

/** Middleware: hanya admin (has 'all') */
async function requireAdmin(request, env, origin) {
  const payload = await requireAuth(request, env);
  if (!payload) return { payload: null, res: err('Unauthorized', 401, origin) };
  if (!hasPermission(payload, 'all')) return { payload: null, res: err('Forbidden — hanya admin', 403, origin) };
  return { payload, res: null };
}

// ─────────────────────────────────────────────────────────────────────────────
// CRUD HANDLERS — semua butuh auth
// ─────────────────────────────────────────────────────────────────────────────

async function handleMaterials(request, env, origin, id) {
  const method = request.method;

  if (method === 'GET' && !id) {
    // Supplier per-material = single source of truth di material_suppliers (bukan lagi
    // kolom materials.supplier yang di-deprecate). Field `supplier` di response diturunkan
    // dari baris material_suppliers yang is_default → nama supplier. Shape tetap: `supplier`
    // string (frontend `.s` & mobile tak berubah); nested array dibuang biar payload ramping.
    const { ok: o, data } = await sbFetch(env,
      '/materials?order=created_at.asc&select=*,material_suppliers(supplier_id,harga,is_default,suppliers(nama))');
    if (!o) return err('Gagal ambil data', 500, origin);
    const out = (Array.isArray(data) ? data : []).map((m) => {
      const ms = Array.isArray(m.material_suppliers) ? m.material_suppliers : [];
      const def = ms.find((x) => x.is_default) || ms[0] || null;
      const { material_suppliers, ...rest } = m;
      // Lean list semua supplier material ini (buat reciprocal view di modul Supplier &
      // enrichment chevron di list bahan baku). `supplier_harga` = harga supplier default —
      // TERPISAH dari harga_beli (acuan quoting Calculator, tetap tak disentuh).
      const suppliers = ms.map((x) => ({
        supplier_id: x.supplier_id,
        supplier_nama: x.suppliers?.nama ?? null,
        harga: x.harga,
        is_default: !!x.is_default,
      }));
      return {
        ...rest,
        supplier: def?.suppliers?.nama ?? null,
        supplier_harga: def?.harga ?? null,
        suppliers,
      };
    });
    return ok(out, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, '/materials', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal simpan: ' + JSON.stringify(data), 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    // Ambil harga lama untuk riwayat harga
    const { ok: go, data: oldD } = await sbFetch(env, `/materials?id=eq.${id}&select=harga_beli`);
    const oldPrice = go && Array.isArray(oldD) && oldD[0] ? oldD[0].harga_beli : null;
    const { ok: o, data } = await sbFetch(env, `/materials?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal update', 500, origin);
    // Catat riwayat kalau harga_beli berubah
    if (body.harga_beli !== undefined && Number(body.harga_beli) !== Number(oldPrice)) {
      sbFetch(env, '/material_price_history', {
        method: 'POST',
        body: JSON.stringify({ material_id: id, harga_lama: oldPrice, harga_baru: body.harga_beli }),
      }).catch(() => {});
    }
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/materials?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

async function handleMaterialHistory(request, env, origin, id) {
  if (request.method !== 'GET') return err('Method tidak diizinkan', 405, origin);
  const { ok: o, data } = await sbFetch(env,
    `/material_price_history?material_id=eq.${id}&order=created_at.desc&limit=30`);
  if (!o) return err('Gagal ambil riwayat', 500, origin);
  return ok(data, origin);
}

/**
 * Harga per-supplier untuk 1 material (material_suppliers). Terpisah dari materials.harga_beli
 * (acuan quoting Calculator, tidak disentuh) — ini murni buat Pengadaan pilih harga yang benar
 * sesuai supplier PO. Lihat CLAUDE.md § Finance Scope / memory project_bahan_baku.md.
 */
async function handleMaterialSuppliers(request, env, origin, materialId, subId) {
  const method = request.method;

  if (method === 'GET' && !subId) {
    const { ok: o, data } = await sbFetch(env,
      `/material_suppliers?material_id=eq.${materialId}&select=id,supplier_id,harga,is_default,updated_at&order=is_default.desc,updated_at.desc`);
    if (!o) return err('Gagal ambil harga supplier', 500, origin);
    const rows = Array.isArray(data) ? data : [];
    const supIds = [...new Set(rows.map(r => r.supplier_id))];
    const supMap = {};
    if (supIds.length) {
      const { data: sups } = await sbFetch(env, `/suppliers?id=in.(${supIds.join(',')})&select=id,nama`);
      (Array.isArray(sups) ? sups : []).forEach(s => { supMap[s.id] = s.nama; });
    }
    return ok(rows.map(r => ({ ...r, supplier_nama: supMap[r.supplier_id] || null })), origin);
  }

  if (method === 'POST' && !subId) {
    const body = await request.json();
    if (!body.supplier_id) return err('supplier_id wajib', 400, origin);
    if (body.harga === undefined || body.harga === null || Number(body.harga) < 0) {
      return err('harga wajib diisi dan tidak boleh negatif', 400, origin);
    }
    // Supplier pertama untuk material ini otomatis jadi default — supaya material yang punya
    // ≥1 supplier selalu punya supplier utama (dipakai GET /materials & daftar). Tanpa ini,
    // add supplier pertama bisa menghasilkan material tanpa default (supplier "hilang").
    let makeDefault = !!body.is_default;
    if (!makeDefault) {
      const { data: existing } = await sbFetch(env,
        `/material_suppliers?material_id=eq.${materialId}&select=id&limit=1`);
      if (!Array.isArray(existing) || existing.length === 0) makeDefault = true;
    }
    if (makeDefault) {
      await sbFetch(env, `/material_suppliers?material_id=eq.${materialId}`, {
        method: 'PATCH', body: JSON.stringify({ is_default: false }),
      });
    }
    const { ok: o, data } = await sbFetch(env, '/material_suppliers', {
      method: 'POST',
      body: JSON.stringify({
        material_id: materialId,
        supplier_id: body.supplier_id,
        harga: Number(body.harga),
        is_default: makeDefault,
      }),
    });
    if (!o) return err('Gagal simpan harga supplier: ' + JSON.stringify(data), 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }

  if (method === 'PUT' && subId) {
    const body = await request.json();
    const patch = { updated_at: new Date().toISOString() };
    if (body.harga !== undefined) {
      if (Number(body.harga) < 0) return err('harga tidak boleh negatif', 400, origin);
      patch.harga = Number(body.harga);
    }
    if (body.is_default !== undefined) patch.is_default = !!body.is_default;
    if (patch.is_default) {
      await sbFetch(env, `/material_suppliers?material_id=eq.${materialId}&id=neq.${subId}`, {
        method: 'PATCH', body: JSON.stringify({ is_default: false }),
      });
    }
    const { ok: o, data } = await sbFetch(env, `/material_suppliers?id=eq.${subId}`, {
      method: 'PATCH', body: JSON.stringify(patch),
    });
    if (!o) return err('Gagal update harga supplier', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }

  if (method === 'DELETE' && subId) {
    const { ok: o } = await sbFetch(env, `/material_suppliers?id=eq.${subId}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus harga supplier', 500, origin);
    return ok({ ok: true }, origin);
  }

  return err('Method tidak diizinkan', 405, origin);
}

async function handleSuppliers(request, env, origin, id) {
  const method = request.method;

  if (method === 'GET' && !id) {
    const { ok: o, data } = await sbFetch(env, '/suppliers?order=created_at.asc');
    if (!o) return err('Gagal ambil data', 500, origin);
    return ok(data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, '/suppliers', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal simpan', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, `/suppliers?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal update', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/suppliers?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

async function handleDataDump(request, env, origin, id) {
  // data_dump table schema:
  //   id (uuid), tipe (text), nilai (text), icon (text), created_at (timestamptz)
  //   urutan (int, nullable) — sort order for admin UI
  //   is_system (bool, default false) — flag for seed/system entries
  //   description (text, nullable) — long-form explanation for admin UX
  //
  // POST/PUT accept new fields; GET returns all fields (with NULLs for old entries)
  // Full backward compatibility — old entries without new fields work fine.

  const method = request.method;

  if (method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/data_dump?order=created_at.asc');
    if (!o) return err('Gagal ambil data', 500, origin);
    return ok(data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, '/data_dump', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal simpan', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, `/data_dump?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal update', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/data_dump?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

async function handleSettings(request, env, origin, user) {
  const method = request.method;

  if (method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/settings?id=eq.1');
    if (!o) return err('Gagal ambil settings', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'PUT') {
    // Per kolom + izin halaman penulisnya (settings-guard.js). Kolom lain — PPN,
    // metode HPP, payroll/absensi, crm_policy — hanya lewat endpoint masing-masing.
    let body;
    try { body = await request.json(); } catch { return err('Isi permintaan harus JSON', 400, origin); }
    const { ok: got, data: rows } = await sbFetch(env, '/settings?id=eq.1');
    if (!got) return err('Gagal ambil settings', 500, origin);
    const current = Array.isArray(rows) ? rows[0] : rows;
    const { patch, status, error } = settingsPatch(body, current, (perm) => hasExactPerm(user, perm));
    if (error) return err(error, status, origin);
    if (!Object.keys(patch).length) return ok(current, origin);
    const { ok: o, data } = await sbFetch(env, '/settings?id=eq.1', {
      method: 'PATCH', body: JSON.stringify(patch),
    });
    if (!o) return err('Gagal simpan settings', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}
// GET terbuka untuk semua user authed (dipakai Calculator utk quote), write admin-only
// (per keputusan bisnis: harga2 ini sensitif, hanya admin yg boleh ubah dari Settings).
async function handleCalcConfigs(request, env, origin, id, user) {
  const method = request.method;

  if (method === 'GET' && !id) {
    const { ok: o, data } = await sbFetch(env, '/calc_price_configs?order=calc_type.asc,sort_order.asc');
    if (!o) return err('Gagal ambil calc configs', 500, origin);
    return ok(data, origin);
  }
  if (!hasPermission(user, 'all')) return err('Forbidden — hanya admin', 403, origin);
  if (method === 'POST') {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, '/calc_price_configs', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal simpan calc config', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    body.updated_at = new Date().toISOString();
    const { ok: o, data } = await sbFetch(env, `/calc_price_configs?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify(body),
    });
    if (!o) return err('Gagal update calc config', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/calc_price_configs?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus calc config', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// POST /calc/letter-width — estimasi lebar total teks (cm) pakai font-metrics asli
// (reuse mesin opentype yang sama dgn neon simulator) utk HPP Channel Letter yang
// membedakan huruf sempit ("I") vs lebar ("W") pada tinggi yang sama, bukan flat rate.
async function handleCalcLetterWidth(request, env, origin) {
  if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);
  try {
    const body = await request.json().catch(() => ({}));
    const { text, heightCm, fontKey } = body || {};
    const key = fontKey && _NEON_FONT_MAP[fontKey] ? fontKey : 'Montserrat';
    if (!text || !(Number(heightCm) > 0)) return err('text dan heightCm wajib diisi', 400, origin);
    const otFont = await _loadNeonFontServer(key);
    const scale = Number(heightCm) / _neonCapHeight(otFont);
    let widthCm = 0;
    for (const char of [...String(text)]) {
      if (char === ' ') continue;
      const g = otFont.charToGlyph(char);
      if (g) widthCm += (g.advanceWidth || 0) * scale;
    }
    return ok({ widthCm: Math.round(widthCm * 100) / 100, fontKey: key }, origin);
  } catch (e) {
    return err('Gagal hitung lebar huruf: ' + e.message, 500, origin);
  }
}

async function handleTemplates(request, env, origin, id) {
  const method = request.method;

  if (method === 'GET' && !id) {
    const { ok: s, data } = await sbFetch(env, '/templates?order=created_at.asc');
    if (!s) return err('Gagal ambil templates', 500, origin);
    return ok(data, origin);
  }
  if (method === 'GET' && id) {
    const { ok: s, data } = await sbFetch(env, `/templates?id=eq.${id}`);
    if (!s) return err('Gagal ambil template', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: s, data } = await sbFetch(env, '/templates', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (!s) return err('Gagal simpan template', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    body.updated_at = new Date().toISOString();
    const { ok: s, data } = await sbFetch(env, `/templates?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify(body),
    });
    if (!s) return err('Gagal update template', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: s } = await sbFetch(env, `/templates?id=eq.${id}`, { method: 'DELETE' });
    if (!s) return err('Gagal hapus template', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

async function handleProducts(request, env, origin, id) {
  const method = request.method;
  if (method === 'GET' && !id) {
    const { ok: s, data } = await sbFetch(env, '/products?order=created_at.desc');
    if (!s) return err('Gagal ambil produk', 500, origin);
    return ok(data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: s, data } = await sbFetch(env, '/products', { method: 'POST', body: JSON.stringify(body) });
    if (!s) return err('Gagal simpan produk', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    body.updated_at = new Date().toISOString();
    const { ok: s, data } = await sbFetch(env, `/products?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (!s) return err('Gagal update produk', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: s } = await sbFetch(env, `/products?id=eq.${id}`, { method: 'DELETE' });
    if (!s) return err('Gagal hapus produk', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// FINISHING OPTIONS (protected management)
// ─────────────────────────────────────────────────────────────────────────────
async function handleFinishingOptions(request, env, origin, id) {
  const method = request.method;
  if (method === 'GET') {
    const { data } = await sbFetch(env, '/finishing_options?order=urutan.asc,created_at.asc');
    return ok(Array.isArray(data) ? data : [], origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    const { ok: s, data } = await sbFetch(env, '/finishing_options', {
      method: 'POST',
      body: JSON.stringify({ nama: body.nama, harga_per_m2: body.harga_per_m2 || 0, price_flat: body.price_flat || 0, urutan: body.urutan || 0, product_id: body.product_id || null, group_name: body.group_name || 'Finishing', group_order: body.group_order || 0, display_type: body.display_type || 'cards', color_hex: body.color_hex || null, icon: body.icon || null, is_none_option: body.is_none_option || false, active: body.active !== false, thumbnail_url: body.thumbnail_url || null, description: body.description || null, layer_url: body.layer_url || null }),
    });
    if (!s) return err('Gagal simpan finishing', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const patch = {};
    if (body.nama         !== undefined) patch.nama         = body.nama;
    if (body.harga_per_m2 !== undefined) patch.harga_per_m2 = body.harga_per_m2;
    if (body.active         !== undefined) patch.active         = body.active;
    if (body.urutan         !== undefined) patch.urutan         = body.urutan;
    if (body.product_id     !== undefined) patch.product_id     = body.product_id;
    if (body.price_flat     !== undefined) patch.price_flat     = body.price_flat;
    if (body.group_name     !== undefined) patch.group_name     = body.group_name;
    if (body.group_order    !== undefined) patch.group_order    = body.group_order;
    if (body.display_type   !== undefined) patch.display_type   = body.display_type;
    if (body.color_hex      !== undefined) patch.color_hex      = body.color_hex;
    if (body.icon           !== undefined) patch.icon           = body.icon;
    if (body.is_none_option   !== undefined) patch.is_none_option   = body.is_none_option;
    if (body.thumbnail_url    !== undefined) patch.thumbnail_url    = body.thumbnail_url;
    if (body.description      !== undefined) patch.description      = body.description;
    if (body.layer_url        !== undefined) patch.layer_url        = body.layer_url;
    const { ok: s, data } = await sbFetch(env, `/finishing_options?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (!s) return err('Gagal update finishing', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    await sbFetch(env, `/finishing_options?id=eq.${id}`, { method: 'DELETE' });
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// PRODUCT VARIANTS (protected management)
// ─────────────────────────────────────────────────────────────────────────────
async function handleProductVariants(request, env, origin, id) {
  const method = request.method;
  const url = new URL(request.url);
  if (method === 'GET') {
    const productId = url.searchParams.get('product_id');
    const q = productId
      ? `/product_variants?product_id=eq.${productId}&order=urutan.asc,created_at.asc`
      : '/product_variants?order=urutan.asc,created_at.asc';
    const { data } = await sbFetch(env, q);
    return ok(Array.isArray(data) ? data : [], origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    if (!body.product_id || !body.nama) return err('product_id dan nama wajib', 400, origin);
    const { ok: s, data } = await sbFetch(env, '/product_variants', {
      method: 'POST',
      body: JSON.stringify({ product_id: body.product_id, nama: body.nama, harga_per_m2: body.harga_per_m2 || 0, urutan: body.urutan || 0 }),
    });
    if (!s) return err('Gagal simpan variant', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const patch = {};
    if (body.nama        !== undefined) patch.nama         = body.nama;
    if (body.harga_per_m2 !== undefined) patch.harga_per_m2 = body.harga_per_m2;
    if (body.active      !== undefined) patch.active       = body.active;
    if (body.urutan      !== undefined) patch.urutan       = body.urutan;
    const { ok: s, data } = await sbFetch(env, `/product_variants?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (!s) return err('Gagal update variant', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    await sbFetch(env, `/product_variants?id=eq.${id}`, { method: 'DELETE' });
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC CATALOG (no auth — open to landing page)
// ─────────────────────────────────────────────────────────────────────────────
async function handlePublic(request, env, path, pubCors) {
  const method = request.method;

  // GET /public/font/:key — proxy Google Fonts TTF for opentype.js
  if (path.startsWith('/public/font/') && method === 'GET') {
    const FONT_MAP = {
      'Sacramento':    'Sacramento',
      'GreatVibes':    'Great+Vibes',
      'PinyonScript':  'Pinyon+Script',
      'AlexBrush':     'Alex+Brush',
      'Allura':        'Allura',
      'DancingScript': 'Dancing+Script',
      'Raleway':       'Raleway:200',
      'JosefinSans':   'Josefin+Sans:100',
      'Montserrat':    'Montserrat:200',
      'Poppins':       'Poppins:100',
      'Nunito':        'Nunito:200',
      'Outfit':        'Outfit:200',
    };
    const key = path.replace('/public/font/', '');
    const family = FONT_MAP[key];
    if (!family) return new Response('Not found', { status: 404, headers: pubCors });
    try {
      const cssRes = await fetch(`https://fonts.googleapis.com/css?family=${family}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Linux; U; Android 2.2; en-us; Nexus One Build/FRF91) AppleWebKit/533.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/533.1' },
      });
      const css = await cssRes.text();
      const urlMatch = css.match(/url\(['"]?([^'")\s]+)['"]?\)/i);
      if (!urlMatch) return new Response('Font URL not found. CSS: ' + css.slice(0, 300), { status: 502, headers: pubCors });
      const fontRes = await fetch(urlMatch[1]);
      const buffer = await fontRes.arrayBuffer();
      return new Response(buffer, {
        status: 200,
        headers: { 'Content-Type': 'font/truetype', 'Cache-Control': 'public, max-age=604800', ...pubCors },
      });
    } catch (e) {
      return new Response('Font load error: ' + e.message, { status: 502, headers: pubCors });
    }
  }

  // GET /public/catalog
  if (path === '/public/catalog' && method === 'GET') {
    const [{ data: products }, { data: variants }, { data: finishing }] = await Promise.all([
      sbFetch(env, '/products?public_enabled=eq.true&order=created_at.asc&select=id,nama,lebar,tinggi,satuan,harga_jual,foto_url,pricing_model,kategori,layer_url'),
      sbFetch(env, '/product_variants?active=eq.true&order=urutan.asc,created_at.asc'),
      sbFetch(env, '/finishing_options?active=eq.true&order=group_order.asc,urutan.asc,created_at.asc&select=id,nama,harga_per_m2,price_flat,product_id,group_name,group_order,display_type,color_hex,icon,is_none_option,thumbnail_url,description,is_per_side,layer_url'),
    ]);
    const variantsByProduct = {};
    (Array.isArray(variants) ? variants : []).forEach(v => {
      if (!variantsByProduct[v.product_id]) variantsByProduct[v.product_id] = [];
      variantsByProduct[v.product_id].push({
        id: v.id, nama: v.nama,
        harga_per_m2: Number(v.harga_per_m2 || 0),
        harga_per_pcs: Number(v.harga_per_pcs || 0),
        min_order: Number(v.min_order || 1),
        sides: Number(v.sides || 1),
      });
    });
    // Group finishing options by product_id → group_name
    const finishingByProduct = {};
    (Array.isArray(finishing) ? finishing : []).forEach(f => {
      if (!f.product_id) return;
      if (!finishingByProduct[f.product_id]) finishingByProduct[f.product_id] = {};
      const gName = f.group_name || 'Finishing';
      if (!finishingByProduct[f.product_id][gName]) {
        finishingByProduct[f.product_id][gName] = {
          group_name: gName,
          group_order: Number(f.group_order || 0),
          display_type: f.display_type || 'cards',
          options: [],
        };
      }
      finishingByProduct[f.product_id][gName].options.push({
        id: f.id,
        nama: f.nama,
        harga_per_m2: Number(f.harga_per_m2 || 0),
        price_flat: Number(f.price_flat || 0),
        color_hex: f.color_hex || null,
        icon: f.icon || null,
        is_none_option: f.is_none_option || false,
        thumbnail_url: f.thumbnail_url || null,
        description: f.description || null,
        is_per_side: f.is_per_side || false,
        layer_url: f.layer_url || null,
      });
    });
    const catalog = (Array.isArray(products) ? products : []).map(p => {
      const model = p.pricing_model || 'area';
      const pVariants = variantsByProduct[p.id] || [];
      if (!pVariants.length) {
        if (model === 'pcs') {
          pVariants.push({ id: `default:${p.id}`, nama: 'Standard', harga_per_m2: 0, harga_per_pcs: Number(p.harga_jual || 0), min_order: 1 });
        } else {
          const luas = Number(p.lebar) * Number(p.tinggi);
          const harga_per_m2 = luas > 0 ? Math.round(Number(p.harga_jual) / luas) : 0;
          pVariants.push({ id: `default:${p.id}`, nama: 'Standard', harga_per_m2, harga_per_pcs: 0, min_order: 1 });
        }
      }
      // finishing_groups: array sorted by group_order
      const fGroups = Object.values(finishingByProduct[p.id] || {})
        .sort((a, b) => a.group_order - b.group_order);
      return {
        id: p.id, nama: p.nama, satuan: p.satuan, foto_url: p.foto_url || null,
        pricing_model: model, kategori: p.kategori || null, layer_url: p.layer_url || null,
        variants: pVariants,
        finishing_groups: fGroups,
        // legacy flat array (backward compat)
        finishing: fGroups.flatMap(g => g.options.filter(o => !o.is_none_option)),
      };
    });
    const body = JSON.stringify({ products: catalog });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // POST /public/estimate
  if (path === '/public/estimate' && method === 'POST') {
    // Rate limit: maks 30 hitung / 60 dtk per IP (kalkulator harga — user wajar
    // beberapa kali ubah dimensi, jadi limit lebih longgar dari form lead)
    if (await checkPublicRateLimit(env, request, 'estimate', 30, 60))
      return new Response(JSON.stringify({ error: 'Terlalu banyak permintaan, coba lagi sebentar.' }), { status: 429, headers: { 'Content-Type': 'application/json', ...pubCors } });
    let body;
    try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } }); }
    const { product_id, variant_id, lebar, tinggi, qty, jumlah } = body || {};
    // Support both legacy finishing_id (single) and new finishing_ids (array)
    const finishing_ids = Array.isArray(body?.finishing_ids)
      ? body.finishing_ids.filter(Boolean)
      : body?.finishing_id ? [body.finishing_id] : [];
    if (!product_id || !variant_id)
      return new Response(JSON.stringify({ error: 'product_id dan variant_id wajib diisi' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
    // Dirangkai ke query produk/varian/finishing; dulu `product_id` berisi `…&select=…#` membuang
    // filter public_enabled dan membaca kolom apa pun (HPP, resep) tanpa login.
    if (!isUuid(product_id) || !(isUuid(variant_id) || /^default:[0-9a-f-]{36}$/i.test(String(variant_id))) || !finishing_ids.every(isUuid))
      return new Response(JSON.stringify({ error: 'Id produk, varian, atau finishing tidak valid' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });

    const isDefaultVariant = String(variant_id).startsWith('default:');

    const [{ data: prodD }, variantResult, { data: finD }] = await Promise.all([
      sbFetch(env, `/products?id=eq.${product_id}&public_enabled=eq.true&select=id,nama,lebar,tinggi,harga_jual,pricing_model`),
      isDefaultVariant
        ? Promise.resolve({ data: null })
        : sbFetch(env, `/product_variants?id=eq.${variant_id}&product_id=eq.${product_id}`),
      finishing_ids.length
        ? sbFetch(env, `/finishing_options?id=in.(${finishing_ids.map(id => `"${id}"`).join(',')})&select=id,nama,harga_per_m2,price_flat,is_per_side`)
        : Promise.resolve({ data: [] }),
    ]);

    const product = Array.isArray(prodD) ? prodD[0] : null;
    if (!product) return new Response(JSON.stringify({ error: 'Produk tidak ditemukan atau tidak tersedia' }), { status: 404, headers: { 'Content-Type': 'application/json', ...pubCors } });

    const model = product.pricing_model || 'area';
    // Re-sort sesuai urutan finishing_ids yang dikirim (DB tidak jamin urutan id=in.())
    const finRaw = Array.isArray(finD) ? finD : [];
    const finById = Object.fromEntries(finRaw.map(f => [String(f.id), f]));
    const finishingList = finishing_ids.map(id => finById[String(id)]).filter(Boolean);

    // Resolve variant
    let variant;
    if (isDefaultVariant) {
      if (model === 'pcs') {
        variant = { nama: 'Standard', harga_per_m2: 0, harga_per_pcs: Number(product.harga_jual || 0), min_order: 1, sides: 1 };
      } else {
        // lebar/tinggi di DB dalam meter → luas langsung dalam m²
        const luas = Number(product.lebar) * Number(product.tinggi);
        const harga_per_m2 = luas > 0 ? Math.round(Number(product.harga_jual) / luas) : 0;
        variant = { nama: 'Standard', harga_per_m2, harga_per_pcs: 0, min_order: 1, sides: 1 };
      }
    } else {
      variant = Array.isArray(variantResult.data) ? variantResult.data[0] : null;
      if (!variant) return new Response(JSON.stringify({ error: 'Variant tidak ditemukan' }), { status: 404, headers: { 'Content-Type': 'application/json', ...pubCors } });
    }
    const sides = Number(variant.sides || 1);

    let base_price, finishing_surcharge, subtotal, total, resultMeta;

    if (model === 'letter') {
      // Per-character model: harga_per_cm (dari finishing terpilih) × tinggi × jumlah_huruf
      const tinggiCm = Number(tinggi) || 0;
      const jumlahHuruf = Math.max(1, Math.round(Number(jumlah) || 1));
      if (!tinggiCm || !jumlahHuruf)
        return new Response(JSON.stringify({ error: 'tinggi dan jumlah wajib diisi' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      if (!finishingList.length)
        return new Response(JSON.stringify({ error: 'Pilih tipe material terlebih dahulu' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      const harga_per_cm = Number(finishingList[0].harga_per_m2 || 0);
      base_price = harga_per_cm * tinggiCm * jumlahHuruf;
      finishing_surcharge = 0;
      subtotal = base_price;
      total = Math.ceil(subtotal / 500) * 500;
      resultMeta = { pricing_model: 'letter', tinggi: tinggiCm, jumlah: jumlahHuruf, harga_per_cm, tipe: finishingList[0].nama };
    } else if (model === 'pcs') {
      // Per-piece model
      const jumlahPcs = Math.max(1, Math.round(Number(qty) || 1));
      const min_order = Number(variant.min_order || 1);
      if (jumlahPcs < min_order)
        return new Response(JSON.stringify({ error: `Minimum order ${min_order} pcs` }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      base_price = Number(variant.harga_per_pcs) * jumlahPcs;
      finishing_surcharge = 0;
      subtotal = base_price;
      total = Math.ceil(subtotal / 500) * 500;
      resultMeta = { pricing_model: 'pcs', qty: jumlahPcs, min_order, harga_per_pcs: Number(variant.harga_per_pcs) };
    } else {
      // Area model
      if (!lebar || !tinggi)
        return new Response(JSON.stringify({ error: 'lebar dan tinggi wajib diisi untuk produk area' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      const luas_m2 = (Number(lebar) * Number(tinggi)) / 10000;
      base_price = Number(variant.harga_per_m2) * luas_m2;
      // Multi-finishing: is_per_side options dikali jumlah sisi variant
      const fin_per_m2 = finishingList.reduce((s, f) => s + Number(f.harga_per_m2 || 0) * (f.is_per_side ? sides : 1), 0);
      const fin_flat   = finishingList.reduce((s, f) => s + Number(f.price_flat   || 0) * (f.is_per_side ? sides : 1), 0);
      finishing_surcharge = fin_per_m2 * luas_m2 + fin_flat;
      subtotal = base_price + finishing_surcharge;
      total = Math.ceil(subtotal / 500) * 500;
      resultMeta = { pricing_model: 'area', luas_m2: Math.round(luas_m2 * 10000) / 10000, lebar: Number(lebar), tinggi: Number(tinggi), harga_per_m2: Number(variant.harga_per_m2) };
    }

    const result = JSON.stringify({
      ...resultMeta,
      base_price: Math.round(base_price),
      finishing_surcharge: Math.round(finishing_surcharge),
      subtotal: Math.round(subtotal),
      total,
      breakdown: {
        product_nama: product.nama,
        variant_nama: variant.nama,
        finishing_list: finishingList.map(f => {
          const per_m2  = Number(f.harga_per_m2 || 0);
          const flat    = Number(f.price_flat   || 0);
          const mult    = f.is_per_side ? sides : 1;
          const calculated_price = Math.round((per_m2 * (resultMeta.luas_m2 || 0) + flat) * mult);
          return { id: f.id, nama: f.nama, calculated_price };
        }),
        // legacy single finishing compat
        finishing_nama: finishingList[0]?.nama || null,
        finishing_harga_per_m2: finishingList[0] ? Number(finishingList[0].harga_per_m2) : 0,
      },
    });
    return new Response(result, { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/brand-logos
  if (path === '/public/brand-logos' && method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/brand_logos?order=urutan.asc,created_at.asc&select=id,url,nama,portfolio_slug');
    if (!o) return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify(data || []), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', ...pubCors },
    });
  }


  // GET /public/shop
  if (path === '/public/shop' && method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/products?shop_enabled=eq.true&order=created_at.asc&select=id,nama,harga_jual,foto_url,lebar,tinggi,satuan,kategori,diskon');
    if (!o) return new Response(JSON.stringify({ error: 'Gagal ambil produk' }), { status: 500, headers: { 'Content-Type': 'application/json', ...pubCors } });
    const products = (Array.isArray(data) ? data : []).map(p => {
      let fotos = [];
      if (p.foto_url) {
        try { const a = JSON.parse(p.foto_url); fotos = Array.isArray(a) ? a : [p.foto_url]; }
        catch { fotos = [p.foto_url]; }
      }
      return { id: p.id, nama: p.nama, harga_jual: Number(p.harga_jual), foto_url: fotos[0] || null, fotos, lebar: p.lebar, tinggi: p.tinggi, satuan: p.satuan, kategori: p.kategori || null, diskon: p.diskon ?? null };
    });
    return new Response(JSON.stringify(products), { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/portfolio
  if (path === '/public/portfolio' && method === 'GET') {
    const pUrl = new URL(request.url);
    const brandFilter = pUrl.searchParams.get('brand');
    let sbPath = '/portfolio?published=eq.true&order=created_at.desc&select=id,judul,deskripsi,foto_url,foto_urls,kategori,urutan,created_at,brand_slugs,highlighted_brands';
    if (brandFilter && !/^[A-Za-z0-9_-]{1,60}$/.test(brandFilter))
      return new Response(JSON.stringify({ error: 'Brand tidak valid' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
    if (brandFilter) sbPath += `&brand_slugs=cs.{${brandFilter}}`;
    const { ok: o, data } = await sbFetch(env, sbPath);
    if (!o) return new Response(JSON.stringify({ error: 'Gagal ambil portfolio' }), { status: 500, headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify(data || []), { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/articles
  if (path === '/public/articles' && method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/articles?published=eq.true&order=published_at.desc,created_at.desc&select=id,judul,slug,ringkasan,foto_cover,kategori,published_at');
    if (!o) return new Response(JSON.stringify({ error: 'Gagal ambil artikel' }), { status: 500, headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify(data || []), { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/articles/:slug
  const slugMatch = path.match(/^\/public\/articles\/([^/]+)$/);
  if (slugMatch && method === 'GET') {
    const { ok: o, data } = await sbFetch(env, `/articles?slug=eq.${encodeURIComponent(slugMatch[1])}&published=eq.true&limit=1`);
    if (!o || !data?.length) return new Response(JSON.stringify({ error: 'Artikel tidak ditemukan' }), { status: 404, headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify(data[0]), { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // POST /public/leads
  if (path === '/public/leads' && method === 'POST') {
    // Rate limit: maks 5 submit / 60 dtk per IP (form lead — manusia submit 1-2x)
    if (await checkPublicRateLimit(env, request, 'leads', 5, 60))
      return new Response(JSON.stringify({ error: 'Terlalu banyak permintaan, coba lagi sebentar.' }), { status: 429, headers: { 'Content-Type': 'application/json', ...pubCors } });
    let body;
    try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } }); }
    const { nama, whatsapp, brief } = body || {};
    if (typeof nama !== 'string' || !nama.trim() || typeof whatsapp !== 'string' || !whatsapp.trim()) return new Response(JSON.stringify({ error: 'Nama dan WhatsApp wajib diisi' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
    if (brief != null && typeof brief !== 'string') return new Response(JSON.stringify({ error: 'Brief tidak valid' }), { status: 422, headers: { 'Content-Type': 'application/json', ...pubCors } });
    const digits = whatsapp.replace(/\D/g, '');
    const phone = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
    if (!/^62\d{8,13}$/.test(phone)) return new Response(JSON.stringify({ error: 'Nomor WhatsApp tidak valid' }), { status: 422, headers: { 'Content-Type': 'application/json', ...pubCors } });
    if (nama.length > 160 || String(brief || '').length > 4000) return new Response(JSON.stringify({ error: 'Isian terlalu panjang' }), { status: 422, headers: { 'Content-Type': 'application/json', ...pubCors } });
    const marketingOptIn = body.marketing_opt_in === true;
    const { ok, data, error } = await sbFetch(env, '/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: JSON.stringify({ nama: nama.trim(), whatsapp: whatsapp.trim(), brief: brief?.trim() || null, marketing_opt_in: marketingOptIn, marketing_opt_in_source: marketingOptIn ? 'landing_order_form_v1_20261007' : null }),
    });
    if (!ok) return new Response(JSON.stringify({ error: error || 'Gagal menyimpan lead' }), { status: 500, headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify({ success: true, id: data?.[0]?.id }), { status: 201, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/neon-config — divisor per font untuk simulator landing page
  if (path === '/public/neon-config' && method === 'GET') {
    const { ok, data } = await sbFetch(env, '/settings?id=eq.1');
    const divisors = (ok && data?.[0]?.neon_font_divisors) || {};
    return new Response(JSON.stringify({ divisors }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', ...pubCors },
    });
  }

  // POST /public/neon/calc — hitung panjang LED server-side (logic tidak expose ke client)
  if (path === '/public/neon/calc' && method === 'POST') {
    try {
      const body = await request.json().catch(() => ({}));
      const { fontKey, text, heightCm } = body;
      if (!_NEON_FONT_MAP[fontKey]) return new Response(JSON.stringify({ error: 'Invalid fontKey' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      if (!text || !(heightCm > 0)) return new Response(JSON.stringify({ error: 'text and heightCm required' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });

      const { ok, data } = await sbFetch(env, '/settings?id=eq.1');
      const divisors = (ok && data?.[0]?.neon_font_divisors) || {};
      const divisor = divisors[fontKey] ?? 2;

      const otFont = await _loadNeonFontServer(fontKey);
      const lines = String(text).split('\n').map(l => l.trim()).filter(l => l);
      if (!lines.length) return new Response(JSON.stringify({ error: 'Empty text' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });

      const ledCm = lines.reduce((s, l) => s + _computeNeonLine(l, otFont, heightCm, divisor), 0);
      const bounds = lines.map(l => _getNeonBoundsCm(l, otFont, heightCm));
      const wCm = Math.round(Math.max(...bounds.map(b => b.w)));
      const hCm = Math.round(bounds.reduce((s, b) => s + b.h, 0));

      return new Response(JSON.stringify({ ledCm: Math.round(ledCm * 10) / 10, wCm, hCm }), {
        headers: { 'Content-Type': 'application/json', ...pubCors },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json', ...pubCors } });
    }
  }

  // GET /public/google-reviews — rating & ulasan profil Google (worker/modules/google-reviews.js)
  if (path === '/public/google-reviews' && method === 'GET') {
    return handleGoogleReviews(env, pubCors);
  }

  // GET /public/site-settings
  if (path === '/public/site-settings' && method === 'GET') {
    const { ok, data } = await sbFetch(env, '/settings?id=eq.1');
    if (!ok || !data?.[0]) return new Response(JSON.stringify({}), { headers: { 'Content-Type': 'application/json', ...pubCors } });
    const s = data[0];
    return new Response(JSON.stringify({
      hero_video_url:        s.hero_video_url        || null,
      hero_video_mobile_url: s.hero_video_mobile_url || null,
      hero_poster_url:       s.hero_poster_url       || null,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', ...pubCors }
    });
  }

  // POST /public/newsletter
  if (path === '/public/newsletter' && method === 'POST') {
    let body;
    try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } }); }
    const email = (body?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(JSON.stringify({ error: 'Email tidak valid' }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
    }
    await sbFetch(env, '/newsletter_subscribers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
      body: JSON.stringify({ email }),
    });
    // Selalu return success (duplikat email = sudah subscribe, bukan error)
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  // GET /public/pdf-templates/active/:type — no auth, untuk landing page
  const pubPdfTplMatch = path.match(/^\/public\/pdf-templates\/active\/(.+)$/);
  if (pubPdfTplMatch && method === 'GET') {
    const type = pubPdfTplMatch[1];
    const { ok: o, data } = await sbFetch(env, `/pdf_templates?type=eq.${encodeURIComponent(type)}&is_active=eq.true&limit=1`);
    if (!o || !data?.length) return new Response(JSON.stringify({ error: 'Tidak ditemukan' }), { status: 404, headers: { 'Content-Type': 'application/json', ...pubCors } });
    return new Response(JSON.stringify(data[0]), { headers: { 'Content-Type': 'application/json', ...pubCors } });
  }

  return new Response(JSON.stringify({ error: 'Endpoint tidak ditemukan' }), { status: 404, headers: { 'Content-Type': 'application/json', ...pubCors } });
}

// ─────────────────────────────────────────────────────────────────────────────
// CUSTOMERS
// ─────────────────────────────────────────────────────────────────────────────
async function handleCustomers(request, env, origin, id) {
  const method = request.method;
  if (method === 'GET' && !id) {
    const { ok: o, data } = await sbFetch(env, '/customers?order=nama.asc');
    if (!o) return err('Gagal ambil data', 500, origin);
    return ok(data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    if (!body.nama) return err('Nama wajib diisi', 400, origin);
    const { ok: o, data } = await sbFetch(env, '/customers', { method: 'POST', body: JSON.stringify(body) });
    if (!o) return err('Gagal simpan', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, `/customers?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (!o) return err('Gagal update', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/customers?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// LEADS
// ─────────────────────────────────────────────────────────────────────────────
async function handleLeads(request, env, origin, id) {
  const method = request.method;
  if (method === 'GET' && !id) {
    const status = new URL(request.url).searchParams.get('status');
    const q = status ? `/leads?status=eq.${status}&order=created_at.desc` : '/leads?order=created_at.desc';
    const { ok: o, data } = await sbFetch(env, q);
    if (!o) return err('Gagal ambil leads', 500, origin);
    return ok(data, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    const { ok: o, data } = await sbFetch(env, `/leads?id=eq.${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }),
    });
    if (!o) return err('Gagal update lead', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { ok: o } = await sbFetch(env, `/leads?id=eq.${id}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus lead', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// STOK MUTASI
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// ORDERS
// ─────────────────────────────────────────────────────────────────────────────
async function generateOrderNumber(env) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `INV-${today}-`;
  const { data } = await sbFetch(env,
    `/orders?nomor_order=like.${prefix}%25&select=nomor_order&order=nomor_order.desc&limit=1`);
  let seq = 1;
  if (Array.isArray(data) && data.length > 0) {
    const last = data[0].nomor_order;
    const n = parseInt(last.split('-').pop(), 10);
    if (!isNaN(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// Legacy orders handler removed after modularization.

async function handleOrderItems(request, env, origin, orderId, itemId) {
  const method = request.method;
  // 1.2 Lock mutation jika order sudah final
  if (method !== 'GET') {
    const { data: ordD } = await sbFetch(env, `/orders?id=eq.${orderId}&select=status`);
    const ordStatus = Array.isArray(ordD) ? ordD[0]?.status : null;
    if (ordStatus === 'done') return err('Item tidak bisa diubah, order sudah selesai.', 422, origin);
    if (ordStatus === 'cancelled') return err('Item tidak bisa diubah, order sudah dibatalkan.', 422, origin);
    if (['production_done', 'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done'].includes(ordStatus)) {
      return err('Item tidak bisa diubah, stok produksi sudah dipotong.', 422, origin);
    }
  }
  if (method === 'GET') {
    const { ok: o, data } = await sbFetch(env, `/order_items?order_id=eq.${orderId}&order=created_at.asc`);
    if (!o) return err('Gagal ambil items', 500, origin);
    return ok(data, origin);
  }
  if (method === 'POST') {
    const body = await request.json();
    body.order_id = orderId;
    const { ok: o, data } = await sbFetch(env, '/order_items', { method: 'POST', body: JSON.stringify(body) });
    if (!o) return err('Gagal tambah item', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  // PUT/DELETE disaring juga dengan order_id dari URL: kunci status di atas hanya
  // memeriksa order di URL, jadi tanpa saringan ini item milik order yang sudah
  // selesai bisa diubah lewat URL order lain yang masih draft — dan order_id di
  // body bisa memindahkan item ke order mana pun.
  if (method === 'PUT' && itemId) {
    const { order_id: _abaikan, ...body } = await request.json();
    const { ok: o, data } = await sbFetch(env, `/order_items?id=eq.${itemId}&order_id=eq.${orderId}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (!o) return err('Gagal update item', 500, origin);
    if (Array.isArray(data) && !data.length) return err('Item tidak ditemukan di order ini', 404, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && itemId) {
    const { ok: o } = await sbFetch(env, `/order_items?id=eq.${itemId}&order_id=eq.${orderId}`, { method: 'DELETE' });
    if (!o) return err('Gagal hapus item', 500, origin);
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ─────────────────────────────────────────────────────────────────────────────
// PEMBUKUAN  (router ke tabel inflow / outflow)
// ─────────────────────────────────────────────────────────────────────────────
// Legacy pembukuan handler removed after modularization.

// ─────────────────────────────────────────────────────────────────────────────
// ROLE-BASED PRODUCTION FLOW
// ─────────────────────────────────────────────────────────────────────────────

async function insertTimeline(env, orderId, user, action, statusFrom, statusTo, catatan = null) {
  const base = {
    order_id: orderId,
    user_id: user.userId || null,
    user_nama: user.nama || user.email || 'Unknown',
    action,
    status_from: statusFrom,
    status_to: statusTo,
    catatan,
  };
  const attempts = [
    base,
    { ...base, user_id: null },
    {
      order_id: orderId,
      action,
      status_from: statusFrom,
      status_to: statusTo,
      catatan,
    },
  ];
  let lastError = null;
  for (const payload of attempts) {
    const res = await sbFetch(env, '/order_timeline', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok) return { ok: true };
    lastError = res.data || { message: 'unknown error' };
  }
  try {
    console.error('[timeline-insert-failed]', JSON.stringify({ orderId, statusFrom, statusTo, lastError }));
  } catch {
    console.error('[timeline-insert-failed]', orderId, statusFrom, statusTo, lastError);
  }
  return { ok: false, error: lastError };
}

async function trelloUploadAttachment(env, cardId, file) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) {
    return { ok: false, status: 500, error: 'Trello API key/token belum diset di Worker secrets' };
  }
  const url = `https://api.trello.com/1/cards/${cardId}/attachments?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const form = new FormData();
  form.append('file', file, file.name || 'lampiran');
  const res = await fetch(url, { method: 'POST', body: form });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) {
    return { ok: false, status: res.status, error: data?.message || JSON.stringify(data) };
  }
  return { ok: true, data };
}

async function trelloDeleteAttachment(env, cardId, attachmentId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) {
    return { ok: false, status: 500, error: 'Trello API key/token belum diset di Worker secrets' };
  }
  const url = `https://api.trello.com/1/cards/${cardId}/attachments/${attachmentId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { method: 'DELETE' });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) {
    return { ok: false, status: res.status, error: data?.message || JSON.stringify(data) };
  }
  return { ok: true };
}

async function trelloFindBoardByName(env, boardName) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return null;
  const url = `https://api.trello.com/1/members/me/boards?fields=id,name,closed&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = []; }
  if (!res.ok || !Array.isArray(data)) return null;
  const needle = String(boardName || '').trim().toLowerCase();
  return data.find(b => !b.closed && String(b.name || '').trim().toLowerCase() === needle) || null;
}

async function trelloFindListByName(env, boardId, listName) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !boardId || !listName) return null;
  const url = `https://api.trello.com/1/boards/${boardId}/lists?cards=none&filter=open&fields=id,name&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = []; }
  if (!res.ok || !Array.isArray(data)) return null;
  const needle = String(listName).trim().toLowerCase();
  return data.find(l => String(l.name || '').trim().toLowerCase() === needle) || null;
}

async function trelloPickListInBoard(env, boardId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return null;
  const url = `https://api.trello.com/1/boards/${boardId}/lists?cards=none&filter=open&fields=id,name&key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = []; }
  if (!res.ok || !Array.isArray(data) || !data.length) return null;

  // Optional preferensi nama list jika diset (mis. "Produksi Masuk")
  const prefName = String(env.TRELLO_LIST_NAME || '').trim().toLowerCase();
  if (prefName) {
    const byName = data.find(l => String(l.name || '').trim().toLowerCase() === prefName);
    if (byName) return byName;
  }
  return data[0];
}

async function trelloCreateCardForOrder(env, order, boardNameOverride = null, listNameOverride = null) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  const boardName = boardNameOverride || env.TRELLO_BOARD_NAME;
  if (!key || !token) {
    return { ok: false, error: 'Trello API key/token belum diset di Worker secrets' };
  }
  if (!boardName) {
    return { ok: false, error: 'TRELLO_BOARD_NAME belum diset di Worker secrets' };
  }
  const board = await trelloFindBoardByName(env, boardName);
  if (!board?.id) return { ok: false, error: `Board Trello '${boardName}' tidak ditemukan` };
  let list = null;
  if (listNameOverride) {
    list = await trelloFindListByName(env, board.id, listNameOverride);
  }
  if (!list?.id) list = await trelloPickListInBoard(env, board.id);
  if (!list?.id) return { ok: false, error: `List open tidak ditemukan di board '${boardName}'` };

  const cardName = `${order.nomor_order || order.id} - ${order.customer_nama || 'Walk-in'}`;
  const descParts = [
    `Order ID: ${order.id}`,
    `Nomor: ${order.nomor_order || '-'}`,
    `Customer: ${order.customer_nama || 'Walk-in'}`,
    `Status: ${order.status || '-'}`,
  ];
  if (order.catatan) descParts.push('', order.catatan);
  const desc = descParts.join('\n');
  const url = `https://api.trello.com/1/cards?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const body = new URLSearchParams({
    idList: list.id,
    name: cardName,
    desc,
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok || !data?.id) {
    return { ok: false, error: data?.message || JSON.stringify(data) };
  }
  return { ok: true, card: data };
}

async function trelloMoveCardToList(env, cardId, listId, boardId = null) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return { ok: false, error: 'Trello API key/token belum diset di Worker secrets' };
  const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const payload = { idList: listId, closed: 'false' };
  if (boardId) payload.idBoard = boardId;
  const body = new URLSearchParams(payload);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) return { ok: false, error: data?.message || JSON.stringify(data) };
  return { ok: true };
}

async function trelloArchiveCard(env, cardId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return { ok: false, error: 'Trello API key/token belum diset di Worker secrets' };
  const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const body = new URLSearchParams({ closed: 'true' });
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) return { ok: false, error: data?.message || JSON.stringify(data) };
  return { ok: true };
}

async function trelloDeleteCard(env, cardId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !cardId) return { ok: false, error: 'Trello API key/token/cardId tidak valid' };
  const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { method: 'DELETE' });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) return { ok: false, error: data?.message || JSON.stringify(data) };
  return { ok: true };
}

// ── TRELLO CHECKLIST HELPERS ────────────────────────────────────────────────
async function trelloEnsureChecklist(env, cardId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !cardId) return { ok: false };
  try {
    const listRes = await fetch(`https://api.trello.com/1/cards/${cardId}/checklists?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`);
    if (!listRes.ok) return { ok: false };
    const cls = await listRes.json();
    const existing = cls.find(c => c.name === 'Checklist Tim');
    if (existing) return { ok: true, checklistId: existing.id };
    const createRes = await fetch(`https://api.trello.com/1/checklists?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ idCard: cardId, name: 'Checklist Tim' }),
    });
    if (!createRes.ok) return { ok: false };
    const cl = await createRes.json();
    return { ok: true, checklistId: cl.id };
  } catch { return { ok: false }; }
}

async function trelloAddCheckItem(env, checklistId, title) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !checklistId) return { ok: false };
  try {
    const res = await fetch(`https://api.trello.com/1/checklists/${checklistId}/checkItems?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: title }),
    });
    if (!res.ok) return { ok: false };
    const item = await res.json();
    return { ok: true, itemId: item.id };
  } catch { return { ok: false }; }
}

async function trelloSetCheckItemState(env, cardId, checkItemId, state) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !cardId || !checkItemId) return { ok: false };
  try {
    const res = await fetch(`https://api.trello.com/1/cards/${cardId}/checkItem/${checkItemId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ state }),
    });
    return { ok: res.ok };
  } catch { return { ok: false }; }
}

async function trelloDeleteCheckItem(env, checklistId, checkItemId) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !checklistId || !checkItemId) return { ok: false };
  try {
    const res = await fetch(`https://api.trello.com/1/checklists/${checklistId}/checkItems/${checkItemId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`, {
      method: 'DELETE',
    });
    return { ok: res.ok };
  } catch { return { ok: false }; }
}

async function trelloRenameCard(env, cardId, order) {
  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token || !cardId) return { ok: false, error: 'Trello API key/token/cardId tidak valid' };
  const cardName = `${order.nomor_order || order.id} - ${order.customer_nama || 'Walk-in'}`;
  const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
  const body = new URLSearchParams({ name: cardName });
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) return { ok: false, error: data?.message || JSON.stringify(data) };
  return { ok: true };
}

async function ensureOrderTrelloCard(env, order, preferredBoardName = null, preferredListName = null) {
  if (order?.trello_card_id) return { ok: true, cardId: order.trello_card_id };
  const created = await trelloCreateCardForOrder(env, order, preferredBoardName, preferredListName);
  if (!created.ok || !created.card?.id) return { ok: false, error: created.error || 'Gagal buat card Trello' };
  const cardId = created.card.id;
  // Optional: setelah create, pindahkan langsung ke list preferensi jika ada
  const boardName = preferredBoardName || env.TRELLO_BOARD_NAME;
  if (preferredListName && boardName) {
    const board = await trelloFindBoardByName(env, boardName);
    const list = board?.id ? await trelloFindListByName(env, board.id, preferredListName) : null;
    if (list?.id) await trelloMoveCardToList(env, cardId, list.id, board?.id || null);
  }
  const mapRes = await sbFetch(env, `/orders?id=eq.${order.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ trello_card_id: cardId, updated_at: new Date().toISOString() }),
  });
  if (!mapRes.ok) return { ok: false, error: 'Card dibuat tapi gagal simpan mapping ke order' };
  return { ok: true, cardId };
}

async function syncTrelloByOrderStatus(env, order, statusTo) {
  const cfg = getTrelloStatusConfig(env, statusTo);
  if (!cfg) return { ok: true };
  const boardName = cfg.boardName;
  if (!boardName) return { ok: false, error: `Board mapping untuk status '${statusTo}' belum diset` };
  const board = await trelloFindBoardByName(env, boardName);
  if (!board?.id) return { ok: false, error: `Board '${boardName}' tidak ditemukan` };

  const ensured = await ensureOrderTrelloCard(env, order, boardName, cfg.listName);
  if (!ensured.ok) return ensured;
  const cardId = ensured.cardId;

  if (cfg.archive) {
    return trelloArchiveCard(env, cardId);
  }

  const listName = cfg.listName;
  if (!listName) return { ok: true };
  const list = await trelloFindListByName(env, board.id, listName);
  if (!list?.id) return { ok: false, error: `List '${listName}' tidak ditemukan di board '${boardName}'` };
  return trelloMoveCardToList(env, cardId, list.id, board.id);
}

async function handleOrderAttachments(request, env, origin, orderId, attachmentId, user) {
  const method = request.method;

  if (method === 'GET' && !attachmentId) {
    const { ok: o, data } = await sbFetch(env, `/order_attachments?order_id=eq.${orderId}&is_deleted=eq.false&order=sort_order.asc,created_at.asc`);
    if (!o) return err('Gagal ambil lampiran', 500, origin);
    return ok(data || [], origin);
  }

  if (method === 'PUT' && attachmentId === 'reorder') {
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.ids)) return err('ids wajib (array)', 400, origin);
    await Promise.all(body.ids.map((id, idx) =>
      sbFetch(env, `/order_attachments?id=eq.${id}&order_id=eq.${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ sort_order: idx }),
      })
    ));
    return ok({ ok: true }, origin);
  }

  if (method === 'PUT' && attachmentId && attachmentId !== 'reorder') {
    const body = await request.json().catch(() => null);
    const fileName = String(body?.file_name || '').trim();
    if (!fileName) return err('Nama file wajib diisi', 400, origin);

    const q = `/order_attachments?id=eq.${attachmentId}&order_id=eq.${orderId}&is_deleted=eq.false&select=id,file_name`;
    const attRes = await sbFetch(env, q);
    const att = attRes.ok && Array.isArray(attRes.data) ? attRes.data[0] : null;
    if (!att) return err('Lampiran tidak ditemukan', 404, origin);

    const upd = await sbFetch(env, `/order_attachments?id=eq.${attachmentId}&order_id=eq.${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({ file_name: fileName }),
    });
    if (!upd.ok) return err('Gagal ubah nama lampiran', 500, origin);

    await insertTimeline(env, orderId, user, 'Lampiran diubah nama', null, null, `${att.file_name || '?'} → ${fileName}`);
    return ok({ ok: true, file_name: fileName }, origin);
  }

  if (method === 'POST' && !attachmentId) {
    let form;
    try {
      form = await request.formData();
    } catch {
      return err('Format upload tidak valid', 400, origin);
    }
    const file = form.get('file');
    if (!file || typeof file === 'string') return err('File wajib diisi', 400, origin);
    const fileSize = Number(file.size) || 0;
    if (fileSize <= 0) return err('File kosong', 400, origin);
    if (fileSize > 10 * 1024 * 1024) return err('Maksimum ukuran file 10MB', 400, origin);

    // Tolak tipe file yang bisa dieksekusi/di-render sbg kode saat dibuka —
    // tidak ada alasan bisnis lampiran order berupa HTML/skrip/executable.
    // (SVG diizinkan tapi serving-nya di-hardening di handleAttachmentImage.)
    const _ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
    const BLOCKED_UPLOAD_EXT = ['html', 'htm', 'xhtml', 'shtml', 'js', 'mjs', 'exe', 'bat', 'cmd', 'com', 'scr', 'sh', 'msi', 'jar', 'vbs', 'ps1', 'hta', 'jsp', 'php'];
    if (BLOCKED_UPLOAD_EXT.includes(_ext)) return err('Tipe file ini tidak diizinkan untuk lampiran', 415, origin);

    const orderRes = await sbFetch(env, `/orders?id=eq.${orderId}&select=id,nomor_order,customer_nama,trello_card_id,status`);
    const ord = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
    if (!ord) return err('Order tidak ditemukan', 404, origin);
    if (!ord.trello_card_id) {
      const cfg = getTrelloStatusConfig(env, ord.status || 'draft') || {};
      const ensured = await ensureOrderTrelloCard(env, ord, cfg.boardName || null, cfg.listName || null);
      if (!ensured.ok) {
        return err(`Gagal auto-buat card Trello: ${ensured.error || 'unknown'}`, 500, origin);
      }
      ord.trello_card_id = ensured.cardId;
    }

    const up = await trelloUploadAttachment(env, ord.trello_card_id, file);
    if (!up.ok) return err(`Gagal upload ke Trello: ${up.error || up.status}`, 500, origin);

    const att = up.data || {};
    const maxRes = await sbFetch(env, `/order_attachments?order_id=eq.${orderId}&is_deleted=eq.false&select=sort_order&order=sort_order.desc&limit=1`);
    const nextSort = maxRes.ok && Array.isArray(maxRes.data) && maxRes.data.length
      ? Number(maxRes.data[0].sort_order ?? 0) + 1
      : 0;

    const payload = {
      order_id: orderId,
      trello_attachment_id: att.id || null,
      file_name: file.name || att.name || 'lampiran',
      file_size: fileSize,
      mime_type: file.type || null,
      trello_url: att.url || null,
      uploaded_by_user_id: user.userId || null,
      uploaded_by_name: user.nama || user.email || 'Unknown',
      is_deleted: false,
      sort_order: nextSort,
    };
    const ins = await sbFetch(env, '/order_attachments', { method: 'POST', body: JSON.stringify(payload) });
    if (!ins.ok) {
      return err('Upload ke Trello berhasil, tapi simpan metadata lampiran gagal. Cek struktur tabel order_attachments.', 500, origin);
    }
    const saved = Array.isArray(ins.data) ? ins.data[0] : ins.data;

    await insertTimeline(
      env,
      orderId,
      user,
      'Lampiran diupload',
      ord.status || null,
      ord.status || null,
      payload.file_name
    );
    return respond(saved, 201, origin);
  }

  if (method === 'DELETE' && attachmentId) {
    const q = `/order_attachments?id=eq.${attachmentId}&order_id=eq.${orderId}&select=id,trello_attachment_id,file_name`;
    const attRes = await sbFetch(env, q);
    const att = attRes.ok && Array.isArray(attRes.data) ? attRes.data[0] : null;
    if (!att) return err('Lampiran tidak ditemukan', 404, origin);

    const orderRes = await sbFetch(env, `/orders?id=eq.${orderId}&select=trello_card_id,status`);
    const ord = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
    if (!ord || !ord.trello_card_id) return err('Order belum terhubung ke Trello card', 400, origin);

    if (att.trello_attachment_id) {
      const delTrello = await trelloDeleteAttachment(env, ord.trello_card_id, att.trello_attachment_id);
      if (!delTrello.ok) return err(`Gagal hapus lampiran Trello: ${delTrello.error || delTrello.status}`, 500, origin);
    }

    const delLocal = await sbFetch(env, `/order_attachments?id=eq.${attachmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_deleted: true }),
    });
    if (!delLocal.ok) return err('Gagal update status lampiran', 500, origin);

    await insertTimeline(
      env,
      orderId,
      user,
      'Lampiran dihapus',
      ord.status || null,
      ord.status || null,
      att.file_name || null
    );
    return ok({ ok: true }, origin);
  }

  return err('Method tidak diizinkan', 405, origin);
}

async function handleAttachmentImage(request, env, origin, orderId, attachmentId) {
  if (['1', 'preview'].includes(new URL(request.url).searchParams.get('thumbnail'))) {
    return serveAttachmentThumbnail(request, env, orderId, attachmentId, sbFetch);
  }
  const q = `/order_attachments?id=eq.${attachmentId}&order_id=eq.${orderId}&is_deleted=eq.false&select=trello_url,trello_attachment_id,mime_type,file_name&limit=1`;
  const res = await sbFetch(env, q);
  const att = res.ok && Array.isArray(res.data) ? res.data[0] : null;
  if (!att?.trello_url) return err('Lampiran tidak ditemukan', 404, origin);

  const key = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return err('Konfigurasi Trello tidak tersedia', 500, origin);

  // Normalise: trello.com and api.trello.com are equivalent for API calls
  const apiUrl = att.trello_url.replace('https://trello.com/', 'https://api.trello.com/');
  const sep = apiUrl.includes('?') ? '&' : '?';
  let imgRes = null;
  let trelloStatus = 0;

  // Attempt 1: key+token as query params (standard Trello REST auth)
  try {
    imgRes = await fetch(`${apiUrl}${sep}key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`);
    trelloStatus = imgRes.status;
  } catch { imgRes = null; }

  // Attempt 2: OAuth Authorization header (preferred by some Atlassian endpoints)
  if (!imgRes?.ok) {
    try {
      imgRes = await fetch(apiUrl, {
        headers: { 'Authorization': `OAuth oauth_consumer_key="${key}", oauth_token="${token}"` },
      });
      trelloStatus = imgRes.status;
    } catch { imgRes = null; }
  }

  if (!imgRes?.ok) {
    console.error('[attachment-proxy]', trelloStatus, att.trello_url?.substring(0, 100));
    return err(`Gambar tidak dapat diakses (Trello: ${trelloStatus})`, 502, origin);
  }

  const ct = imgRes.headers.get('Content-Type') || att.mime_type || 'application/octet-stream';
  const isImage = /^image\//i.test(ct);
  const isSvg = /image\/svg\+xml/i.test(ct) || /\.svg$/i.test(att.file_name || '');
  const respHeaders = {
    'Content-Type': ct,
    'Cache-Control': 'private, max-age=3600',
    'Access-Control-Allow-Origin': origin || '*',
    // Cegah browser menebak-nebak tipe (mis. octet-stream disulap jadi HTML).
    'X-Content-Type-Options': 'nosniff',
  };
  // Non-image → paksa download. SVG → tetap image/svg+xml (bisa dipreview via <img>,
  // script SVG dinonaktifkan browser di konteks itu) TAPI dipaksa download saat
  // dibuka langsung sbg dokumen top-level, supaya SVG ber-script tak dieksekusi.
  if ((!isImage || isSvg) && att.file_name) {
    respHeaders['Content-Disposition'] = `attachment; filename="${att.file_name.replace(/"/g, '_')}"`;
  }
  return new Response(imgRes.body, { status: 200, headers: respHeaders });
}

// Public — <img src> cannot carry auth headers: hanya lampiran kartu (modules/trello-proxy.js).
const handleTrelloProxyImage = createTrelloProxyImage({ err });

// Protected — boards/cards data for trello-archive page
async function handleTrello(request, env, origin, subpath) {
  if (request.method !== 'GET') return err('Method tidak diizinkan', 405, origin);

  const key   = env.TRELLO_API_KEY;
  const token = env.TRELLO_API_TOKEN;
  if (!key || !token) return err('Konfigurasi Trello tidak tersedia', 500, origin);

  const auth = `key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;

  if (subpath === 'boards') {
    const res = await fetch(`https://api.trello.com/1/members/me/boards?${auth}&fields=id,name,url,dateLastActivity&filter=open`);
    if (!res.ok) return err(`Trello error: ${res.status}`, 502, origin);
    return new Response(res.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Credentials': 'true' } });
  }

  const boardCardsMatch = subpath.match(/^boards\/([^/]+)\/closed-cards$/);
  if (boardCardsMatch) {
    const boardId = boardCardsMatch[1];
    const reqUrl = new URL(request.url);
    const limit = reqUrl.searchParams.get('limit') || '1000';
    const before = reqUrl.searchParams.get('before');
    const beforeQuery = before ? `&before=${encodeURIComponent(before)}` : '';
    const res = await fetch(
      `https://api.trello.com/1/boards/${boardId}/cards/closed?${auth}&limit=${limit}${beforeQuery}` +
      `&fields=id,name,desc,url,dateLastActivity,labels,badges,cover` +
      `&attachments=true&attachment_fields=id,name,url,bytes,mimeType,previews`,
    );
    if (!res.ok) return err(`Trello error: ${res.status}`, 502, origin);
    return new Response(res.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Credentials': 'true' } });
  }

  const cardActionsMatch = subpath.match(/^cards\/([^/]+)\/actions$/);
  if (cardActionsMatch) {
    const cardId = cardActionsMatch[1];
    const filter = new URL(request.url).searchParams.get('filter') || 'commentCard,updateCard';
    const limit  = new URL(request.url).searchParams.get('limit')  || '50';
    const res = await fetch(`https://api.trello.com/1/cards/${cardId}/actions?${auth}&filter=${encodeURIComponent(filter)}&limit=${limit}`);
    if (!res.ok) return err(`Trello error: ${res.status}`, 502, origin);
    return new Response(res.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Credentials': 'true' } });
  }

  return err('Not found', 404, origin);
}

async function handleOrderTrelloCard(request, env, origin, orderId) {
  if (request.method !== 'PUT') return err('Method tidak diizinkan', 405, origin);
  let body;
  try {
    body = await request.json();
  } catch {
    return err('Body tidak valid', 400, origin);
  }
  const cardId = (body?.trello_card_id || '').trim();
  if (!cardId) return err('trello_card_id wajib diisi', 400, origin);
  const up = await sbFetch(env, `/orders?id=eq.${orderId}`, {
    method: 'PATCH',
    body: JSON.stringify({ trello_card_id: cardId, updated_at: new Date().toISOString() }),
  });
  if (!up.ok) return err('Gagal simpan trello_card_id. Pastikan kolom orders.trello_card_id sudah ada.', 500, origin);
  const saved = Array.isArray(up.data) ? up.data[0] : up.data;
  return ok(saved, origin);
}

// GET/POST/PUT/DELETE /app-users — user management (CS only)
// GET /users — list semua user + role (admin only)
// PUT /users/:id — edit nama, role_id, active (admin only)
async function handleAppUsers(request, env, origin, id, user) {
  // Hanya admin
  if (!hasPermission(user, 'all')) return err('Forbidden — hanya admin', 403, origin);
  const method = request.method;

  if (method === 'GET' && !id) {
    // Join dengan roles untuk dapat nama & permissions
    const { ok: o, data } = await sbFetch(env, '/app_users?select=*,roles(id,nama,permissions)&order=created_at.asc');
    if (!o) return err('Gagal ambil data', 500, origin);
    // Enrich dengan email dari Supabase Auth
    const authRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, {
      headers: { 'apikey': env.SUPABASE_KEY, 'Authorization': `Bearer ${env.SUPABASE_KEY}` },
    });
    let emailMap = {};
    if (authRes.ok) {
      const authData = await authRes.json();
      (authData.users || []).forEach((u) => { emailMap[u.id] = u.email; });
    }
    const users = (Array.isArray(data) ? data : []).map((u) => ({
      ...u,
      email: emailMap[u.id] || null,
    }));
    return ok(users, origin);
  }

  if (method === 'PUT' && id) {
    const body = await request.json();
    // Safeguard: admin tidak bisa nonaktifkan dirinya sendiri
    if (id === user.userId && body.active === false) {
      return err('Tidak bisa menonaktifkan akun sendiri', 400, origin);
    }
    // Safeguard: cek apakah ini admin terakhir yang aktif
    if (body.active === false) {
      const { data: admins } = await sbFetch(env, `/app_users?role_id=eq.${id}&active=eq.true`);
      // Cek apakah user ini admin
      const { data: targetUser } = await sbFetch(env, `/app_users?id=eq.${id}&select=role_id,roles(permissions)`);
      const target = Array.isArray(targetUser) ? targetUser[0] : null;
      const targetPerms = target?.roles?.permissions || [];
      if (targetPerms.includes('all')) {
        const { data: activeAdmins } = await sbFetch(env, '/app_users?active=eq.true&select=id,role_id,roles(permissions)');
        const adminCount = (Array.isArray(activeAdmins) ? activeAdmins : [])
          .filter((u) => (u.roles?.permissions || []).includes('all')).length;
        if (adminCount <= 1) return err('Tidak bisa menonaktifkan admin terakhir', 400, origin);
      }
    }
    if (body.role_id !== undefined && body.role_id !== null && body.role_id !== '' && !isUuid(body.role_id))
      return err('Peran tidak valid', 400, origin);
    // Akun aktif wajib berperan: tanpa peran, login memberi izin bawaan CS (resolveDefaultPermissions).
    // Pendaftar mandiri tidak memilih peran, jadi menyetujui = memilih perannya.
    if (body.active === true) {
      const roleAfter = body.role_id !== undefined ? (body.role_id || null)
        : (await sbFetch(env, `/app_users?id=eq.${id}&select=role_id`)).data?.[0]?.role_id || null;
      if (!roleAfter) return err('Pilih peran untuk akun ini sebelum mengaktifkannya', 422, origin);
    }
    const patch = {};
    if (body.nama       !== undefined) patch.nama       = body.nama;
    if (body.role_id    !== undefined) {
      patch.role_id = body.role_id || null;
      if (body.role_id) {
        const { data: rData } = await sbFetch(env, `/roles?id=eq.${body.role_id}&select=nama`);
        const rObj = Array.isArray(rData) ? rData[0] : null;
        if (!rObj) return err('Peran tidak ditemukan', 404, origin);
        if (rObj.nama) patch.role = rObj.nama;
      }
    }
    if (body.active     !== undefined) patch.active     = body.active;
    if (body.avatar_url !== undefined) patch.avatar_url = body.avatar_url;
    const { ok: o, data } = await sbFetch(env, `/app_users?id=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!o) return err('Gagal update user', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }

  if (method === 'DELETE' && id) {
    if (id === user.userId) return err('Tidak bisa menghapus akun sendiri', 400, origin);
    // Hapus user di Supabase Auth (service role)
    await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${id}`, {
      method: 'DELETE',
      headers: { 'apikey': env.SUPABASE_KEY, 'Authorization': `Bearer ${env.SUPABASE_KEY}` },
    });
    // Hapus record dari app_users
    await sbFetch(env, `/app_users?id=eq.${id}`, { method: 'DELETE' });
    return ok({ deleted: true }, origin);
  }

  return err('Method tidak diizinkan', 405, origin);
}

// GET /roles — list semua roles (admin only)
// POST /roles — buat role baru (admin only)
// PUT /roles/:id — edit role (admin only, bukan system role)
// DELETE /roles/:id — hapus role (admin only, bukan system role)
async function handleRoles(request, env, origin, id, user) {
  if (!hasPermission(user, 'all')) return err('Forbidden — hanya admin', 403, origin);
  const method = request.method;

  if (method === 'GET') {
    const { ok: o, data } = await sbFetch(env, '/roles?order=created_at.asc');
    if (!o) return err('Gagal ambil roles', 500, origin);
    return ok(data, origin);
  }
  // cutting = operator mesin cetak/cutting (2026-10-22); production = tim fabrikasi/rakit.
  const ROLE_KINDS = ['admin', 'cs', 'design', 'cutting', 'production'];
  if (method === 'POST') {
    const body = await request.json();
    if (!body.nama) return err('Nama role wajib diisi', 400, origin);
    if (body.kind != null && !ROLE_KINDS.includes(body.kind)) return err('Kategori fungsional tidak valid', 400, origin);
    const { ok: o, data } = await sbFetch(env, '/roles', {
      method: 'POST',
      body: JSON.stringify({ nama: body.nama, permissions: body.permissions || [], kind: body.kind || null, is_system: false }),
    });
    if (!o) return err('Gagal buat role', 500, origin);
    return respond(Array.isArray(data) ? data[0] : data, 201, origin);
  }
  if (method === 'PUT' && id) {
    const body = await request.json();
    if (body.kind != null && !ROLE_KINDS.includes(body.kind)) return err('Kategori fungsional tidak valid', 400, origin);
    // Cek is_system — tidak boleh ubah nama/kategori role system, tapi boleh ubah permissions
    const { data: existing } = await sbFetch(env, `/roles?id=eq.${id}`);
    const role = Array.isArray(existing) ? existing[0] : null;
    if (!role) return err('Role tidak ditemukan', 404, origin);
    const patch = { permissions: body.permissions };
    if (!role.is_system) {
      if (body.nama) patch.nama = body.nama;
      if ('kind' in body) patch.kind = body.kind || null;
    }
    const { ok: o, data } = await sbFetch(env, `/roles?id=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!o) return err('Gagal update role', 500, origin);
    return ok(Array.isArray(data) ? data[0] : data, origin);
  }
  if (method === 'DELETE' && id) {
    const { data: existing } = await sbFetch(env, `/roles?id=eq.${id}`);
    const role = Array.isArray(existing) ? existing[0] : null;
    if (!role) return err('Role tidak ditemukan', 404, origin);
    if (role.is_system) return err('Role system tidak bisa dihapus', 400, origin);
    // Cek apakah role masih dipakai
    const { data: inUse } = await sbFetch(env, `/app_users?role_id=eq.${id}&limit=1`);
    if (Array.isArray(inUse) && inUse.length > 0) return err('Role masih digunakan oleh user, tidak bisa dihapus', 400, origin);
    await sbFetch(env, `/roles?id=eq.${id}`, { method: 'DELETE' });
    return ok({ ok: true }, origin);
  }
  return err('Method tidak diizinkan', 405, origin);
}

// ── PUSH NOTIFICATIONS ── lihat modules/push-handler.js (subscribe, unsubscribe, uji)

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ROUTER
// ─────────────────────────────────────────────────────────────────────────────
export default {
  async fetch(request, env, ctx) {
    const origin = getAllowedOrigin(request, env);
    const url    = new URL(request.url);
    const path   = url.pathname;

    // ── SITEMAP.XML (no auth, no CORS needed) ──
    if (path === '/sitemap.xml' && request.method === 'GET') {
      const BASE = 'https://lacosindonesia.com';
      const staticUrls = ['/', '/portfolio', '/media', '/shop', '/kontak'].map(p => `
  <url>
    <loc>${BASE}${p}</loc>
    <changefreq>${p === '/' ? 'weekly' : 'monthly'}</changefreq>
    <priority>${p === '/' ? '1.0' : '0.7'}</priority>
  </url>`).join('');

      let articleUrls = '';
      try {
        const { ok, data } = await sbFetch(env, '/articles?published=eq.true&order=published_at.desc&select=slug,published_at,updated_at');
        if (ok && data?.length) {
          articleUrls = data.map(a => `
  <url>
    <loc>${BASE}/media/${a.slug}</loc>
    <lastmod>${(a.updated_at || a.published_at || '').split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>`).join('');
        }
      } catch { }

      let portfolioUrls = '';
      try {
        const { ok, data } = await sbFetch(env, '/portfolio?published=eq.true&order=urutan.asc&select=id,brand_slugs');
        if (ok && data?.length) {
          const activeSlugs = new Set(
            data.flatMap(p => Array.isArray(p.brand_slugs) ? p.brand_slugs : []).filter(Boolean)
          );
          const { ok: bOk, data: brands } = await sbFetch(env, '/brand_logos?select=portfolio_slug,nama');
          if (bOk && brands?.length) {
            portfolioUrls = brands
              .filter(b => b.portfolio_slug && activeSlugs.has(b.portfolio_slug))
              .map(b => `
  <url>
    <loc>${BASE}/portfolio?brand=${encodeURIComponent(b.portfolio_slug)}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`).join('');
          }
        }
      } catch { }

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticUrls}
${articleUrls}
${portfolioUrls}
</urlset>`;
      return new Response(xml, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // ── PUBLIC CATALOG ROUTES (no auth, open CORS) — must be BEFORE OPTIONS handler ──
    if (path.startsWith('/public/')) {
      const rawOrigin = (env.LANDING_PAGE_ORIGIN || '').trim();
      const allowOrigin = rawOrigin || '*';
      const pubCors = {
        'Access-Control-Allow-Origin':  allowOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      };
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: pubCors });
      const tolak = await guardRequest(request, url);
      if (tolak) return new Response(JSON.stringify({ error: tolak }), { status: 400, headers: { 'Content-Type': 'application/json', ...pubCors } });
      return handlePublic(request, env, path, pubCors);
    }

    // Preflight (untuk protected routes)
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      });
    }

    // Id/filter dari path, query, dan body JSON dirangkai ke URL PostgREST tanpa escape di ±750
    // tempat — karakter yang mengubah arti URL ditolak sekali di sini (modules/input-guard.js).
    {
      const tolak = await guardRequest(request, url);
      if (tolak) return err(tolak, 400, origin);
    }

    // ── ZKBio / ADMS PUSH (ZKTeco device → server) ─────────────────────────
    // Device panggil: GET/POST /iclock/cdata, GET /iclock/getrequest, POST /iclock/deviceinfo
    // Protokol ADMS tidak punya autentikasi; SN baru masuk sebagai 'pending' dan
    // lognya ditolak sampai disetujui admin (lihat createAdmsPushHandler).
    if (path.startsWith('/iclock/')) return handleAdmsPush(request, env);

    // Nomor kantor lewat Dualhook (Webhook Override Meta): GET handshake + event Meta
    // asli; disimpan ke karantina R2 dulu, lalu ke Inbox (dualhook-webhook.js).
    if (path === '/crm/webhook') return err('Channel WhatsApp belum terhubung',503,origin);
    if (path.startsWith('/crm/webhook/')) return handleCrmDualhookWebhook(request, env, sbFetch, ctx);
    if (path.startsWith('/crm/kirimi-webhook/')) return handleCrmKirimiWebhook(request, env, sbFetch, ctx);
    // Nomor kantor (WABA Coexistence lewat Kirimi) dan link lampiran bertanda tangan yang diunduh Meta.
    if (path.startsWith('/crm/kirimi-waba-webhook/')) return handleCrmKirimiWabaWebhook(request, env, sbFetch, ctx);
    if (path.startsWith('/crm/media/')) return handleCrmMediaLink(request, env, sbFetch);
    // PDF slip gaji yang diunduh Meta saat mengirim template slip (slip-wa.js), link bertanda tangan 1 jam.
    if (path.startsWith('/hr/slip-media/')) return handleSlipMediaLink(request, env, sbFetch);
    // Link unduhan pendek untuk pelanggan: file yang tidak diterima WhatsApp resmi (CorelDraw, ZIP…), 7 hari.
    if (path.startsWith('/f/')) return handleCrmShortFile(request, env, sbFetch);

    // Cookie-authenticated writes must originate from an allowed app origin.
    if (!['GET','HEAD','OPTIONS'].includes(request.method) &&
        ((getCookie(request,'access_token') || getCookie(request,'refresh_token')) || path.startsWith('/auth/')) &&
        request.headers.get('Origin') && !origin) {
      return err('Origin tidak diizinkan',403,'');
    }

    // ── PUBLIC AUTH ROUTES ────────────────────────────────────────────────────
    if (path === '/auth/login'    && request.method === 'POST') return handleLogin(request, env, origin);
    if (path === '/auth/register' && request.method === 'POST') return handleRegister(request, env, origin);
    // Dulu daftar peran (dengan id Admin) untuk pilihan di form daftar. Pendaftar tidak lagi memilih
    // peran; [] supaya halaman login versi lama tetap jalan.
    if (path === '/auth/roles'    && request.method === 'GET')  return ok([], origin);
    if (path === '/auth/refresh'  && request.method === 'POST') return handleRefresh(request, env, origin);
    if (path === '/auth/logout'   && request.method === 'POST') return handleLogout(request, env, origin);
    if (path === '/auth/me'       && request.method === 'GET')  return handleMe(request, env, origin);

    // Public — VAPID public key tidak perlu auth (dibutuhkan sebelum login untuk subscribe)
    if (path === '/push/vapid-public-key' && request.method === 'GET') {
      const key = env.VAPID_PUBLIC_KEY;
      if (!key) return err('Push notifications not configured', 503, origin);
      return ok({ public_key: key }, origin);
    }

    const attendanceAgentMatch = path.match(/^\/attendance\/agent\/(.+)$/);
    if (attendanceAgentMatch) return handleAttendance(request, env, origin, `agent/${attendanceAgentMatch[1]}`, null);

    // Import XLS — butuh auth user biasa (bukan agent token). Izinnya
    // (absensi:manage_all) dicek di dalam handler, sama dengan rute absensi lain.
    // Dulu di sini `u.role === 'cs'` meloloskan akun mana pun yang nama role-nya
    // cs, termasuk akun tanpa role.
    if (path === '/attendance/import-xls') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      return handleAttendance(request, env, origin, 'import-xls', u);
    }

    // ── KONTEN SITUS: tulis hanya untuk izin marketing ───────────────────────
    // Portfolio, artikel, logo klien, dan generator AI artikel sebelumnya cukup
    // "sudah login" — akun operator mana pun bisa mengubah isi lacosindonesia.com.
    // Gerbangnya sama dengan CMS (cms.lacosindonesia.com) dan menu lama ERP.
    // GET tetap login-only. /media/* dan /settings sengaja TIDAK digerbang di
    // sini: dipakai juga oleh Produk dan Pengaturan ERP. PUT /settings dijaga per
    // kolom di handleSettings (settings-guard.js).
    // Izin EKSAK per jenis konten (audit 26 Nov 2026): dulu `marketing` hierarkis, sehingga kunci
    // `leads:view` saja cukup untuk menghapus artikel atau logo klien.
    if (request.method !== 'GET' && request.method !== 'OPTIONS'
        && (/^\/(portfolio|articles|brand-logos)(\/|$)/.test(path) || path.startsWith('/ai/generate-'))) {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      const kunci = /^\/articles(\/|$)/.test(path) || path.startsWith('/ai/generate-') ? 'blog:manage' : 'portfolio:manage';
      if (!hasExactPerm(u, kunci)) return err(`Forbidden — butuh izin ${kunci} untuk mengubah konten situs`, 403, origin);
    }

    // ── MEDIA UPLOAD / DELETE (protected) ────────────────────────────────────
    if (path === '/media/upload' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      // Foto profil (folder avatars) untuk semua akun; selain itu media situs/produk/pengaturan —
      // dulu siapa pun yang login bisa mengunggah ke media.lacosindonesia.com (audit 26 Nov 2026).
      return handleMediaUpload(request, env, origin, ctx, {
        bolehSitus: ['media:upload', 'produk:create', 'produk:edit', 'settings:manage'].some((k) => hasExactPerm(u, k)),
      });
    }
    if (path === '/media/delete' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      // Menghapus berkas publik (video beranda, foto portfolio): hanya CMS / izin media.
      if (!hasExactPerm(u, 'media:upload')) return err('Forbidden — butuh izin media:upload', 403, origin);
      return handleMediaDelete(request, env, origin);
    }
    if (path === '/media/list' && request.method === 'GET') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      return handleMediaList(request, env, origin);
    }
    if (path === '/media/reindex-ocr' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      if (!hasExactPerm(u, 'media:upload')) return err('Forbidden — butuh izin media:upload', 403, origin);
      return handleMediaReindexOcr(request, env, origin, ctx);
    }
    if (path === '/users/profile' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      return handleProfileUpdate(request, env, origin, u);
    }

    // ── BRAND LOGOS (protected) ──────────────────────────────────────────────
    if (path === '/brand-logos' && request.method === 'GET') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      const { ok: o, data } = await sbFetch(env, '/brand_logos?order=urutan.asc,created_at.asc');
      if (!o) return err('Gagal ambil brand logos', 500, origin);
      // Auto-migrate: kalau DB kosong, cek R2 dan import
      if ((data || []).length === 0 && env.MEDIA_BUCKET) {
        const R2_PUBLIC_URL = (env.R2_PUBLIC_URL || '').replace(/\/$/, '');
        const listed = await env.MEDIA_BUCKET.list({ prefix: 'brand-logos/', limit: 100 });
        const r2files = listed.objects.filter(f => f.size > 0);
        if (r2files.length > 0) {
          const rows = r2files.map(f => ({ url: `${R2_PUBLIC_URL}/${f.key}`, r2_key: f.key }));
          const { data: inserted } = await sbFetch(env, '/brand_logos', { method: 'POST', body: JSON.stringify(rows) });
          return ok(inserted || [], origin);
        }
      }
      return ok(data || [], origin);
    }
    if (path === '/brand-logos' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      const body = await request.json();
      const { ok: o, data } = await sbFetch(env, '/brand_logos', { method: 'POST', body: JSON.stringify(body) });
      if (!o) return err('Gagal simpan', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }
    {
      const m = path.match(/^\/brand-logos\/([^/]+)$/);
      if (m && request.method === 'PUT') {
        const u = await requireAuth(request, env);
        if (!u) return err('Unauthorized', 401, origin);
        const body = await request.json();
        const { ok: o, data } = await sbFetch(env, `/brand_logos?id=eq.${m[1]}`, { method: 'PATCH', body: JSON.stringify(body) });
        if (!o) return err('Gagal update', 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
      if (m && request.method === 'DELETE') {
        const u = await requireAuth(request, env);
        if (!u) return err('Unauthorized', 401, origin);
        const { data: rows } = await sbFetch(env, `/brand_logos?id=eq.${m[1]}&select=r2_key`);
        if (rows?.[0]?.r2_key && env.MEDIA_BUCKET) {
          try { await env.MEDIA_BUCKET.delete(rows[0].r2_key); } catch {}
        }
        await sbFetch(env, `/brand_logos?id=eq.${m[1]}`, { method: 'DELETE' });
        return ok({ deleted: true }, origin);
      }
    }

    // ── AI HELPERS: Groq (utama) + Anthropic (fallback) ──────────────────────
    async function callGroq(env, prompt, maxTokens) {
      if (!env.GROQ_API_KEY) return null;
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          max_tokens: maxTokens,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    }

    async function callAnthropic(env, prompt, maxTokens) {
      if (!env.ANTHROPIC_API_KEY) return null;
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: maxTokens,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.content?.[0]?.text || '';
    }

    function parseAiSections(raw) {
      const text = String(raw || '').trim();
      const parts = text.split(/<{3,}\s*([A-Z_]+)\s*>{3,}/);
      if (parts.length < 3) return { konten: text, meta_title: '', meta_description: '', keyword_utama: '' };
      const map = {};
      for (let i = 1; i < parts.length; i += 2) {
        map[parts[i].trim().toUpperCase()] = (parts[i + 1] || '').trim();
      }
      return {
        konten:           map.KONTEN || '',
        meta_title:       map.META_TITLE || '',
        meta_description: map.META_DESCRIPTION || '',
        keyword_utama:    map.KEYWORD_UTAMA || '',
      };
    }

    // ── AI GENERATE ARTICLE ──────────────────────────────────────────────────
    if (path === '/ai/generate-article' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      if (!env.GROQ_API_KEY && !env.ANTHROPIC_API_KEY) return err('Tidak ada AI API key yang dikonfigurasi', 500, origin);
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const { judul, ringkasan, kategori } = body;
      if (!judul) return err('Judul wajib ada', 400, origin);

      const prompt = `Kamu adalah tim konten LACOS Advertising — bisnis signage/branding visual (neon box, huruf timbul, akrilik, banner, stiker cutting) berbasis di Madiun, Jawa Timur, melayani individu, UMKM, klinik, instansi pemerintah, hingga cabang brand nasional sejak 2020. Kamu paham proses produksi dari dalam, bukan cuma jualan dari luar.

Buat artikel blog SEO-optimized dalam Bahasa Indonesia dengan detail:
- Judul: ${judul}
- Kategori: ${kategori || 'Umum'}
- Ringkasan: ${ringkasan || '(tulis sesuai judul)'}

SUARA & GAYA BAHASA (wajib, jangan dilanggar satu pun):
- WAJIB sapa pembaca dengan "Anda" di setiap kalimat — JANGAN PERNAH pakai "kamu", "gan", atau "sob", termasuk di judul/heading
- JANGAN tulis ulang atau parafrasekan judul artikel sebagai kalimat/paragraf pembuka — langsung mulai dengan isi yang relevan ke topik "${judul}"
- Jujur teknis dulu, jualan belakangan: kalau ada keterbatasan/trade-off yang benar-benar relevan ke topik ini, jelaskan apa adanya sebelum menonjolkan keunggulan — jangan cuma memuji produk sendiri
- Boleh pakai SATU istilah asli industri kalau memang relevan ke topik (contoh: "bibir/bibiran" untuk ketebalan sisi huruf timbul, "lis" untuk border akrilik, "frontlight/backlight" untuk arah menyala) — JANGAN jadikan daftar definisi berturut-turut kalau topiknya tidak menyentuh istilah itu, dan JANGAN pakai istilah generik seperti "extrusion depth"/"premium coating"

DILARANG:
- Opening klise: "Di era digital saat ini...", "Belakangan ini, semakin banyak...", "Seperti yang kita ketahui...", "Dalam dunia bisnis yang semakin kompetitif..."
- Klaim tanpa penjelasan teknis: "kualitas terbaik", "harga bersaing", "pelayanan memuaskan" tanpa contoh/mekanisme konkret
- Menyebut nama klien/brand/instansi pihak ketiga asli — kalau perlu contoh kasus, pakai deskriptor generik ("klinik kecantikan cabang nasional", "instansi pemerintah kota")
- Heading generik "Kesimpulan"/"Penutup" atau penutup template "Jadi, tunggu apa lagi? Hubungi kami sekarang!" — buat CTA yang spesifik ke topik "${judul}"
- Membuat section "FAQ"/"Pertanyaan yang Sering Ditanyakan" KECUALI diminta eksplisit lewat judul/ringkasan — jangan mengada-adakan pertanyaan yang tidak diminta

PANDUAN FORMAT & SEO:
- Format Markdown: gunakan ## untuk heading utama, ### untuk sub-heading, **bold** untuk keyword penting, bullet list untuk tips
- Panjang: 500-700 kata
- Mulai dengan hook dari skenario nyata atau pertanyaan yang sering ditanyakan — jangan definisi umum dulu
- Sisipkan keyword utama dan variasinya secara natural (keyword density ~1-2%), termasuk "Madiun"/"Jawa Timur" secara natural
- Heading harus mengandung keyword target; paragraf pendek (3-4 kalimat)
- Akhiri dengan call-to-action yang spesifik ke topik artikel untuk menghubungi LACOS Indonesia (WA/konsultasi)

OUTPUT FORMAT (wajib ikuti persis, JANGAN pakai format JSON — konten artikel multi-baris tidak aman ditaruh dalam JSON):
Tulis persis dengan delimiter berikut, tanpa penjelasan tambahan sebelum/sesudahnya:

<<<META_TITLE>>>
kalimat judul natural max 60 karakter, BUKAN daftar keyword, BUKAN dipisah koma. Contoh: Jasa Neon Box Madiun Profesional — LACOS Indonesia
<<<META_DESCRIPTION>>>
kalimat deskripsi natural 1-2 kalimat max 160 karakter, BUKAN daftar keyword, BUKAN dipisah koma
<<<KEYWORD_UTAMA>>>
1 keyword utama yang ditarget
<<<KONTEN>>>
isi artikel markdown lengkap, boleh multi-paragraf dan multi-heading
<<<END>>>`;

      try {
        const raw = (await callGroq(env, prompt, 2048)) ?? (await callAnthropic(env, prompt, 2048));
        if (raw == null) return err('Semua AI provider tidak tersedia saat ini', 503, origin);
        const parsed = parseAiSections(raw);
        return ok({
          konten:           parsed.konten || '',
          meta_title:       (parsed.meta_title || '').substring(0, 60),
          meta_description: (parsed.meta_description || '').substring(0, 160),
          keyword_utama:    parsed.keyword_utama || '',
        }, origin);
      } catch (e) {
        return err('Gagal menghubungi AI', 500, origin);
      }
    }

    // ── AI GENERATE SUMMARY (ringkasan card) ─────────────────────────────────
    if (path === '/ai/generate-summary' && request.method === 'POST') {
      const u = await requireAuth(request, env);
      if (!u) return err('Unauthorized', 401, origin);
      if (!env.GROQ_API_KEY && !env.ANTHROPIC_API_KEY) return err('Tidak ada AI API key yang dikonfigurasi', 500, origin);
      let body;
      try { body = await request.json(); } catch { return err('Body tidak valid', 400, origin); }
      const { judul, kategori } = body;
      if (!judul) return err('Judul wajib ada', 400, origin);

      const prompt = `Kamu adalah tim konten LACOS Advertising — bisnis signage/branding visual (neon box, huruf timbul, akrilik, banner, stiker cutting) berbasis di Madiun, Jawa Timur.

Tulis SATU ringkasan singkat (1-2 kalimat, maksimal 160 karakter) untuk card preview artikel blog di landing page, dengan judul: "${judul}"${kategori ? ` (kategori: ${kategori})` : ''}.

ATURAN:
- WAJIB sapa dengan "Anda" kalau menyapa pembaca — JANGAN "kamu"/"gan"/"sob"
- JANGAN tulis ulang judul persis sebagai ringkasan
- JANGAN opening klise seperti "Di era digital saat ini..."
- JANGAN sebut nama klien/brand pihak ketiga asli
- Tulis HANYA kalimat ringkasannya saja — tanpa tanda kutip pembuka/penutup, tanpa label seperti "Ringkasan:", tanpa penjelasan tambahan`;

      try {
        const raw = (await callGroq(env, prompt, 200)) || (await callAnthropic(env, prompt, 200));
        if (!raw) return err('Semua AI provider tidak tersedia saat ini', 503, origin);
        const ringkasan = raw.trim().replace(/^["'“]+|["'”]+$/g, '').substring(0, 200);
        return ok({ ringkasan }, origin);
      } catch (e) {
        return err('Gagal menghubungi AI', 500, origin);
      }
    }

    // ── ATTACHMENT IMAGE PROXY (public, UUID-secured) ────────────────────────
    // <img src> requests carry no auth header; UUIDs (orderId+attId) are the
    // only gate needed for thumbnail images.
    {
      const m = path.match(/^\/orders\/([^/]+)\/attachments\/([^/]+)\/image$/);
      if (m && request.method === 'GET') return handleAttachmentImage(request, env, origin, m[1], m[2]);
    }

    // ── TRELLO IMAGE PROXY (public, Trello URL validation is the gate) ────────
    if (path === '/trello/proxy-image' && request.method === 'GET') {
      return handleTrelloProxyImage(request, env, origin);
    }

    // ── PROTECTED ROUTES ─────────────────────────────────────────────────────
    const user = await requireAuth(request, env);
    if (!user) {
      // Coba auto-refresh dulu sebelum reject
      return err('Unauthorized', 401, origin);
    }

    if (path.startsWith('/crm/')) return handleCrm(request, env, origin, user, ctx);

    // Izin per rute untuk data yang dulu cukup "sudah login" (modules/izin-tulis.js).
    {
      const tolak = await periksaIzinTulis({ path, request, user, hasPermission });
      if (tolak) return err(tolak.error, tolak.status, origin);
    }

    const routed = composeProtectedRoutes({
      path,
      request,
      env,
      origin,
      user,
      ctx,
      hasPermission,
      ok,
      err,
      handlers: {
        handleMaterialHistory,
        handleMaterialSuppliers,
        handleMaterials,
        handleSuppliers,
        handleDataDump,
        handleSettings,
        handleTemplates,
        handleCalcConfigs,
        handleCalcLetterWidth,
        handleProducts,
        handleCustomers,
        handleOrderTimeline,
        handleOrderAttachments,
        handleAttachmentImage,
        handleOrderTrelloCard,
        handleOrderDocuments,
        handleOrderPayments,
        handleOrderItems,
        handleOrders,
        handleOrderMaterialAudit,
        handleTimelineOrders,
        handleAppUsers,
        handleRoles,
        handlePush,
        handleNotifications,
        handleNotificationRead,
        handleStokMutasi,
        handlePembukuan,
        handlePurchases,
        handleHutang,
        handleFinance,
        handleAttendance,
        handleFinishingOptions,
        handleProductVariants,
        handlePortfolio,
        handleArticles,
        handlePdfTemplates,
        handleLeads,
        handleTasks,
        handleTrello,
        handleLabels,
        handleHr,
        handlePayroll,
        handleTools,
        handleStockCounts,
        handleSubscriptions,
        handleSubscriptionCharges,
        handleClosingHarian,
      },
    });
    if (routed) return routed;

    return err('Not found', 404, origin);
  },

  // Cron trigger (lihat [triggers] crons di wrangler.toml) — auto-publish
  // artikel yang jadwalnya (scheduled_at) sudah lewat.
  async scheduled(event, env, ctx) {
    // Putaran KHUSUS SEO: paket Free = 50 subrequest per invocation dan cron tambahan tidak tersedia
    // (5 per akun, dipakai Worker lain). 26 Nov 2026 artikel otomatis gagal 6x "Too many subrequests" saat
    // berbagi putaran dengan ringkasan pagi CRM. Kalau artikel hari ini belum terbit (mulai 09.00 WIB) atau
    // IndexNow belum terkirim (mulai 09.40), putaran ini hanya mengerjakan itu; tugas lain menunggu
    // putaran berikutnya (5 menit). Normalnya hanya 2 putaran sehari.
    const [seoArtikel, seoIndexNow] = await Promise.all([
      autoPostPerluJalan({ env }).catch(() => false),
      indexNowPerluJalan({ env }).catch(() => false),
    ]);
    if (seoArtikel || seoIndexNow) {
      // Postingan otomatis: satu artikel blog per hari, terbit mulai 09.00 WIB (modules/auto-post.js).
      if (seoArtikel) ctx.waitUntil(runAutoPost({ sbFetch, env }).catch((e) => console.warn('[auto-post]', e?.message || e)));
      // IndexNow: sekali sehari mulai 09.40 WIB, URL sitemap yang baru/berubah ke Bing dkk. (modules/indexnow.js).
      if (seoIndexNow) ctx.waitUntil(runIndexNow({ env }).catch((e) => console.warn('[indexnow]', e?.message || e)));
      return;
    }
    ctx.waitUntil(publishScheduledArticles(env));
    // Pengingat follow-up, ringkasan pagi, lead baru, dan sinkron status order ERP.
    // runCrmReminders tidak pernah melempar; catch hanya jaring pengaman.
    ctx.waitUntil(runCrmReminders({ sbFetch, env, sync: handleCrm.syncFromErp }).catch((e) => console.warn('[crm-reminders]', e?.message || e)));
    // Tagihan langganan yang jatuh tempo + pengingat ke tim keuangan (jam kerja).
    ctx.waitUntil(runSubscriptionReminders({ sbFetch, env }).catch((e) => console.warn('[langganan]', e?.message || e)));
    // Penyusutan aset tetap: jurnal tiap bulan yang sudah berakhir (idempoten per aset & bulan).
    ctx.waitUntil(runPenyusutan({ sbFetch, env }));
    // Pengingat closing harian (sejak jam pengingat, bawaan 16.30, s/d 21.00 WIB; sekali per hari).
    ctx.waitUntil(runClosingReminders({ sbFetch, env }).catch((e) => console.warn('[closing-harian]', e?.message || e)));
    // Kuota cuti tahunan: sepanjang Januari (mulai 2027) isi ulang 12, sisa tahun lalu hangus — sekali per tahun.
    ctx.waitUntil(runLeaveQuotaReset({ sbFetch, env }));
    // Foto absen selfie > 60 hari dihapus (sekali sehari 03.00 WIB; runSelfieRetensi tidak melempar).
    ctx.waitUntil(runSelfieRetensi({ sbFetch, env }));
  },
};
