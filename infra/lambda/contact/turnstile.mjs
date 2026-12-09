// Cloudflare Turnstile check (the form's CAPTCHA). Pure: fetch and the secret are passed in,
// so turnstile.test.mjs can run it without the network or AWS.
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const ALLOWED_HOSTNAMES = ['haki.tools', 'www.haki.tools'];
export const ACTION = 'contact';
// The value Terraform stores until Everett puts the real secret in SSM. While it is
// there, Turnstile is switched off, so the site keeps working during the rollout.
export const PLACEHOLDER = 'unset';
// Cloudflare's published dummy secrets (1x… always passes, 2x… always fails,
// 3x… "token already spent"). Their answers carry a dummy hostname, so the
// hostname check is skipped for them; real secrets never start like this.
const isTestSecret = (s) => /^[123]x0{20,}AA$/.test(s);

/**
 * Returns 'ok', 'off' (no secret configured yet), 'missing', 'unavailable'
 * (Cloudflare did not answer: fail open, the other filters still run),
 * 'misconfigured' (Cloudflare says the secret is wrong: also fail open, and log it),
 * or 'failed:<why>'.
 */
export async function verifyTurnstile({ token, secret, remoteip, fetchImpl = fetch, timeoutMs = 4000 }) {
  if (!secret || secret === PLACEHOLDER) return 'off';
  token = String(token ?? '').trim();
  if (!token) return 'missing';
  if (token.length > 2048) return 'failed:too-long';

  const body = new URLSearchParams({ secret, response: token });
  if (remoteip) body.set('remoteip', remoteip);
  let res;
  try {
    const r = await fetchImpl(SITEVERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return 'unavailable';
    res = await r.json();
  } catch {
    return 'unavailable';
  }
  const codes = res?.['error-codes'] ?? [];
  // A wrong secret in SSM is our mistake, not the visitor's: don't drop real messages over it.
  if (codes.some((c) => c === 'invalid-input-secret' || c === 'missing-input-secret')) return 'misconfigured';
  if (!res?.success) return `failed:${codes.join(',') || 'rejected'}`;
  if (!isTestSecret(secret)) {
    if (!ALLOWED_HOSTNAMES.includes(res.hostname)) return 'failed:hostname';
    if (res.action && res.action !== ACTION) return 'failed:action';
  }
  return 'ok';
}
