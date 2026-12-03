import { PLAYER_NAME_MAX } from "./domain";
import { type Player, type Roster, MAX_ROSTER, ROSTER_ID_MAX, rosterNameKey } from "./players-domain";
import { fail, isRecord, str } from "./storage";

export const PLAYERS_STORAGE_KEY = "judo-players:v1";
export const ROSTER_VERSION = 1;

export type RosterLoad = { status: "empty"; state: Roster } | { status: "ok"; state: Roster } | { status: "invalid" };

function parsePlayer(v: unknown): Player {
  if (!isRecord(v)) fail();
  const raw = v as Record<string, unknown>;
  const id = str(raw.id, ROSTER_ID_MAX);
  if (!/^[a-z0-9]+$/.test(id)) fail();
  const name = str(raw.name, PLAYER_NAME_MAX);
  if (!name || rosterNameKey(name) !== name) fail();
  return { id, name };
}

export function parseRoster(raw: string | null): RosterLoad {
  if (raw === null) return { status: "empty", state: { players: [] } };
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) fail();
    const d = data as Record<string, unknown>;
    if (d.version !== ROSTER_VERSION) fail();
    if (!Array.isArray(d.players) || d.players.length > MAX_ROSTER) fail();
    const players = (d.players as unknown[]).map(parsePlayer);
    if (new Set(players.map((p) => p.id)).size !== players.length) fail();
    if (new Set(players.map((p) => p.name)).size !== players.length) fail();
    return { status: "ok", state: { players } };
  } catch {
    return { status: "invalid" };
  }
}

export function serializeRoster(state: Roster): string {
  return JSON.stringify({ version: ROSTER_VERSION, players: state.players });
}

export interface RosterStore {
  getItem(key: string): string | null;
}

export function readRosterPlayers(store: RosterStore | null): Player[] {
  if (!store) return [];
  try {
    const r = parseRoster(store.getItem(PLAYERS_STORAGE_KEY));
    return r.status === "invalid" ? [] : r.state.players;
  } catch {
    return [];
  }
}

export const readRosterNames = (store: RosterStore | null): string[] => readRosterPlayers(store).map((p) => p.name);

export interface RosterCache {
  players(): Player[];
  names(): string[];
  invalidate(): void;
}

export function rosterCache(store: RosterStore | null): RosterCache {
  let cached: { players: Player[]; names: string[] } | null = null;
  const load = () => {
    if (!cached) {
      const players = readRosterPlayers(store);
      cached = { players, names: players.map((p) => p.name) };
    }
    return cached;
  };
  return {
    players() {
      return load().players;
    },
    names() {
      return load().names;
    },
    invalidate() {
      cached = null;
    },
  };
}

export interface RosterMarks {
  known: ReadonlySet<string>;
  dirty: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
  reordered: boolean;
}

export interface RosterMerge {
  state: Roster;
  dropped: number;
  merged: number;
}

export function mergeRosters(disk: Roster, local: Roster, marks: RosterMarks): RosterMerge {
  const diskById = new Map(disk.players.map((p) => [p.id, p]));
  const localById = new Map(local.players.map((p) => [p.id, p]));
  const kept = disk.players.filter((p) => !marks.deleted.has(p.id));
  const created = local.players.filter(
    (p) => marks.dirty.has(p.id) && !diskById.has(p.id) && !marks.known.has(p.id) && !marks.deleted.has(p.id),
  );
  const room = Math.max(0, MAX_ROSTER - kept.length);
  const allowed = new Set(created.slice(0, room).map((p) => p.id));
  const keptIds = new Set(kept.map((p) => p.id));
  let order: string[];
  if (marks.reordered) {
    const mine = local.players.map((p) => p.id).filter((id) => keptIds.has(id) || allowed.has(id));
    const seen = new Set(mine);
    order = [...mine, ...kept.map((p) => p.id).filter((id) => !seen.has(id))];
  } else {
    order = [...kept.map((p) => p.id), ...created.filter((p) => allowed.has(p.id)).map((p) => p.id)];
  }
  const names = new Set<string>();
  const players: Player[] = [];
  let merged = 0;
  for (const id of order) {
    const fromDisk = diskById.get(id);
    const p = fromDisk ? (marks.dirty.has(id) ? (localById.get(id) ?? fromDisk) : fromDisk) : localById.get(id)!;
    if (names.has(p.name)) {
      merged++;
      continue;
    }
    names.add(p.name);
    players.push({ id: p.id, name: p.name });
  }
  return { state: { players }, dropped: created.length - allowed.size, merged };
}
