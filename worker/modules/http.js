export function createHttpHelpers({ corsHeaders }) {
  function respond(body, status, allowedOrigin, extraHeaders = {}) {
    const headers = new Headers({
      'Content-Type': 'application/json',
      ...corsHeaders(allowedOrigin),
    });
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (Array.isArray(value)) {
        value.forEach((v) => headers.append(key, String(v)));
      } else if (value !== undefined && value !== null) {
        headers.set(key, String(value));
      }
    }
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers,
    });
  }

  function ok(data, allowedOrigin, extraHeaders = {}) {
    return respond(data, 200, allowedOrigin, extraHeaders);
  }

  function err(msg, status, allowedOrigin) {
    return respond({ error: msg }, status, allowedOrigin);
  }

  return { respond, ok, err };
}

