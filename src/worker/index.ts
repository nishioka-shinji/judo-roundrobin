import { validateFeedback } from "../shared/feedback";
import { TURNSTILE_ACTION } from "../shared/turnstile";
import type { AppEnv } from "./env";
import { rateLimitKey } from "./ip";
import { notifySlack } from "./slack";
import { verifyTurnstile } from "./turnstile";

const MAX_BODY_BYTES = 8 * 1024;
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
};

export type ApiError =
  | "not_found"
  | "method_not_allowed"
  | "forbidden_region"
  | "rate_limited"
  | "unsupported_media_type"
  | "payload_too_large"
  | "bad_request"
  | "verification_failed"
  | "server_error";

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...extra },
  });
}

const error = (status: number, code: ApiError, extra?: Record<string, string>): Response => json(status, { error: code }, extra);

function countryAllowed(request: Request, env: AppEnv): boolean {
  const { hostname } = new URL(request.url);
  if (env.DISABLE_COUNTRY_CHECK === "true" && LOCAL_HOSTNAMES.has(hostname)) return true;
  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  return cf?.country === "JP";
}

function isJson(request: Request): boolean {
  const ct = request.headers.get("Content-Type");
  if (!ct) return false;
  const [type, ...params] = ct.split(";");
  if (type!.trim().toLowerCase() !== "application/json") return false;
  for (const p of params) {
    const eq = p.indexOf("=");
    if (eq === -1) continue;
    if (p.slice(0, eq).trim().toLowerCase() !== "charset") continue;
    const value = p
      .slice(eq + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .toLowerCase();
    if (value !== "utf-8" && value !== "utf8") return false;
  }
  return true;
}

async function readLimited(request: Request, limit: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function handleFeedback(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") return error(405, "method_not_allowed", { Allow: "POST" });
  if (!countryAllowed(request, env)) return error(403, "forbidden_region");

  const ip = request.headers.get("CF-Connecting-IP");
  const ipLimit = await env.FEEDBACK_IP_LIMITER.limit({ key: rateLimitKey(ip) });
  if (!ipLimit.success) return error(429, "rate_limited", { "Retry-After": "60" });

  if (!isJson(request)) return error(415, "unsupported_media_type");
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return error(413, "payload_too_large");
  const bytes = await readLimited(request, MAX_BODY_BYTES);
  if (!bytes) return error(413, "payload_too_large");

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return error(400, "bad_request");
  }
  const checked = validateFeedback(payload);
  if (!checked.ok) return error(400, "bad_request");

  if (!env.TURNSTILE_SECRET_KEY) console.error("TURNSTILE_SECRET_KEY is not configured");
  const token = (payload as Record<string, unknown>).turnstileToken;
  const verified = await verifyTurnstile({
    secret: env.TURNSTILE_SECRET_KEY,
    token,
    remoteIp: ip,
    expectedHostname: env.TURNSTILE_EXPECTED_HOSTNAME,
    expectedAction: env.TURNSTILE_SKIP_ACTION_CHECK === "true" ? null : TURNSTILE_ACTION,
  });
  if (!verified) return error(403, "verification_failed");

  const globalLimit = await env.FEEDBACK_GLOBAL_LIMITER.limit({ key: "global" });
  if (!globalLimit.success) return error(429, "rate_limited", { "Retry-After": "60" });

  const record = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    screen: checked.value.screen,
    body: checked.value.body,
  };
  await env.DB.prepare("INSERT INTO feedback (id, created_at, screen, body) VALUES (?1, ?2, ?3, ?4)")
    .bind(record.id, record.createdAt, record.screen, record.body)
    .run();

  ctx.waitUntil(notifySlack({ token: env.SLACK_BOT_TOKEN, channel: env.SLACK_CHANNEL_ID }, record));
  return json(201, { ok: true });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/api/feedback") return await handleFeedback(request, env, ctx);
      return error(404, "not_found");
    } catch {
      console.error("unhandled error", { path: pathname });
      return error(500, "server_error");
    }
  },
} satisfies ExportedHandler<AppEnv>;
