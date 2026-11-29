import { describe, expect, it, vi, afterEach } from "vitest";
import { validateFeedback } from "../src/shared/feedback";
import { expandIPv6, rateLimitKey } from "../src/worker/ip";
import { SLACK_BODY_CHUNK, buildSlackPayload, escapeSlackText, notifySlack, splitEscapedBody } from "../src/worker/slack";

afterEach(() => {
  vi.restoreAllMocks();
});

const ch = (cp: number): string => String.fromCodePoint(cp);

describe("feedback validation", () => {
  it("accepts the four screens or empty and trims the body", () => {
    expect(validateFeedback({ screen: "試合表画面", body: "  良かった\n次も使います\t!  " })).toEqual({
      ok: true,
      value: { screen: "試合表画面", body: "良かった\n次も使います\t!" },
    });
    expect(validateFeedback({ screen: "", body: "a" })).toMatchObject({ ok: true });
    expect(validateFeedback({ body: "a" })).toMatchObject({ ok: true, value: { screen: "" } });
  });

  it("counts characters, not bytes", () => {
    expect(validateFeedback({ screen: "", body: "あ".repeat(2000) })).toMatchObject({ ok: true });
    expect(validateFeedback({ screen: "", body: "😀".repeat(2000) })).toMatchObject({ ok: true });
    expect(validateFeedback({ screen: "", body: "あ".repeat(2001) })).toEqual({ ok: false, error: "body_too_long" });
  });

  it.each([
    [{ screen: "設定画面", body: "a" }, "screen"],
    [{ screen: 1, body: "a" }, "screen"],
    [{ screen: "", body: "   \n " }, "body_empty"],
    [{ screen: "", body: 5 }, "shape"],
    [[], "shape"],
    [null, "shape"],
    [{ screen: "", body: `a${ch(0x0000)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x001b)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x007f)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x200b)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x202e)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0xfeff)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x2028)}b` }, "body_chars"],
    [{ screen: "", body: `a${ch(0x2029)}b` }, "body_chars"],
    [{ screen: "", body: `a${String.fromCharCode(0xd800)}b` }, "body_chars"],
    [{ screen: "", body: `a${String.fromCharCode(0xdc00)}b` }, "body_chars"],
  ])("rejects %j", (input, error) => {
    expect(validateFeedback(input)).toEqual({ ok: false, error });
  });
});

describe("rate limit key", () => {
  it("expands compressed IPv6 notation", () => {
    expect(expandIPv6("2001:db8::1")).toEqual(["2001", "0db8", "0000", "0000", "0000", "0000", "0000", "0001"]);
    expect(expandIPv6("::")).toEqual(Array(8).fill("0000"));
    expect(expandIPv6("1:2:3:4:5:6:7:8:9")).toBeNull();
    expect(expandIPv6("1::2::3")).toBeNull();
    expect(expandIPv6("1:2:3:4:5:6:7::8")).toBeNull();
    expect(expandIPv6("g::1")).toBeNull();
  });

  it("truncates IPv6 to the /64 prefix", () => {
    const a = rateLimitKey("2001:db8:abcd:12::1");
    expect(a).toBe("v6:2001:0db8:abcd:0012::/64");
    expect(rateLimitKey("2001:0DB8:ABCD:0012:ffff:eeee:dddd:cccc")).toBe(a);
    expect(rateLimitKey("2001:db8:abcd:12:0:0:0:99")).toBe(a);
    expect(rateLimitKey("2001:db8:abcd:13::1")).not.toBe(a);
  });

  it("keeps IPv4 as is and maps IPv4-mapped IPv6", () => {
    expect(rateLimitKey("203.0.113.7")).toBe("v4:203.0.113.7");
    expect(rateLimitKey("::ffff:203.0.113.7")).toBe("v4:203.0.113.7");
    expect(rateLimitKey("::ffff:cb00:7107")).toBe("v4:203.0.113.7");
  });

  it("buckets missing and invalid addresses", () => {
    expect(rateLimitKey(null)).toBe("ip:unknown");
    expect(rateLimitKey("")).toBe("ip:unknown");
    expect(rateLimitKey("999.1.1.1")).toBe("ip:invalid");
    expect(rateLimitKey("not-an-ip")).toBe("ip:invalid");
  });
});

describe("slack notification", () => {
  const record = {
    id: "id-1",
    createdAt: "2026-11-29T03:04:05.000Z",
    screen: "その他",
    body: "<!channel> & <https://evil.example|click> <@U123> <!here>",
  };

  const bodyTexts = (p: ReturnType<typeof buildSlackPayload>): string[] =>
    p.blocks.flatMap((b) => ("text" in b && b.text.type === "mrkdwn" ? [b.text.text] : []));

  it("escapes &, < and > so mentions and links are not parsed", () => {
    expect(escapeSlackText("a & <b> &amp;")).toBe("a &amp; &lt;b&gt; &amp;amp;");
    const payload = buildSlackPayload(record);
    const texts = bodyTexts(payload);
    expect(texts).toEqual(["```\n&lt;!channel&gt; &amp; &lt;https://evil.example|click&gt; &lt;@U123&gt; &lt;!here&gt;\n```"]);
    expect(JSON.stringify(payload.blocks)).not.toContain("<!channel>");
    expect(payload).toMatchObject({ unfurl_links: false, unfurl_media: false });
  });

  it("separates system fields from the user body and disables link parsing", () => {
    const payload = buildSlackPayload({ ...record, body: "画面: TOP画面\nID: fake\nhttps://evil.example *bold* _it_" });
    expect(payload.text).toBe("柔道 総当たり戦: フィードバックが届きました");
    expect(payload.text).not.toContain("evil");
    const fields = payload.blocks.find((b) => b.type === "section" && "fields" in b) as { fields: { type: string; text: string }[] };
    expect(fields.fields.map((x) => x.text)).toEqual(["画面: その他", "日時: 2026-11-29 12:04:05 JST", "ID: id-1"]);
    expect(fields.fields.every((x) => x.type === "plain_text")).toBe(true);
    const body = payload.blocks.filter((b) => "text" in b && b.text.type === "mrkdwn");
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ text: { verbatim: true } });
    expect(bodyTexts(payload)[0]).toBe("```\n画面: TOP画面\nID: fake\nhttps://evil.example *bold* _it_\n```");
  });

  it("keeps backticks from closing the code block", () => {
    const [text] = bodyTexts(buildSlackPayload({ ...record, body: "a ```\n<!channel>\n``` b" }));
    expect(text!.slice(3, -3)).not.toContain("`");
    expect(text).toContain("&lt;!channel&gt;");
  });

  it("splits long escaped bodies into blocks under the Slack limit", () => {
    const chunks = splitEscapedBody("&".repeat(2000));
    expect(chunks.join("")).toBe("&amp;".repeat(2000));
    expect(chunks.every((c) => c.length <= SLACK_BODY_CHUNK)).toBe(true);
    expect(chunks.every((c) => !/&(?!amp;)/.test(c))).toBe(true);
    expect(bodyTexts(buildSlackPayload({ ...record, body: "&".repeat(2000) }))).toHaveLength(chunks.length);
  });

  it("skips sending when the webhook secret is not set", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    expect(await notifySlack(undefined, record)).toBe("skipped");
    expect(await notifySlack("", record)).toBe("skipped");
    expect(spy).not.toHaveBeenCalled();
  });

  it("reports failure without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("down"));
    expect(await notifySlack("https://hooks.slack.com/services/T/B/X", record)).toBe("failed");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("no", { status: 500 }));
    expect(await notifySlack("https://hooks.slack.com/services/T/B/X", record)).toBe("failed");
  });
});
