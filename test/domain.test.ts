import { describe, expect, it } from "vitest";
import {
  type Match,
  MAX_HIST,
  adjustPoint,
  popPrevious,
  progressLabel,
  pushHistory,
  bouts,
  cellMark,
  createMatch,
  defaultMatchName,
  jstDate,
  nextUnplayed,
  normalizeMatchName,
  normalizePlayerName,
  resultText,
  stats,
  totalBouts,
} from "../src/client/domain";

const NOW = new Date("2026-11-30T16:00:00Z");

const match = (n: number, patch: Partial<Match> = {}): Match => ({
  ...createMatch({ id: "m1", n, name: "", now: NOW }),
  ...patch,
});

const consecutive = (n: number): number => {
  const b = bouts(n);
  let count = 0;
  for (let k = 1; k < b.length; k++) {
    const p = b[k - 1]!;
    const c = b[k]!;
    if (p.i === c.i || p.i === c.j || p.j === c.i || p.j === c.j) count++;
  }
  return count;
};

describe("bout order", () => {
  it("covers every pair exactly once and numbers bouts 1..total", () => {
    for (let n = 2; n <= 10; n++) {
      const b = bouts(n);
      expect(b).toHaveLength(totalBouts(n));
      expect(b.map((x) => x.no)).toEqual(Array.from({ length: b.length }, (_, i) => i + 1));
      expect(new Set(b.map((x) => `${x.i}-${x.j}`)).size).toBe(b.length);
      expect(b.every((x) => x.i < x.j)).toBe(true);
    }
  });

  it("keeps the mock's greedy order", () => {
    expect(bouts(4).map((x) => `${x.i}-${x.j}`)).toEqual(["0-1", "2-3", "0-2", "1-3", "0-3", "1-2"]);
    expect(bouts(5).map((x) => `${x.i}-${x.j}`)).toEqual(["0-1", "2-3", "0-4", "1-2", "0-3", "1-4", "0-2", "1-3", "2-4", "3-4"]);
  });

  it("avoids back-to-back bouts for the same player", () => {
    expect(consecutive(6)).toBe(0);
    expect(consecutive(8)).toBe(0);
    expect(consecutive(9)).toBe(0);
    expect(consecutive(10)).toBe(0);
    expect(consecutive(5)).toBeLessThanOrEqual(1);
    expect(consecutive(7)).toBeLessThanOrEqual(1);
    for (let n = 4; n <= 10; n++) {
      const first = bouts(n).slice(0, Math.floor(n / 2));
      const players = first.flatMap((x) => [x.i, x.j]);
      expect(new Set(players).size).toBe(players.length);
    }
  });
});

describe("cell mark reverses the result for the other side", () => {
  it("shows the win kind for the winner and a triangle for the loser", () => {
    const m = match(3, { res: { "0-1": "Aw", "0-2": "By", "1-2": "x" } });
    expect(cellMark(m, 0, 1)).toBe("w");
    expect(cellMark(m, 1, 0)).toBe("t");
    expect(cellMark(m, 2, 0)).toBe("y");
    expect(cellMark(m, 0, 2)).toBe("t");
    expect(cellMark(m, 1, 2)).toBe("x");
    expect(cellMark(m, 2, 1)).toBe("x");
    expect(cellMark(m, 1, 1)).toBeNull();
    expect(cellMark(match(3), 0, 1)).toBe("");
  });
});

describe("ranking", () => {
  it("orders by wins, then draws, then fewer losses, with ties sharing a rank", () => {
    const m = match(4, {
      res: { "0-1": "Ao", "0-2": "x", "0-3": "Ao", "1-2": "Bw", "1-3": "x", "2-3": "Ay" },
    });
    const st = stats(m);
    expect(st.map(({ w, l, d }) => [w, l, d])).toEqual([
      [2, 0, 1],
      [0, 2, 1],
      [2, 0, 1],
      [0, 2, 1],
    ]);
    expect(st.map((s) => s.rank)).toEqual([1, 3, 1, 3]);
  });

  it("ranks more draws above fewer when wins are equal, then fewer losses", () => {
    const m = match(4, { res: { "0-1": "Ao", "2-3": "x", "0-2": "Bo", "1-3": "Ao" } });
    const st = stats(m);
    expect(st.map(({ w, l, d }) => [w, l, d])).toEqual([
      [1, 1, 0],
      [1, 1, 0],
      [1, 0, 1],
      [0, 1, 1],
    ]);
    expect(st.map((s) => s.rank)).toEqual([2, 2, 1, 4]);
    const m2 = match(3, { res: { "0-1": "x", "0-2": "x" } });
    expect(stats(m2).map((s) => s.rank)).toEqual([1, 2, 2]);
    const m3 = match(3, { res: { "0-1": "Ao" } });
    expect(stats(m3).map((s) => s.rank)).toEqual([1, 3, 2]);
  });
});

describe("next unplayed bout", () => {
  it("returns the first open bout after the given number, wrapping around", () => {
    const m = match(4);
    expect(nextUnplayed(m, 0)).toBe(1);
    m.res["0-1"] = "Ao";
    m.res["0-2"] = "Bo";
    expect(nextUnplayed(m, 0)).toBe(2);
    expect(nextUnplayed(m, 2)).toBe(4);
    m.res["2-3"] = "x";
    m.res["1-3"] = "x";
    m.res["0-3"] = "x";
    expect(nextUnplayed(m, 6)).toBe(6);
    m.res["1-2"] = "Aw";
    expect(nextUnplayed(m, 6)).toBeUndefined();
    const w = match(4, { res: { "1-2": "Ao" } });
    expect(nextUnplayed(w, 6)).toBe(1);
  });
});

describe("result text", () => {
  it("matches the mock's resultText layout", () => {
    const m = match(3, {
      name: "11月 部内試合",
      date: "2026-11-29",
      names: ["たろう", "", "じろう"],
      res: { "0-1": "Aw", "1-2": "x" },
      sc: { "0-1": { A: { w: 1, s: 1 }, B: { s: 2 } }, "0-2": { A: {}, B: {} } },
    });
    expect(resultText(m)).toBe(
      [
        "11月 部内試合（2026-11-29）",
        "",
        "【順位】",
        "1位 たろう（1勝0敗0分）",
        "2位 じろう（0勝0敗1分）",
        "3位 B（0勝1敗1分）",
        "",
        "【試合結果】",
        "第1試合 たろう 対 B：たろう の優勢勝（技有）",
        "　（たろう: 技有1 指導1 ／ B: 指導2）",
        "第2試合 たろう 対 じろう：未入力",
        "第3試合 B 対 じろう：引き分け",
      ].join("\n"),
    );
  });
});

describe("input normalisation", () => {
  it("defaults the match name to the JST month", () => {
    expect(defaultMatchName(NOW)).toBe("12月 部内試合");
    expect(jstDate(NOW)).toBe("2026-12-01");
    expect(normalizeMatchName("   ", NOW)).toBe("12月 部内試合");
    expect(normalizeMatchName(" 春の試合 ", NOW)).toBe("春の試合");
    expect(normalizeMatchName("あ".repeat(50), NOW)).toHaveLength(40);
  });

  it("falls back to letters for empty player names", () => {
    const m = createMatch({ id: "x1", n: 3, name: "", now: NOW });
    expect(m.names).toEqual(["A", "B", "C"]);
    m.names[1] = normalizePlayerName("   ");
    expect(resultText(m)).toContain("第1試合 A 対 B：未入力");
    expect(normalizePlayerName("い".repeat(30))).toHaveLength(20);
  });

  it("rejects invalid player counts", () => {
    expect(() => createMatch({ id: "x", n: 1, name: "", now: NOW })).toThrow(RangeError);
    expect(() => createMatch({ id: "x", n: 11, name: "", now: NOW })).toThrow(RangeError);
  });

  it("caps point counters", () => {
    expect(adjustPoint(2, "w", 1)).toBe(2);
    expect(adjustPoint(3, "s", 1)).toBe(3);
    expect(adjustPoint(9, "y", 1)).toBe(10);
    expect(adjustPoint(0, "y", -1)).toBe(0);
    expect(adjustPoint(undefined, "w", 1)).toBe(1);
    expect(adjustPoint(99, "y", 1)).toBe(99);
  });
});

describe("bout history", () => {
  it("does not push the same bout twice in a row and keeps the newest entries", () => {
    const h: number[] = [];
    pushHistory(h, 1);
    pushHistory(h, 1);
    pushHistory(h, 2);
    expect(h).toEqual([1, 2]);
    const long = Array.from({ length: MAX_HIST }, (_, i) => (i % 3) + 1);
    pushHistory(long, 9);
    expect(long).toHaveLength(MAX_HIST);
    expect(long.at(-1)).toBe(9);
  });

  it("goes back past entries for the bout on screen", () => {
    const h = [1, 2, 3];
    expect(popPrevious(h, 3)).toBe(2);
    expect(h).toEqual([1]);
    expect(popPrevious([1, 2], 3)).toBe(2);
    expect(popPrevious([], 1)).toBeUndefined();
  });
});

describe("progressLabel", () => {
  it("shows the count until every bout is played, then 全試合終了", () => {
    const m = createMatch({ id: "x", n: 3, name: "", now: new Date("2026-11-29T00:00:00Z") });
    expect(progressLabel(m)).toBe("0/3試合済");
    m.res["0-1"] = "Ao";
    expect(progressLabel(m)).toBe("1/3試合済");
    m.res["0-2"] = "Bw";
    m.res["1-2"] = "x";
    expect(progressLabel(m)).toBe("全試合終了");
  });
});
