import { normalizePlayerName } from "./domain";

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

const fold = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function suggestNames(registered: readonly string[], query: string, used: readonly string[]): string[] {
  const q = fold(query);
  const taken = new Set(used.map(rosterNameKey).filter((x) => x !== ""));
  return registered.filter((n) => !taken.has(n) && (!q || fold(n).includes(q)));
}
