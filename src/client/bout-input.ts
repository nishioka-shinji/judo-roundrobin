import { type BoutPoints, type PointKind, type Result, type Side, type WinKind, POINT_CAP, adjustPoint, popPrevious, pushHistory } from "./domain";
import { $, copyResult, cross, esc, ring } from "./ui";

export interface BoutMatch {
  id: string;
  res: Record<string, Result>;
  sc: Record<string, BoutPoints>;
  hist: number[];
}

export interface BoutInfo {
  key: string;
  label: string;
  names: [string, string];
  title?: string;
  who?: [string, string];
}

export interface BoutHost<M extends BoutMatch> {
  bout(m: M, no: number): BoutInfo | undefined;
  headingHtml(m: M, no: number): string;
  next(m: M, after: number): number | undefined;
  resultText(m: M): string;
  doneNote(m: M): string;
  touch(id: string): void;
  render(): void;
  extraHtml?(m: M, no: number): string;
  nextHtml?(m: M, no: number, next: number): string | undefined;
  goNoteHtml?(m: M, no: number, next: number | undefined): string;
  extraChange?(m: M, no: number, el: HTMLElement): boolean;
  allowDraw?(m: M, no: number): boolean;
}

export type OpenBout = { id: string; no: number; edit: boolean } | { id: string; done: true };

const WIN_BUTTONS: [WinKind, string][] = [
  ["o", "一本勝"],
  ["w", "優勢勝（技有）"],
  ["y", "優勢勝（有効）"],
];
const POINT_BUTTONS: [PointKind, string][] = [
  ["w", "技有"],
  ["y", "有効"],
  ["s", "指導"],
];

export function createBoutInput<M extends BoutMatch>(host: BoutHost<M>) {
  const pmodal = $("pmodal");
  let openBout: OpenBout | null = null;

  const close = (): void => {
    openBout = null;
    if (!pmodal.classList.contains("on")) return;
    pmodal.classList.remove("on");
    host.render();
  };

  const hide = (): void => {
    openBout = null;
    pmodal.classList.remove("on");
  };

  $("pno").onclick = close;

  const showDone = (m: M): void => {
    openBout = { id: m.id, done: true };
    $("ptext").textContent = "全試合の入力が終わりました";
    const pb = $("pbody");
    pb.innerHTML = `<p class="sub">${esc(host.doneNote(m))}</p><button type="button" class="btn block go" data-copy="1">結果をコピー</button><div class="mb8"><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p></div>${
      m.hist.length ? `<button type="button" class="btn ghost sm block mb8" data-back="1">← 前の試合に戻る</button>` : ""
    }`;
    pb.onchange = null;
    pb.onclick = (ev) => {
      const t = ev.target as HTMLElement;
      if (t.closest("[data-copy]")) {
        copyResult(host.resultText(m));
        return;
      }
      const q = t.closest("[data-back]");
      if (!q) return;
      let pv = m.hist.pop();
      while (pv && !host.bout(m, pv)) pv = m.hist.pop();
      host.touch(m.id);
      if (pv) run(m, pv);
    };
    pmodal.classList.add("on");
    pb.querySelector<HTMLElement>("[data-copy]")?.focus();
  };

  const run = (m: M, no: number, editArg?: boolean): void => {
    const b = host.bout(m, no);
    if (!b) return;
    const k = b.key;
    const v = m.res[k] ?? "";
    const edit = editArg ?? !!v;
    const moved = !!openBout && "no" in openBout && openBout.id === m.id && openBout.no !== no;
    const toTop = moved || !pmodal.classList.contains("on") || !openBout || !("no" in openBout);
    openBout = { id: m.id, no, edit };
    const sc = m.sc[k] ?? { A: {}, B: {} };
    $("ptext").innerHTML = host.headingHtml(m, no);
    const pb = $("pbody");
    const sides: [Side, string, string][] = [
      ["A", b.names[0], b.who?.[0] ?? b.names[0]],
      ["B", b.names[1], b.who?.[1] ?? b.names[1]],
    ];
    const counters = sides
      .map(
        ([s, p, who]) =>
          `<div class="cnts s${s}"><p class="who">${esc(who)}</p>${POINT_BUTTONS.map(([pk, l]) => {
            const n = sc[s][pk] ?? 0;
            const cap = POINT_CAP[pk];
            return `<div class="cnt ${pk}"><span class="cl">${l}</span><button type="button" data-c="${s}${pk}-" aria-label="${esc(p)} の${l}を減らす" ${n ? "" : "disabled"}>−</button><span class="cv" aria-live="polite">${n}</span><button type="button" class="p" data-c="${s}${pk}+" aria-label="${esc(p)} の${l}を増やす" ${n >= cap ? "disabled" : ""}>＋</button></div>`;
          }).join("")}</div>`,
      )
      .join("");
    const winButtons = sides
      .map(
        ([s, p, who]) =>
          `<div class="col s${s}"><p class="who">${esc(who)}</p>${WIN_BUTTONS.map(
            ([wk, l]) =>
              `<button type="button" data-w="${s}${wk}" class="${v === s + wk ? "cur" : ""}" aria-label="${esc(p)} の${l}">${ring(wk)}<span>${l}</span></button>`,
          ).join("")}</div>`,
      )
      .join("");
    const nx = host.next(m, no);
    const last = !nx || nx === no;
    const go =
      last && edit
        ? ""
        : `<button type="button" class="btn block go" data-go="1" ${v ? "" : "disabled"}>${last ? (v ? "入力を終える" : "結果を選んでください") : (host.nextHtml?.(m, no, nx!) ?? `次の試合を始める（${esc(host.bout(m, nx!)?.label ?? "")}）`)}</button>${host.goNoteHtml?.(m, no, nx) ?? ""}`;
    pb.innerHTML = `<div class="bout${moved ? " flash" : ""}"><span class="bno">${esc(b.title ?? b.label)}</span><span class="pn sA">${esc(b.names[0])}</span><span class="vs">対</span><span class="pn sB">${esc(b.names[1])}</span></div>${host.extraHtml?.(m, no) ?? ""}
  <p class="sh">ポイント</p>
  <div class="side">${counters}</div>
  <p class="sh">結果 <span class="tred">（ポイントから自動では決まりません。審判の判定を選んでください）</span></p>
  <div class="side">${winButtons}</div>
  ${host.allowDraw?.(m, no) ?? true ? `<button type="button" class="draw ${v === "x" ? "cur" : ""}" data-w="x">${cross()}<span>引き分け</span></button>` : ""}
  <div class="row backrow"><button type="button" class="btn ghost sm grow" data-back="1" ${m.hist.length ? "" : "disabled"}>← 前の試合に戻る</button></div>
  ${go}`;
    pb.onchange = (ev) => {
      if (!host.extraChange?.(m, no, ev.target as HTMLElement)) return;
      host.touch(m.id);
      host.render();
      run(m, no, edit);
    };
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
        host.touch(m.id);
        run(m, no, edit);
        pb.querySelector<HTMLElement>(`[data-c="${d.c}"]:not(:disabled)`)?.focus();
        return;
      }
      if (d.back) {
        const pv = popPrevious(m.hist, no);
        host.touch(m.id);
        if (pv) run(m, pv);
        return;
      }
      if (d.w) {
        m.res[k] = d.w as Result;
        host.touch(m.id);
        host.render();
        run(m, no, edit);
        pb.querySelector<HTMLElement>("[data-go]")?.focus();
        return;
      }
      if (!m.res[k]) return;
      pushHistory(m.hist, no);
      host.touch(m.id);
      const n2 = host.next(m, no);
      if (n2 && n2 !== no) run(m, n2);
      else if (edit) close();
      else showDone(m);
    };
    pmodal.classList.add("on");
    if (!pb.contains(document.activeElement)) pb.querySelector<HTMLElement>("[data-w]")?.focus({ preventScroll: toTop });
    if (toTop) pmodal.querySelector<HTMLElement>(".box")?.scrollTo({ top: 0 });
  };

  return { run, showDone, close, hide, current: (): OpenBout | null => openBout };
}
