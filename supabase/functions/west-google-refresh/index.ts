Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'content-type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  // Clave pública para validar la sesión: la legada si existe; si no, la que
  // envía el propio cliente (cabecera apikey, siempre pública).
  const supabaseAnonKey =
    Deno.env.get('SUPABASE_ANON_KEY') || (req.headers.get('apikey') || '').trim();
  const googleClientId = Deno.env.get('GOOGLE_CLIENT_ID') || '';
  const googleClientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';

  if (!supabaseUrl || !googleClientId || !googleClientSecret) {
    return new Response(
      JSON.stringify({ error: 'Missing server configuration', code: 'missing_server_config' }),
      {
        status: 500,
        headers: { 'content-type': 'application/json' },
      },
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ') || !supabaseAnonKey) {
    return new Response(
      JSON.stringify({ error: 'Unauthorized', code: 'invalid_supabase_session' }),
      {
        status: 401,
        headers: { 'content-type': 'application/json' },
      },
    );
  }

  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: authHeader,
    },
  });
  if (!userRes.ok) {
    return new Response(
      JSON.stringify({ error: 'Invalid session', code: 'invalid_supabase_session' }),
      {
        status: 401,
        headers: { 'content-type': 'application/json' },
      },
    );
  }

  let body: { grant?: unknown; refresh_token?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const grant = typeof body.grant === 'string' ? body.grant : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
  if ((grant !== 'youtube' && grant !== 'workspace') || !refreshToken || refreshToken.length > 2048) {
    return new Response(JSON.stringify({ error: 'Invalid parameters' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const form = new URLSearchParams({
    client_id: googleClientId,
    client_secret: googleClientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!tokenRes.ok) {
    const errData = await tokenRes.json().catch(() => ({})) as { error?: unknown };
    const googleError = typeof errData.error === 'string' ? errData.error : '';
    const isClientRejection = tokenRes.status >= 400 && tokenRes.status < 500;
    return new Response(
      JSON.stringify(
        isClientRejection
          ? {
              error: 'Refresh rejected by Google',
              code: 'google_refresh_rejected',
              ...(googleError ? { google_error: googleError } : {}),
            }
          : {
              error: 'Google token service unavailable',
              code: 'google_transient',
            },
      ),
      {
        status: isClientRejection ? 401 : 502,
        headers: { 'content-type': 'application/json' },
      },
    );
  }

  const tokenData = await tokenRes.json() as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
  };
  if (!tokenData.access_token) {
    return new Response(
      JSON.stringify({ error: 'Missing access_token', code: 'google_transient' }),
      {
        status: 502,
        headers: { 'content-type': 'application/json' },
      },
    );
  }

  const rotatedRefresh =
    typeof tokenData.refresh_token === 'string' && tokenData.refresh_token.trim()
      ? tokenData.refresh_token.trim()
      : undefined;

  return new Response(
    JSON.stringify({
      access_token: tokenData.access_token,
      expires_in: Number(tokenData.expires_in) || 3600,
      ...(rotatedRefresh ? { refresh_token: rotatedRefresh } : {}),
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    },
  );
});
