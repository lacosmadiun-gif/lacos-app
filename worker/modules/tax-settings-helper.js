export async function getPpnRate(sbFetch, env) {
  try {
    const { data, error } = await sbFetch(env, '/settings?id=eq.1&select=ppn_rate');
    if (error || !Array.isArray(data) || data.length === 0) {
      return 0.12; // Default fallback
    }
    const rate = data[0].ppn_rate || 12;
    return rate / 100;
  } catch (e) {
    console.warn('[tax-settings] getPpnRate error:', e.message);
    return 0.12;
  }
}
