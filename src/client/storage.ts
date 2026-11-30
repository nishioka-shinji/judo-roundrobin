import {
  type BoutPoints,
  type Match,
  type PointKind,
  type Result,
  type SidePoints,
  MATCH_NAME_MAX,
  MAX_HIST,
  MAX_MATCHES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_NAME_MAX,
  POINT_CAP,
  POINT_KINDS,
  RESULTS,
  totalBouts,
} from "./domain";

export const STORAGE_KEY = "judo-roundrobin:v1";
export const STATE_VERSION = 1;

export interface Store<M> {
  matches: M[];
}

export type LoadResult<M = Match> = { status: "empty"; state: Store<M> } | { status: "ok"; state: Store<M> } | { status: "invalid" };

class SchemaError extends Error {}

export const fail = (): never => {
  throw new SchemaError();
};

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

export const str = (v: unknown, max: number): string => (typeof v === "string" && v.length <= max ? v : fail());

export function matchHead(raw: Record<string, unknown>): { id: string; name: string; date: string } {
  const id = str(raw.id, 32);
  if (!/^[a-z0-9]+$/.test(id)) fail();
  const name = str(raw.name, MATCH_NAME_MAX);
  const date = str(raw.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail();
  return { id, name, date };
}

export function parseResult(r: unknown): Result {
  if (!(RESULTS as readonly unknown[]).includes(r)) fail();
  return r as Result;
}

export function parseHist(v: unknown, total: number): number[] {
  const hist: number[] = [];
  if (v === undefined) return hist;
  if (!Array.isArray(v) || v.length > MAX_HIST) fail();
  for (const no of v as unknown[]) {
    if (typeof no !== "number" || !Number.isInteger(no) || no < 1 || no > total) fail();
    hist.push(no as number);
  }
  return hist;
}

function pairKeyFor(key: string, n: number): string {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(key) ?? fail();
  const i = Number(m[1]);
  const j = Number(m[2]);
  if (!(i < j && j < n) || key !== `${i}-${j}`) fail();
  return key;
}

export function sidePoints(v: unknown): SidePoints {
  if (!isRecord(v)) fail();
  const out: SidePoints = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (!(POINT_KINDS as readonly string[]).includes(k)) fail();
    const kind = k as PointKind;
    const cap = POINT_CAP[kind];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > cap) fail();
    if (n) out[kind] = n as number;
  }
  return out;
}

export function boutPoints(p: unknown): BoutPoints {
  if (!isRecord(p)) fail();
  const bp = p as Record<string, unknown>;
  return { A: sidePoints(bp.A ?? {}), B: sidePoints(bp.B ?? {}) };
}

function parseMatch(v: unknown): Match {
  if (!isRecord(v)) fail();
  const raw = v as Record<string, unknown>;
  const { id, name, date } = matchHead(raw);
  if (!Array.isArray(raw.names) || raw.names.length < MIN_PLAYERS || raw.names.length > MAX_PLAYERS) fail();
  const names = (raw.names as unknown[]).map((x) => str(x, PLAYER_NAME_MAX));
  const n = names.length;
  if (!isRecord(raw.res)) fail();
  const res: Record<string, Result> = {};
  for (const [k, r] of Object.entries(raw.res as Record<string, unknown>)) {
    res[pairKeyFor(k, n)] = parseResult(r);
  }
  const sc: Record<string, BoutPoints> = {};
  if (raw.sc !== undefined) {
    if (!isRecord(raw.sc)) fail();
    for (const [k, p] of Object.entries(raw.sc as Record<string, unknown>)) {
      sc[pairKeyFor(k, n)] = boutPoints(p);
    }
  }
  const hist = parseHist(raw.hist, totalBouts(n));
  return { id, name, date, names, res, sc, hist };
}

export function parseStateWith<M extends { id: string }>(raw: string | null, parseOne: (v: unknown) => M): LoadResult<M> {
  if (raw === null) return { status: "empty", state: { matches: [] } };
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) fail();
    const d = data as Record<string, unknown>;
    if (d.version !== STATE_VERSION) fail();
    if (!Array.isArray(d.matches) || d.matches.length > MAX_MATCHES) fail();
    const matches = (d.matches as unknown[]).map(parseOne);
    if (new Set(matches.map((m) => m.id)).size !== matches.length) fail();
    return { status: "ok", state: { matches } };
  } catch {
    return { status: "invalid" };
  }
}

export function parseState(raw: string | null): LoadResult {
  return parseStateWith(raw, parseMatch);
}

export function serializeState<M>(state: Store<M>): string {
  return JSON.stringify({ version: STATE_VERSION, matches: state.matches });
}

export interface SyncMarks {
  known: ReadonlySet<string>;
  dirty: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
}

export interface MergeResult<M = Match> {
  state: Store<M>;
  dropped: number;
}

export function mergeStates<M extends { id: string }>(disk: Store<M>, local: Store<M>, marks: SyncMarks): MergeResult<M> {
  const localById = new Map(local.matches.map((m) => [m.id, m]));
  const diskIds = new Set(disk.matches.map((m) => m.id));
  const kept: M[] = [];
  for (const m of disk.matches) {
    if (marks.deleted.has(m.id)) continue;
    const mine = marks.dirty.has(m.id) ? localById.get(m.id) : undefined;
    kept.push(mine ?? m);
  }
  const created = local.matches.filter(
    (m) => marks.dirty.has(m.id) && !diskIds.has(m.id) && !marks.known.has(m.id) && !marks.deleted.has(m.id),
  );
  const room = Math.max(0, MAX_MATCHES - kept.length);
  return { state: { matches: [...created.slice(0, room), ...kept] }, dropped: Math.max(0, created.length - room) };
}
