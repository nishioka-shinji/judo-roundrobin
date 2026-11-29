import { feedbackScreenLabel } from "../shared/feedback";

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
  channel: string;
  text: string;
  blocks: SlackBlock[];
  unfurl_links: false;
  unfurl_media: false;
}

export const SLACK_BODY_CHUNK = 2900;
const TITLE = "柔道試合アプリ: フィードバックが届きました";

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

export function buildSlackPayload(fb: FeedbackRecord, channel: string): SlackPayload {
  const bodyBlocks: SlackBlock[] = splitEscapedBody(fb.body).map((chunk) => ({
    type: "section",
    text: { type: "mrkdwn", text: "```\n" + chunk + "\n```", verbatim: true },
  }));
  return {
    channel,
    text: TITLE,
    blocks: [
      { type: "header", text: plain(TITLE) },
      {
        type: "section",
        fields: [plain(`画面: ${feedbackScreenLabel(fb.screen) || "（未選択）"}`), plain(`日時: ${toJst(fb.createdAt)}`), plain(`ID: ${fb.id}`)],
      },
      { type: "context", elements: [plain("以下は利用者が書いた本文です（リンクや書式は無効にしています）")] },
      ...bodyBlocks,
    ],
    unfurl_links: false,
    unfurl_media: false,
  };
}

export const SLACK_POST_MESSAGE_URL = "https://slack.com/api/chat.postMessage";

export type NotifyResult = "skipped" | "sent" | "failed";

export interface SlackTarget {
  token: string | undefined;
  channel: string | undefined;
}

const errorCode = (value: unknown): string => (typeof value === "string" && /^[a-z0-9_]{1,64}$/.test(value) ? value : "unknown_error");

async function postMessage(token: string, payload: SlackPayload): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(SLACK_POST_MESSAGE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return "network_error";
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return `http_${res.status}`;
  }
  let data: { ok?: unknown; error?: unknown };
  try {
    data = await res.json();
  } catch {
    return "invalid_response";
  }
  return data.ok === true ? null : errorCode(data.error);
}

export async function notifySlack(target: SlackTarget, fb: FeedbackRecord): Promise<NotifyResult> {
  if (!target.token || !target.channel) {
    const reason = !target.token && !target.channel ? "missing_token_and_channel" : !target.token ? "missing_token" : "missing_channel";
    console.warn("slack notification skipped", { reason, id: fb.id });
    return "skipped";
  }
  const error = await postMessage(target.token, buildSlackPayload(fb, target.channel));
  if (error) {
    console.error("slack notification failed", { error, id: fb.id });
    return "failed";
  }
  return "sent";
}
