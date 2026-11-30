import { describe, expect, it } from "vitest";
import { MAX_HIST, MAX_MATCHES, POINT_CAP, type Result } from "../src/client/domain";
import { STORAGE_KEY, mergeStates, parseState, serializeState } from "../src/client/storage";
import {
  type TeamMatch,
  POSITIONS,
  TEAM_SIZES,
  activeNos,
  boutLabel,
  boutPlayers,
  createTeamMatch,
  needsRep,
  normalizeTeamName,
  outcomeText,
  repNo,
  teamCellMark,
  teamNextUnplayed,
  teamOutcome,
  teamPlayed,
  teamProgressLabel,
  teamResultText,
  teamTotal,
  teamWins,
} from "../src/client/team-domain";
import { TEAM_STORAGE_KEY, parseTeamState } from "../src/client/team-storage";

const NOW = new Date("2026-11-30T03:00:00Z");

const team = (size: number, res: Record<string, Result> = {}): TeamMatch => ({
  ...createTeamMatch({ id: "t1", size, name: "", now: NOW }),
  res,
});

describe("team match creation", () => {
  it("names positions for 3, 5 and 7 players", () => {
    expect(POSITIONS[3]).toEqual(["先鋒", "中堅", "大将"]);
    expect(POSITIONS[5]).toEqual(["先鋒", "次鋒", "中堅", "副将", "大将"]);
    expect(POSITIONS[7]).toEqual(["先鋒", "次鋒", "五将", "中堅", "三将", "副将", "大将"]);
  });

  it("gives red A.. and white the following letters", () => {
    const m = team(5);
    expect(m.teams).toEqual({ A: "赤", B: "白" });
    expect(m.names.A).toEqual(["A", "B", "C", "D", "E"]);
    expect(m.names.B).toEqual(["F", "G", "H", "I", "J"]);
    expect(team(7).names.B.at(-1)).toBe("N");
    expect(team(3).names.B).toEqual(["D", "E", "F"]);
  });

  it("rejects sizes other than 3, 5 and 7", () => {
    for (const n of [1, 2, 4, 6, 8, 5.5]) expect(() => createTeamMatch({ id: "x", size: n, name: "", now: NOW })).toThrow(RangeError);
    for (const n of TEAM_SIZES) expect(team(n).size).toBe(n);
  });

  it("normalizes names", () => {
    expect(team(5).name).toBe("11月 部内試合");
    expect(createTeamMatch({ id: "x", size: 3, name: " 錬成会 ", now: NOW }).name).toBe("錬成会");
    expect(normalizeTeamName(` ${"あ".repeat(25)} `)).toBe("あ".repeat(20));
  });

  it("labels bouts by position and the representative bout", () => {
    const m = team(5);
    expect(boutLabel(m, 1)).toBe("先鋒");
    expect(boutLabel(m, 5)).toBe("大将");
    expect(boutLabel(m, repNo(m))).toBe("代表戦");
    expect(boutPlayers(m, 2)).toEqual(["B", "G"]);
    expect(boutPlayers(m, repNo(m))).toEqual(["赤の代表", "白の代表"]);
    m.rep = { A: 2 };
    m.names.A[2] = "山田";
    m.teams.B = "";
    expect(boutPlayers(m, repNo(m))).toEqual(["山田", "白の代表"]);
  });
});

describe("team result", () => {
  it("is in progress until every main bout is entered", () => {
    const m = team(3, { "1": "Ao", "2": "Bw" });
    expect(teamOutcome(m)).toEqual({ kind: "progress" });
    expect(outcomeText(m)).toBe("2/3試合済");
    expect(teamWins(m)).toEqual({ A: 1, B: 1 });
    expect(needsRep(m)).toBe(false);
    expect(teamNextUnplayed(m, 0)).toBe(3);
  });

  it("goes to the team with more wins, draws not counted", () => {
    const m = team(3, { "1": "Ao", "2": "x", "3": "By" });
    expect(teamWins(m)).toEqual({ A: 1, B: 1 });
    expect(needsRep(m)).toBe(true);
    const m2 = team(3, { "1": "Ao", "2": "x", "3": "x" });
    expect(teamOutcome(m2)).toEqual({ kind: "win", side: "A", byRep: false });
    expect(outcomeText(m2)).toBe("赤の勝ち");
    expect(teamTotal(m2)).toBe(3);
    expect(teamNextUnplayed(m2, 0)).toBeUndefined();
  });

  it("waits for the representative bout on equal wins and then decides by it", () => {
    const m = team(3, { "1": "Ao", "2": "Bo", "3": "x" });
    expect(teamOutcome(m)).toEqual({ kind: "waitRep" });
    expect(outcomeText(m)).toBe("引き分け（代表戦待ち）");
    expect(activeNos(m)).toEqual([1, 2, 3, 4]);
    expect(teamTotal(m)).toBe(4);
    expect(teamPlayed(m)).toBe(3);
    expect(teamNextUnplayed(m, 3)).toBe(4);
    m.res["4"] = "Bw";
    expect(teamOutcome(m)).toEqual({ kind: "win", side: "B", byRep: true });
    expect(outcomeText(m)).toBe("代表戦で白の勝ち");
    m.res["4"] = "x";
    expect(teamOutcome(m)).toEqual({ kind: "waitRep" });
  });

  it("finds the next bout to enter", () => {
    const m = team(5, { "2": "Ao", "4": "Bo" });
    expect(teamNextUnplayed(m, 0)).toBe(1);
    expect(teamNextUnplayed(m, 1)).toBe(3);
    expect(teamNextUnplayed(m, 3)).toBe(5);
    m.res["1"] = "Ao";
    m.res["3"] = "Bw";
    expect(teamNextUnplayed(m, 3)).toBe(5);
    m.res["5"] = "x";
    expect(teamNextUnplayed(m, 5)).toBe(6);
    expect(teamNextUnplayed(m, 0)).toBe(6);
    m.res["6"] = "Ay";
    expect(teamNextUnplayed(m, 0)).toBeUndefined();
    m.res["5"] = "Ao";
    expect(teamNextUnplayed(m, 0)).toBeUndefined();
  });

  it("ignores a representative result when the wins are no longer equal", () => {
    const m = team(3, { "1": "Ao", "2": "Bo", "3": "Ay", "4": "Bo" });
    expect(needsRep(m)).toBe(false);
    expect(teamOutcome(m)).toEqual({ kind: "win", side: "A", byRep: false });
    expect(teamPlayed(m)).toBe(3);
    expect(teamTotal(m)).toBe(3);
  });

  it("labels progress", () => {
    const m = team(3, { "1": "Ao", "2": "Bw" });
    expect(teamProgressLabel(m)).toBe("2/3試合済");
    m.res["3"] = "Ay";
    expect(teamProgressLabel(m)).toBe("全試合終了");
    m.res["3"] = "x";
    expect(teamProgressLabel(m)).toBe("3/4試合済");
    m.res["4"] = "Aw";
    expect(teamProgressLabel(m)).toBe("全試合終了");
  });

  it("marks cells like the round-robin table", () => {
    const m = team(3, { "1": "Aw", "2": "x" });
    expect(teamCellMark(m, 1, "A")).toBe("w");
    expect(teamCellMark(m, 1, "B")).toBe("t");
    expect(teamCellMark(m, 2, "A")).toBe("x");
    expect(teamCellMark(m, 2, "B")).toBe("x");
    expect(teamCellMark(m, 3, "A")).toBe("");
  });

  it("writes a result text with wins, outcome and each bout", () => {
    const m = team(3, { "1": "Ao", "2": "Bw", "3": "x", "4": "Ay" });
    m.name = "錬成会";
    m.teams = { A: "東", B: "西" };
    m.sc["2"] = { A: { s: 1 }, B: { w: 1 } };
    m.rep = { A: 0 };
    expect(teamResultText(m)).toBe(
      [
        "錬成会（2026-11-30）",
        "",
        "【結果】",
        "東 1勝 − 西 1勝：代表戦で東の勝ち",
        "",
        "【試合結果】",
        "先鋒 A（東） 対 D（西）：A の一本勝ち",
        "中堅 B（東） 対 E（西）：E の技あり勝ち",
        "　（B: 指導1 ／ E: 技あり1）",
        "大将 C（東） 対 F（西）：引き分け",
        "代表戦 A（東） 対 西の代表（西）：A の有効勝ち",
      ].join("\n"),
    );
  });

  it("leaves unplayed bouts and the representative bout out until needed", () => {
    const text = teamResultText(team(3, { "1": "Ao" }));
    expect(text).toContain("赤 1勝 − 白 0勝：1/3試合済");
    expect(text).toContain("大将 C（赤） 対 F（白）：未入力");
    expect(text).not.toContain("代表戦");
  });
});

describe("team storage", () => {
  const valid = () => {
    const m = createTeamMatch({ id: "abc123", size: 5, name: "11月 団体戦", now: NOW });
    m.res["1"] = "Aw";
    m.res["6"] = "Bo";
    m.sc["1"] = { A: { w: 1 }, B: { s: 2 } };
    m.rep = { A: 4, B: 0 };
    m.hist.push(1, 6);
    return { matches: [m] };
  };

  const withMatch = (patch: Record<string, unknown>): string => {
    const data = JSON.parse(serializeState(valid())) as { version: number; matches: Record<string, unknown>[] };
    data.matches[0] = { ...data.matches[0], ...patch };
    return JSON.stringify(data);
  };

  it("uses its own key", () => {
    expect(TEAM_STORAGE_KEY).toBe("judo-team:v1");
    expect(TEAM_STORAGE_KEY).not.toBe(STORAGE_KEY);
  });

  it("round-trips a valid state and treats a missing key as empty", () => {
    const state = valid();
    expect(parseTeamState(serializeState(state))).toEqual({ status: "ok", state });
    expect(parseTeamState(null)).toEqual({ status: "empty", state: { matches: [] } });
  });

  it("accepts draws in main bouts", () => {
    expect(parseTeamState(withMatch({ res: { "1": "x", "5": "x", "6": "Bo" } })).status).toBe("ok");
  });

  it("accepts a match saved without optional sc, hist and rep", () => {
    expect(parseTeamState(withMatch({ sc: undefined, hist: undefined, rep: undefined })).status).toBe("ok");
  });

  it("does not read round-robin data as team data or the other way round", () => {
    expect(parseTeamState(serializeState({ matches: [createTeamMatch({ id: "a", size: 3, name: "", now: NOW })] })).status).toBe("ok");
    expect(parseState(serializeState(valid())).status).toBe("invalid");
  });

  it.each([
    ["not JSON", "{broken"],
    ["other version", JSON.stringify({ version: 2, matches: [] })],
    ["bad id", withMatch({ id: "<img>" })],
    ["long name", withMatch({ name: "あ".repeat(41) })],
    ["bad date", withMatch({ date: "yesterday" })],
    ["size 4", withMatch({ size: 4 })],
    ["size as string", withMatch({ size: "5" })],
    ["teams missing", withMatch({ teams: undefined })],
    ["long team name", withMatch({ teams: { A: "あ".repeat(21), B: "白" } })],
    ["extra team", withMatch({ teams: { A: "赤", B: "白", C: "青" } })],
    ["names of wrong length", withMatch({ names: { A: ["A"], B: ["F", "G", "H", "I", "J"] } })],
    ["non-string player", withMatch({ names: { A: ["A", 1, "C", "D", "E"], B: ["F", "G", "H", "I", "J"] } })],
    ["long player name", withMatch({ names: { A: ["い".repeat(21), "B", "C", "D", "E"], B: ["F", "G", "H", "I", "J"] } })],
    ["rep out of range", withMatch({ rep: { A: 5 } })],
    ["rep unknown side", withMatch({ rep: { C: 0 } })],
    ["unknown result", withMatch({ res: { "1": "Az" } })],
    ["bout 0", withMatch({ res: { "0": "Ao" } })],
    ["bout past representative", withMatch({ res: { "7": "Ao" } })],
    ["padded bout key", withMatch({ res: { "01": "Ao" } })],
    ["pair key", withMatch({ res: { "0-1": "Ao" } })],
    ["prototype key", withMatch({ res: JSON.parse('{"__proto__":"Ao"}') })],
    ["points over cap", withMatch({ sc: { "1": { A: { w: 3 }, B: {} } } })],
    ["history out of range", withMatch({ hist: [7] })],
    ["history too long", withMatch({ hist: Array(MAX_HIST + 1).fill(1) })],
    ["rep negative", withMatch({ rep: { A: -1 } })],
    ["rep fraction", withMatch({ rep: { A: 1.5 } })],
    ["rep string", withMatch({ rep: { A: "0" } })],
    ["rep array", withMatch({ rep: [] })],
    ["extra names side", withMatch({ names: { A: ["A", "B", "C", "D", "E"], B: ["F", "G", "H", "I", "J"], C: ["K", "L", "M", "N", "O"] } })],
    ["non-string team name", withMatch({ teams: { A: 1, B: "白" } })],
    ["draw in the representative bout", withMatch({ res: { "1": "Aw", "6": "x" } })],
  ])("rejects broken data: %s", (_, raw) => {
    expect(parseTeamState(raw)).toEqual({ status: "invalid" });
  });

  it("accepts the largest state the app can create and rejects one more match", () => {
    const matches = Array.from({ length: MAX_MATCHES }, (_, x) => {
      const m = createTeamMatch({ id: `m${x}`, size: 7, name: "あ".repeat(40), now: NOW });
      m.teams = { A: "あ".repeat(20), B: "い".repeat(20) };
      m.names = { A: m.names.A.map(() => "う".repeat(20)), B: m.names.B.map(() => "え".repeat(20)) };
      for (let no = 1; no <= 8; no++) {
        m.res[String(no)] = "Bo";
        m.sc[String(no)] = { A: { ...POINT_CAP }, B: { ...POINT_CAP } };
      }
      m.rep = { A: 6, B: 6 };
      m.hist = Array.from({ length: MAX_HIST }, (_, k) => (k % 8) + 1);
      return m;
    });
    expect(parseTeamState(serializeState({ matches })).status).toBe("ok");
    const over = [...matches, { ...matches[0]!, id: "extra" }];
    expect(parseTeamState(serializeState({ matches: over })).status).toBe("invalid");
  });

  it("merges team matches with another tab like round-robin matches", () => {
    const mk = (id: string, name = id) => createTeamMatch({ id, size: 3, name, now: NOW });
    const local = { matches: [mk("a", "edited here"), mk("b")] };
    const disk = { matches: [mk("c"), mk("a"), mk("b")] };
    const r = mergeStates(disk, local, { known: new Set(["a", "b"]), dirty: new Set(["a"]), deleted: new Set<string>() });
    expect(r.state.matches.map((m) => m.id)).toEqual(["c", "a", "b"]);
    expect(r.state.matches[1]!.name).toBe("edited here");
  });
});
