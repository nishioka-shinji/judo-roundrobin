import { MAX_PLAYERS, PLAYER_NAME_MAX, isPlayerNameTooLong, normalizePlayerName } from "./domain";

export const MAX_ROSTER = 200;
export const ROSTER_ID_MAX = 32;

export interface Player {
  id: string;
  name: string;
}

export interface Roster {
  players: Player[];
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: "empty" | "duplicate" | "full" };

export const rosterNameKey = (value: string): string => normalizePlayerName(value);

export function checkNewName(roster: Roster, value: string): NameCheck {
  const name = rosterNameKey(value);
  if (!name) return { ok: false, error: "empty" };
  if (roster.players.some((p) => p.name === name)) return { ok: false, error: "duplicate" };
  if (roster.players.length >= MAX_ROSTER) return { ok: false, error: "full" };
  return { ok: true, name };
}

export function checkRename(roster: Roster, id: string, value: string): NameCheck {
  const name = rosterNameKey(value);
  if (!name) return { ok: false, error: "empty" };
  if (roster.players.some((p) => p.id !== id && p.name === name)) return { ok: false, error: "duplicate" };
  return { ok: true, name };
}

export function addPlayer(roster: Roster, id: string, value: string): NameCheck {
  const r = checkNewName(roster, value);
  if (r.ok) roster.players.push({ id, name: r.name });
  return r;
}

export function renamePlayer(roster: Roster, id: string, value: string): NameCheck {
  const r = checkRename(roster, id, value);
  const p = roster.players.find((x) => x.id === id);
  if (r.ok && p) p.name = r.name;
  return r;
}

export function movePlayer(roster: Roster, id: string, delta: -1 | 1): boolean {
  const i = roster.players.findIndex((p) => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= roster.players.length) return false;
  const list = roster.players;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return true;
}

export type NameOrder = "asc" | "desc";

const nameCollator = new Intl.Collator("ja");

export function sortedByName(players: readonly Player[], order: NameOrder): Player[] {
  const sign = order === "asc" ? 1 : -1;
  return [...players].sort((a, b) => sign * nameCollator.compare(a.name, b.name));
}

export function isSortedByName(players: readonly Player[], order: NameOrder): boolean {
  return sortedByName(players, order).every((p, i) => p === players[i]);
}

export function sortPlayersByName(roster: Roster, order: NameOrder): boolean {
  if (isSortedByName(roster.players, order)) return false;
  roster.players = sortedByName(roster.players, order);
  return true;
}

export const rosterNamesText = (roster: Roster): string => roster.players.map((p) => p.name).join("\n");

const fold = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export const matchesName = (name: string, query: string): boolean => {
  const q = fold(query);
  return !q || fold(name).includes(q);
};

export function suggestNames(registered: readonly string[], query: string, used: readonly string[]): string[] {
  const taken = new Set(used.map(rosterNameKey).filter((x) => x !== ""));
  return registered.filter((n) => !taken.has(n) && matchesName(n, query));
}

export const splitNameLines = (text: string): string[] => text.split(/\r\n|\n|\r/);

export interface AddPlayersResult {
  added: Player[];
  registered: string[];
  repeated: string[];
  overflow: string[];
  truncated: string[];
}

export function addPlayers(roster: Roster, text: string, newId: () => string): AddPlayersResult {
  const res: AddPlayersResult = { added: [], registered: [], repeated: [], overflow: [], truncated: [] };
  const mine = new Set<string>();
  for (const line of splitNameLines(text)) {
    const r = checkNewName(roster, line);
    if (r.ok) {
      const p = { id: newId(), name: r.name };
      roster.players.push(p);
      res.added.push(p);
      if (isPlayerNameTooLong(line)) res.truncated.push(p.id);
      mine.add(p.name);
      continue;
    }
    if (r.error === "empty") continue;
    const name = rosterNameKey(line);
    if (mine.has(name)) {
      res.repeated.push(name);
      continue;
    }
    mine.add(name);
    if (r.error === "duplicate") res.registered.push(name);
    else res.overflow.push(line);
  }
  return res;
}

export function addPlayersMessage(r: AddPlayersResult): { text: string; ok: boolean } {
  const a = r.added.length;
  const reg = r.registered.length;
  const rep = r.repeated.length;
  const over = r.overflow.length;
  const cut = r.truncated.length;
  if (!a && !reg && !rep && !over) return { text: "名前を入力してください", ok: false };
  if (!a && !rep && !over && reg === 1) return { text: `「${r.registered[0]}」はもう登録されています`, ok: false };
  const reasons = [reg ? `${reg}人は登録済み` : "", rep ? `${rep}人は同じ名前が重なっていた` : ""].filter(Boolean).join("、");
  const notes = [
    cut ? `${cut}人は${PLAYER_NAME_MAX}文字を超えたため切りました` : "",
    reasons ? `${reasons}${rep ? "" : "の"}ためスキップしました` : "",
  ].filter(Boolean);
  const skip = notes.length ? `（${notes.join("。")}）` : "";
  const head = a === 1 ? `「${r.added[0]!.name}」を追加しました${skip}` : a ? `${a}人追加しました${skip}` : `追加した選手はいません${skip}`;
  if (!over) return { text: head, ok: a > 0 };
  const tail = `上限の${MAX_ROSTER}人に達したため、${over}人は追加できませんでした。追加できなかった名前は欄に残しています`;
  return { text: a || reasons ? `${head}。${tail}` : tail, ok: false };
}

export function togglePick(picks: readonly string[], id: string, max: number = MAX_PLAYERS): string[] {
  if (picks.includes(id)) return picks.filter((x) => x !== id);
  return picks.length >= max ? [...picks] : [...picks, id];
}

export function livePicks(picks: readonly string[], players: readonly Player[]): string[] {
  const ids = new Set(players.map((p) => p.id));
  return picks.filter((id) => ids.has(id));
}

export function unpickedPlayers(players: readonly Player[], picks: readonly string[]): Player[] {
  const taken = new Set(picks);
  return players.filter((p) => !taken.has(p.id));
}

export function pickedNames(picks: readonly string[], players: readonly Player[]): string[] {
  const byId = new Map(players.map((p) => [p.id, p.name]));
  return picks.flatMap((id) => {
    const name = byId.get(id);
    return name === undefined ? [] : [name];
  });
}
