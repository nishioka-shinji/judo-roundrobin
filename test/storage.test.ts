import { describe, expect, it } from "vitest";
import { type Match, type State, MAX_HIST, MAX_MATCHES, MAX_PLAYERS, POINT_CAP, bouts, createMatch } from "../src/client/domain";
import { mergeStates, parseState, serializeState } from "../src/client/storage";

const NOW = new Date("2026-11-29T03:00:00Z");

const valid = () => {
  const m = createMatch({ id: "abc123", n: 3, name: "11月 部内試合", now: NOW });
  m.res["0-1"] = "Aw";
  m.sc["0-1"] = { A: { w: 1 }, B: { s: 2 } };
  m.hist.push(1);
  return { matches: [m] };
};

const withMatch = (patch: Record<string, unknown>): string => {
  const data = JSON.parse(serializeState(valid())) as { version: number; matches: Record<string, unknown>[] };
  data.matches[0] = { ...data.matches[0], ...patch };
  return JSON.stringify(data);
};

describe("localStorage schema", () => {
  it("treats a missing key as empty", () => {
    expect(parseState(null)).toEqual({ status: "empty", state: { matches: [] } });
  });

  it("round-trips a valid state", () => {
    const state = valid();
    expect(parseState(serializeState(state))).toEqual({ status: "ok", state });
  });

  it("accepts a match saved without optional sc and hist", () => {
    const r = parseState(withMatch({ sc: undefined, hist: undefined }));
    expect(r.status).toBe("ok");
  });

  it.each([
    ["not JSON", "{broken"],
    ["null", "null"],
    ["array", "[]"],
    ["missing version", JSON.stringify({ matches: [] })],
    ["other version", JSON.stringify({ version: 2, matches: [] })],
    ["matches not array", JSON.stringify({ version: 1, matches: {} })],
    ["match not object", JSON.stringify({ version: 1, matches: [1] })],
    ["bad id", withMatch({ id: "<img>" })],
    ["empty id", withMatch({ id: "" })],
    ["long name", withMatch({ name: "あ".repeat(41) })],
    ["bad date", withMatch({ date: "yesterday" })],
    ["too few players", withMatch({ names: ["A"] })],
    ["too many players", withMatch({ names: Array(11).fill("A") })],
    ["non-string player", withMatch({ names: ["A", 2, "C"] })],
    ["long player name", withMatch({ names: ["A", "い".repeat(21), "C"] })],
    ["unknown result", withMatch({ res: { "0-1": "Az" } })],
    ["reversed pair key", withMatch({ res: { "1-0": "Ao" } })],
    ["out of range pair", withMatch({ res: { "0-3": "Ao" } })],
    ["prototype key", withMatch({ res: JSON.parse('{"__proto__":"Ao"}') })],
    ["points over cap", withMatch({ sc: { "0-1": { A: { w: 3 }, B: {} } } })],
    ["negative points", withMatch({ sc: { "0-1": { A: { y: -1 }, B: {} } } })],
    ["unknown point", withMatch({ sc: { "0-1": { A: { k: 1 }, B: {} } } })],
    ["history out of range", withMatch({ hist: [4] })],
    ["history not array", withMatch({ hist: "1" })],
  ])("rejects broken data: %s", (_, raw) => {
    expect(parseState(raw)).toEqual({ status: "invalid" });
  });

  it("rejects duplicate match ids", () => {
    const s = valid();
    expect(parseState(serializeState({ matches: [s.matches[0]!, s.matches[0]!] }))).toEqual({ status: "invalid" });
  });
});

describe("limits", () => {
  it("accepts the largest state the app can create", () => {
    const matches: Match[] = Array.from({ length: MAX_MATCHES }, (_, x) => {
      const m = createMatch({ id: `m${x}`, n: MAX_PLAYERS, name: "あ".repeat(40), now: NOW });
      m.names = m.names.map(() => "い".repeat(20));
      for (const b of bouts(MAX_PLAYERS)) {
        m.res[`${b.i}-${b.j}`] = "Aw";
        m.sc[`${b.i}-${b.j}`] = { A: { ...POINT_CAP }, B: { ...POINT_CAP } };
      }
      m.hist = Array.from({ length: MAX_HIST }, (_, k) => (k % 45) + 1);
      return m;
    });
    expect(parseState(serializeState({ matches })).status).toBe("ok");
  });

  it("rejects data over the limits", () => {
    const m = createMatch({ id: "a1", n: 3, name: "", now: NOW });
    expect(parseState(serializeState({ matches: [{ ...m, hist: Array(MAX_HIST + 1).fill(1) }] })).status).toBe("invalid");
    expect(parseState(serializeState({ matches: [{ ...m, sc: { "0-1": { A: { y: POINT_CAP.y + 1 }, B: {} } } }] })).status).toBe("invalid");
    const many = Array.from({ length: MAX_MATCHES + 1 }, (_, i) => ({ ...m, id: `x${i}` }));
    expect(parseState(serializeState({ matches: many })).status).toBe("invalid");
  });
});

describe("merging with another tab", () => {
  const mk = (id: string, name = id): Match => createMatch({ id, n: 3, name, now: NOW });
  const st = (...ms: Match[]): State => ({ matches: ms });
  const ids = (s: State) => s.matches.map((m) => m.id);
  const marks = (o: { known?: string[]; dirty?: string[]; deleted?: string[] }) => ({
    known: new Set(o.known ?? []),
    dirty: new Set(o.dirty ?? []),
    deleted: new Set(o.deleted ?? []),
  });

  it("keeps a match another tab created while this tab saves its own change", () => {
    const local = st(mk("a", "edited here"), mk("b"));
    const disk = st(mk("c"), mk("a"), mk("b"));
    const r = mergeStates(disk, local, marks({ known: ["a", "b"], dirty: ["a"] }));
    expect(ids(r.state)).toEqual(["c", "a", "b"]);
    expect(r.state.matches[1]!.name).toBe("edited here");
  });

  it("does not bring back a match deleted in this tab", () => {
    const local = st(mk("b"));
    const disk = st(mk("a"), mk("b"));
    expect(ids(mergeStates(disk, local, marks({ known: ["a", "b"], deleted: ["a"] })).state)).toEqual(["b"]);
  });

  it("does not bring back a match another tab deleted, even if this tab edited it", () => {
    const local = st(mk("a", "stale edit"), mk("b"));
    const disk = st(mk("b"));
    expect(ids(mergeStates(disk, local, marks({ known: ["a", "b"], dirty: ["a"] })).state)).toEqual(["b"]);
  });

  it("adds a match created in this tab at the top", () => {
    const local = st(mk("new"), mk("a"));
    const disk = st(mk("x"), mk("a"));
    expect(ids(mergeStates(disk, local, marks({ known: ["a"], dirty: ["new"] })).state)).toEqual(["new", "x", "a"]);
  });

  it("takes edits from other tabs for matches this tab did not change", () => {
    const local = st(mk("a", "old"), mk("b", "mine"));
    const disk = st(mk("a", "theirs"), mk("b", "old"));
    const r = mergeStates(disk, local, marks({ known: ["a", "b"], dirty: ["b"] }));
    expect(r.state.matches.map((m) => m.name)).toEqual(["theirs", "mine"]);
  });

  it("does not exceed the match limit when two tabs create at once", () => {
    const disk = st(...Array.from({ length: MAX_MATCHES }, (_, i) => mk(`d${i}`)));
    const r = mergeStates(disk, st(mk("new")), marks({ dirty: ["new"] }));
    expect(r.state.matches).toHaveLength(MAX_MATCHES);
    expect(r.dropped).toBe(1);
    expect(parseState(serializeState(r.state)).status).toBe("ok");
  });
});
