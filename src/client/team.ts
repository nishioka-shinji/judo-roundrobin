import { type Side, MATCH_NAME_MAX, MAX_MATCHES, PLAYER_NAME_MAX } from "./domain";
import {
  type TeamMatch,
  type TeamSize,
  DEFAULT_TEAM_NAME,
  DEFAULT_TEAM_SIZE,
  POSITIONS,
  REP_LABEL,
  SIDES,
  TEAM_NAME_MAX,
  TEAM_SIZES,
  activeNos,
  boutKey,
  boutKindLabel,
  boutLabel,
  boutPlayers,
  createTeamMatch,
  defaultPlayerName,
  defaultTeamMatchName,
  mainNos,
  mainPlayed,
  needsRep,
  normalizeTeamMatchName,
  normalizeTeamName,
  normalizeTeamPlayerName,
  outcomeText,
  repNo,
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
import { createBoutInput } from "./bout-input";
import { createFeedback } from "./feedback-ui";
import {
  $,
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

const ui = {
  size: DEFAULT_TEAM_SIZE as TeamSize,
  name: defaultTeamMatchName(new Date()),
};

const cur = (): TeamMatch | undefined => {
  const h = location.hash;
  return h.startsWith("#match-") ? db.state.matches.find((x) => x.id === h.slice(7)) : undefined;
};

const TEAM_NOTE = "試合の記録はこの端末のブラウザにだけ保存されます。";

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
            `<li class="mrow"><a href="#match-${esc(m.id)}" class="grow"><span class="t">${esc(m.name || defaultTeamMatchName(now))}</span><span class="m">${esc(m.date)} ・ ${sizeLabel(m.size)} ・ ${esc(outcomeText(m))}</span></a><button type="button" class="btn sm dl" data-act="delmatch" data-id="${esc(m.id)}" aria-label="${esc(m.name)} を削除">削除</button></li>`,
        )
        .join("")
    : `<li class="empty">まだ試合がありません。</li>`;
  const last = ui.size - 1;
  return `<h1>団体戦</h1><p class="lead mb8">人数を選んで試合を作り、試合表に勝敗を記入します。</p>
<p class="note warn mx-top">${TEAM_NOTE}</p>
<div class="panel"><div class="create">
<div><label>人数</label><div class="nums" role="group" aria-label="人数">${sizes}</div></div>
<div class="field"><label for="mname">試合名</label><input type="text" id="mname" value="${esc(ui.name)}" placeholder="${esc(defaultTeamMatchName(now))}" maxlength="${MATCH_NAME_MAX}"></div>
<button type="button" class="btn" data-act="create"${full ? " disabled" : ""}>試合作成</button></div>${full ? `<p class="note warn mt10">保存できる試合は${MAX_MATCHES}件までです。新しく作るには、不要な試合を削除してください。</p>` : ""}
<p class="note mt10">${sizeLabel(ui.size)}（${POSITIONS[ui.size].join("・")}）。選手名は ${DEFAULT_TEAM_NAME.A} ${defaultPlayerName(ui.size, "A", 0)}〜${defaultPlayerName(ui.size, "A", last)}、${DEFAULT_TEAM_NAME.B} ${defaultPlayerName(ui.size, "B", 0)}〜${defaultPlayerName(ui.size, "B", last)} で作られ、試合画面で書き換えられます。</p></div>
<h2>作成した試合</h2>
<ul class="list">${list}</ul>`;
};

const boutAria = (m: TeamMatch, no: number): string => {
  const [a, b] = boutPlayers(m, no);
  return `${boutLabel(m, no)} ${a} 対 ${b}`;
};

const markCell = (m: TeamMatch, no: number, s: Side, active: boolean): string => {
  if (!active) return `<td class="mc na"><div class="cellv">−</div></td>`;
  return `<td class="mc"><button type="button" data-bout="${no}" data-side="${s}" aria-label="${esc(`${boutAria(m, no)}（${DEFAULT_TEAM_NAME[s]}の結果を編集）`)}">${mark(teamCellMark(m, no, s))}</button></td>`;
};

const repCell = (m: TeamMatch, s: Side): string => {
  const i = m.rep[s];
  const shown = needsRep(m) ? (i === undefined ? "未定" : teamPlayerName(m, s, i)) : "−";
  return `<td class="pl rp" data-repname="${s}">${esc(shown)}</td>`;
};

const teamHead = (m: TeamMatch, s: Side): string => {
  const label = `<span class="tl s${s}">${DEFAULT_TEAM_NAME[s]}</span>`;
  const input = `<input type="text" data-team="${s}" value="${esc(m.teams[s])}" placeholder="${DEFAULT_TEAM_NAME[s]}" aria-label="${DEFAULT_TEAM_NAME[s]}チームの名前" maxlength="${TEAM_NAME_MAX}">`;
  return `<th rowspan="2" class="tn s${s}">${s === "A" ? label + input : input + label}</th>`;
};

const winCell = (m: TeamMatch, s: Side): string => `<td rowspan="2" class="sum win s${s}">${teamWins(m)[s]}</td>`;

const nameRow = (m: TeamMatch, s: Side): string => {
  const pos = mainNos(m)
    .map(
      (no) =>
        `<td class="pl"><input type="text" data-pname="${s}-${no - 1}" value="${esc(m.names[s][no - 1])}" placeholder="${defaultPlayerName(m.size, s, no - 1)}" aria-label="${esc(`${DEFAULT_TEAM_NAME[s]} ${boutLabel(m, no)} の選手名`)}" maxlength="${PLAYER_NAME_MAX}"></td>`,
    )
    .join("");
  return `<tr class="nm s${s}">${s === "A" ? teamHead(m, s) : ""}${pos}${repCell(m, s)}${s === "A" ? winCell(m, s) : ""}</tr>`;
};

const markRow = (m: TeamMatch, s: Side): string => {
  const cells = [...mainNos(m).map((no) => markCell(m, no, s, true)), markCell(m, repNo(m), s, needsRep(m))].join("");
  return `<tr class="mr s${s}">${s === "B" ? teamHead(m, s) : ""}${cells}${s === "B" ? winCell(m, s) : ""}</tr>`;
};

const kindRow = (m: TeamMatch): string => {
  const rep = needsRep(m);
  const cells = [...mainNos(m), repNo(m)].map((no) => `<td class="kd">${no === repNo(m) && !rep ? "" : esc(boutKindLabel(m, no))}</td>`).join("");
  return `<tr class="kr"><th class="kh">内容</th>${cells}<td class="kd"></td></tr>`;
};

const scoreLine = (m: TeamMatch): string => {
  const o = teamOutcome(m);
  const name = (s: Side) => `<span class="s${s} tc">${esc(teamName(m, s))}</span>`;
  if (o.kind === "progress") return `本戦 ${mainPlayed(m)}/${m.size}試合済`;
  if (o.kind === "waitRep") return "同数のため、代表戦で勝敗を決めます";
  if (o.kind === "draw") return "引き分け";
  return `${o.byRep ? "代表戦で " : ""}${name(o.side)} の勝ち`;
};

const scoreboard = (m: TeamMatch): string => {
  const w = teamWins(m);
  return `<div class="score"><div class="sc"><span class="sA tc t">${esc(teamName(m, "A"))}</span><span class="sA tc n">${w.A}</span><span class="d">−</span><span class="sB tc n">${w.B}</span><span class="sB tc t">${esc(teamName(m, "B"))}</span></div><p class="m0 so">${scoreLine(m)}</p></div>`;
};

const vMatch = (id: string): string => {
  const m = db.state.matches.find((x) => x.id === id);
  if (!m) return `<h1>試合が見つかりません</h1><p><a href="#top" class="link">団体戦へ戻る</a></p>`;
  const now = new Date();
  const played = teamPlayed(m);
  const nx = teamNextUnplayed(m, 0);
  const head = [...mainNos(m), repNo(m)].map((no) => `<th>${boutLabel(m, no)}</th>`).join("");
  const action =
    played < teamTotal(m)
      ? `${played ? "" : `<p class="note mt14">選手名を入力し、準備ができたら「試合開始」を押してください。</p>`}<button type="button" class="btn start${played ? "" : " tight"}" data-act="start">${
          !played ? "試合開始" : nx === repNo(m) ? `${REP_LABEL}を入力する` : `${boutLabel(m, nx!)}から再開`
        }</button>`
      : `<button type="button" class="btn start" data-act="copy">結果をコピー</button><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p>`;
  return `<p class="back"><a href="#top" class="link">← 団体戦</a></p>
  <h1 class="m0"><input type="text" class="title" id="tname" value="${esc(m.name)}" placeholder="${esc(defaultTeamMatchName(now))}" aria-label="試合名（押して編集）" maxlength="${MATCH_NAME_MAX}"></h1>
  <div class="row"><span class="sub" id="tmsub">${esc(subText(m))}</span></div>
  <p class="note warn mt6">${TEAM_NOTE}</p>
  <div id="tmscore">${scoreboard(m)}</div>
  ${action}
  <div class="scroll"><table class="rr tm"><thead><tr><th class="tl">団体名</th>${head}<th>勝数</th></tr></thead><tbody>${nameRow(m, "A")}${markRow(m, "A")}${kindRow(m)}${markRow(m, "B")}${nameRow(m, "B")}</tbody></table></div>
  <div class="legend"><span>${ring("o")} 一本</span><span>${ring("w")} 技あり</span><span>${ring("y")} 有効</span><span>${tri()} 負け</span><span>${cross()} 引き分け</span><span>記号を押すと結果を編集できます。表は横にスクロールできます。</span></div>
  <div class="row mt24"><button type="button" class="btn dl ml0" data-act="delmatch" data-id="${esc(m.id)}">この試合を削除</button></div>`;
};

const vBroken = (): string => `<h1>保存データを読み込めませんでした</h1>
  <p class="lead">このブラウザに保存されている試合データが壊れているか、読み込めない形式になっています。</p>
  <div class="row"><button type="button" class="btn dl ml0" data-act="reset">データを消して初めからやり直す</button></div>
  <p class="note warn">消すと、このブラウザに保存されているすべての試合と結果が消えます。元には戻せません。</p>`;

const fb = createFeedback({ app, home: "団体戦", screens: ["試合入力画面", "その他"], render: () => render() });

const repSelect = (m: TeamMatch, s: Side): string => {
  const opts = m.names[s]
    .map((_, i) => `<option value="${i}"${m.rep[s] === i ? " selected" : ""}>${esc(`${POSITIONS[m.size][i]} ${teamPlayerName(m, s, i)}`)}</option>`)
    .join("");
  return `<label class="s${s}">${esc(teamName(m, s))}の代表<select data-rep="${s}"><option value="">選ばない</option>${opts}</select></label>`;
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
      title: `${boutLabel(m, no)} ・ ${teamName(m, "A")} ${w.A} − ${w.B} ${teamName(m, "B")}`,
      who: [`${teamName(m, "A")} ${names[0]}`, `${teamName(m, "B")} ${names[1]}`],
    };
  },
  heading: (m, no) =>
    `${esc(no === repNo(m) ? REP_LABEL : `${boutLabel(m, no)}戦`)} <span class="prog">（本戦${m.size}試合・入力済み ${mainPlayed(m)}）</span>`,
  nextText: (m, _no, nx) => {
    if (nx !== repNo(m)) return undefined;
    const w = teamWins(m);
    return `${w.A}勝${w.B}敗の同数です。${REP_LABEL}を入力する`;
  },
  goNote: (m, _no, nx) => (nx === repNo(m) ? `<p class="note mt0 ctr">勝ち数に差がつけば「入力を終える」になります。</p>` : ""),
  next: teamNextUnplayed,
  resultText: teamResultText,
  doneNote: (m) => `${outcomeText(m)}。勝ち数は試合表で確認できます。`,
  touch: (id) => db.touch(id),
  render: () => render(),
  extra: (m, no) =>
    no === repNo(m)
      ? `<p class="sh">代表戦に出る選手（選ばなくても入力できます）</p><div class="side repsel">${SIDES.map((s) => repSelect(m, s)).join("")}</div>`
      : "",
  extraChange: (m, _no, el) => {
    const s = el.dataset.rep as Side | undefined;
    if (!s || !(el instanceof HTMLSelectElement)) return false;
    if (el.value === "") delete m.rep[s];
    else m.rep[s] = Number(el.value);
    return true;
  },
});

const render = (): void => {
  const h = location.hash.slice(1) || "top";
  fb.unmount();
  const html = h === "feedback" ? fb.view() : db.broken ? vBroken() : h.startsWith("match-") ? vMatch(h.slice(6)) : vTop();
  app.innerHTML = (store ? "" : `<p class="note warn mx-top">${NO_STORAGE_NOTE}</p>`) + html;
  if (h === "feedback") fb.mount();
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    bi.close();
    cancelAsk();
  }
});

function refreshNames(m: TeamMatch): void {
  app.querySelectorAll<HTMLElement>("[data-bout]").forEach((b) => b.setAttribute("aria-label", boutAria(m, Number(b.dataset.bout))));
  for (const s of SIDES) {
    const el = app.querySelector<HTMLElement>(`[data-repname="${s}"]`);
    if (el) el.outerHTML = repCell(m, s);
  }
  const sub = app.querySelector<HTMLElement>("#tmsub");
  if (sub) sub.textContent = subText(m);
  const score = app.querySelector<HTMLElement>("#tmscore");
  if (score) score.innerHTML = scoreboard(m);
}

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") ui.name = t.value;
  fb.onInput(t);
  const m = cur();
  if (!m) return;
  if (t.id === "tname") {
    m.name = normalizeTeamMatchName(t.value, new Date());
    db.touch(m.id);
  }
  if (t.dataset.team !== undefined) {
    m.teams[t.dataset.team as Side] = normalizeTeamName(t.value);
    db.touch(m.id);
    refreshNames(m);
  }
  if (t.dataset.pname !== undefined) {
    const [s, i] = t.dataset.pname.split("-") as [Side, string];
    m.names[s][Number(i)] = normalizeTeamPlayerName(t.value);
    db.touch(m.id);
    refreshNames(m);
  }
});

app.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  const m = cur();
  if (!m) return;
  if (t.id === "tname" && t.value !== m.name) t.value = m.name;
  if (t.dataset.team !== undefined) {
    const v = m.teams[t.dataset.team as Side] ?? "";
    if (t.value !== v) t.value = v;
  }
  if (t.dataset.pname !== undefined) {
    const [s, i] = t.dataset.pname.split("-") as [Side, string];
    const v = m.names[s][Number(i)] ?? "";
    if (t.value !== v) t.value = v;
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || isComposing()) return;
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") app.querySelector<HTMLElement>('[data-act="create"]')?.click();
  if (t.id === "tname" || t.dataset.team !== undefined) t.blur();
  if (t.dataset.pname !== undefined) {
    const inputs = [...app.querySelectorAll<HTMLElement>("[data-pname]")];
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
    if (m) bi.run(m, Number(d.bout));
    return;
  }
  if (fb.onClick(d)) return;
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
    ui.name = defaultTeamMatchName(new Date());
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
  if (location.hash === "#feedback") fb.resetSent();
  render();
  scrollTo(0, 0);
});

const FOCUS_KEYS = ["team", "pname", "rep", "c", "w", "go", "back", "size", "bout", "kind", "act"] as const;

function becomeBroken(): void {
  bi.hide();
  cancelAsk();
  if (location.hash !== "#feedback") render();
}

function refreshUi(): void {
  if (location.hash === "#feedback") return;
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
  render();
  restoreFocus(app, snap);
}

render();
