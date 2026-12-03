import {
  type Match,
  MAX_MATCHES,
  MAX_PLAYERS,
  MATCH_NAME_MAX,
  MIN_PLAYERS,
  PLAYER_NAME_MAX,
  WIN_LABEL,
  type WinKind,
  boutOrder,
  bouts,
  cellMark,
  createMatch,
  defaultMatchName,
  letter,
  matchNames,
  nextUnplayed,
  normalizeMatchName,
  normalizePlayerName,
  pairKey,
  playedCount,
  progressLabel,
  playerName,
  resultText,
  sidePointsText,
  stats,
  totalBouts,
} from "./domain";
import { STORAGE_KEY, parseState } from "./storage";
import { Persist } from "./persist";
import { PLAYERS_PATH, feedbackRedirect } from "./route";
import { createBoutInput } from "./bout-input";
import { attachSuggest, comboAttrs } from "./player-suggest";
import { livePicks, matchesName, pickedNames, suggestNames, togglePick, unpickedPlayers } from "./players-domain";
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
const db = new Persist<Match>({
  key: STORAGE_KEY,
  store,
  parse: parseState,
  onBroken: () => becomeBroken(),
  onExternal: () => refreshUi(),
});

const app = $("app");
const pmodal = $("pmodal");

const roster = rosterCache(store);

const sg = attachSuggest(app, {
  match: (el): el is HTMLInputElement => el instanceof HTMLInputElement && el.dataset.name !== undefined,
  key: (el) => `name-${el.dataset.name}`,
  candidates: (el, query) => {
    const m = cur();
    if (!m) return [];
    const i = Number(el.dataset.name);
    return suggestNames(roster.names(), query, m.names.filter((_, k) => k !== i));
  },
});

const onTop = (): boolean => !db.broken && !location.hash.startsWith("#match-");

addEventListener("storage", (e) => {
  if (e.storageArea !== store || (e.key !== null && e.key !== PLAYERS_STORAGE_KEY)) return;
  roster.invalidate();
  sg.refresh();
  if (onTop()) refreshUi();
});

addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  roster.invalidate();
  if (onTop()) refreshUi();
});

const ui: { n: number; name: string; picks: string[]; filter: string } = {
  n: 4,
  name: defaultMatchName(new Date()),
  picks: [],
  filter: "",
};

const syncPicks = (): string[] => {
  ui.picks = livePicks(ui.picks, roster.players());
  return pickedNames(ui.picks, roster.players());
};

const vPick = (): string => {
  const players = roster.players();
  const k = ui.picks.length;
  const full = k >= ui.n;
  const head = `<div class="row plh"><label id="pickl" class="m0">選手</label>${players.length ? `<span class="pcnt">${k}人選択中</span>` : ""}</div>`;
  if (!players.length)
    return `<div class="pick">${head}<p class="phint">登録した選手はいません。<a href="${PLAYERS_PATH}" class="link">選手登録</a>で登録すると、ここから選んで試合を作れます。</p></div>`;
  const byId = new Map(players.map((p) => [p.id, p.name]));
  const sel = k
    ? `<div class="psel"><span class="psl" id="psell">選択中</span><ol class="chips sel" aria-labelledby="psell">${ui.picks
        .map((id, i) => {
          const name = esc(byId.get(id) ?? "");
          return `<li><span class="ord">${i + 1}</span><span class="nm">${name}</span><button type="button" data-unpick="${esc(id)}" aria-label="${name} を外す">×</button></li>`;
        })
        .join("")}</ol></div>`
    : "";
  const rest = unpickedPlayers(players, ui.picks);
  const shown = rest.filter((p) => matchesName(p.name, ui.filter)).length;
  const pool = rest.length
    ? `<input type="text" id="pfilter" class="pfilter" value="${esc(ui.filter)}" placeholder="名前で絞り込み" aria-label="登録した選手を名前で絞り込み" autocomplete="off">
<div class="chips pool" role="group" aria-labelledby="pickl">${rest
        .map(
          (p) =>
            `<button type="button" data-pick="${esc(p.id)}"${matchesName(p.name, ui.filter) ? "" : " hidden"}${full ? " disabled" : ""}>${esc(p.name)}</button>`,
        )
        .join("")}<p class="pnone"${shown ? " hidden" : ""}>一致する選手がいません</p></div>`
    : "";
  const hint = !full
    ? `人数（${ui.n}人）まで選べます。押した順に1人目から入ります。`
    : ui.n >= MAX_PLAYERS
      ? `人数（${ui.n}人）まで選びました。人数を減らすときは、選択中の選手を × で外してください。`
      : `人数（${ui.n}人）まで選びました。もっと選ぶときは人数を増やしてください。人数を減らすときは、選択中の選手を × で外してください。`;
  return `<div class="pick">${head}${sel}${pool}<p class="phint">${hint}</p></div>`;
};

const applyFilter = (): void => {
  const names = new Map(roster.players().map((p) => [p.id, p.name]));
  let shown = 0;
  app.querySelectorAll<HTMLButtonElement>(".pool [data-pick]").forEach((b) => {
    const hit = matchesName(names.get(b.dataset.pick!) ?? "", ui.filter);
    b.hidden = !hit;
    if (hit) shown++;
  });
  const none = app.querySelector<HTMLElement>(".pnone");
  if (none) none.hidden = shown > 0;
};

const poolChips = (): HTMLButtonElement[] =>
  [...app.querySelectorAll<HTMLButtonElement>(".pool [data-pick]")].filter((b) => !b.hidden && !b.disabled);

const total = (m: Match): number => totalBouts(m.names.length);

const cur = (): Match | undefined => {
  const h = location.hash;
  return h.startsWith("#match-") ? db.state.matches.find((x) => x.id === h.slice(7)) : undefined;
};

const vTop = (): string => {
  const now = new Date();
  const full = db.state.matches.length >= MAX_MATCHES;
  const picked = syncPicks();
  const nums = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS)
    .map(
      (n) =>
        `<button type="button" data-n="${n}" class="${n === ui.n ? "on" : ""}" aria-pressed="${n === ui.n}"${n < picked.length ? " disabled" : ""}>${n}</button>`,
    )
    .join("");
  const names = matchNames(ui.n, picked);
  const list = db.state.matches.length
    ? db.state.matches
        .map(
          (m) =>
            `<li class="mrow"><a href="#match-${esc(m.id)}" class="grow"><span class="t">${esc(m.name || defaultMatchName(now))}</span><span class="m">${esc(m.date)} ・ ${m.names.length}人 ・ ${progressLabel(m)}</span></a><button type="button" class="btn sm dl" data-act="delmatch" data-id="${esc(m.id)}" aria-label="${esc(m.name)} を削除">削除</button></li>`,
        )
        .join("")
    : `<li class="empty">まだ試合がありません。</li>`;
  return `${modeTabs("league")}<h1>個人総当たり戦</h1><p class="lead mb8">人数を選んで試合を作り、総当たり表に勝敗を記入します。</p>
<p class="note warn mx-top">${LOCAL_NOTE}</p>
<div class="panel"><div class="create">
<div><label>人数</label><div class="nums" role="group" aria-label="人数">${nums}</div></div>
${vPick()}
<div class="field"><label for="mname">試合名</label><input type="text" id="mname" value="${esc(ui.name)}" placeholder="${esc(defaultMatchName(now))}" maxlength="${MATCH_NAME_MAX}"></div>
<button type="button" class="btn" data-act="create"${full ? " disabled" : ""}>試合作成</button></div>${full ? `<p class="note warn mt10">保存できる試合は${MAX_MATCHES}件までです。新しく作るには、不要な試合を削除してください。</p>` : ""}
<p class="note mt10">${ui.n}人 ・ ${totalBouts(ui.n)}試合。${
    picked.length
      ? `選手名は ${names.map((x) => `「${esc(x)}」`).join("")} の順で作られ、試合画面で書き換えられます。`
      : `選手名は ${letter(0)}〜${letter(ui.n - 1)} で作られ、試合画面で書き換えられます。`
  }</p></div>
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
          : `${ring(v[1] as WinKind)} ${esc(playerName(m, v[0] === "A" ? i : j))} の${WIN_LABEL[v[1] as WinKind]}`;
      return `<li><div class="bi"><span class="bn">第${no}試合</span><span class="bv"><span class="${v && v[0] === "A" ? "w" : ""}">${esc(playerName(m, i))}</span> 対 <span class="${v && v[0] === "B" ? "w" : ""}">${esc(playerName(m, j))}</span></span><span class="br">${res}</span>${
        a || b ? `<span class="bp">${esc(playerName(m, i))}: ${a || "−"} ／ ${esc(playerName(m, j))}: ${b || "−"}</span>` : ""
      }</div></li>`;
    })
    .join("");

const cellLabel = (m: Match, r: number, c: number, no: number | undefined): string => `第${no}試合 ${playerName(m, r)} 対 ${playerName(m, c)}`;

const vMatch = (id: string): string => {
  const m = db.state.matches.find((x) => x.id === id);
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
      return `<tr><th><input type="text" data-name="${r}" value="${esc(m.names[r])}" placeholder="${letter(r)}" aria-label="${r + 1}人目の選手名" maxlength="${PLAYER_NAME_MAX}" ${comboAttrs}></th>${cells}
  <td class="sum">${s.w}</td><td class="sum">${s.l}</td><td class="sum">${s.d}</td><td class="sum rank">${s.rank}</td></tr>`;
    })
    .join("");
  const action =
    played < total(m)
      ? `${played ? "" : `<p class="note mt14">下の表の枠で囲んだ欄を押すと、選手名を入力したり、登録した選手から選んだりできます。準備ができたら「試合開始」を押してください。</p>`}<button type="button" class="btn start${played ? "" : " tight"}" data-act="start">${played ? `第${nextUnplayed(m, 0)}試合から再開` : "試合開始"}</button>`
      : `<p class="note mt14 done">全試合の入力が終わりました。</p><button type="button" class="btn start" data-act="copy">結果をコピー</button><p class="note mt6">コピーした結果は、LINE などに貼り付けて共有してください。</p>`;
  return `<p class="back"><a href="#top" class="link">← 個人総当たり戦</a></p>
  <h1 class="m0"><input type="text" class="title" id="tname" value="${esc(m.name)}" placeholder="${esc(defaultMatchName(now))}" aria-label="試合名（押して編集）" maxlength="${MATCH_NAME_MAX}"></h1>
  <div class="row"><span class="sub">${esc(m.date)} ・ ${m.names.length}人 ・ ${progressLabel(m)}</span></div>
  <p class="note warn mt6">${LOCAL_NOTE}</p>
  ${action}
  <div class="scroll"><table class="rr${played ? "" : " prep"}"><thead><tr><th class="tl">選手名（押して編集）</th>${head}<th>勝</th><th>負</th><th>分</th><th>順位</th></tr></thead><tbody>${body}</tbody></table></div>
  <div class="legend"><span>${ring("o")} 一本勝</span><span>${ring("w")} 優勢勝（技有）</span><span>${ring("y")} 優勢勝（有効）</span><span>${tri()} 負け</span><span>${cross()} 引き分け</span><span>表のマスを押すと結果を編集できます。</span></div>
  <h2>試合一覧</h2>
  <ol class="bl">${boutListHtml(m)}</ol>
  <div class="row mt24"><button type="button" class="btn dl ml0" data-act="delmatch" data-id="${esc(m.id)}">この試合を削除</button></div>`;
};

const vBroken = (): string => `<h1>保存データを読み込めませんでした</h1>
  <p class="lead">このブラウザに保存されている試合データが壊れているか、読み込めない形式になっています。</p>
  <div class="row"><button type="button" class="btn dl ml0" data-act="reset">データを消して初めからやり直す</button></div>
  <p class="note warn">消すと、このブラウザに保存されているすべての試合と結果が消えます。元には戻せません。</p>`;

const bi = createBoutInput<Match>({
  bout: (m, no) => {
    const b = bouts(m.names.length).find((x) => x.no === no);
    return b && { key: pairKey(b.i, b.j), label: `第${no}試合`, names: [playerName(m, b.i), playerName(m, b.j)] };
  },
  headingHtml: (m, no) => `第${no}試合 <span class="prog">（全${total(m)}試合・入力済み ${playedCount(m)}）</span>`,
  next: nextUnplayed,
  resultText,
  doneNote: () => "順位は総当たり表で確認できます。",
  touch: (id) => db.touch(id),
  render: () => render(),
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

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "mname") ui.name = t.value;
  if (t.id === "pfilter") {
    ui.filter = t.value;
    applyFilter();
  }
  if (t.id === "tname") {
    const m = cur();
    if (m) {
      m.name = normalizeMatchName(t.value, new Date());
      db.touch(m.id);
    }
  }
  if (t.dataset.name !== undefined) {
    const m = cur();
    if (!m) return;
    const i = Number(t.dataset.name);
    m.names[i] = normalizePlayerName(t.value);
    db.touch(m.id);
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
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || isComposing()) return;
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
  if (d.pick !== undefined) {
    const id = d.pick;
    const at = poolChips().indexOf(b);
    ui.picks = togglePick(livePicks(ui.picks, roster.players()), id, ui.n);
    render();
    const rest = poolChips();
    (rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? app.querySelector<HTMLElement>(`[data-unpick="${CSS.escape(id)}"]`))?.focus();
    return;
  }
  if (d.unpick !== undefined) {
    const at = [...app.querySelectorAll("[data-unpick]")].indexOf(b);
    ui.picks = ui.picks.filter((x) => x !== d.unpick);
    render();
    const sel = [...app.querySelectorAll<HTMLElement>("[data-unpick]")];
    (sel[Math.min(at, sel.length - 1)] ?? poolChips()[0])?.focus();
    return;
  }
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
    if (no && m.res[pairKey(r, c)]) bi.run(m, no);
    return;
  }
  const a = d.act;
  if (a === "copy") {
    const m = cur();
    if (m) copyResult(resultText(m));
    return;
  }
  if (a === "start") {
    const m = cur();
    if (!m) return;
    const no = nextUnplayed(m, 0);
    bi.run(m, no ?? m.hist.at(-1) ?? total(m));
    return;
  }
  if (a === "create") {
    if (db.state.matches.length >= MAX_MATCHES) {
      toast(`保存できる試合は${MAX_MATCHES}件までです`);
      return;
    }
    const picked = syncPicks();
    const m = createMatch({ id: uid(), n: ui.n, name: ui.name, now: new Date(), names: picked.slice(0, ui.n) });
    db.state.matches.unshift(m);
    db.touch(m.id);
    if (!db.state.matches.some((x) => x.id === m.id)) {
      render();
      return;
    }
    ui.name = defaultMatchName(new Date());
    ui.picks = [];
    ui.filter = "";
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

const FOCUS_KEYS = ["name", "c", "w", "go", "back", "n", "pick", "unpick", "cell", "act"] as const;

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
      else bi.run(m, ob.no, ob.edit);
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
