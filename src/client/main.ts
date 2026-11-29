import {
  type Match,
  type Mark,
  type PointKind,
  type Side,
  type State,
  type WinKind,
  MAX_MATCHES,
  MAX_PLAYERS,
  MATCH_NAME_MAX,
  MIN_PLAYERS,
  PLAYER_NAME_MAX,
  POINT_CAP,
  WIN_LABEL,
  adjustPoint,
  boutOrder,
  bouts,
  cellMark,
  createMatch,
  defaultMatchName,
  isWinMark,
  letter,
  nextUnplayed,
  normalizeMatchName,
  normalizePlayerName,
  pairKey,
  playedCount,
  progressLabel,
  playerName,
  popPrevious,
  pushHistory,
  resultText,
  sidePointsText,
  stats,
  totalBouts,
} from "./domain";
import { type LoadResult, STORAGE_KEY, mergeStates, parseState, serializeState } from "./storage";
import { FEEDBACK_BODY_MAX, FEEDBACK_SCREEN_LABELS, FEEDBACK_SCREENS, type FeedbackError, type FeedbackScreen, validateFeedback } from "../shared/feedback";
import { TURNSTILE_ACTION } from "../shared/turnstile";

const SITE_KEY = __TURNSTILE_SITE_KEY__;
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LOCAL_NOTE = "試合の結果は、いま使っているスマホ（ブラウザ）の中にだけ保存されます。ほかの人のスマホとは共有されません。";
const NO_STORAGE_NOTE =
  "このブラウザでは保存ができない設定になっています（プライベートブラウズなど）。ページを閉じたり読み込み直したりすると、入力した内容は消えます。";

const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const ring = (k: WinKind): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="var(--red)" stroke-width="2.6"/>${
    k === "w" ? `<line x1="4" y1="14" x2="24" y2="14" stroke="var(--red)" stroke-width="2.4"/>` : ""
  }${
    k === "y"
      ? `<line x1="5" y1="10.5" x2="23" y2="10.5" stroke="var(--red)" stroke-width="2.2"/><line x1="5" y1="17.5" x2="23" y2="17.5" stroke="var(--red)" stroke-width="2.2"/>`
      : ""
  }</svg>`;
const tri = (): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><path d="M14 4 L25 23 H3 Z" fill="var(--ind)" stroke="var(--ind)" stroke-width="2" stroke-linejoin="round"/></svg>`;
const cross = (): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><path d="M6 6 L22 22 M22 6 L6 22" stroke="var(--sub)" stroke-width="3" stroke-linecap="round"/></svg>`;
const mark = (v: Mark | "" | null): string => (isWinMark(v) ? ring(v) : v === "t" ? tri() : v === "x" ? cross() : "");

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

function probeStorage(): Storage | null {
  try {
    const s = window.localStorage;
    const k = "judo-roundrobin:probe";
    s.setItem(k, "1");
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

const store = probeStorage();
let broken = false;
let S: State = { matches: [] };
const sync = { known: new Set<string>(), dirty: new Set<string>(), deleted: new Set<string>() };

const readDisk = (): LoadResult => {
  if (!store) return { status: "empty", state: { matches: [] } };
  try {
    return parseState(store.getItem(STORAGE_KEY));
  } catch {
    return { status: "invalid" };
  }
};

const markSynced = (): void => {
  sync.known = new Set(S.matches.map((m) => m.id));
  sync.dirty.clear();
  sync.deleted.clear();
};

{
  const loaded = readDisk();
  if (loaded.status === "invalid") broken = true;
  else S = loaded.state;
  markSynced();
}

const commit = (): void => {
  if (!store) {
    markSynced();
    return;
  }
  if (broken) return;
  const disk = readDisk();
  if (disk.status === "invalid") {
    becomeBroken();
    return;
  }
  const merged = mergeStates(disk.state, S, sync);
  S = merged.state;
  try {
    store.setItem(STORAGE_KEY, serializeState(S));
  } catch {
    toast("保存できませんでした。端末の空き容量を確認してください");
    return;
  }
  markSynced();
  if (merged.dropped) toast(`保存できる試合は${MAX_MATCHES}件までです。新しい試合は保存されませんでした`);
};

const touch = (id: string): void => {
  sync.dirty.add(id);
  commit();
};

const removeMatch = (id: string): void => {
  S.matches = S.matches.filter((x) => x.id !== id);
  sync.deleted.add(id);
  sync.dirty.delete(id);
  commit();
};

const uid = (): string => {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join("");
};

const app = $("app");
const pmodal = $("pmodal");
const modal = $("modal");

const ui = {
  n: 4,
  name: defaultMatchName(new Date()),
  fb: { kind: "" as FeedbackScreen, body: "" },
  sent: false,
  sending: false,
};

const total = (m: Match): number => totalBouts(m.names.length);
const H = (m: Match): number[] => m.hist;

type OpenBout = { id: string; no: number; edit: boolean } | { id: string; done: true };
let openBout: OpenBout | null = null;
let composing = false;
let refreshPending = false;
const cur = (): Match | undefined => {
  const h = location.hash;
  return h.startsWith("#match-") ? S.matches.find((x) => x.id === h.slice(7)) : undefined;
};

const vTop = (): string => {
  const now = new Date();
  const full = S.matches.length >= MAX_MATCHES;
  const nums = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS)
    .map((n) => `<button type="button" data-n="${n}" class="${n === ui.n ? "on" : ""}" aria-pressed="${n === ui.n}">${n}</button>`)
    .join("");
  const list = S.matches.length
    ? S.matches
        .map(
          (m) =>
            `<li class="mrow"><a href="#match-${esc(m.id)}" class="grow"><span class="t">${esc(m.name || defaultMatchName(now))}</span><span class="m">${esc(m.date)} ・ ${m.names.length}人 ・ ${progressLabel(m)}</span></a><button type="button" class="btn sm dl" data-act="delmatch" data-id="${esc(m.id)}" aria-label="${esc(m.name)} を削除">削除</button></li>`,
        )
        .join("")
    : `<li class="empty">まだ試合がありません。</li>`;
  return `<h1>個人総当たり戦</h1><p class="lead mb8">人数を選んで試合を作り、総当たり表に勝敗を記入します。</p>
<p class="note warn mx-top">${LOCAL_NOTE}</p>
<div class="panel"><div class="create">
<div><label>人数</label><div class="nums" role="group" aria-label="人数">${nums}</div></div>
<div class="field"><label for="mname">試合名</label><input type="text" id="mname" value="${esc(ui.name)}" placeholder="${esc(defaultMatchName(now))}" maxlength="${MATCH_NAME_MAX}"></div>
<button type="button" class="btn" data-act="create"${full ? " disabled" : ""}>試合作成</button></div>${full ? `<p class="note warn mt10">保存できる試合は${MAX_MATCHES}件までです。新しく作るには、不要な試合を削除してください。</p>` : ""}
<p class="note mt10">${ui.n}人 ・ ${totalBouts(ui.n)}試合。選手名は ${letter(0)}〜${letter(ui.n - 1)} で作られ、試合画面で書き換えられます。</p></div>
<h2>作成した試合</h2>
<ul class="list">${list}</ul>`;
};

const boutListHtml = (m: Match): string =>
  bouts(m.names.length)
    .map(({ i, j, no }) => {
      const k = pairKey(i, j);
      const v = m.res[k];
      const sc = m.sc[k];
      const a = sidePointsText(sc?.A);
      const b = sidePointsText(sc?.B);
      const res = !v
        ? `<span class="un">未入力</span>`
        : v === "x"
          ? `${cross()} 引き分け`
          : `${ring(v[1] as WinKind)} ${esc(playerName(m, v[0] === "A" ? i : j))} の${WIN_LABEL[v[1] as WinKind]}勝ち`;
      return `<li><div class="bi"><span class="bn">第${no}試合</span><span class="bv"><span class="${v && v[0] === "A" ? "w" : ""}">${esc(playerName(m, i))}</span> 対 <span class="${v && v[0] === "B" ? "w" : ""}">${esc(playerName(m, j))}</span></span><span class="br">${res}</span>${
        a || b ? `<span class="bp">${esc(playerName(m, i))}: ${a || "−"} ／ ${esc(playerName(m, j))}: ${b || "−"}</span>` : ""
      }</div></li>`;
    })
    .join("");

const cellLabel = (m: Match, r: number, c: number, no: number | undefined): string => `第${no}試合 ${playerName(m, r)} 対 ${playerName(m, c)}`;

const vMatch = (id: string): string => {
  const m = S.matches.find((x) => x.id === id);
  if (!m) return `<h1>試合が見つかりません</h1><p><a href="#top" class="link">個人総当たり戦へ戻る</a></p>`;
  const now = new Date();
  const st = stats(m);
  const od = boutOrder(m.names.length);
  const played = playedCount(m);
  const head = m.names.map((_, i) => `<th data-h="${i}">${esc(playerName(m, i))}</th>`).join("");
  const body = m.names
    .map((_, r) => {
      const cells = m.names
        .map((_, c) => {
          const v = cellMark(m, r, c);
          const no = od[pairKey(r, c)];
          if (v === null) return `<td class="self"></td>`;
          if (!v) return `<td><div class="cellv"><span class="no">第${no}試合</span></div></td>`;
          return `<td><button type="button" data-cell="${r}-${c}" aria-label="${esc(cellLabel(m, r, c, no))}"><span class="no">第${no}試合</span>${mark(v)}</button></td>`;
        })
        .join("");
      const s = st[r]!;
      return `<tr><th><input type="text" data-name="${r}" value="${esc(m.names[r])}" placeholder="${letter(r)}" aria-label="${r + 1}人目の選手名" maxlength="${PLAYER_NAME_MAX}"></th>${cells}
  <td class="sum">${s.w}</td><td class="sum">${s.l}</td><td class="sum">${s.d}</td><td class="sum rank">${s.rank}</td></tr>`;
    })
    .join("");
  const action =
    played < total(m)
      ? `${played ? "" : `<p class="note mt14">選手名を入力し、準備ができたら「試合開始」を押してください。</p>`}<button type="button" class="btn start${played ? "" : " tight"}" data-act="start">${played ? `第${nextUnplayed(m, 0)}試合から再開` : "試合開始"}</button>`
      : `<p class="note mt14 done">全試合の入力が終わりました。</p><button type="button" class="btn start" data-act="copy">結果をコピー</button><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p>`;
  return `<p class="back"><a href="#top" class="link">← 個人総当たり戦</a></p>
  <h1 class="m0"><input type="text" class="title" id="tname" value="${esc(m.name)}" placeholder="${esc(defaultMatchName(now))}" aria-label="試合名（押して編集）" maxlength="${MATCH_NAME_MAX}"></h1>
  <div class="row"><span class="sub">${esc(m.date)} ・ ${m.names.length}人 ・ ${progressLabel(m)}</span></div>
  <p class="note warn mt6">${LOCAL_NOTE}</p>
  ${action}
  <div class="scroll"><table class="rr"><thead><tr><th class="tl">選手名（押して編集）</th>${head}<th>勝</th><th>負</th><th>分</th><th>順位</th></tr></thead><tbody>${body}</tbody></table></div>
  <div class="legend"><span>${ring("o")} 一本</span><span>${ring("w")} 技あり</span><span>${ring("y")} 有効</span><span>${tri()} 負け</span><span>${cross()} 引き分け</span><span>表のマスを押すと結果を編集できます。</span></div>
  <h2>試合一覧</h2>
  <ol class="bl">${boutListHtml(m)}</ol>
  <div class="row mt24"><button type="button" class="btn dl ml0" data-act="delmatch" data-id="${esc(m.id)}">この試合を削除</button></div>`;
};

const vBroken = (): string => `<h1>保存データを読み込めませんでした</h1>
  <p class="lead">このブラウザに保存されている試合データが壊れているか、読み込めない形式になっています。</p>
  <div class="row"><button type="button" class="btn dl ml0" data-act="reset">データを消して初めからやり直す</button></div>
  <p class="note warn">消すと、このブラウザに保存されているすべての試合と結果が消えます。元には戻せません。</p>`;

const vFeedback = (): string =>
  ui.sent
    ? `<h1>送信しました</h1><p class="lead">フィードバックありがとうございます。いただいた内容は今後の改善に使います。</p>
  <div class="row mt20"><a class="btn" href="#top">個人総当たり戦へ戻る</a><button type="button" class="btn ghost" data-act="fbagain">もう一件送る</button></div>`
    : `<p class="back"><a href="#top" class="link">← 個人総当たり戦</a></p><h1>フィードバック</h1>
  <p class="lead">「こんな機能があると便利」「ここが使いやすかった」など、気軽に送ってください。</p>
  <form id="fbform" class="panel" novalidate>
  <label id="fbkindl">どの画面について？</label><div class="nums mb16" role="radiogroup" aria-labelledby="fbkindl">${FEEDBACK_SCREENS.map(
    (k) => `<button type="button" data-kind="${esc(k)}" role="radio" aria-checked="${ui.fb.kind === k}" class="wide${ui.fb.kind === k ? " on" : ""}">${esc(FEEDBACK_SCREEN_LABELS[k])}</button>`,
  ).join("")}</div>
  <label for="fbbody">内容 <span class="tred">必須</span></label>
  <textarea id="fbbody" class="fbt" rows="6" maxlength="${FEEDBACK_BODY_MAX}">${esc(ui.fb.body)}</textarea>
  <p class="note warn mt6">個人を特定できる情報は書かないでください（ご自身のものも含みます）。</p>
  ${SITE_KEY ? `<div id="ts" class="ts"></div>` : `<p id="fbclosed" class="note warn mt14">現在フィードバックを受け付けていません。</p>`}
  <p id="fberr" class="note warn mt4" role="alert" hidden></p>
  <button type="submit" class="btn submit" id="fbsend"${SITE_KEY ? "" : " disabled"}>送信する</button>
  </form>
  <p class="note">試合の記録は送信されません。</p>`;

let tsWidget: string | undefined;
let tsToken = "";
let tsLoader: Promise<TurnstileApi> | undefined;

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

function mountTurnstile(): void {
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
      if (el.isConnected) showFbError("確認の仕組みを読み込めませんでした。通信状態を確認して、ページを読み込み直してください。");
    },
  );
}

function unmountTurnstile(): void {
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

const render = (): void => {
  const h = location.hash.slice(1) || "top";
  unmountTurnstile();
  const html = h === "feedback" ? vFeedback() : broken ? vBroken() : h.startsWith("match-") ? vMatch(h.slice(6)) : vTop();
  app.innerHTML = (store ? "" : `<p class="note warn mx-top">${NO_STORAGE_NOTE}</p>`) + html;
  if (h === "feedback" && !ui.sent) mountTurnstile();
};

const closePmodal = (): void => {
  openBout = null;
  if (!pmodal.classList.contains("on")) return;
  pmodal.classList.remove("on");
  render();
};

let pending: (() => void) | null = null;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closePmodal();
    modal.classList.remove("on");
    pending = null;
  }
});
$("pno").onclick = closePmodal;

const showDone = (m: Match): void => {
  openBout = { id: m.id, done: true };
  $("ptext").textContent = "全試合の入力が終わりました";
  const pb = $("pbody");
  pb.innerHTML = `<p class="sub">順位は総当たり表で確認できます。</p><button type="button" class="btn block go" data-copy="1">結果をコピー</button><div class="mb8"><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p></div>${
    H(m).length ? `<button type="button" class="btn ghost sm block mb8" data-back="1">← 前の試合に戻る</button>` : ""
  }`;
  pb.onclick = (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest("[data-copy]")) {
      void copyText(resultText(m)).then((ok) => toast(ok ? "コピーしました。LINE などに貼り付けて共有してください" : "コピーできませんでした"));
      return;
    }
    const q = t.closest("[data-back]");
    if (!q) return;
    const pv = H(m).pop();
    touch(m.id);
    if (pv) runBout(m, pv);
  };
  pmodal.classList.add("on");
  pb.querySelector<HTMLElement>("[data-copy]")?.focus();
};

const WIN_BUTTONS: [WinKind, string][] = [
  ["o", "一本"],
  ["w", "技あり"],
  ["y", "有効"],
];
const POINT_BUTTONS: [PointKind, string][] = [
  ["w", "技あり"],
  ["y", "有効"],
  ["s", "指導"],
];

const runBout = (m: Match, no: number, editArg?: boolean): void => {
  const b = bouts(m.names.length).find((x) => x.no === no);
  if (!b) return;
  const { i, j } = b;
  const k = pairKey(i, j);
  const v = m.res[k] ?? "";
  const edit = editArg ?? !!v;
  const moved = !!openBout && "no" in openBout && openBout.id === m.id && openBout.no !== no;
  const toTop = moved || !pmodal.classList.contains("on") || !openBout || !("no" in openBout);
  openBout = { id: m.id, no, edit };
  const sc = m.sc[k] ?? { A: {}, B: {} };
  $("ptext").innerHTML = `第${no}試合 <span class="prog">（全${total(m)}試合・入力済み ${playedCount(m)}）</span>`;
  const pb = $("pbody");
  const sides: [Side, number][] = [
    ["A", i],
    ["B", j],
  ];
  const counters = sides
    .map(
      ([s, p]) =>
        `<div class="cnts s${s}"><p class="who">${esc(playerName(m, p))}</p>${POINT_BUTTONS.map(([pk, l]) => {
          const n = sc[s][pk] ?? 0;
          const cap = POINT_CAP[pk];
          return `<div class="cnt ${pk}"><span class="cl">${l}</span><button type="button" data-c="${s}${pk}-" aria-label="${esc(playerName(m, p))} の${l}を減らす" ${n ? "" : "disabled"}>−</button><span class="cv" aria-live="polite">${n}</span><button type="button" class="p" data-c="${s}${pk}+" aria-label="${esc(playerName(m, p))} の${l}を増やす" ${n >= cap ? "disabled" : ""}>＋</button></div>`;
        }).join("")}</div>`,
    )
    .join("");
  const winButtons = sides
    .map(
      ([s, p]) =>
        `<div class="col s${s}"><p class="who">${esc(playerName(m, p))}</p>${WIN_BUTTONS.map(
          ([wk, l]) =>
            `<button type="button" data-w="${s}${wk}" class="${v === s + wk ? "cur" : ""}" aria-label="${esc(playerName(m, p))} の${l}勝ち">${ring(wk)}<span>${l}勝ち</span></button>`,
        ).join("")}</div>`,
    )
    .join("");
  const nx = nextUnplayed(m, no);
  const last = !nx || nx === no;
  const go =
    last && edit
      ? ""
      : `<button type="button" class="btn block go" data-go="1" ${v ? "" : "disabled"}>${last ? (v ? "入力を終える" : "結果を選んでください") : `次の試合を始める（第${nx}試合）`}</button>`;
  pb.innerHTML = `<div class="bout${moved ? " flash" : ""}"><span class="bno">第${no}試合</span><span class="pn sA">${esc(playerName(m, i))}</span><span class="vs">対</span><span class="pn sB">${esc(playerName(m, j))}</span></div>
  <p class="sh">ポイント</p>
  <div class="side">${counters}</div>
  <p class="sh">結果 <span class="tred">（ポイントから自動では決まりません。審判の判定を選んでください）</span></p>
  <div class="side">${winButtons}</div>
  <button type="button" class="draw ${v === "x" ? "cur" : ""}" data-w="x">${cross()}<span>引き分け</span></button>
  <div class="row backrow"><button type="button" class="btn ghost sm grow" data-back="1" ${H(m).length ? "" : "disabled"}>← 前の試合に戻る</button></div>
  ${go}`;
  pb.onclick = (ev) => {
    const q = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-w],[data-go],[data-back],[data-c]");
    if (!q || q.disabled) return;
    const d = q.dataset;
    if (d.c) {
      const s = d.c[0] as Side;
      const pk = d.c[1] as PointKind;
      const o = (m.sc[k] ??= { A: {}, B: {} });
      const val = adjustPoint(o[s][pk], pk, d.c[2] === "+" ? 1 : -1);
      if (val) o[s][pk] = val;
      else delete o[s][pk];
      touch(m.id);
      runBout(m, no, edit);
      pb.querySelector<HTMLElement>(`[data-c="${d.c}"]:not(:disabled)`)?.focus();
      return;
    }
    if (d.back) {
      const pv = popPrevious(H(m), no);
      touch(m.id);
      if (pv) runBout(m, pv);
      return;
    }
    if (d.w) {
      m.res[k] = d.w as Match["res"][string];
      touch(m.id);
      render();
      runBout(m, no, edit);
      pb.querySelector<HTMLElement>("[data-go]")?.focus();
      return;
    }
    if (!m.res[k]) return;
    pushHistory(H(m), no);
    touch(m.id);
    const n2 = nextUnplayed(m, no);
    if (n2 && n2 !== no) runBout(m, n2);
    else if (edit) closePmodal();
    else showDone(m);
  };
  pmodal.classList.add("on");
  if (!pb.contains(document.activeElement)) pb.querySelector<HTMLElement>("[data-w]")?.focus({ preventScroll: toTop });
  if (toTop) pmodal.querySelector<HTMLElement>(".box")?.scrollTo({ top: 0 });
};

const toast = (t: string): void => {
  let el = document.getElementById("toast") as (HTMLElement & { _t?: number }) | null;
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = t;
  el.classList.add("on");
  clearTimeout(el._t);
  const target = el;
  el._t = window.setTimeout(() => target.classList.remove("on"), 2000);
};

const copyText = async (t: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = t;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    return ok;
  }
};

const ask = (text: string, okLabel: string, fn: () => void): void => {
  $("mtext").textContent = text;
  $("mok").textContent = okLabel;
  pending = fn;
  modal.classList.add("on");
  $("mno").focus();
};
$("mok").onclick = () => {
  modal.classList.remove("on");
  const fn = pending;
  pending = null;
  fn?.();
};
$("mno").onclick = () => {
  modal.classList.remove("on");
  pending = null;
};

const FEEDBACK_ERROR_TEXT: Record<FeedbackError, string> = {
  shape: "送信できない内容です。入力し直してください。",
  screen: "「どの画面について？」を選び直してください。",
  body_empty: "内容を入力してください。",
  body_too_long: `内容は${FEEDBACK_BODY_MAX}文字以内にしてください。`,
  body_chars: "使えない文字（制御文字や一部の絵文字の結合文字など）が含まれています。取り除いてから送ってください。",
};

function showFbError(text: string): void {
  const el = app.querySelector<HTMLElement>("#fberr");
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
}

function setSending(on: boolean): void {
  ui.sending = on;
  const btn = app.querySelector<HTMLButtonElement>("#fbsend");
  if (!btn) return;
  btn.disabled = on;
  btn.textContent = on ? "送信中…" : "送信する";
}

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

async function submitFeedback(): Promise<void> {
  if (ui.sending) return;
  const checked = validateFeedback({ screen: ui.fb.kind, body: ui.fb.body });
  if (!checked.ok) {
    showFbError(FEEDBACK_ERROR_TEXT[checked.error]);
    app.querySelector<HTMLElement>("#fbbody")?.focus();
    return;
  }
  if (!SITE_KEY) {
    showFbError("現在フィードバックを受け付けていません。");
    return;
  }
  if (!tsToken) {
    showFbError("送信前の確認が終わっていません。確認の表示が終わるまで待ってから、もう一度押してください。");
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
    showFbError("通信できませんでした。電波のよいところで、もう一度「送信する」を押してください。");
    return;
  }
  if (res.ok) {
    ui.sending = false;
    ui.fb = { kind: "", body: "" };
    ui.sent = true;
    render();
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
  showFbError(responseErrorText(res.status, code));
}

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") ui.name = t.value;
  if (t.id === "fbbody") {
    ui.fb.body = t.value;
    const err = app.querySelector<HTMLElement>("#fberr");
    if (err && t.value.trim()) err.hidden = true;
  }
  if (t.id === "tname") {
    const m = cur();
    if (m) {
      m.name = normalizeMatchName(t.value, new Date());
      touch(m.id);
    }
  }
  if (t.dataset.name !== undefined) {
    const m = cur();
    if (!m) return;
    const i = Number(t.dataset.name);
    m.names[i] = normalizePlayerName(t.value);
    touch(m.id);
    refreshNames(m);
  }
});

function refreshNames(m: Match): void {
  m.names.forEach((_, i) => {
    const h = app.querySelector(`[data-h="${i}"]`);
    if (h) h.textContent = playerName(m, i);
  });
  const od = boutOrder(m.names.length);
  app.querySelectorAll<HTMLElement>("[data-cell]").forEach((b) => {
    const [r, c] = b.dataset.cell!.split("-").map(Number) as [number, number];
    b.setAttribute("aria-label", cellLabel(m, r, c, od[pairKey(r, c)]));
  });
  const bl = app.querySelector(".bl");
  if (bl) bl.innerHTML = boutListHtml(m);
}

app.addEventListener("submit", (e) => {
  if ((e.target as HTMLElement).id !== "fbform") return;
  e.preventDefault();
  void submitFeedback();
});

app.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  const m = cur();
  if (!m) return;
  if (t.id === "tname" && t.value !== m.name) t.value = m.name;
  if (t.dataset.name !== undefined) {
    const v = m.names[Number(t.dataset.name)] ?? "";
    if (t.value !== v) t.value = v;
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || composing) return;
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") app.querySelector<HTMLElement>('[data-act="create"]')?.click();
  if (t.id === "tname") t.blur();
  if (t.dataset.name !== undefined) {
    const nx = app.querySelector<HTMLElement>(`[data-name="${Number(t.dataset.name) + 1}"]`);
    if (nx) nx.focus();
    else t.blur();
  }
});

app.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b) return;
  const d = b.dataset;
  if (d.n) {
    ui.n = Number(d.n);
    render();
    app.querySelector<HTMLElement>(`[data-n="${ui.n}"]`)?.focus();
    return;
  }
  if (d.cell) {
    const m = cur();
    if (!m) return;
    const [r, c] = d.cell.split("-").map(Number) as [number, number];
    const no = boutOrder(m.names.length)[pairKey(r, c)];
    if (no && m.res[pairKey(r, c)]) runBout(m, no);
    return;
  }
  if (d.kind !== undefined) {
    const k = d.kind as FeedbackScreen;
    ui.fb.kind = ui.fb.kind === k ? "" : k;
    app.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => {
      const on = x.dataset.kind === ui.fb.kind;
      x.classList.toggle("on", on);
      x.setAttribute("aria-checked", String(on));
    });
    return;
  }
  const a = d.act;
  if (a === "fbagain") {
    ui.sent = false;
    render();
    return;
  }
  if (a === "copy") {
    const m = cur();
    if (m) void copyText(resultText(m)).then((ok) => toast(ok ? "コピーしました。LINE などに貼り付けて共有してください" : "コピーできませんでした"));
    return;
  }
  if (a === "start") {
    const m = cur();
    if (!m) return;
    const no = nextUnplayed(m, 0);
    runBout(m, no ?? H(m).at(-1) ?? total(m));
    return;
  }
  if (a === "create") {
    if (S.matches.length >= MAX_MATCHES) {
      toast(`保存できる試合は${MAX_MATCHES}件までです`);
      return;
    }
    const m = createMatch({ id: uid(), n: ui.n, name: ui.name, now: new Date() });
    S.matches.unshift(m);
    touch(m.id);
    if (!S.matches.some((x) => x.id === m.id)) {
      render();
      return;
    }
    ui.name = defaultMatchName(new Date());
    location.hash = "match-" + m.id;
    return;
  }
  if (a === "delmatch") {
    const id = d.id;
    const mm = S.matches.find((x) => x.id === id);
    ask(`「${mm?.name || "この試合"}」を削除しますか？ 入力した勝敗も消えます。`, "削除する", () => {
      if (id) removeMatch(id);
      if (location.hash.startsWith("#match-")) location.hash = "top";
      else render();
    });
    return;
  }
  if (a === "reset") {
    ask("保存されているデータをすべて消して、初めからやり直しますか？ 元には戻せません。", "消してやり直す", () => {
      try {
        store?.removeItem(STORAGE_KEY);
      } catch {}
      broken = false;
      S = { matches: [] };
      markSynced();
      if (location.hash && location.hash !== "#top") location.hash = "top";
      else render();
    });
  }
});

addEventListener("hashchange", () => {
  pmodal.classList.remove("on");
  openBout = null;
  if (location.hash === "#feedback") ui.sent = false;
  render();
  scrollTo(0, 0);
});

interface FocusSnap {
  sel: string;
  value?: string;
  start?: number | null;
  end?: number | null;
}

const FOCUS_KEYS = ["name", "c", "w", "go", "back", "n", "cell", "kind", "act"] as const;

function snapshotFocus(root: HTMLElement): FocusSnap | null {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !root.contains(a)) return null;
  let sel = a.id ? `#${CSS.escape(a.id)}` : "";
  if (!sel) {
    const k = FOCUS_KEYS.find((x) => a.dataset[x] !== undefined);
    if (!k) return null;
    sel = `[data-${k}="${CSS.escape(a.dataset[k]!)}"]`;
    if (a.dataset.id !== undefined) sel += `[data-id="${CSS.escape(a.dataset.id)}"]`;
  }
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) {
    return { sel, value: a.value, start: a.selectionStart, end: a.selectionEnd };
  }
  return { sel };
}

function restoreFocus(root: HTMLElement, snap: FocusSnap | null): void {
  if (!snap) return;
  const el = root.querySelector<HTMLElement>(snap.sel);
  if (!el) return;
  if (snap.value !== undefined && document.hasFocus() && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    const changed = el.value !== snap.value;
    el.value = snap.value;
    el.focus({ preventScroll: true });
    try {
      el.setSelectionRange(snap.start ?? snap.value.length, snap.end ?? snap.value.length);
    } catch {}
    if (changed) el.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (el instanceof HTMLButtonElement && el.disabled) return;
  el.focus({ preventScroll: true });
}

function becomeBroken(): void {
  broken = true;
  openBout = null;
  pmodal.classList.remove("on");
  modal.classList.remove("on");
  pending = null;
  if (location.hash !== "#feedback") render();
}

function refreshUi(): void {
  if (location.hash === "#feedback") return;
  if (composing) {
    refreshPending = true;
    return;
  }
  refreshPending = false;
  const ob = openBout;
  if (ob) {
    const m = S.matches.find((x) => x.id === ob.id);
    if (!m) {
      openBout = null;
      pmodal.classList.remove("on");
      toast("この試合は別のタブで削除されました");
    } else {
      const snap = snapshotFocus(pmodal);
      if ("done" in ob) showDone(m);
      else runBout(m, ob.no, ob.edit);
      restoreFocus(pmodal, snap);
    }
  }
  const snap = snapshotFocus(app);
  render();
  restoreFocus(app, snap);
}

addEventListener("storage", (e) => {
  if (!store || e.storageArea !== store) return;
  if (e.key !== null && e.key !== STORAGE_KEY) return;
  const disk = readDisk();
  if (disk.status === "invalid") {
    if (!broken) becomeBroken();
    return;
  }
  broken = false;
  S = mergeStates(disk.state, S, sync).state;
  sync.known = new Set(S.matches.map((m) => m.id));
  refreshUi();
});

document.addEventListener("compositionstart", () => {
  composing = true;
});
document.addEventListener("compositionend", () => {
  composing = false;
  if (refreshPending) setTimeout(refreshUi, 0);
});

for (const t of ["gesturestart", "gesturechange"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });

render();
