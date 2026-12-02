import { type Mark, type WinKind, isWinMark } from "./domain";
import { LEAGUE_PATH, PLAYERS_PATH, TEAM_PATH } from "./route";

export const LOCAL_NOTE = "試合の結果は、いま使っているスマホの中にだけ保存されます。LINEから開いたときと、SafariやChromeで開いたときでは、保存先が別々です。いつも同じ開き方で使ってください。ほかの人のスマホとは共有されません。";
export const NO_STORAGE_NOTE =
  "このブラウザでは保存ができない設定になっています（プライベートブラウズなど）。ページを閉じたり読み込み直したりすると、入力した内容は消えます。";
export const COPIED = "コピーしました。LINE などに貼り付けて共有してください";

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const ring = (k: WinKind): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="var(--red)" stroke-width="2.6"/>${
    k === "w" ? `<line x1="4" y1="14" x2="24" y2="14" stroke="var(--red)" stroke-width="2.4"/>` : ""
  }${
    k === "y"
      ? `<line x1="5" y1="10.5" x2="23" y2="10.5" stroke="var(--red)" stroke-width="2.2"/><line x1="5" y1="17.5" x2="23" y2="17.5" stroke="var(--red)" stroke-width="2.2"/>`
      : ""
  }</svg>`;
export const tri = (): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><path d="M14 4 L25 23 H3 Z" fill="var(--ind)" stroke="var(--ind)" stroke-width="2" stroke-linejoin="round"/></svg>`;
export const cross = (): string =>
  `<svg class="mk" viewBox="0 0 28 28" aria-hidden="true"><path d="M6 6 L22 22 M22 6 L6 22" stroke="var(--sub)" stroke-width="3" stroke-linecap="round"/></svg>`;
export const mark = (v: Mark | "" | null): string => (isWinMark(v) ? ring(v) : v === "t" ? tri() : v === "x" ? cross() : "");

const MODES = [
  { key: "league", href: LEAGUE_PATH, label: "個人総当たり戦" },
  { key: "team", href: TEAM_PATH, label: "団体戦" },
  { key: "players", href: PLAYERS_PATH, label: "選手登録" },
] as const;

export const modeTabs = (current: (typeof MODES)[number]["key"]): string =>
  `<nav class="modes" aria-label="画面の切り替え">${MODES.map((m) =>
    `<a href="${m.href}"${m.key === current ? ` class="on" aria-current="page"` : ""}>${m.label}</a>`,
  ).join("")}</nav>`;

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export function probeStorage(): Storage | null {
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

export const uid = (): string => {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join("");
};

export const toast = (t: string): void => {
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

export const copyText = async (t: string): Promise<boolean> => {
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

export const copyResult = (t: string, done: string = COPIED): void => {
  void copyText(t).then((ok) => toast(ok ? done : "コピーできませんでした"));
};

let pending: (() => void) | null = null;

export const ask = (text: string, okLabel: string, fn: () => void): void => {
  $("mtext").textContent = text;
  $("mok").textContent = okLabel;
  pending = fn;
  $("modal").classList.add("on");
  $("mno").focus();
};

export const cancelAsk = (): void => {
  $("modal").classList.remove("on");
  pending = null;
};

export function initAsk(): void {
  $("mok").onclick = () => {
    $("modal").classList.remove("on");
    const fn = pending;
    pending = null;
    fn?.();
  };
  $("mno").onclick = cancelAsk;
}

interface FocusSnap {
  sel: string;
  value?: string;
  start?: number | null;
  end?: number | null;
}

export function snapshotFocus(root: HTMLElement, keys: readonly string[]): FocusSnap | null {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !root.contains(a)) return null;
  let sel = a.id ? `#${CSS.escape(a.id)}` : "";
  if (!sel) {
    const k = keys.find((x) => a.dataset[x] !== undefined);
    if (!k) return null;
    sel = `[data-${k}="${CSS.escape(a.dataset[k]!)}"]`;
    if (a.dataset.id !== undefined) sel += `[data-id="${CSS.escape(a.dataset.id)}"]`;
    if (a.dataset.side !== undefined) sel += `[data-side="${CSS.escape(a.dataset.side)}"]`;
  }
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) {
    return { sel, value: a.value, start: a.selectionStart, end: a.selectionEnd };
  }
  return { sel };
}

export function restoreFocus(root: HTMLElement, snap: FocusSnap | null): void {
  if (!snap) return;
  const all = [...root.querySelectorAll<HTMLElement>(snap.sel)];
  const el = all.find((x) => x.getClientRects().length > 0) ?? all[0];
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

let composing = false;
let deferred: (() => void) | null = null;

export const isComposing = (): boolean => composing;

export function deferWhileComposing(fn: () => void): boolean {
  if (composing) {
    deferred = fn;
    return true;
  }
  deferred = null;
  return false;
}

export function initPage(): void {
  document.addEventListener("compositionstart", () => {
    composing = true;
  });
  document.addEventListener("compositionend", () => {
    composing = false;
    const fn = deferred;
    if (fn) setTimeout(fn, 0);
  });
  for (const t of ["gesturestart", "gesturechange"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  if (document.getElementById("modal")) initAsk();
}
