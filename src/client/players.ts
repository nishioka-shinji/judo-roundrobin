import { PLAYER_NAME_MAX } from "./domain";
import {
  type NameCheck,
  type NameOrder,
  MAX_ROSTER,
  addPlayers,
  addPlayersMessage,
  checkRename,
  isSortedByName,
  movePlayer,
  rosterNameKey,
  rosterNamesText,
  sortPlayersByName,
} from "./players-domain";
import { RosterBook } from "./players-persist";
import { feedbackRedirect } from "./route";
import {
  $,
  NO_STORAGE_NOTE,
  ask,
  cancelAsk,
  copyResult,
  deferWhileComposing,
  esc,
  initPage,
  isComposing,
  modeTabs,
  probeStorage,
  restoreFocus,
  snapshotFocus,
  toast,
  uid,
} from "./ui";

initPage();

const store = probeStorage();
const book = new RosterBook({
  store,
  onBroken: () => becomeBroken(),
  onExternal: () => refreshUi(),
});

const app = $("app");

const ROSTER_NOTE = "登録した選手は、いま使っているスマホの中にだけ保存されます。LINEから開いたときと、SafariやChromeで開いたときでは、保存先が別々です。いつも同じ開き方で使ってください。ほかの人のスマホとは共有されません。";

const ui = {
  draft: "",
  msg: "",
  ok: false,
};

const errorText = (r: NameCheck, value: string): string => {
  if (r.ok) return "";
  if (r.error === "empty") return "名前を入力してください";
  if (r.error === "duplicate") return `「${rosterNameKey(value)}」はもう登録されています`;
  return `登録できる選手は${MAX_ROSTER}人までです`;
};

const rowHtml = (id: string, name: string, i: number, n: number): string => {
  const e = esc(id);
  return `<li class="prow"><span class="pno" aria-hidden="true">${i + 1}</span><input type="text" data-pn="${e}" value="${esc(name)}" aria-label="${i + 1}番目の選手名" aria-describedby="perr-${e}" maxlength="${PLAYER_NAME_MAX}" autocomplete="off"><div class="pact"><button type="button" class="btn sm mv" data-act="up" data-id="${e}" aria-label="${esc(name)} を上へ"${i === 0 ? " disabled" : ""}>↑</button><button type="button" class="btn sm mv" data-act="down" data-id="${e}" aria-label="${esc(name)} を下へ"${i === n - 1 ? " disabled" : ""}>↓</button><button type="button" class="btn sm dl" data-act="del" data-id="${e}" aria-label="${esc(name)} を削除">削除</button></div><p class="perr warn" id="perr-${e}" aria-live="polite"></p></li>`;
};

const vTop = (): string => {
  const players = book.state.players;
  const n = players.length;
  const full = n >= MAX_ROSTER;
  const list = n ? players.map((p, i) => rowHtml(p.id, p.name, i, n)).join("") : `<li class="empty">まだ選手が登録されていません。</li>`;
  return `${modeTabs("players")}<h1>選手登録</h1><p class="lead mb8">選手の名前を登録しておくと、個人総当たり戦と団体戦の試合表で、選手名の欄を押したときに候補から選べます。</p>
<p class="note warn mx-top">${ROSTER_NOTE}</p>
<div class="panel"><div class="create">
<div class="field"><label for="pnew">選手名</label><p class="phint" id="pnewh">改行で複数人登録できます</p><textarea id="pnew" class="fbt" rows="4" aria-describedby="pnewh" placeholder="例:&#10;山田 太郎&#10;佐藤 花子" autocomplete="off"${full ? " disabled" : ""}>
${esc(ui.draft)}</textarea></div>
<button type="button" class="btn" data-act="add"${full ? " disabled" : ""}>追加</button></div>
<p class="note mt10 ${ui.ok ? "done" : "warn"}" id="pmsg" tabindex="-1" aria-live="polite">${esc(ui.msg)}</p>${
    full ? `<p class="note warn mt10">登録できる選手は${MAX_ROSTER}人までです。新しく登録するには、不要な選手を削除してください。</p>` : ""
  }
<p class="note mt10">1行に1人ずつ書いてください。登録できるのは${MAX_ROSTER}人まで、名前は${PLAYER_NAME_MAX}文字までです。同じ名前は登録できません。「名前をコピー」でコピーした名前は、別の端末のこの欄に貼り付けて追加できます。</p></div>
<div class="row phead"><h2>登録した選手（${n}人）</h2><div class="row pbtns"><button type="button" class="btn sm ghost" data-act="asc" aria-label="名前順 ▲（昇順に並べ替え）"${n > 1 ? "" : " disabled"}>名前順 ▲</button><button type="button" class="btn sm ghost" data-act="desc" aria-label="名前順 ▼（降順に並べ替え）"${n > 1 ? "" : " disabled"}>名前順 ▼</button><button type="button" class="btn sm ghost" data-act="copy"${n ? "" : " disabled"}>名前をコピー</button></div></div>
<p class="note mt0 mb8">漢字の名前は読みの順になりません。五十音順にしたいときは、ひらがなで登録してください。</p>
<ol class="list plist">${list}</ol>`;
};

const vBroken = (): string => `<h1>保存データを読み込めませんでした</h1>
  <p class="lead">このブラウザに保存されている選手のデータが壊れているか、読み込めない形式になっています。</p>
  <div class="row"><button type="button" class="btn dl ml0" data-act="reset">データを消して初めからやり直す</button></div>
  <p class="note warn">消すと、このブラウザに登録されているすべての選手が消えます。試合のデータは消えません。元には戻せません。</p>`;

const render = (): void => {
  const fbUrl = feedbackRedirect(location.hash);
  if (fbUrl) {
    location.replace(fbUrl);
    return;
  }
  app.innerHTML = (store ? "" : `<p class="note warn mx-top">${NO_STORAGE_NOTE}</p>`) + (book.broken ? vBroken() : vTop());
};

const setMsg = (text: string, ok: boolean): void => {
  ui.msg = text;
  ui.ok = ok;
  const el = app.querySelector<HTMLElement>("#pmsg");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("done", ok);
  el.classList.toggle("warn", !ok);
};

const add = (): void => {
  const r = addPlayers(book.state, ui.draft, uid);
  const ids = r.added.map((p) => p.id);
  if (ids.length && !book.touch(...ids)) {
    if (book.broken) return;
    book.discard(ids);
    ui.msg = "保存できなかったため、選手を追加しませんでした。端末の空き容量を確認してください";
    ui.ok = false;
    render();
    app.querySelector<HTMLElement>("#pnew:not(:disabled)")?.focus();
    return;
  }
  const kept = new Set(book.state.players.map((p) => p.name));
  const lost = r.added.filter((p) => !kept.has(p.name));
  if (lost.length) {
    const lostIds = new Set(lost.map((p) => p.id));
    r.added = r.added.filter((p) => !lostIds.has(p.id));
    r.truncated = r.truncated.filter((id) => !lostIds.has(id));
    r.overflow = [...lost.map((p) => p.name), ...r.overflow];
  }
  const m = addPlayersMessage(r);
  ui.draft = r.overflow.join("\n");
  ui.msg = m.text;
  ui.ok = m.ok;
  render();
  (app.querySelector<HTMLElement>("#pnew:not(:disabled)") ?? app.querySelector<HTMLElement>("#pmsg"))?.focus();
};

const ORDER_LABEL: Record<NameOrder, string> = { asc: "名前順（昇順）", desc: "名前順（降順）" };

const sortByName = (order: NameOrder): void => {
  if (book.state.players.length < 2) return;
  const label = ORDER_LABEL[order];
  const already = () => toast(`すでに${label}に並んでいます`);
  if (isSortedByName(book.state.players, order)) {
    already();
    return;
  }
  ask(`登録した選手を${label}に並べ替えますか？ 並べ替えたあとも ↑↓ で順番を直せます。`, "並べ替える", () => {
    if (sortPlayersByName(book.state, order)) book.reorder();
    else if (book.state.players.length > 1) already();
    render();
    (
      app.querySelector<HTMLElement>(`[data-act="${order}"]:not(:disabled)`) ??
      app.querySelector<HTMLElement>("#pnew:not(:disabled)") ??
      app.querySelector<HTMLElement>("#pmsg")
    )?.focus();
  });
};

const focusMoved = (act: string, id: string): void => {
  const sel = (a: string) => app.querySelector<HTMLButtonElement>(`[data-act="${a}"][data-id="${CSS.escape(id)}"]`);
  const b = sel(act);
  if (b && !b.disabled) b.focus();
  else sel(act === "up" ? "down" : "up")?.focus();
};

const rowLabels = (id: string, name: string): void => {
  app.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`).forEach((b) => {
    const word = b.dataset.act === "up" ? "上へ" : b.dataset.act === "down" ? "下へ" : "削除";
    b.setAttribute("aria-label", `${name} を${word}`);
  });
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") cancelAsk();
});

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "pnew") {
    ui.draft = t.value;
    if (ui.msg) setMsg("", false);
    return;
  }
  const id = t.dataset.pn;
  if (id === undefined) return;
  const err = app.querySelector<HTMLElement>(`#perr-${CSS.escape(id)}`);
  const r = checkRename(book.state, id, t.value);
  if (!r.ok) {
    if (err) err.textContent = errorText(r, t.value);
    t.setAttribute("aria-invalid", "true");
    return;
  }
  if (err) err.textContent = "";
  t.removeAttribute("aria-invalid");
  const p = book.state.players.find((x) => x.id === id);
  if (!p || p.name === r.name) return;
  p.name = r.name;
  book.touch(id);
  rowLabels(id, r.name);
});

app.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  const id = t.dataset.pn;
  if (id === undefined) return;
  const p = book.state.players.find((x) => x.id === id);
  if (!p) return;
  if (t.value !== p.name) t.value = p.name;
  t.removeAttribute("aria-invalid");
  const err = app.querySelector<HTMLElement>(`#perr-${CSS.escape(id)}`);
  if (err) err.textContent = "";
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || isComposing()) return;
  const t = e.target as HTMLInputElement;
  if (t.dataset.pn !== undefined) t.blur();
});

app.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b) return;
  const a = b.dataset.act;
  const id = b.dataset.id ?? "";
  if (a === "add") {
    add();
    return;
  }
  if (a === "asc" || a === "desc") {
    sortByName(a);
    return;
  }
  if (a === "copy") {
    if (book.state.players.length) copyResult(rosterNamesText(book.state), "名前をコピーしました");
    return;
  }
  if (a === "up" || a === "down") {
    if (!movePlayer(book.state, id, a === "up" ? -1 : 1)) return;
    book.reorder();
    render();
    focusMoved(a, id);
    return;
  }
  if (a === "del") {
    const p = book.state.players.find((x) => x.id === id);
    if (!p) return;
    ask(`「${p.name}」を登録から削除しますか？ 作成した試合の選手名は消えません。`, "削除する", () => {
      book.remove(id);
      render();
      app.querySelector<HTMLElement>("#pnew")?.focus();
    });
    return;
  }
  if (a === "reset") {
    ask("登録されている選手をすべて消して、初めからやり直しますか？ 元には戻せません。", "消してやり直す", () => {
      book.reset();
      render();
    });
  }
});

const FOCUS_KEYS = ["pn", "act"] as const;

function becomeBroken(): void {
  cancelAsk();
  render();
}

function refreshUi(): void {
  if (deferWhileComposing(refreshUi)) return;
  const snap = snapshotFocus(app, FOCUS_KEYS);
  render();
  restoreFocus(app, snap);
}

render();
