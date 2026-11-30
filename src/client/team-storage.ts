import { type BoutPoints, type Result, type Side, PLAYER_NAME_MAX } from "./domain";
import { type LoadResult, boutPoints, fail, isRecord, matchHead, parseHist, parseResult, parseStateWith, str } from "./storage";
import { type TeamMatch, SIDES, TEAM_NAME_MAX, isTeamSize } from "./team-domain";

export const TEAM_STORAGE_KEY = "judo-team:v1";

function boutKeyFor(key: string, size: number): string {
  const m = /^\d{1,2}$/.exec(key) ?? fail();
  const no = Number(m[0]);
  if (no < 1 || no > size + 1 || key !== String(no)) fail();
  return key;
}

function sideRecord<T>(v: unknown, one: (x: unknown) => T): Record<Side, T> {
  if (!isRecord(v)) fail();
  const r = v as Record<string, unknown>;
  if (Object.keys(r).some((k) => !(SIDES as readonly string[]).includes(k))) fail();
  return { A: one(r.A), B: one(r.B) };
}

function parseTeamMatch(v: unknown): TeamMatch {
  if (!isRecord(v)) fail();
  const raw = v as Record<string, unknown>;
  const { id, name, date } = matchHead(raw);
  if (!isTeamSize(raw.size)) fail();
  const size = raw.size as TeamMatch["size"];
  const teams = sideRecord(raw.teams, (x) => str(x, TEAM_NAME_MAX));
  const names = sideRecord(raw.names, (x) => {
    if (!Array.isArray(x) || x.length !== size) fail();
    return (x as unknown[]).map((n) => str(n, PLAYER_NAME_MAX));
  });
  const rep: Partial<Record<Side, number>> = {};
  if (raw.rep !== undefined) {
    if (!isRecord(raw.rep)) fail();
    for (const [k, i] of Object.entries(raw.rep as Record<string, unknown>)) {
      if (!(SIDES as readonly string[]).includes(k)) fail();
      if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= size) fail();
      rep[k as Side] = i as number;
    }
  }
  if (!isRecord(raw.res)) fail();
  const res: Record<string, Result> = {};
  for (const [k, r] of Object.entries(raw.res as Record<string, unknown>)) {
    const key = boutKeyFor(k, size);
    const v = parseResult(r);
    if (v === "x" && key === String(size + 1)) fail();
    res[key] = v;
  }
  const sc: Record<string, BoutPoints> = {};
  if (raw.sc !== undefined) {
    if (!isRecord(raw.sc)) fail();
    for (const [k, p] of Object.entries(raw.sc as Record<string, unknown>)) sc[boutKeyFor(k, size)] = boutPoints(p);
  }
  const hist = parseHist(raw.hist, size + 1);
  return { id, name, date, size, teams, names, rep, res, sc, hist };
}

export function parseTeamState(raw: string | null): LoadResult<TeamMatch> {
  return parseStateWith(raw, parseTeamMatch);
}
