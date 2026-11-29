export interface FeedbackRecord {
  id: string;
  createdAt: string;
  screen: string;
  body: string;
}

type PlainText = { type: "plain_text"; text: string; emoji: false };
type SlackBlock =
  | { type: "header"; text: PlainText }
  | { type: "section"; fields: PlainText[] }
  | { type: "context"; elements: PlainText[] }
  | { type: "section"; text: { type: "mrkdwn"; text: string; verbatim: true } };

export interface SlackPayload {
  text: string;
  blocks: SlackBlock[];
  unfurl_links: false;
  unfurl_media: false;
}

export const SLACK_BODY_CHUNK = 2900;
const TITLE = "柔道 総当たり戦: フィードバックが届きました";

export const escapeSlackText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const neutralizeBackticks = (s: string): string => s.replace(/`/g, "ˋ");

const plain = (text: string): PlainText => ({ type: "plain_text", text, emoji: false });

const toJst = (iso: string): string => {
  const d = new Date(Date.parse(iso) + 9 * 3600e3).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 19)} JST`;
};

export function splitEscapedBody(body: string, limit = SLACK_BODY_CHUNK): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const ch of neutralizeBackticks(body)) {
    const piece = escapeSlackText(ch);
    if (current.length + piece.length > limit) {
      chunks.push(current);
      current = "";
    }
    current += piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function buildSlackPayload(fb: FeedbackRecord): SlackPayload {
  const bodyBlocks: SlackBlock[] = splitEscapedBody(fb.body).map((chunk) => ({
    type: "section",
    text: { type: "mrkdwn", text: "```\n" + chunk + "\n```", verbatim: true },
  }));
  return {
    text: TITLE,
    blocks: [
      { type: "header", text: plain(TITLE) },
      {
        type: "section",
        fields: [plain(`画面: ${fb.screen || "（未選択）"}`), plain(`日時: ${toJst(fb.createdAt)}`), plain(`ID: ${fb.id}`)],
      },
      { type: "context", elements: [plain("以下は利用者が書いた本文です（リンクや書式は無効にしています）")] },
      ...bodyBlocks,
    ],
    unfurl_links: false,
    unfurl_media: false,
  };
}

export type NotifyResult = "skipped" | "sent" | "failed";

export async function notifySlack(webhookUrl: string | undefined, fb: FeedbackRecord): Promise<NotifyResult> {
  if (!webhookUrl) return "skipped";
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSlackPayload(fb)),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.error("slack notification failed", { status: res.status, id: fb.id });
      return "failed";
    }
    return "sent";
  } catch {
    console.error("slack notification failed", { id: fb.id });
    return "failed";
  }
}
