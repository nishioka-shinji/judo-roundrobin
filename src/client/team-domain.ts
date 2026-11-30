import {
  type BoutPoints,
  type Mark,
  type Result,
  type Side,
  type WinKind,
  MATCH_NAME_MAX,
  PLAYER_NAME_MAX,
  WIN_LABEL,
  jstDate,
  letter,
  sidePointsText,
} from "./domain";

export const TEAM_SIZES = [3, 5, 7] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];
export const DEFAULT_TEAM_SIZE: TeamSize = 5;
export const TEAM_NAME_MAX = 20;
export const SIDES: readonly Side[] = ["A", "B"];
export const DEFAULT_TEAM_NAME: Record<Side, string> = { A: "赤", B: "白" };
export const REP_LABEL = "代表戦";
export const POSITIONS: Record<TeamSize, readonly string[]> = {
  3: ["先鋒", "中堅", "大将"],
  5: ["先鋒", "次鋒", "中堅", "副将", "大将"],
  7: ["先鋒", "次鋒", "五将", "中堅", "三将", "副将", "大将"],
};

export interface TeamMatch {
  id: string;
  name: string;
  date: string;
  size: TeamSize;
  teams: Record<Side, string>;
  names: Record<Side, string[]>;
  rep: Partial<Record<Side, number>>;
  res: Record<string, Result>;
  sc: Record<string, BoutPoints>;
  hist: number[];
}

export type TeamOutcome =
  | { kind: "progress" }
  | { kind: "win"; side: Side; byRep: boolean }
  | { kind: "waitRep" }
  | { kind: "draw" };

export const isTeamSize = (n: unknown): n is TeamSize => (TEAM_SIZES as readonly unknown[]).includes(n);

export const repNo = (m: TeamMatch): number => m.size + 1;

export const mainNos = (m: TeamMatch): number[] => Array.from({ length: m.size }, (_, i) => i + 1);

export const boutKey = (no: number): string => String(no);

export const boutLabel = (m: TeamMatch, no: number): string => (no === repNo(m) ? REP_LABEL : (POSITIONS[m.size][no - 1] ?? ""));

export const teamName = (m: TeamMatch, s: Side): string => m.teams[s] || DEFAULT_TEAM_NAME[s];

export const defaultPlayerName = (size: number, s: Side, i: number): string => letter(s === "A" ? i : size + i);

export const teamPlayerName = (m: TeamMatch, s: Side, i: number): string => m.names[s][i] || defaultPlayerName(m.size, s, i);

export function repPlayerName(m: TeamMatch, s: Side): string {
  const i = m.rep[s];
  return i === undefined ? `${teamName(m, s)}の代表` : teamPlayerName(m, s, i);
}

export function boutPlayers(m: TeamMatch, no: number): [string, string] {
  if (no === repNo(m)) return [repPlayerName(m, "A"), repPlayerName(m, "B")];
  return [teamPlayerName(m, "A", no - 1), teamPlayerName(m, "B", no - 1)];
}

export function teamWins(m: TeamMatch): Record<Side, number> {
  const w: Record<Side, number> = { A: 0, B: 0 };
  for (const no of mainNos(m)) {
    const v = m.res[boutKey(no)];
    if (v && v !== "x") w[v[0] as Side]++;
  }
  return w;
}

export const mainPlayed = (m: TeamMatch): number => mainNos(m).filter((no) => m.res[boutKey(no)]).length;

export const mainDone = (m: TeamMatch): boolean => mainPlayed(m) === m.size;

export function needsRep(m: TeamMatch): boolean {
  if (!mainDone(m)) return false;
  const w = teamWins(m);
  return w.A === w.B;
}

export const activeNos = (m: TeamMatch): number[] => (needsRep(m) ? [...mainNos(m), repNo(m)] : mainNos(m));

export const teamTotal = (m: TeamMatch): number => activeNos(m).length;

export const teamPlayed = (m: TeamMatch): number => activeNos(m).filter((no) => m.res[boutKey(no)]).length;

export function teamOutcome(m: TeamMatch): TeamOutcome {
  if (!mainDone(m)) return { kind: "progress" };
  const w = teamWins(m);
  if (w.A !== w.B) return { kind: "win", side: w.A > w.B ? "A" : "B", byRep: false };
  const r = m.res[boutKey(repNo(m))];
  if (!r) return { kind: "waitRep" };
  if (r === "x") return { kind: "draw" };
  return { kind: "win", side: r[0] as Side, byRep: true };
}

export function outcomeText(m: TeamMatch): string {
  const o = teamOutcome(m);
  if (o.kind === "progress") return `${mainPlayed(m)}/${m.size}試合済`;
  if (o.kind === "waitRep") return "引き分け（代表戦待ち）";
  if (o.kind === "draw") return "引き分け";
  return `${o.byRep ? "代表戦で" : ""}${teamName(m, o.side)}の勝ち`;
}

export const teamProgressLabel = (m: TeamMatch): string =>
  teamPlayed(m) >= teamTotal(m) ? "全試合終了" : `${teamPlayed(m)}/${teamTotal(m)}試合済`;

export const KIND_LABEL: Record<WinKind | "x", string> = { o: "一本", w: "技あり", y: "有効", x: "引分" };

export function boutKindLabel(m: TeamMatch, no: number): string {
  const v = m.res[boutKey(no)];
  if (!v) return "";
  return v === "x" ? KIND_LABEL.x : KIND_LABEL[v[1] as WinKind];
}

export function teamNextUnplayed(m: TeamMatch, after: number): number | undefined {
  const open = activeNos(m).filter((no) => !m.res[boutKey(no)]);
  return open.find((no) => no > after) ?? open[0];
}

export function teamCellMark(m: TeamMatch, no: number, s: Side): Mark | "" {
  const v = m.res[boutKey(no)];
  if (!v) return "";
  if (v === "x") return "x";
  return v[0] === s ? (v[1] as WinKind) : "t";
}

export function boutResultText(m: TeamMatch, no: number): string {
  const v = m.res[boutKey(no)];
  if (!v) return "未入力";
  if (v === "x") return "引き分け";
  const [a, b] = boutPlayers(m, no);
  return `${v[0] === "A" ? a : b} の${WIN_LABEL[v[1] as WinKind]}勝ち`;
}

export function teamResultText(m: TeamMatch): string {
  const w = teamWins(m);
  const head = `${teamName(m, "A")} ${w.A}勝 − ${teamName(m, "B")} ${w.B}勝：${outcomeText(m)}`;
  const list = activeNos(m).map((no) => {
    const [a, b] = boutPlayers(m, no);
    const sc = m.sc[boutKey(no)];
    const pa = sidePointsText(sc?.A);
    const pb = sidePointsText(sc?.B);
    const pts = sc && (pa || pb) ? `\n　（${a}: ${pa || "なし"} ／ ${b}: ${pb || "なし"}）` : "";
    return `${boutLabel(m, no)} ${a}（${teamName(m, "A")}） 対 ${b}（${teamName(m, "B")}）：${boutResultText(m, no)}${pts}`;
  });
  return `${m.name}（${m.date}）\n\n【結果】\n${head}\n\n【試合結果】\n${list.join("\n")}`;
}

const jstMonth = (now: Date): number => new Date(now.getTime() + 9 * 3600e3).getUTCMonth() + 1;

export const defaultTeamMatchName = (now: Date): string => `${jstMonth(now)}月 団体戦`;

export function normalizeTeamMatchName(value: string, now: Date): string {
  return value.trim().slice(0, MATCH_NAME_MAX) || defaultTeamMatchName(now);
}

export function normalizeTeamName(value: string): string {
  return value.trim().slice(0, TEAM_NAME_MAX);
}

export function normalizeTeamPlayerName(value: string): string {
  return value.trim().slice(0, PLAYER_NAME_MAX);
}

export function createTeamMatch(opts: { id: string; size: number; name: string; now: Date }): TeamMatch {
  if (!isTeamSize(opts.size)) throw new RangeError("invalid team size");
  const size = opts.size;
  return {
    id: opts.id,
    name: normalizeTeamMatchName(opts.name, opts.now),
    date: jstDate(opts.now),
    size,
    teams: { ...DEFAULT_TEAM_NAME },
    names: {
      A: Array.from({ length: size }, (_, i) => defaultPlayerName(size, "A", i)),
      B: Array.from({ length: size }, (_, i) => defaultPlayerName(size, "B", i)),
    },
    rep: {},
    res: {},
    sc: {},
    hist: [],
  };
}
