// Klien Claude untuk asisten AI Inbox CRM. Satu panggilan per tugas, keluaran
// JSON terstruktur (output_config.format). Prompt & skema ada di ai-tasks.js;
// modul ini hanya bicara dengan API dan menerjemahkan hasilnya.
//
// Isi chat pelanggan HANYA dikirim ke sini (Anthropic) — tidak ke Groq yang
// dipakai AI artikel CMS. Kunci: CRM_ANTHROPIC_API_KEY, cadangan ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';

export const AI_MODEL = 'claude-opus-5-5';
// Tarif Claude Opus 5.5, USD per juta token. Kalau model cadangan yang menjawab
// (fallback), biayanya tetap dihitung dengan tarif ini — dicatat sebagai perkiraan.
const PRICE = { input: 4, output: 20, cache_read: 0.2, cache_write: 5 };

export const aiKey = (env) => env?.CRM_ANTHROPIC_API_KEY || env?.ANTHROPIC_API_KEY || null;

export function aiCost(usage = {}) {
  const n = (v) => Number(v) || 0;
  const usd = (n(usage.input_tokens) * PRICE.input + n(usage.output_tokens) * PRICE.output
    + n(usage.cache_read_input_tokens) * PRICE.cache_read + n(usage.cache_creation_input_tokens) * PRICE.cache_write) / 1e6;
  return Math.round(usd * 1e5) / 1e5;
}

// Galat sebelum model menjawab (jaringan, kunci, rate limit) — tidak ditagih.
export class CrmAiError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}

function translate(e) {
  // Urutan penting: TimeoutError ⊂ ConnectionError ⊂ APIError.
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new CrmAiError('timeout', 'AI tidak menjawab dalam 60 detik. Coba lagi.', 504);
  if (e instanceof Anthropic.APIConnectionError) return new CrmAiError('network', 'Tidak bisa menghubungi layanan AI. Coba lagi.', 502);
  if (e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529))
    return new CrmAiError('busy', 'Layanan AI sedang sibuk. Coba lagi sebentar lagi.', 429);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new CrmAiError('auth', 'Kunci API AI tidak valid atau tidak berizin. Hubungi admin.', 503);
  if (e instanceof Anthropic.APIError) return new CrmAiError('upstream', `Layanan AI gagal (${e.status ?? 'tanpa status'}). Coba lagi.`, 502);
  return null;
}

export function createCrmAi({ makeClient = (apiKey) => new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 }) } = {}) {
  return {
    model: AI_MODEL,
    keyOf: aiKey,
    // → { kind: 'ok'|'refusal'|'max_tokens'|'invalid', data?, category?, stop_reason,
    //     served_model, fallback, usage, cost_usd, duration_ms }. Melempar CrmAiError.
    async complete(env, { system, reference = '', user, schema }) {
      const key = aiKey(env);
      if (!key) throw new CrmAiError('config', 'Asisten AI belum dikonfigurasi: kunci API belum dipasang.', 503);
      const client = makeClient(key);
      const started = Date.now();
      // Blok terakhir system di-cache: instruksi + referensi (katalog / balasan cepat)
      // sama untuk banyak panggilan; transkrip yang berubah ada di pesan user.
      const blocks = [{ type: 'text', text: system }, ...(reference ? [{ type: 'text', text: reference }] : [])];
      blocks[blocks.length - 1].cache_control = { type: 'ephemeral' };
      let res;
      try {
        res = await client.beta.messages.create({
          model: AI_MODEL,
          max_tokens: 16000, // thinking ikut terhitung; jawaban sendiri jauh lebih pendek
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema } },
          system: blocks,
          messages: [{ role: 'user', content: user }],
        });
      } catch (e) {
        throw translate(e) || e;
      }
      const u = res.usage || {};
      const base = {
        stop_reason: res.stop_reason,
        served_model: res.model || AI_MODEL,
        fallback: (u.iterations || []).some(i => i?.type === 'fallback_message'),
        usage: {
          input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
          cache_read_tokens: u.cache_read_input_tokens || 0, cache_write_tokens: u.cache_creation_input_tokens || 0,
        },
        cost_usd: aiCost(u),
        duration_ms: Date.now() - started,
      };
      // stop_reason dulu: konten penolakan/terpotong tidak boleh dibaca sebagai hasil.
      if (res.stop_reason === 'refusal') return { ...base, kind: 'refusal', category: res.stop_details?.category ?? null };
      if (res.stop_reason === 'max_tokens') return { ...base, kind: 'max_tokens' };
      const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      let data;
      try { data = JSON.parse(text); } catch { return { ...base, kind: 'invalid' }; }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { ...base, kind: 'invalid' };
      return { ...base, kind: 'ok', data };
    },
  };
}
