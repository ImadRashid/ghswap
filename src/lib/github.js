/**
 * Minimal GitHub API access using global fetch (Node 18+). We only ever call
 * GET /user, purely to confirm a token works and to learn the login it belongs
 * to, so profiles can be labelled correctly.
 */

function apiBase(host) {
  if (!host || host === 'github.com') return 'https://api.github.com';
  // GitHub Enterprise Server mounts the API under /api/v3.
  return `https://${host}/api/v3`;
}

export async function verifyToken(token, host = 'github.com', { timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiBase(host)}/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ghswap',
      },
      signal: controller.signal,
    });

    if (res.status === 401) return { ok: false, reason: 'The token was rejected (401 unauthorized).' };
    if (res.status === 403) return { ok: false, reason: 'The token was forbidden (403) — it may be expired or rate limited.' };
    if (!res.ok) return { ok: false, reason: `GitHub returned HTTP ${res.status}.` };

    const body = await res.json();
    const scopes = res.headers.get('x-oauth-scopes');
    return {
      ok: true,
      login: body.login,
      name: body.name || null,
      email: body.email || null,
      scopes: scopes ? scopes.split(',').map((s) => s.trim()).filter(Boolean) : [],
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { ok: false, reason: 'Timed out contacting GitHub.', offline: true };
    }
    return { ok: false, reason: `Could not reach GitHub: ${err.message}`, offline: true };
  } finally {
    clearTimeout(timer);
  }
}
