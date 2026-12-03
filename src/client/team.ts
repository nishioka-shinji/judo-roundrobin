import { type Side, MATCH_NAME_MAX, MAX_MATCHES, PLAYER_NAME_MAX, defaultMatchName, normalizeMatchName } from "./domain";
import {
  type TeamMatch,
  type TeamSize,
  DEFAULT_TEAM_SIZE,
  POSITIONS,
  REP_LABEL,
  SIDES,
  TEAM_SIZES,
  activeNos,
  boutKey,
  boutLabel,
  boutPlayers,
  createTeamMatch,
  defaultPlayerName,
  mainNos,
  mainPlayed,
  needsRep,
  normalizeTeamPlayerName,
  outcomeText,
  repIndex,
  repNo,
  repPlayerName,
  teamCellMark,
  teamName,
  teamNextUnplayed,
  teamOutcome,
  teamPlayed,
  teamPlayerName,
  teamProgressLabel,
  teamResultText,
  teamTotal,
  teamWins,
} from "./team-domain";
import { TEAM_STORAGE_KEY, parseTeamState } from "./team-storage";
import { Persist } from "./persist";
import { feedbackRedirect } from "./route";
import { createBoutInput } from "./bout-input";
import { attachSuggest, comboAttrs } from "./player-suggest";
import { suggestNames } from "./players-domain";
import { PLAYERS_STORAGE_KEY, rosterCache } from "./players-storage";
import {
  $,
  LOCAL_NOTE,
  NO_STORAGE_NOTE,
  ask,
  cancelAsk,
  copyResult,
  cross,
  deferWhileComposing,
  esc,
  initPage,
  isComposing,
  mark,
  modeTabs,
  probeStorage,
  restoreFocus,
  ring,
  snapshotFocus,
  toast,
  tri,
  uid,
} from "./ui";

initPage();

const store = probeStorage();
const db = new Persist<TeamMatch>({
  key: TEAM_STORAGE_KEY,
  store,
  parse: parseTeamState,
  onBroken: () => becomeBroken(),
  onExternal: () => refreshUi(),
});

const app = $("app");
const pmodal = $("pmodal");

const roster = rosterCache(store);

const sg = attachSuggest(app, {
  match: (el): el is HTMLTextAreaElement => el instanceof HTMLTextAreaElement && el.dataset.pname !== undefined,
  key: (el) => `pname-${el.dataset.pname}`,
  candidates: (el, query) => {
    const m = cur();
    if (!m) return [];
    const [s, i] = el.dataset.pname!.split("-") as [Side, string];
    const used = SIDES.flatMap((x) => m.names[x].filter((_, k) => !(x === s && k === Number(i))));
    return suggestNames(roster.names(), query, used);
  },
});

addEventListener("storage", (e) => {
  if (e.storageArea !== store || (e.key !== null && e.key !== PLAYERS_STORAGE_KEY)) return;
  roster.invalidate();
  sg.refresh();
});

addEventListener("pageshow", (e) => {
  if (e.persisted) roster.invalidate();
});

const ui = {
  size: DEFAULT_TEAM_SIZE as TeamSize,
  name: defaultMatchName(new Date()),
};

const cur = (): TeamMatch | undefined => {
  const h = location.hash;
  return h.startsWith("#match-") ? db.state.matches.find((x) => x.id === h.slice(7)) : undefined;
};

const sizeLabel = (n: number): string => `${n}対${n}`;

const subText = (m: TeamMatch): string => `${m.date} ・ ${sizeLabel(m.size)} ・ ${teamProgressLabel(m)}`;

const vTop = (): string => {
  const now = new Date();
  const full = db.state.matches.length >= MAX_MATCHES;
  const sizes = TEAM_SIZES.map(
    (n) => `<button type="button" data-size="${n}" class="wide${n === ui.size ? " on" : ""}" aria-pressed="${n === ui.size}">${sizeLabel(n)}</button>`,
  ).join("");
  const list = db.state.matches.length
    ? db.state.matches
        .map(
          (m) =>
            `<li class="mrow"><a href="#match-${esc(m.id)}" class="grow"><span class="t">${esc(m.name || defaultMatchName(now))}</span><span class="m">${esc(m.date)} ・ ${sizeLabel(m.size)} ・ ${esc(outcomeText(m))}</span></a><button type="button" class="btn sm dl" data-act="delmatch" data-id="${esc(m.id)}" aria-label="${esc(m.name)} を削除">削除</button></li>`,
        )
        .join("")
    : `<li class="empty">まだ試合がありません。</li>`;
  const last = ui.size - 1;
  return `${modeTabs("team")}<h1>団体戦</h1><p class="lead mb8">人数を選んで試合を作り、試合表に勝敗を記入します。</p>
<p class="note warn mx-top">${LOCAL_NOTE}</p>
<div class="panel"><div class="create">
<div><label>人数</label><div class="nums" role="group" aria-label="人数">${sizes}</div></div>
<div class="field"><label for="mname">試合名</label><input type="text" id="mname" value="${esc(ui.name)}" placeholder="${esc(defaultMatchName(now))}" maxlength="${MATCH_NAME_MAX}"></div>
<button type="button" class="btn" data-act="create"${full ? " disabled" : ""}>試合作成</button></div>${full ? `<p class="note warn mt10">保存できる試合は${MAX_MATCHES}件までです。新しく作るには、不要な試合を削除してください。</p>` : ""}
<p class="note mt10">${sizeLabel(ui.size)}（${POSITIONS[ui.size].join("・")}）。選手名は ${teamName("A")} ${defaultPlayerName(ui.size, "A", 0)}〜${defaultPlayerName(ui.size, "A", last)}、${teamName("B")} ${defaultPlayerName(ui.size, "B", 0)}〜${defaultPlayerName(ui.size, "B", last)} で作られ、試合画面で書き換えられます。</p></div>
<h2>作成した試合</h2>
<ul class="list">${list}</ul>`;
};

const boutAria = (m: TeamMatch, no: number): string => {
  const [a, b] = boutPlayers(m, no);
  return `${boutLabel(m, no)} ${a} 対 ${b}`;
};

const markAria = (m: TeamMatch, no: number, s: Side): string => `${boutAria(m, no)}（${teamName(s)}の結果を編集）`;

const markCell = (m: TeamMatch, no: number, s: Side, active: boolean): string => {
  if (!active) return `<td class="mc m${s} na"><div class="cellv">−</div></td>`;
  if (!m.res[boutKey(no)]) return `<td class="mc m${s}"><div class="cellv"></div></td>`;
  return `<td class="mc m${s}"><button type="button" data-bout="${no}" data-side="${s}" aria-label="${esc(markAria(m, no, s))}">${mark(teamCellMark(m, no, s))}</button></td>`;
};

const repCell = (m: TeamMatch, s: Side): string => {
  const shown = needsRep(m) ? repPlayerName(m, s) : "−";
  return `<td class="pl rp" data-repname="${s}"><span class="rpn">${esc(shown)}</span></td>`;
};

const teamHead = (s: Side): string => `<th rowspan="2" class="tn s${s}" scope="rowgroup">${teamName(s)}</th>`;

const winCell = (m: TeamMatch, s: Side): string => `<td rowspan="2" class="sum win s${s}">${teamWins(m)[s]}</td>`;

const nameCell = (m: TeamMatch, s: Side, no: number): string =>
  `<td class="pl n${s}"><div class="gw" data-v="${esc(teamPlayerName(m, s, no - 1))}"><textarea data-pname="${s}-${no - 1}" rows="1" cols="1" placeholder="${defaultPlayerName(m.size, s, no - 1)}" aria-label="${esc(`${teamName(s)} ${boutLabel(m, no)} の選手名`)}" maxlength="${PLAYER_NAME_MAX}" ${comboAttrs}>${esc(m.names[s][no - 1])}</textarea></div></td>`;

const verticalTable = (m: TeamMatch): string => {
  const rep = needsRep(m);
  const w = teamWins(m);
  const rows = mainNos(m)
    .map((no) => `<tr><th class="ps" scope="row">${boutLabel(m, no)}</th>${nameCell(m, "A", no)}${markCell(m, no, "A", true)}${markCell(m, no, "B", true)}${nameCell(m, "B", no)}</tr>`)
    .join("");
  const repRow = `<tr class="rpr"><th class="ps" scope="row">${REP_LABEL}</th>${repCell(m, "A")}${markCell(m, repNo(m), "A", rep)}${markCell(m, repNo(m), "B", rep)}${repCell(m, "B")}</tr>`;
  const winRow = `<tr class="wr"><th class="ps" scope="row">勝数</th><td></td><td class="sum win sA">${w.A}</td><td class="sum win sB">${w.B}</td><td></td></tr>`;
  return `<table class="rr tv${teamPlayed(m) ? "" : " prep"}"><colgroup><col class="cps"><col><col class="cmk"><col class="cmk"><col></colgroup><thead><tr><th class="tl"></th><th colspan="2" class="sA">${teamName("A")}</th><th colspan="2" class="sB">${teamName("B")}</th></tr></thead><tbody>${rows}${repRow}${winRow}</tbody></table>`;
};

const nameRow = (m: TeamMatch, s: Side): string => {
  const pos = mainNos(m)
    .map((no) => nameCell(m, s, no))
    .join("");
  return `<tr class="nm s${s}">${s === "A" ? teamHead(s) : ""}${pos}${repCell(m, s)}${s === "A" ? winCell(m, s) : ""}</tr>`;
};

const markRow = (m: TeamMatch, s: Side): string => {
  const cells = [...mainNos(m).map((no) => markCell(m, no, s, true)), markCell(m, repNo(m), s, needsRep(m))].join("");
  return `<tr class="mr s${s}">${s === "B" ? teamHead(s) : ""}${cells}${s === "B" ? winCell(m, s) : ""}</tr>`;
};

const scoreLine = (m: TeamMatch): string => {
  const o = teamOutcome(m);
  const name = (s: Side) => `<span class="s${s} tc">${esc(teamName(s))}</span>`;
  if (o.kind === "progress") return `本戦 ${mainPlayed(m)}/${m.size}試合済`;
  if (o.kind === "waitRep") return "同数のため、代表戦で勝敗を決めます";
  return `${o.byRep ? "代表戦で " : ""}${name(o.side)} の勝ち`;
};

const scoreboard = (m: TeamMatch): string => {
  const w = teamWins(m);
  return `<div class="score"><div class="sc"><span class="sA tc t">${esc(teamName("A"))}</span><span class="sA tc n">${w.A}</span><span class="d">−</span><span class="sB tc n">${w.B}</span><span class="sB tc t">${esc(teamName("B"))}</span></div><p class="m0 so">${scoreLine(m)}</p></div>`;
};

const vMatch = (id: string): string => {
  const m = db.state.matches.find((x) => x.id === id);
  if (!m) return `<h1>試合が見つかりません</h1><p><a href="#top" class="link">団体戦へ戻る</a></p>`;
  const now = new Date();
  const played = teamPlayed(m);
  const nx = teamNextUnplayed(m, 0);
  const head = [...mainNos(m), repNo(m)].map((no) => `<th class="pc">${boutLabel(m, no)}</th>`).join("");
  const action =
    played < teamTotal(m)
      ? `${played ? "" : `<p class="note mt14">下の表の枠で囲んだ欄を押すと、選手名を入力したり、登録した選手から選んだりできます。準備ができたら「試合開始」を押してください。</p>`}<button type="button" class="btn start${played ? "" : " tight"}" data-act="start">${
          !played ? "試合開始" : nx === repNo(m) ? `${REP_LABEL}を入力する` : `${boutLabel(m, nx!)}から再開`
        }</button>`
      : `<button type="button" class="btn start" data-act="copy">結果をコピー</button><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p>`;
  return `<p class="back"><a href="#top" class="link">← 団体戦</a></p>
  <h1 class="m0"><input type="text" class="title" id="tname" value="${esc(m.name)}" placeholder="${esc(defaultMatchName(now))}" aria-label="試合名（押して編集）" maxlength="${MATCH_NAME_MAX}"></h1>
  <div class="row"><span class="sub" id="tmsub">${esc(subText(m))}</span></div>
  <p class="note warn mt6">${LOCAL_NOTE}</p>
  <div id="tmscore">${scoreboard(m)}</div>
  ${action}
  <div class="scroll tvw">${verticalTable(m)}</div>
  <div class="scroll tmw"><table class="rr tm n${m.size}${played ? "" : " prep"}"><thead><tr><th class="tl"></th>${head}<th class="ws">勝数</th></tr></thead><tbody>${nameRow(m, "A")}${markRow(m, "A")}${markRow(m, "B")}${nameRow(m, "B")}</tbody></table></div>
  <div class="legend"><span>${ring("o")} 一本勝</span><span>${ring("w")} 優勢勝（技有）</span><span>${ring("y")} 優勢勝（有効）</span><span>${tri()} 負け</span><span>${cross()} 引き分け</span><span>表のマスを押すと結果を編集できます。</span></div>
  <div class="row mt24"><button type="button" class="btn dl ml0" data-act="delmatch" data-id="${esc(m.id)}">この試合を削除</button></div>`;
};

const vBroken = (): string => `<h1>保存データを読み込めませんでした</h1>
  <p class="lead">このブラウザに保存されている試合データが壊れているか、読み込めない形式になっています。</p>
  <div class="row"><button type="button" class="btn dl ml0" data-act="reset">データを消して初めからやり直す</button></div>
  <p class="note warn">消すと、このブラウザに保存されているすべての試合と結果が消えます。元には戻せません。</p>`;

const repSelect = (m: TeamMatch, s: Side): string => {
  const opts = m.names[s]
    .map((_, i) => `<option value="${i}"${repIndex(m, s) === i ? " selected" : ""}>${esc(`${POSITIONS[m.size][i]} ${teamPlayerName(m, s, i)}`)}</option>`)
    .join("");
  return `<label class="s${s}">${esc(teamName(s))}の代表<select data-rep="${s}">${opts}</select></label>`;
};

const bi = createBoutInput<TeamMatch>({
  bout: (m, no) => {
    if (!activeNos(m).includes(no)) return undefined;
    const names = boutPlayers(m, no);
    const w = teamWins(m);
    return {
      key: boutKey(no),
      label: boutLabel(m, no),
      names,
      title: `${boutLabel(m, no)} ・ ${teamName("A")} ${w.A} − ${w.B} ${teamName("B")}`,
      who: [`${teamName("A")} ${names[0]}`, `${teamName("B")} ${names[1]}`],
    };
  },
  headingHtml: (m, no) =>
    `${esc(no === repNo(m) ? REP_LABEL : `${boutLabel(m, no)}戦`)} <span class="prog">（本戦${m.size}試合・入力済み ${mainPlayed(m)}）</span>`,
  nextHtml: (m, _no, nx) => {
    if (nx !== repNo(m)) return undefined;
    const w = teamWins(m);
    return `${w.A}勝${w.B}敗の同数です。${REP_LABEL}を入力する`;
  },
  goNoteHtml: (m, no, nx) => (nx === repNo(m) && no !== repNo(m) ? `<p class="note mt0 ctr">勝ち数に差がつけば「入力を終える」になります。</p>` : ""),
  next: teamNextUnplayed,
  resultText: teamResultText,
  doneNote: (m) => `${outcomeText(m)}。勝ち数は試合表で確認できます。`,
  touch: (id) => db.touch(id),
  render: () => render(),
  extraHtml: (m, no) =>
    no === repNo(m)
      ? `<p class="sh">代表戦に出る選手</p><div class="side repsel">${SIDES.map((s) => repSelect(m, s)).join("")}</div>`
      : "",
  allowDraw: (m, no) => no !== repNo(m),
  extraChange: (m, _no, el) => {
    const s = el.dataset.rep as Side | undefined;
    if (!s || !(el instanceof HTMLSelectElement)) return false;
    const i = Number(el.value);
    if (!Number.isInteger(i) || i < 0 || i >= m.size) return false;
    m.rep[s] = i;
    return true;
  },
});

const render = (): void => {
  const fbUrl = feedbackRedirect(location.hash);
  if (fbUrl) {
    location.replace(fbUrl);
    return;
  }
  sg.close();
  const h = location.hash.slice(1) || "top";
  const html = db.broken ? vBroken() : h.startsWith("match-") ? vMatch(h.slice(6)) : vTop();
  app.innerHTML = (store ? "" : `<p class="note warn mx-top">${NO_STORAGE_NOTE}</p>`) + html;
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    bi.close();
    cancelAsk();
  }
});

function refreshNames(m: TeamMatch): void {
  app.querySelectorAll<HTMLElement>("[data-bout]").forEach((b) => b.setAttribute("aria-label", markAria(m, Number(b.dataset.bout), b.dataset.side as Side)));
  for (const s of SIDES) {
    app.querySelectorAll<HTMLElement>(`[data-repname="${s}"]`).forEach((el) => {
      el.outerHTML = repCell(m, s);
    });
  }
  const sub = app.querySelector<HTMLElement>("#tmsub");
  if (sub) sub.textContent = subText(m);
  const score = app.querySelector<HTMLElement>("#tmscore");
  if (score) score.innerHTML = scoreboard(m);
}

function syncName(key: string, value: string, except?: HTMLElement): void {
  app.querySelectorAll<HTMLTextAreaElement>(`[data-pname="${CSS.escape(key)}"]`).forEach((el) => {
    if (el !== except && el.value !== value) el.value = value;
    if (el.parentElement) el.parentElement.dataset.v = value || el.placeholder;
  });
}

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") ui.name = t.value;
  const m = cur();
  if (!m) return;
  if (t.id === "tname") {
    m.name = normalizeMatchName(t.value, new Date());
    db.touch(m.id);
  }
  if (t.dataset.pname !== undefined) {
    if (/[\r\n]/.test(t.value)) t.value = t.value.replace(/[\r\n]+/g, "");
    const [s, i] = t.dataset.pname.split("-") as [Side, string];
    m.names[s][Number(i)] = normalizeTeamPlayerName(t.value);
    syncName(t.dataset.pname, t.value, t);
    db.touch(m.id);
    refreshNames(m);
  }
});

app.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  const m = cur();
  if (!m) return;
  if (t.id === "tname" && t.value !== m.name) t.value = m.name;
  if (t.dataset.pname !== undefined) {
    const [s, i] = t.dataset.pname.split("-") as [Side, string];
    syncName(t.dataset.pname, m.names[s][Number(i)] ?? "");
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || isComposing()) return;
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") app.querySelector<HTMLElement>('[data-act="create"]')?.click();
  if (t.id === "tname") t.blur();
  if (t.dataset.pname !== undefined) {
    e.preventDefault();
    const inputs = [...(t.closest("table") ?? app).querySelectorAll<HTMLElement>("[data-pname]")];
    const nx = inputs[inputs.indexOf(t) + 1];
    if (nx) nx.focus();
    else t.blur();
  }
});

app.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b) return;
  const d = b.dataset;
  if (d.size) {
    ui.size = Number(d.size) as TeamSize;
    render();
    app.querySelector<HTMLElement>(`[data-size="${ui.size}"]`)?.focus();
    return;
  }
  if (d.bout) {
    const m = cur();
    const no = Number(d.bout);
    if (m && m.res[boutKey(no)] && activeNos(m).includes(no)) bi.run(m, no);
    return;
  }
  const a = d.act;
  if (a === "copy") {
    const m = cur();
    if (m) copyResult(teamResultText(m));
    return;
  }
  if (a === "start") {
    const m = cur();
    if (!m) return;
    bi.run(m, teamNextUnplayed(m, 0) ?? m.hist.at(-1) ?? m.size);
    return;
  }
  if (a === "create") {
    if (db.state.matches.length >= MAX_MATCHES) {
      toast(`保存できる試合は${MAX_MATCHES}件までです`);
      return;
    }
    const m = createTeamMatch({ id: uid(), size: ui.size, name: ui.name, now: new Date() });
    db.state.matches.unshift(m);
    db.touch(m.id);
    if (!db.state.matches.some((x) => x.id === m.id)) {
      render();
      return;
    }
    ui.name = defaultMatchName(new Date());
    location.hash = "match-" + m.id;
    return;
  }
  if (a === "delmatch") {
    const id = d.id;
    const mm = db.state.matches.find((x) => x.id === id);
    ask(`「${mm?.name || "この試合"}」を削除しますか？ 入力した勝敗も消えます。`, "削除する", () => {
      if (id) db.remove(id);
      if (location.hash.startsWith("#match-")) location.hash = "top";
      else render();
    });
    return;
  }
  if (a === "reset") {
    ask("保存されているデータをすべて消して、初めからやり直しますか？ 元には戻せません。", "消してやり直す", () => {
      db.reset();
      if (location.hash && location.hash !== "#top") location.hash = "top";
      else render();
    });
  }
});

addEventListener("hashchange", () => {
  bi.hide();
  render();
  scrollTo(0, 0);
});

const FOCUS_KEYS = ["pname", "rep", "c", "w", "go", "back", "size", "bout", "act"] as const;

function becomeBroken(): void {
  bi.hide();
  cancelAsk();
  render();
}

function refreshUi(): void {
  if (deferWhileComposing(refreshUi)) return;
  const ob = bi.current();
  if (ob) {
    const m = db.state.matches.find((x) => x.id === ob.id);
    if (!m) {
      bi.hide();
      toast("この試合は別のタブで削除されました");
    } else {
      const snap = snapshotFocus(pmodal, FOCUS_KEYS);
      if ("done" in ob) bi.showDone(m);
      else if (activeNos(m).includes(ob.no)) bi.run(m, ob.no, ob.edit);
      else bi.close();
      restoreFocus(pmodal, snap);
    }
  }
  const snap = snapshotFocus(app, FOCUS_KEYS);
  const ss = sg.hold();
  render();
  restoreFocus(app, snap);
  sg.restore(ss);
}

render();
