import { FEEDBACK_BODY_MAX, FEEDBACK_FORM_SCREENS, FEEDBACK_SCREEN_LABELS, type FeedbackError, type FeedbackScreen, validateFeedback } from "../shared/feedback";
import { TURNSTILE_ACTION } from "../shared/turnstile";
import { LEAGUE_PATH } from "./route";
import { esc } from "./ui";

const SITE_KEY = __TURNSTILE_SITE_KEY__;
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const FEEDBACK_ERROR_TEXT: Record<FeedbackError, string> = {
  shape: "送信できない内容です。入力し直してください。",
  screen: "「どの画面について？」を選び直してください。",
  body_empty: "内容を入力してください。",
  body_too_long: `内容は${FEEDBACK_BODY_MAX}文字以内にしてください。`,
  body_chars: "使えない文字（制御文字や一部の絵文字の結合文字など）が含まれています。取り除いてから送ってください。",
};

function responseErrorText(status: number, code: string): string {
  if (status === 400) return "送れない内容が含まれていました。内容を見直してください（制御文字や一部の絵文字の結合文字は使えません）。";
  if (status === 403 && code === "forbidden_region") return "日本国内からのみ送信できます。";
  if (status === 403) return "確認に失敗しました。少し待ってから、もう一度「送信する」を押してください。";
  if (status === 413) return `内容が長すぎます。${FEEDBACK_BODY_MAX}文字以内にしてください。`;
  if (status === 429) return "短い時間に送信が続いたため、受け付けられませんでした。1分ほど待ってから、もう一度送ってください。";
  return "送信できませんでした。時間をおいて、もう一度お試しください。";
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  if (typeof AbortController === "undefined") return undefined;
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

export interface FeedbackOptions {
  app: HTMLElement;
  render(): void;
}

export function createFeedback(o: FeedbackOptions) {
  const { app } = o;
  const ui = { fb: { kind: "" as FeedbackScreen, body: "" }, sent: false, sending: false };
  let tsWidget: string | undefined;
  let tsToken = "";
  let tsLoader: Promise<TurnstileApi> | undefined;

  const view = (): string =>
    ui.sent
      ? `<h1>送信しました</h1><p class="lead">フィードバックありがとうございます。いただいた内容は今後の改善に使います。</p>
  <div class="row mt20"><a class="btn" href="${LEAGUE_PATH}" data-act="back">戻る</a><button type="button" class="btn ghost" data-act="fbagain">もう一件送る</button></div>`
      : `<p class="back"><a href="${LEAGUE_PATH}" class="link" data-act="back">← 戻る</a></p><h1>フィードバック</h1>
  <p class="lead">「こんな機能があると便利」「ここが使いやすかった」など、気軽に送ってください。</p>
  <form id="fbform" class="panel" novalidate>
  <label id="fbkindl">どの画面について？</label><div class="nums mb16" role="radiogroup" aria-labelledby="fbkindl">${FEEDBACK_FORM_SCREENS
    .map(
      (k) =>
        `<button type="button" data-kind="${esc(k)}" role="radio" aria-checked="${ui.fb.kind === k}" class="wide${ui.fb.kind === k ? " on" : ""}">${esc(FEEDBACK_SCREEN_LABELS[k])}</button>`,
    )
    .join("")}</div>
  <label for="fbbody">内容 <span class="tred">必須</span></label>
  <textarea id="fbbody" class="fbt" rows="6" maxlength="${FEEDBACK_BODY_MAX}">${esc(ui.fb.body)}</textarea>
  <ul class="note fbn mt6"><li class="warn">個人を特定できる情報は書かないでください（ご自身のものも含みます）。</li><li>試合の記録や登録した選手名は送信されません。送信されるのは、このフォームで選んだ画面と入力した内容だけです。内容は外部のデータベースに保存され、アプリを作っている人に届きます。</li>${SITE_KEY ? `<li>送信ボタンの上に出る「Cloudflare」のロゴ入りの枠は、いたずらの自動送信を防ぐための確認です。怪しいものではないので、気にせずそのまま送信してください。チェックボックスが出たときだけ押してください。</li>` : ""}</ul>
  ${SITE_KEY ? `<div id="ts" class="ts"></div>` : `<p id="fbclosed" class="note warn mt14">現在フィードバックを受け付けていません。</p>`}
  <p id="fberr" class="note warn mt4" role="alert" hidden></p>
  <button type="submit" class="btn submit" id="fbsend"${SITE_KEY ? "" : " disabled"}>送信する</button>
  </form>`;

  function loadTurnstile(): Promise<TurnstileApi> {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    tsLoader ??= new Promise<TurnstileApi>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
      s.onerror = () => {
        tsLoader = undefined;
        s.remove();
        reject(new Error("turnstile"));
      };
      document.head.append(s);
    });
    return tsLoader;
  }

  function showError(text: string): void {
    const el = app.querySelector<HTMLElement>("#fberr");
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
  }

  function mount(): void {
    if (ui.sent) return;
    const el = document.getElementById("ts");
    if (!el) return;
    if (!SITE_KEY) return;
    loadTurnstile().then(
      (ts) => {
        if (!el.isConnected || tsWidget) return;
        tsToken = "";
        tsWidget = ts.render(el, {
          sitekey: SITE_KEY,
          action: TURNSTILE_ACTION,
          language: "ja",
          callback: (t) => {
            tsToken = t;
          },
          "expired-callback": () => {
            tsToken = "";
          },
          "error-callback": () => {
            tsToken = "";
          },
          "timeout-callback": () => {
            tsToken = "";
          },
        });
      },
      () => {
        if (el.isConnected) showError("確認の仕組みを読み込めませんでした。通信状態を確認して、ページを読み込み直してください。");
      },
    );
  }

  function unmount(): void {
    if (tsWidget && window.turnstile) {
      try {
        window.turnstile.remove(tsWidget);
      } catch {}
    }
    tsWidget = undefined;
    tsToken = "";
  }

  function resetTurnstile(): void {
    tsToken = "";
    if (tsWidget && window.turnstile) {
      try {
        window.turnstile.reset(tsWidget);
      } catch {}
    }
  }

  function setSending(on: boolean): void {
    ui.sending = on;
    const btn = app.querySelector<HTMLButtonElement>("#fbsend");
    if (!btn) return;
    btn.disabled = on;
    btn.textContent = on ? "送信中…" : "送信する";
  }

  async function submit(): Promise<void> {
    if (ui.sending) return;
    const checked = validateFeedback({ screen: ui.fb.kind, body: ui.fb.body });
    if (!checked.ok) {
      showError(FEEDBACK_ERROR_TEXT[checked.error]);
      app.querySelector<HTMLElement>("#fbbody")?.focus();
      return;
    }
    if (!SITE_KEY) {
      showError("現在フィードバックを受け付けていません。");
      return;
    }
    if (!tsToken) {
      showError("送信前の確認が終わっていません。確認の表示が終わるまで待ってから、もう一度押してください。");
      return;
    }
    setSending(true);
    let res: Response;
    try {
      res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ screen: checked.value.screen, body: checked.value.body, turnstileToken: tsToken }),
        credentials: "same-origin",
        signal: timeoutSignal(15000),
      });
    } catch {
      setSending(false);
      resetTurnstile();
      showError("通信できませんでした。電波のよいところで、もう一度「送信する」を押してください。");
      return;
    }
    if (res.ok) {
      ui.sending = false;
      ui.fb = { kind: "", body: "" };
      ui.sent = true;
      o.render();
      scrollTo(0, 0);
      return;
    }
    let code = "";
    try {
      const data: unknown = await res.json();
      if (typeof data === "object" && data && typeof (data as { error?: unknown }).error === "string") code = (data as { error: string }).error;
    } catch {}
    setSending(false);
    resetTurnstile();
    showError(responseErrorText(res.status, code));
  }

  const onInput = (t: HTMLInputElement): void => {
    if (t.id !== "fbbody") return;
    ui.fb.body = t.value;
    const err = app.querySelector<HTMLElement>("#fberr");
    if (err && t.value.trim()) err.hidden = true;
  };

  const onClick = (d: DOMStringMap): boolean => {
    if (d.kind !== undefined) {
      const k = d.kind as FeedbackScreen;
      ui.fb.kind = ui.fb.kind === k ? "" : k;
      app.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => {
        const on = x.dataset.kind === ui.fb.kind;
        x.classList.toggle("on", on);
        x.setAttribute("aria-checked", String(on));
      });
      return true;
    }
    if (d.act === "fbagain") {
      ui.sent = false;
      o.render();
      return true;
    }
    return false;
  };

  app.addEventListener("submit", (e) => {
    if ((e.target as HTMLElement).id !== "fbform") return;
    e.preventDefault();
    void submit();
  });

  return {
    view,
    mount,
    unmount,
    onInput,
    onClick,
  };
}
