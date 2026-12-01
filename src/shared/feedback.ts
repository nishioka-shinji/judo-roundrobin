export const FEEDBACK_SCREENS = [
  "メニュー画面",
  "TOP画面",
  "試合表画面",
  "試合入力画面",
  "団体戦作成画面",
  "団体戦試合表画面",
  "団体戦試合入力画面",
  "選手登録画面",
  "その他",
] as const;
export const FEEDBACK_FORM_SCREENS = FEEDBACK_SCREENS.filter((s) => s !== "メニュー画面");
export type FeedbackScreen = (typeof FEEDBACK_SCREENS)[number] | "";
export const FEEDBACK_SCREEN_LABELS: Record<(typeof FEEDBACK_SCREENS)[number], string> = {
  メニュー画面: "TOP画面",
  TOP画面: "個人戦の作成画面",
  試合表画面: "個人戦の総当たり表",
  試合入力画面: "個人戦の結果の入力画面",
  団体戦作成画面: "団体戦の作成画面",
  団体戦試合表画面: "団体戦の試合表",
  団体戦試合入力画面: "団体戦の結果の入力画面",
  選手登録画面: "選手登録の画面",
  その他: "その他",
};

export function feedbackScreenLabel(screen: string): string {
  return isFeedbackScreen(screen) && screen ? FEEDBACK_SCREEN_LABELS[screen] : screen;
}
export const FEEDBACK_BODY_MAX = 2000;

export type FeedbackError = "shape" | "screen" | "body_empty" | "body_too_long" | "body_chars";

export type FeedbackValidation =
  | { ok: true; value: { screen: FeedbackScreen; body: string } }
  | { ok: false; error: FeedbackError };

const FORBIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const ALLOWED_CONTROLS = new Set(["\n", "\r", "\t"]);

export function hasForbiddenChars(text: string): boolean {
  for (const ch of text) {
    if (ALLOWED_CONTROLS.has(ch)) continue;
    if (FORBIDDEN.test(ch)) return true;
  }
  return false;
}

export function isFeedbackScreen(value: unknown): value is FeedbackScreen {
  return value === "" || (FEEDBACK_SCREENS as readonly unknown[]).includes(value);
}

export function validateFeedback(input: unknown): FeedbackValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, error: "shape" };
  const { screen = "", body } = input as Record<string, unknown>;
  if (!isFeedbackScreen(screen)) return { ok: false, error: "screen" };
  if (typeof body !== "string") return { ok: false, error: "shape" };
  if (hasForbiddenChars(body)) return { ok: false, error: "body_chars" };
  const trimmed = body.trim();
  const length = [...trimmed].length;
  if (length === 0) return { ok: false, error: "body_empty" };
  if (length > FEEDBACK_BODY_MAX) return { ok: false, error: "body_too_long" };
  return { ok: true, value: { screen, body: trimmed } };
}
