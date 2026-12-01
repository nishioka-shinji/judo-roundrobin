import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import { TURNSTILE_ACTION } from "../src/shared/turnstile";
import { SLACK_POST_MESSAGE_URL } from "../src/worker/slack";
import { SITEVERIFY_URL } from "../src/worker/turnstile";

const PROD_URL = "https://judo-score.muso-lab.dev/api/feedback";
const SLACK = { SLACK_BOT_TOKEN: "xoxb-test-ok", SLACK_CHANNEL_ID: "C0TEST" };

let seq = 0;
const nextIp = (): string => `198.51.100.${++seq}`;

const allowAll: RateLimit = { limit: async () => ({ success: true }) };

interface ReqOpts {
  body?: unknown;
  raw?: BodyInit;
  ip?: string;
  country?: string | null;
  url?: string;
  contentType?: string | null;
  method?: string;
  headers?: Record<string, string>;
}

function makeRequest(o: ReqOpts = {}): Request {
  const headers = new Headers(o.headers);
  if (o.contentType !== null) headers.set("Content-Type", o.contentType ?? "application/json");
  headers.set("CF-Connecting-IP", o.ip ?? nextIp());
  const method = o.method ?? "POST";
  const body =
    method === "GET" ? undefined : (o.raw ?? JSON.stringify(o.body ?? { screen: "TOP画面", body: "使いやすいです", turnstileToken: "pass" }));
  const init: RequestInit = { method, headers, body };
  if (o.country !== null) (init as { cf?: unknown }).cf = { country: o.country ?? "JP" };
  return new Request(o.url ?? PROD_URL, init);
}

async function call(request: Request, overrides: Partial<Cloudflare.Env> = {}): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, { ...env, FEEDBACK_GLOBAL_LIMITER: allowAll, ...overrides }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

interface SlackCall {
  headers: Headers;
  body: string;
}

let slackCalls: SlackCall[] = [];
let warnings: MockInstance<typeof console.warn>;
let siteverifyCalls = 0;
let slackGate: Promise<void> | null = null;

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM feedback").run();
  slackGate = null;
  slackCalls = [];
  warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  siteverifyCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === SITEVERIFY_URL) {
      siteverifyCalls++;
      const form = init?.body as FormData;
      const token = form.get("response");
      const secretOk = form.get("secret") === env.TURNSTILE_SECRET_KEY;
      if (secretOk && token === "pass") return Response.json({ success: true, hostname: "example.com" });
      if (secretOk && token === "wrong-host") return Response.json({ success: true, hostname: "evil.example" });
      if (secretOk && token === "action-feedback") return Response.json({ success: true, hostname: "example.com", action: "feedback" });
      if (secretOk && token === "action-other") return Response.json({ success: true, hostname: "example.com", action: "contact" });
      return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    }
    if (url === SLACK_POST_MESSAGE_URL) {
      const headers = new Headers(init?.headers);
      slackCalls.push({ headers, body: String(init?.body) });
      if (slackGate) await slackGate;
      const auth = headers.get("Authorization");
      if (auth === "Bearer xoxb-test-down") throw new Error("network down");
      if (auth === "Bearer xoxb-test-500") return new Response("error", { status: 500 });
      if (auth === "Bearer xoxb-test-ok") return Response.json({ ok: true, channel: "C0TEST", ts: "1.2" });
      return Response.json({ ok: false, error: "invalid_auth" });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ch = (cp: number): string => String.fromCodePoint(cp);

const rows = async () => (await env.DB.prepare("SELECT * FROM feedback ORDER BY created_at").all<Record<string, unknown>>()).results;

describe("POST /api/feedback", () => {
  it("stores feedback without the IP address or user agent", async () => {
    const ip = "203.0.113.77";
    const res = await call(
      makeRequest({ ip, body: { screen: "試合入力画面", body: "  ボタンが押しやすい  ", turnstileToken: "pass" }, headers: { "User-Agent": "test-agent/1.0" } }),
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    const saved = await rows();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ screen: "試合入力画面", body: "ボタンが押しやすい" });
    expect(Object.keys(saved[0]!).sort()).toEqual(["body", "created_at", "id", "screen"]);
    expect(JSON.stringify(saved)).not.toContain(ip);
    expect(JSON.stringify(saved)).not.toContain("test-agent");
    const cols = (await env.DB.prepare("PRAGMA table_info(feedback)").all<{ name: string }>()).results.map((c) => c.name);
    expect(cols.sort()).toEqual(["body", "created_at", "id", "screen"]);
  });

  it("still stores the old TOP menu screen sent from a page left open", async () => {
    const res = await call(makeRequest({ body: { screen: "メニュー画面", body: "使いやすいです", turnstileToken: "pass" } }));
    expect(res.status).toBe(201);
    expect((await rows())[0]).toMatchObject({ screen: "メニュー画面" });
  });

  it.each(["団体戦作成画面", "団体戦試合表画面", "団体戦試合入力画面", "選手登録画面"])("stores the screen %s", async (screen) => {
    const res = await call(makeRequest({ body: { screen, body: "使いやすいです", turnstileToken: "pass" } }));
    expect(res.status).toBe(201);
    expect((await rows())[0]).toMatchObject({ screen });
  });

  it("accepts an empty screen", async () => {
    const res = await call(makeRequest({ body: { screen: "", body: "その他の話", turnstileToken: "pass" } }));
    expect(res.status).toBe(201);
    expect((await rows())[0]).toMatchObject({ screen: "" });
  });

  it("posts the feedback to chat.postMessage with the bot token after saving", async () => {
    const body = "<!channel> <https://x.example|x> & 終わり";
    const res = await call(makeRequest({ body: { screen: "その他", body, turnstileToken: "pass" } }), SLACK);
    expect(res.status).toBe(201);
    expect(await rows()).toHaveLength(1);
    expect(slackCalls).toHaveLength(1);
    const { headers, body: raw } = slackCalls[0]!;
    expect(headers.get("Authorization")).toBe("Bearer xoxb-test-ok");
    expect(headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    const payload = JSON.parse(raw) as { channel: string; text: string; unfurl_links: boolean; unfurl_media: boolean };
    expect(payload).toMatchObject({ channel: "C0TEST", unfurl_links: false, unfurl_media: false });
    expect(payload.text).not.toContain("終わり");
    expect(raw).toContain("&lt;!channel&gt; &lt;https://x.example|x&gt; &amp; 終わり");
    expect(raw).not.toContain("<!channel>");
    expect(warnings).not.toHaveBeenCalled();
  });

  it("responds before the Slack notification finishes", async () => {
    let release!: () => void;
    slackGate = new Promise<void>((r) => {
      release = r;
    });
    const ctx = createExecutionContext();
    const res = await worker.fetch(makeRequest() as Request<unknown, IncomingRequestCfProperties>, { ...env, FEEDBACK_GLOBAL_LIMITER: allowAll, ...SLACK }, ctx);
    expect(res.status).toBe(201);
    expect(slackCalls).toHaveLength(1);
    release();
    await waitOnExecutionContext(ctx);
  });

  it.each([
    ["the bot token is not set", { SLACK_BOT_TOKEN: undefined, SLACK_CHANNEL_ID: "C0TEST" }, "missing_token"],
    ["the channel is empty", { SLACK_BOT_TOKEN: "xoxb-test-ok", SLACK_CHANNEL_ID: "" }, "missing_channel"],
    ["neither is set", { SLACK_BOT_TOKEN: undefined, SLACK_CHANNEL_ID: undefined }, "missing_token_and_channel"],
  ] as [string, Partial<Cloudflare.Env>, string][])("saves without notifying and warns when %s", async (_, overrides, reason) => {
    const res = await call(makeRequest(), overrides);
    expect(res.status).toBe(201);
    expect(slackCalls).toHaveLength(0);
    const [row] = await rows();
    expect(row).toBeDefined();
    expect(warnings).toHaveBeenCalledTimes(1);
    expect(warnings.mock.calls[0]).toEqual(["slack notification skipped", { reason, id: (row as { id: string }).id }]);
    expect(JSON.stringify(warnings.mock.calls)).not.toContain("xoxb-");
  });

  it.each([
    ["Slack answers ok: false", "xoxb-test-bad", "invalid_auth"],
    ["Slack answers HTTP 500", "xoxb-test-500", "http_500"],
    ["the network fails", "xoxb-test-down", "network_error"],
  ])("still succeeds and logs only the error code when %s", async (_, token, code) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = "ログに出してはいけない本文";
    const res = await call(makeRequest({ body: { screen: "", body, turnstileToken: "pass" } }), { SLACK_BOT_TOKEN: token, SLACK_CHANNEL_ID: "C0TEST" });
    expect(res.status).toBe(201);
    expect(await rows()).toHaveLength(1);
    expect(slackCalls).toHaveLength(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0]![1]).toMatchObject({ error: code });
    const logged = JSON.stringify(errors.mock.calls);
    expect(logged).not.toContain(token);
    expect(logged).not.toContain(body);
  });

  it.each([
    ["invalid JSON", { raw: "{oops" }],
    ["JSON array", { raw: "[]" }],
    ["unknown screen", { body: { screen: "設定", body: "a", turnstileToken: "pass" } }],
    ["empty body", { body: { screen: "", body: "   ", turnstileToken: "pass" } }],
    ["too long body", { body: { screen: "", body: "a".repeat(2001), turnstileToken: "pass" } }],
    ["control character", { body: { screen: "", body: `a${ch(0x0007)}b`, turnstileToken: "pass" } }],
    ["format character", { body: { screen: "", body: `a${ch(0x200e)}b`, turnstileToken: "pass" } }],
    ["line separator", { body: { screen: "", body: `a${ch(0x2028)}b`, turnstileToken: "pass" } }],
    ["invalid UTF-8", { raw: new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x7d]) }],
  ] as [string, ReqOpts][])("returns 400 for %s", async (_, opts) => {
    const res = await call(makeRequest(opts));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_request" });
    expect(siteverifyCalls).toBe(0);
    expect(await rows()).toHaveLength(0);
  });

  it("returns 413 when the body is over 8KB", async () => {
    const big = JSON.stringify({ screen: "", body: "a".repeat(9000), turnstileToken: "pass" });
    const res = await call(makeRequest({ raw: big }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "payload_too_large" });
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 9; i++) c.enqueue(new TextEncoder().encode("x".repeat(1000)));
        c.close();
      },
    });
    const res2 = await call(makeRequest({ raw: stream }));
    expect(res2.status).toBe(413);
  });

  it.each([["text/plain"], ["application/x-www-form-urlencoded"], ["multipart/form-data; boundary=x"], [null]])(
    "returns 415 for Content-Type %s",
    async (contentType) => {
      const res = await call(makeRequest({ contentType }));
      expect(res.status).toBe(415);
      expect(await res.json()).toEqual({ error: "unsupported_media_type" });
    },
  );

  it("accepts application/json with a UTF-8 charset", async () => {
    for (const contentType of ["Application/JSON; charset=utf-8", "application/json;charset=UTF8", 'application/json; charset="utf-8"']) {
      expect((await call(makeRequest({ contentType }))).status).toBe(201);
    }
  });

  it.each([["application/json; charset=utf-16"], ["application/json; charset=shift_jis"], ['application/json; charset="latin1"']])(
    "returns 415 for %s",
    async (contentType) => {
      expect((await call(makeRequest({ contentType }))).status).toBe(415);
    },
  );

  it("returns 400 for a lone surrogate", async () => {
    const res = await call(makeRequest({ raw: '{"screen":"","body":"a\\ud800b","turnstileToken":"pass"}' }));
    expect(res.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it("checks the shared Turnstile action unless the dev flag skips it", async () => {
    const strict = { TURNSTILE_SKIP_ACTION_CHECK: undefined };
    const send = (token: string, overrides: Partial<Cloudflare.Env>) =>
      call(makeRequest({ body: { screen: "", body: "a", turnstileToken: token } }), overrides);
    expect(TURNSTILE_ACTION).toBe("feedback");
    expect((await send("action-feedback", strict)).status).toBe(201);
    for (const token of ["pass", "action-other"]) expect((await send(token, strict)).status).toBe(403);
    expect((await send("pass", { TURNSTILE_SKIP_ACTION_CHECK: "false" })).status).toBe(403);
    expect((await send("pass", {})).status).toBe(201);
  });

  it.each([
    ["a failing token", { body: { screen: "", body: "a", turnstileToken: "fail" } }, {}],
    ["a missing token", { body: { screen: "", body: "a" } }, {}],
    ["a non-string token", { body: { screen: "", body: "a", turnstileToken: 1 } }, {}],
    ["a mismatched hostname", { body: { screen: "", body: "a", turnstileToken: "wrong-host" } }, {}],
    ["no secret configured", {}, { TURNSTILE_SECRET_KEY: undefined }],
  ] as [string, ReqOpts, Partial<Cloudflare.Env>][])("returns 403 for %s", async (_, opts, overrides) => {
    const res = await call(makeRequest(opts), overrides);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "verification_failed" });
    expect(await rows()).toHaveLength(0);
  });

  it("returns 403 outside Japan and when the country is unknown", async () => {
    for (const country of ["US", "KR", null]) {
      const res = await call(makeRequest({ country }));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden_region" });
    }
    expect(siteverifyCalls).toBe(0);
  });

  it("only lets the country bypass work on localhost", async () => {
    expect(env.DISABLE_COUNTRY_CHECK).toBe("true");
    for (const url of ["http://localhost:8787/api/feedback", "http://127.0.0.1:8787/api/feedback", "http://[::1]:8787/api/feedback"]) {
      expect((await call(makeRequest({ url, country: "US" }))).status).toBe(201);
    }
    expect((await call(makeRequest({ country: "US" }))).status).toBe(403);
    expect((await call(makeRequest({ url: "https://localhost.evil.example/api/feedback", country: "US" }))).status).toBe(403);
    expect(
      (await call(makeRequest({ url: "http://localhost:8787/api/feedback", country: "US" }), { DISABLE_COUNTRY_CHECK: "false" })).status,
    ).toBe(403);
  });

  it("limits each IPv4 address to 3 requests a minute", async () => {
    const ip = "192.0.2.10";
    for (let i = 0; i < 3; i++) expect((await call(makeRequest({ ip }))).status).toBe(201);
    const res = await call(makeRequest({ ip }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect((await call(makeRequest({ ip: "192.0.2.11" }))).status).toBe(201);
  });

  it("limits IPv6 addresses by /64, including other addresses in the same /64", async () => {
    const addrs = ["2001:db8:1:2::1", "2001:db8:1:2:aaaa::5", "2001:0db8:0001:0002:ffff:ffff:ffff:ffff"];
    for (const ip of addrs) expect((await call(makeRequest({ ip }))).status).toBe(201);
    expect((await call(makeRequest({ ip: "2001:db8:1:2:1234:5678:9abc:def0" }))).status).toBe(429);
    expect((await call(makeRequest({ ip: "2001:db8:1:3::1" }))).status).toBe(201);
  });

  it("uses the global limit only after Turnstile verification succeeds", async () => {
    const keys: string[] = [];
    const global: RateLimit = {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: true };
      },
    };
    const junk: ReqOpts[] = [
      { contentType: "text/plain" },
      { raw: "{oops" },
      { body: { screen: "", body: "" , turnstileToken: "pass" } },
      { body: { screen: "", body: "x", turnstileToken: "fail" } },
      { body: { screen: "", body: "x" } },
      { country: "US" },
    ];
    for (const o of junk) expect((await call(makeRequest(o), { FEEDBACK_GLOBAL_LIMITER: global })).status).not.toBe(201);
    expect(keys).toEqual([]);
    expect((await call(makeRequest(), { FEEDBACK_GLOBAL_LIMITER: global })).status).toBe(201);
    expect(keys).toEqual(["global"]);
  });

  it("returns 429 without saving when the global limit is used up", async () => {
    const deny: RateLimit = { limit: async () => ({ success: false }) };
    const res = await call(makeRequest(), { FEEDBACK_GLOBAL_LIMITER: deny });
    expect(res.status).toBe(429);
    expect(siteverifyCalls).toBe(1);
    expect(await rows()).toHaveLength(0);
  });

  it("keeps accepting real feedback after a flood of unverified requests from many /64s", async () => {
    const real = { FEEDBACK_GLOBAL_LIMITER: env.FEEDBACK_GLOBAL_LIMITER };
    for (let i = 0; i < 40; i++) {
      const ip = `2001:db8:77:${i.toString(16)}::1`;
      expect((await call(makeRequest({ ip, contentType: "text/plain" }), real)).status).toBe(415);
      expect((await call(makeRequest({ ip, body: { screen: "", body: "x", turnstileToken: "fail" } }), real)).status).toBe(403);
    }
    expect((await call(makeRequest({ ip: "192.0.2.200" }), real)).status).toBe(201);
  });

  it("checks rate limits before calling siteverify", async () => {
    const deny: RateLimit = { limit: async () => ({ success: false }) };
    const res = await call(makeRequest(), { FEEDBACK_IP_LIMITER: deny });
    expect(res.status).toBe(429);
    expect(siteverifyCalls).toBe(0);
  });
});

describe("other API requests", () => {
  it("exports only the default handler from the Worker entry", async () => {
    expect(Object.keys(await import("../src/worker/index"))).toEqual(["default"]);
  });

  it("rejects non-POST methods without CORS headers", async () => {
    for (const method of ["GET", "OPTIONS", "PUT"]) {
      const res = await call(makeRequest({ method, headers: { Origin: "https://evil.example" } }));
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("POST");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });

  it("returns 404 for unknown API paths", async () => {
    const res = await call(new Request("https://judo-score.muso-lab.dev/api/other"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("sets security headers on API responses", async () => {
    const res = await call(makeRequest());
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("does not leak internal details when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { prepare: () => ({ bind: () => ({ run: async () => { throw new Error("D1_ERROR: secret internals"); } }) }) } as unknown as D1Database;
    const res = await call(makeRequest(), { DB: broken });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toBe('{"error":"server_error"}');
  });
});
