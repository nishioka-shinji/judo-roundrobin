export type Side = "A" | "B";
export type WinKind = "o" | "w" | "y";
export type Result = `${Side}${WinKind}` | "x";
export type Mark = WinKind | "t" | "x";
export type PointKind = "w" | "y" | "s";
export type SidePoints = Partial<Record<PointKind, number>>;
export type BoutPoints = Record<Side, SidePoints>;

export interface Match {
  id: string;
  name: string;
  date: string;
  names: string[];
  res: Record<string, Result>;
  sc: Record<string, BoutPoints>;
  hist: number[];
}

export interface State {
  matches: Match[];
}

export interface Bout {
  i: number;
  j: number;
  no: number;
}

export interface StatRow {
  r: number;
  w: number;
  l: number;
  d: number;
  rank: number;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const PLAYER_NAME_MAX = 20;
export const MATCH_NAME_MAX = 40;
export const WIN_KINDS: readonly WinKind[] = ["o", "w", "y"];
export const WIN_LABEL: Record<WinKind, string> = { o: "一本勝", w: "優勢勝（技有）", y: "優勢勝（有効）" };
export const POINT_KINDS: readonly PointKind[] = ["w", "y", "s"];
export const POINT_LABEL: Record<PointKind, string> = { w: "技有", y: "有効", s: "指導" };
export const POINT_CAP: Record<PointKind, number> = { w: 2, y: 99, s: 3 };
export const MAX_MATCHES = 500;
export const MAX_HIST = 1000;
export const RESULTS: readonly Result[] = ["Ao", "Aw", "Ay", "Bo", "Bw", "By", "x"];

export const letter = (i: number): string => String.fromCharCode(65 + i);

export const pairKey = (r: number, c: number): string => `${Math.min(r, c)}-${Math.max(r, c)}`;

export const totalBouts = (n: number): number => (n * (n - 1)) / 2;

export const isWinMark = (v: Mark | "" | null): v is WinKind => v === "o" || v === "w" || v === "y";

export function cellMark(m: Match, r: number, c: number): Mark | "" | null {
  if (r === c) return null;
  const v = m.res[pairKey(r, c)];
  if (!v) return "";
  if (v === "x") return "x";
  const winner = v[0] === "A" ? Math.min(r, c) : Math.max(r, c);
  return r === winner ? (v[1] as WinKind) : "t";
}

export function boutOrder(n: number): Record<string, number> {
  const left: [number, number][] = [];
  const last: number[] = Array(n).fill(-9);
  const map: Record<string, number> = {};
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) left.push([i, j]);
  for (let no = 1; left.length; no++) {
    let bi = 0;
    let bs = -1e9;
    left.forEach(([i, j], x) => {
      const s = Math.min(no - last[i]!, no - last[j]!) * 100 + (no - last[i]!) + (no - last[j]!);
      if (s > bs) {
        bs = s;
        bi = x;
      }
    });
    const [i, j] = left.splice(bi, 1)[0]!;
    last[i] = last[j] = no;
    map[pairKey(i, j)] = no;
  }
  return map;
}

export function bouts(n: number): Bout[] {
  return Object.entries(boutOrder(n))
    .sort((a, b) => a[1] - b[1])
    .map(([k, no]) => {
      const [i, j] = k.split("-").map(Number) as [number, number];
      return { i, j, no };
    });
}

export function stats(m: Match): StatRow[] {
  const rows = m.names.map((_, r) => {
    let w = 0;
    let l = 0;
    let d = 0;
    m.names.forEach((_, c) => {
      const v = cellMark(m, r, c);
      if (isWinMark(v)) w++;
      else if (v === "t") l++;
      else if (v === "x") d++;
    });
    return { r, w, l, d, rank: 0 };
  });
  const sorted = [...rows].sort((a, b) => b.w - a.w || b.d - a.d || a.l - b.l);
  sorted.forEach((s, i) => {
    const prev = sorted[i - 1];
    s.rank = prev && prev.w === s.w && prev.d === s.d && prev.l === s.l ? prev.rank : i + 1;
  });
  return rows;
}

export const playedCount = (m: Match): number => Object.keys(m.res).length;

export const progressLabel = (m: Match): string => {
  const done = playedCount(m);
  const all = totalBouts(m.names.length);
  return done >= all ? "全試合終了" : `${done}/${all}試合済`;
};

export const playerName = (m: Match, i: number): string => m.names[i] || letter(i);

export function nextUnplayed(m: Match, after: number): number | undefined {
  const open = bouts(m.names.length).filter((b) => !m.res[pairKey(b.i, b.j)]);
  return (open.find((b) => b.no > after) ?? open[0])?.no;
}

export function winnerIndex(b: Bout, v: Result): number | null {
  if (v === "x") return null;
  return v[0] === "A" ? b.i : b.j;
}

export function sidePointsText(points: SidePoints | undefined): string {
  return POINT_KINDS.filter((k) => points?.[k])
    .map((k) => `${POINT_LABEL[k]}${points![k]}`)
    .join(" ");
}

export function resultText(m: Match): string {
  const st = stats(m);
  const rank = [...st]
    .sort((a, b) => a.rank - b.rank || a.r - b.r)
    .map((x) => `${x.rank}位 ${playerName(m, x.r)}（${x.w}勝${x.l}敗${x.d}分）`);
  const list = bouts(m.names.length).map((b) => {
    const k = pairKey(b.i, b.j);
    const v = m.res[k];
    const sc = m.sc[k];
    const r = !v ? "未入力" : v === "x" ? "引き分け" : `${playerName(m, winnerIndex(b, v)!)} の${WIN_LABEL[v[1] as WinKind]}`;
    const a = sidePointsText(sc?.A);
    const bb = sidePointsText(sc?.B);
    const pts = sc && (a || bb) ? `\n　（${playerName(m, b.i)}: ${a || "なし"} ／ ${playerName(m, b.j)}: ${bb || "なし"}）` : "";
    return `第${b.no}試合 ${playerName(m, b.i)} 対 ${playerName(m, b.j)}：${r}${pts}`;
  });
  return `${m.name}（${m.date}）\n\n【順位】\n${rank.join("\n")}\n\n【試合結果】\n${list.join("\n")}`;
}

const jst = (now: Date): Date => new Date(now.getTime() + 9 * 3600e3);

export const jstDate = (now: Date): string => jst(now).toISOString().slice(0, 10);

export const defaultMatchName = (now: Date): string => `${jst(now).getUTCMonth() + 1}月 部内試合`;

export function normalizeMatchName(value: string, now: Date): string {
  return value.trim().slice(0, MATCH_NAME_MAX) || defaultMatchName(now);
}

const stripPlayerName = (value: string): string => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();

export const isPlayerNameTooLong = (value: string): boolean => stripPlayerName(value).length > PLAYER_NAME_MAX;

export function normalizePlayerName(value: string): string {
  return stripPlayerName(value)
    .slice(0, PLAYER_NAME_MAX)
    .replace(/\p{Cs}/gu, "")
    .trim();
}

export function isValidPlayerCount(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS;
}

export const countForPicks = (n: number, picked: number): number => Math.max(n, picked);

export function matchNames(n: number, picked: readonly string[] = []): string[] {
  return Array.from({ length: n }, (_, i) => normalizePlayerName(picked[i] ?? "") || letter(i));
}

export function createMatch(opts: { id: string; n: number; name: string; now: Date; names?: readonly string[] }): Match {
  if (!isValidPlayerCount(opts.n)) throw new RangeError("invalid player count");
  if (opts.names && opts.names.length > opts.n) throw new RangeError("too many names");
  return {
    id: opts.id,
    name: normalizeMatchName(opts.name, opts.now),
    date: jstDate(opts.now),
    names: matchNames(opts.n, opts.names),
    res: {},
    sc: {},
    hist: [],
  };
}

export function adjustPoint(current: number | undefined, kind: PointKind, delta: 1 | -1): number {
  const cap = POINT_CAP[kind];
  return Math.min(cap, Math.max(0, (current ?? 0) + delta));
}

export function pushHistory(hist: number[], no: number): void {
  if (hist.at(-1) === no) return;
  hist.push(no);
  if (hist.length > MAX_HIST) hist.splice(0, hist.length - MAX_HIST);
}

export function popPrevious(hist: number[], current: number): number | undefined {
  while (hist.at(-1) === current) hist.pop();
  return hist.pop();
}
