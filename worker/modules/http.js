export function createHttpHelpers({ corsHeaders }) {
  function respond(body, status, allowedOrigin, extraHeaders = {}) {
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json',
        ...corsHeaders(allowedOrigin),
        ...extraHeaders,
      },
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

