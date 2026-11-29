export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_TOKEN_MAX = 2048;

interface SiteverifyResponse {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
}

export async function verifyTurnstile(opts: {
  secret: string | undefined;
  token: unknown;
  remoteIp: string | null;
  expectedHostname: string;
  expectedAction: string | null;
}): Promise<boolean> {
  const { secret, token, remoteIp, expectedHostname, expectedAction } = opts;
  if (!secret || !expectedHostname) return false;
  if (typeof token !== "string" || token.length === 0 || token.length > TURNSTILE_TOKEN_MAX) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (remoteIp) form.append("remoteip", remoteIp);
  form.append("idempotency_key", crypto.randomUUID());
  try {
    const res = await fetch(SITEVERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return false;
    const data = (await res.json()) as SiteverifyResponse;
    return data.success === true && data.hostname === expectedHostname && (expectedAction === null || data.action === expectedAction);
  } catch {
    return false;
  }
}
