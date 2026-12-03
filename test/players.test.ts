import { describe, expect, it } from "vitest";
import { MAX_PLAYERS, PLAYER_NAME_MAX, createMatch, matchNames, normalizePlayerName } from "../src/client/domain";
import {
  type Player,
  type Roster,
  MAX_ROSTER,
  addPlayer,
  addPlayers,
  addPlayersMessage,
  checkNewName,
  checkRename,
  isSortedByName,
  livePicks,
  matchesName,
  movePlayer,
  pickedNames,
  renamePlayer,
  rosterNamesText,
  sortPlayersByName,
  sortedByName,
  splitNameLines,
  suggestNames,
  togglePick,
  unpickedPlayers,
} from "../src/client/players-domain";
import {
  PLAYERS_STORAGE_KEY,
  mergeRosters,
  parseRoster,
  readRosterNames,
  readRosterPlayers,
  rosterCache,
  serializeRoster,
} from "../src/client/players-storage";
import { PLAYERS_PATH } from "../src/client/route";
import { STORAGE_KEY, parseState, serializeState } from "../src/client/storage";
import { createTeamMatch, normalizeTeamPlayerName } from "../src/client/team-domain";
import { TEAM_STORAGE_KEY, parseTeamState } from "../src/client/team-storage";

const p = (id: string, name = id): Player => ({ id, name });
const roster = (...players: Player[]): Roster => ({ players });
const names = (r: Roster) => r.players.map((x) => x.name);
const ids = (r: Roster) => r.players.map((x) => x.id);

describe("roster names", () => {
  it("uses its own storage key and path", () => {
    expect(PLAYERS_STORAGE_KEY).toBe("judo-players:v1");
    expect(new Set([PLAYERS_STORAGE_KEY, STORAGE_KEY, TEAM_STORAGE_KEY]).size).toBe(3);
    expect(PLAYERS_PATH).toBe("/players");
  });

  it("normalizes like the player names of a match", () => {
    const r = roster();
    expect(addPlayer(r, "a", "  山田 太郎  ")).toEqual({ ok: true, name: "山田 太郎" });
    expect(addPlayer(r, "b", "あ".repeat(PLAYER_NAME_MAX + 5))).toEqual({ ok: true, name: "あ".repeat(PLAYER_NAME_MAX) });
    expect(names(r)).toEqual(["山田 太郎", "あ".repeat(PLAYER_NAME_MAX)]);
  });

  it("rejects empty names", () => {
    expect(checkNewName(roster(), "   ")).toEqual({ ok: false, error: "empty" });
    expect(checkRename(roster(p("a", "山田")), "a", "")).toEqual({ ok: false, error: "empty" });
  });

  it("rejects a name that is the same after normalizing", () => {
    const r = roster(p("a", "山田"), p("b", "佐藤"));
    expect(checkNewName(r, " 山田 ")).toEqual({ ok: false, error: "duplicate" });
    expect(addPlayer(r, "c", "山田")).toEqual({ ok: false, error: "duplicate" });
    expect(ids(r)).toEqual(["a", "b"]);
    expect(checkRename(r, "b", "山田 ")).toEqual({ ok: false, error: "duplicate" });
    expect(renamePlayer(r, "a", " 山田")).toEqual({ ok: true, name: "山田" });
    expect(renamePlayer(r, "b", "鈴木")).toEqual({ ok: true, name: "鈴木" });
    expect(names(r)).toEqual(["山田", "鈴木"]);
  });

  it("stops adding at the limit", () => {
    const r = roster(...Array.from({ length: MAX_ROSTER }, (_, i) => p(`p${i}`)));
    expect(checkNewName(r, "新人")).toEqual({ ok: false, error: "full" });
    expect(addPlayer(r, "x", "新人").ok).toBe(false);
    expect(r.players).toHaveLength(MAX_ROSTER);
  });

  it("moves a player up and down within the list", () => {
    const r = roster(p("a"), p("b"), p("c"));
    expect(movePlayer(r, "c", -1)).toBe(true);
    expect(ids(r)).toEqual(["a", "c", "b"]);
    expect(movePlayer(r, "a", -1)).toBe(false);
    expect(movePlayer(r, "b", 1)).toBe(false);
    expect(movePlayer(r, "a", 1)).toBe(true);
    expect(ids(r)).toEqual(["c", "a", "b"]);
    expect(movePlayer(r, "zz", 1)).toBe(false);
  });
});

describe("sorting by name", () => {
  it("sorts in ascending and descending order", () => {
    const r = roster(p("c", "うえだ"), p("a", "あおき"), p("b", "いとう"));
    expect(sortPlayersByName(r, "asc")).toBe(true);
    expect(names(r)).toEqual(["あおき", "いとう", "うえだ"]);
    expect(sortPlayersByName(r, "desc")).toBe(true);
    expect(names(r)).toEqual(["うえだ", "いとう", "あおき"]);
    expect(ids(r)).toEqual(["c", "b", "a"]);
  });

  it("orders mixed scripts with the Japanese collator", () => {
    const r = roster(...["山田", "やまだ", "Bob", "阿部", "alice", "アベ", "かとう"].map((n, i) => p(`p${i}`, n)));
    sortPlayersByName(r, "asc");
    expect(names(r)).toEqual(["alice", "Bob", "アベ", "かとう", "やまだ", "阿部", "山田"]);
    sortPlayersByName(r, "desc");
    expect(names(r)).toEqual(["山田", "阿部", "やまだ", "かとう", "アベ", "Bob", "alice"]);
  });

  it("keeps the current order of hiragana and katakana names that read the same", () => {
    const r = roster(p("a", "ヤマダ"), p("b", "あべ"), p("c", "やまだ"), p("d", "アベ"));
    sortPlayersByName(r, "asc");
    expect(names(r)).toEqual(["あべ", "アベ", "ヤマダ", "やまだ"]);
    sortPlayersByName(r, "desc");
    expect(names(r)).toEqual(["ヤマダ", "やまだ", "あべ", "アベ"]);
  });

  it("reports no change when the roster is already in that order", () => {
    const r = roster(p("a", "あおき"), p("b", "いとう"), p("c", "うえだ"));
    const before = r.players;
    expect(sortPlayersByName(r, "asc")).toBe(false);
    expect(r.players).toBe(before);
    expect(sortPlayersByName(roster(), "asc")).toBe(false);
    expect(sortPlayersByName(roster(p("a")), "desc")).toBe(false);
  });

  it("treats names that differ only in hiragana and katakana as already sorted", () => {
    const r = roster(p("a", "あべ"), p("b", "アベ"));
    expect(isSortedByName(r.players, "asc")).toBe(true);
    expect(isSortedByName(r.players, "desc")).toBe(true);
    expect(sortPlayersByName(r, "asc")).toBe(false);
    expect(sortPlayersByName(r, "desc")).toBe(false);
    expect(ids(r)).toEqual(["a", "b"]);
  });

  it("keeps the sorted order when merging with a player another tab added", () => {
    const local = roster(p("c", "うえだ"), p("a", "あおき"), p("b", "いとう"));
    const disk = roster(p("c", "うえだ"), p("a", "あおき"), p("b", "いとう"), p("x", "あいだ"));
    expect(sortPlayersByName(local, "asc")).toBe(true);
    const marks = { known: new Set(["a", "b", "c"]), dirty: new Set<string>(), deleted: new Set<string>(), reordered: true };
    expect(ids(mergeRosters(disk, local, marks).state)).toEqual(["a", "b", "c", "x"]);
    expect(ids(mergeRosters(disk, local, { ...marks, reordered: false }).state)).toEqual(["c", "a", "b", "x"]);
  });

  it("does not change the roster when only computing the sorted order", () => {
    const r = roster(p("b", "いとう"), p("a", "あおき"));
    expect(sortedByName(r.players, "asc").map((x) => x.id)).toEqual(["a", "b"]);
    expect(ids(r)).toEqual(["b", "a"]);
  });

  it("keeps the sorted order for the copied names", () => {
    const r = roster(p("b", "いとう"), p("a", "あおき"));
    sortPlayersByName(r, "asc");
    expect(rosterNamesText(r)).toBe("あおき\nいとう");
  });
});

describe("rosterNamesText", () => {
  it("joins the names in registered order with line breaks", () => {
    expect(rosterNamesText(roster(p("a", "山田 太郎"), p("b", "佐藤 花子"), p("c", "鈴木")))).toBe("山田 太郎\n佐藤 花子\n鈴木");
  });

  it("gives an empty string for an empty roster", () => {
    expect(rosterNamesText(roster())).toBe("");
  });

  it("follows the order after moving players", () => {
    const r = roster(p("a"), p("b"), p("c"));
    movePlayer(r, "c", -1);
    expect(rosterNamesText(r)).toBe("a\nc\nb");
  });

  it("gives text that adds the same roster on another device", () => {
    const src = roster(p("a", "山田 太郎"), p("b", "佐藤 花子"), p("c", "鈴木"));
    const dst = roster(p("x", "佐藤 花子"));
    let n = 0;
    const r = addPlayers(dst, rosterNamesText(src), () => `n${++n}`);
    expect(names(dst)).toEqual(["佐藤 花子", "山田 太郎", "鈴木"]);
    expect(r.registered).toEqual(["佐藤 花子"]);
  });
});

describe("adding several players at once", () => {
  const ider = () => {
    let n = 0;
    return () => `n${++n}`;
  };
  const full = (extra = 0) => roster(...Array.from({ length: MAX_ROSTER - extra }, (_, i) => p(`p${i}`, `選手${i}`)));

  it("splits only on line breaks", () => {
    expect(splitNameLines("a\r\nb\nc\rd")).toEqual(["a", "b", "c", "d"]);
    expect(splitNameLines("山田 太郎、佐藤\t花子")).toEqual(["山田 太郎、佐藤\t花子"]);
    expect(splitNameLines("")).toEqual([""]);
  });

  it("adds one player per line with the same normalization", () => {
    const r = roster();
    const res = addPlayers(r, "  山田 太郎 \r\n\n佐藤、花子\r鈴木\u200b一郎\n" + "あ".repeat(PLAYER_NAME_MAX + 3), ider());
    expect(names(r)).toEqual(["山田 太郎", "佐藤、花子", "鈴木一郎", "あ".repeat(PLAYER_NAME_MAX)]);
    expect(ids(r)).toEqual(["n1", "n2", "n3", "n4"]);
    expect(res.added).toEqual(r.players);
    expect(res).toMatchObject({ registered: [], repeated: [], overflow: [], truncated: ["n4"] });
    expect(names(r).every((n) => n === normalizePlayerName(n))).toBe(true);
  });

  it("ignores empty lines and skips registered and repeated names", () => {
    const r = roster(p("a", "山田"));
    const res = addPlayers(r, "\n 山田 \n佐藤\n  \n\u200b\n佐藤 \n鈴木\n山田", ider());
    expect(names(r)).toEqual(["山田", "佐藤", "鈴木"]);
    expect(res.added.map((x) => x.name)).toEqual(["佐藤", "鈴木"]);
    expect(res.registered).toEqual(["山田"]);
    expect(res.repeated).toEqual(["佐藤", "山田"]);
    expect(res.overflow).toEqual([]);
  });

  it("stops at the limit and returns the lines it could not add", () => {
    const r = full(2);
    const res = addPlayers(r, "A\n選手0\nB\n C \nA\n\nD\n C", ider());
    expect(r.players).toHaveLength(MAX_ROSTER);
    expect(res.added.map((x) => x.name)).toEqual(["A", "B"]);
    expect(res.registered).toEqual(["選手0"]);
    expect(res.repeated).toEqual(["A", "C"]);
    expect(res.overflow).toEqual([" C ", "D"]);
    const none = addPlayers(r, "E", ider());
    expect(none).toEqual({ added: [], registered: [], repeated: [], overflow: ["E"], truncated: [] });
    expect(r.players).toHaveLength(MAX_ROSTER);
  });

  it("counts a registered name given twice once as registered and then as repeated", () => {
    const res = addPlayers(roster(p("a", "山田")), "山田\n 山田\n山田 ", ider());
    expect(res.registered).toEqual(["山田"]);
    expect(res.repeated).toEqual(["山田", "山田"]);
    expect(addPlayersMessage(res)).toEqual({ text: "追加した選手はいません（1人は登録済み、2人は同じ名前が重なっていたためスキップしました）", ok: false });
  });

  it("reports names cut to the length limit", () => {
    const long = "あ".repeat(PLAYER_NAME_MAX + 1);
    const exact = "い".repeat(PLAYER_NAME_MAX);
    const r = roster(p("a", "山田"));
    const res = addPlayers(r, `${long}\n ${exact} \n山田\u200b\n${"う".repeat(PLAYER_NAME_MAX)}\u200b`, ider());
    expect(res.added.map((x) => x.name)).toEqual(["あ".repeat(PLAYER_NAME_MAX), exact, "う".repeat(PLAYER_NAME_MAX)]);
    expect(res.truncated).toEqual(["n1"]);
    expect(addPlayersMessage(res)).toEqual({
      text: `3人追加しました（1人は${PLAYER_NAME_MAX}文字を超えたため切りました。1人は登録済みのためスキップしました）`,
      ok: true,
    });
    expect(addPlayersMessage(addPlayers(roster(), long, ider()))).toEqual({
      text: `「${"あ".repeat(PLAYER_NAME_MAX)}」を追加しました（1人は${PLAYER_NAME_MAX}文字を超えたため切りました）`,
      ok: true,
    });
  });

  it("describes the result", () => {
    const run = (r: Roster, text: string) => addPlayersMessage(addPlayers(r, text, ider()));
    expect(run(roster(), "山田")).toEqual({ text: "「山田」を追加しました", ok: true });
    expect(run(roster(), "山田\n佐藤\n鈴木")).toEqual({ text: "3人追加しました", ok: true });
    expect(run(roster(p("a", "山田"), p("b", "佐藤")), "山田\n佐藤\nA\nB\nC")).toEqual({
      text: "3人追加しました（2人は登録済みのためスキップしました）",
      ok: true,
    });
    expect(run(roster(p("a", "山田")), "山田\nA\nA")).toEqual({
      text: "「A」を追加しました（1人は登録済み、1人は同じ名前が重なっていたためスキップしました）",
      ok: true,
    });
    expect(run(roster(p("a", "山田")), "山田")).toEqual({ text: "「山田」はもう登録されています", ok: false });
    expect(run(roster(p("a", "山田"), p("b", "佐藤")), "山田\n佐藤")).toEqual({
      text: "追加した選手はいません（2人は登録済みのためスキップしました）",
      ok: false,
    });
    expect(run(roster(), " \n\n")).toEqual({ text: "名前を入力してください", ok: false });
    expect(run(full(3), "A\nB\nC\nD\nE\nF\nG\nH")).toEqual({
      text: `3人追加しました。上限の${MAX_ROSTER}人に達したため、5人は追加できませんでした。追加できなかった名前は欄に残しています`,
      ok: false,
    });
    expect(run(full(), "選手0\nA\n選手1\nB\nA")).toEqual({
      text: `追加した選手はいません（2人は登録済み、1人は同じ名前が重なっていたためスキップしました）。上限の${MAX_ROSTER}人に達したため、2人は追加できませんでした。追加できなかった名前は欄に残しています`,
      ok: false,
    });
    expect(run(full(), "選手0\nA")).toEqual({
      text: `追加した選手はいません（1人は登録済みのためスキップしました）。上限の${MAX_ROSTER}人に達したため、1人は追加できませんでした。追加できなかった名前は欄に残しています`,
      ok: false,
    });
    expect(run(full(), "A\nB")).toEqual({
      text: `上限の${MAX_ROSTER}人に達したため、2人は追加できませんでした。追加できなかった名前は欄に残しています`,
      ok: false,
    });
  });
});

describe("player name normalization", () => {
  const NOW = new Date("2026-11-29T03:00:00Z");
  const cut = `${"あ".repeat(PLAYER_NAME_MAX - 1)} い`;
  const unsafe = [
    ["line feed", "山\n田"],
    ["carriage return", "山\r田"],
    ["tab", "山\t田"],
    ["null", "山\u0000田"],
    ["delete", "山\u007f田"],
    ["right-to-left override", "山\u202e田"],
    ["left-to-right embedding", "山\u202a田"],
    ["pop directional formatting", "山\u202c田"],
    ["right-to-left isolate", "山\u2067田"],
    ["pop directional isolate", "山\u2069田"],
    ["zero width space", "山\u200b田"],
    ["byte order mark", "山\ufeff田"],
    ["line separator", "山\u2028田"],
    ["paragraph separator", "山\u2029田"],
  ] as const;

  it.each([normalizePlayerName, normalizeTeamPlayerName])("is idempotent when the cut ends in a space (%#)", (norm) => {
    const once = norm(cut);
    expect(once).toBe("あ".repeat(PLAYER_NAME_MAX - 1));
    expect(norm(once)).toBe(once);
  });

  it("keeps a roster valid when the cut ends in a space", () => {
    const r = roster();
    expect(addPlayer(r, "a1", cut)).toEqual({ ok: true, name: "あ".repeat(PLAYER_NAME_MAX - 1) });
    expect(parseRoster(serializeRoster(r)).status).toBe("ok");
    expect(renamePlayer(r, "a1", `${cut}う`)).toEqual({ ok: true, name: "あ".repeat(PLAYER_NAME_MAX - 1) });
    expect(parseRoster(serializeRoster(r)).status).toBe("ok");
  });

  it("does not leave half of a surrogate pair at the cut", () => {
    const name = normalizePlayerName(`${"あ".repeat(PLAYER_NAME_MAX - 1)}😀`);
    expect(name).toBe("あ".repeat(PLAYER_NAME_MAX - 1));
    expect(normalizePlayerName("😀".repeat(15))).toBe("😀".repeat(10));
  });

  it.each(unsafe)("removes %s from names typed in", (_, value) => {
    expect(normalizePlayerName(value)).toBe("山田");
    expect(normalizeTeamPlayerName(value)).toBe("山田");
    const r = roster();
    expect(addPlayer(r, "a1", value)).toEqual({ ok: true, name: "山田" });
  });

  it.each(unsafe)("rejects a saved roster name with %s", (_, value) => {
    expect(parseRoster(JSON.stringify({ version: 1, players: [p("a1", value)] }))).toEqual({ status: "invalid" });
  });

  it("still loads saved matches whose names were stored before the stricter normalizing", () => {
    const m = createMatch({ id: "m1", n: 3, name: "", now: NOW });
    m.names = [`${"あ".repeat(PLAYER_NAME_MAX - 2)} `, "山\u202e田", "A\tB"];
    expect(parseState(serializeState({ matches: [m] })).status).toBe("ok");
    const t = createTeamMatch({ id: "t1", size: 3, name: "", now: NOW });
    t.names.A = [`${"あ".repeat(PLAYER_NAME_MAX - 2)} `, "山\u202e田", "C"];
    expect(parseTeamState(serializeState({ matches: [t] })).status).toBe("ok");
  });
});

describe("roster schema", () => {
  const valid = () => roster(p("a1", "山田"), p("b2", "佐藤"));
  const raw = (players: unknown, version: unknown = 1) => JSON.stringify({ version, players });

  it("treats a missing key as empty", () => {
    expect(parseRoster(null)).toEqual({ status: "empty", state: { players: [] } });
  });

  it("round-trips a valid roster", () => {
    expect(parseRoster(serializeRoster(valid()))).toEqual({ status: "ok", state: valid() });
  });

  it("accepts the largest roster the app can make", () => {
    const big = roster(...Array.from({ length: MAX_ROSTER }, (_, i) => p(`p${i}`, `${i}`.padStart(PLAYER_NAME_MAX, "あ"))));
    expect(parseRoster(serializeRoster(big)).status).toBe("ok");
  });

  it.each([
    ["not JSON", "{broken"],
    ["null", "null"],
    ["array", "[]"],
    ["missing version", JSON.stringify({ players: [] })],
    ["other version", raw([], 2)],
    ["players not array", raw({})],
    ["player not object", raw(["山田"])],
    ["bad id", raw([p("<img>", "山田")])],
    ["empty id", raw([p("", "山田")])],
    ["long id", raw([p("a".repeat(33), "山田")])],
    ["non-string name", raw([{ id: "a", name: 1 }])],
    ["empty name", raw([p("a", "")])],
    ["name with spaces around", raw([p("a", " 山田")])],
    ["long name", raw([p("a", "い".repeat(PLAYER_NAME_MAX + 1))])],
    ["duplicate id", raw([p("a", "山田"), p("a", "佐藤")])],
    ["duplicate name", raw([p("a", "山田"), p("b", "山田")])],
    ["over the limit", raw(Array.from({ length: MAX_ROSTER + 1 }, (_, i) => p(`p${i}`)))],
  ])("rejects broken data: %s", (_, data) => {
    expect(parseRoster(data)).toEqual({ status: "invalid" });
  });

  it("reads names for the suggestions and ignores broken data", () => {
    const store = (v: string | null) => ({ getItem: (k: string) => (k === PLAYERS_STORAGE_KEY ? v : null) });
    expect(readRosterNames(store(serializeRoster(valid())))).toEqual(["山田", "佐藤"]);
    expect(readRosterNames(store(null))).toEqual([]);
    expect(readRosterNames(store("{broken"))).toEqual([]);
    expect(readRosterNames(null)).toEqual([]);
    expect(
      readRosterNames({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toEqual([]);
  });
});

describe("rosterCache", () => {
  it("reads storage once until it is invalidated", () => {
    let value = serializeRoster(roster(p("a1", "山田")));
    let reads = 0;
    const cache = rosterCache({
      getItem: () => {
        reads++;
        return value;
      },
    });
    expect(cache.names()).toEqual(["山田"]);
    expect(cache.names()).toEqual(["山田"]);
    expect(reads).toBe(1);
    value = serializeRoster(roster(p("a1", "山田"), p("b2", "佐藤")));
    expect(cache.names()).toEqual(["山田"]);
    cache.invalidate();
    expect(cache.names()).toEqual(["山田", "佐藤"]);
    expect(cache.players()).toEqual([p("a1", "山田"), p("b2", "佐藤")]);
    expect(reads).toBe(2);
  });

  it("gives no names without storage", () => {
    expect(rosterCache(null).names()).toEqual([]);
    expect(rosterCache(null).players()).toEqual([]);
  });

  it("reads players with their ids and ignores broken data", () => {
    const store = (v: string | null) => ({ getItem: () => v });
    expect(readRosterPlayers(store(serializeRoster(roster(p("a1", "山田")))))).toEqual([p("a1", "山田")]);
    expect(readRosterPlayers(store("{broken"))).toEqual([]);
    expect(readRosterPlayers(null)).toEqual([]);
  });
});

describe("merging the roster with another tab", () => {
  const marks = (o: { known?: string[]; dirty?: string[]; deleted?: string[]; reordered?: boolean }) => ({
    known: new Set(o.known ?? []),
    dirty: new Set(o.dirty ?? []),
    deleted: new Set(o.deleted ?? []),
    reordered: o.reordered ?? false,
  });

  it("appends a player added here after the ones another tab added", () => {
    const disk = roster(p("a"), p("b"), p("x"));
    const local = roster(p("a"), p("b"), p("new"));
    expect(ids(mergeRosters(disk, local, marks({ known: ["a", "b"], dirty: ["new"] })).state)).toEqual(["a", "b", "x", "new"]);
  });

  it("keeps renames made here and takes renames from other tabs", () => {
    const disk = roster(p("a", "他タブ"), p("b", "古い"));
    const local = roster(p("a", "古い名"), p("b", "ここで"));
    expect(names(mergeRosters(disk, local, marks({ known: ["a", "b"], dirty: ["b"] })).state)).toEqual(["他タブ", "ここで"]);
  });

  it("does not bring back players deleted here or in another tab", () => {
    const disk = roster(p("a"), p("b"));
    expect(ids(mergeRosters(disk, roster(p("b")), marks({ known: ["a", "b"], deleted: ["a"] })).state)).toEqual(["b"]);
    const local = roster(p("a", "stale"), p("b"), p("c"));
    expect(ids(mergeRosters(roster(p("b")), local, marks({ known: ["a", "b", "c"], dirty: ["a"] })).state)).toEqual(["b"]);
  });

  it("keeps the order set here and puts players another tab added at the end", () => {
    const disk = roster(p("a"), p("b"), p("c"), p("x"));
    const local = roster(p("c"), p("a"), p("b"));
    expect(ids(mergeRosters(disk, local, marks({ known: ["a", "b", "c"], reordered: true })).state)).toEqual(["c", "a", "b", "x"]);
  });

  it("takes the order of another tab when this tab did not reorder", () => {
    const disk = roster(p("b"), p("a"));
    const local = roster(p("a"), p("b"));
    expect(ids(mergeRosters(disk, local, marks({ known: ["a", "b"] })).state)).toEqual(["b", "a"]);
  });

  it("keeps one player when two tabs end up with the same name", () => {
    const disk = roster(p("a", "山田"), p("b", "佐藤"));
    const local = roster(p("a", "山田"), p("b", "佐藤"), p("n", "佐藤"));
    const r = mergeRosters(disk, local, marks({ known: ["a", "b"], dirty: ["n"] }));
    expect(ids(r.state)).toEqual(["a", "b"]);
    expect(r.merged).toBe(1);
    expect(parseRoster(serializeRoster(r.state)).status).toBe("ok");
  });

  it("does not exceed the limit when two tabs add at once", () => {
    const disk = roster(...Array.from({ length: MAX_ROSTER }, (_, i) => p(`d${i}`)));
    const r = mergeRosters(disk, roster(p("new")), marks({ dirty: ["new"] }));
    expect(r.state.players).toHaveLength(MAX_ROSTER);
    expect(r.dropped).toBe(1);
    expect(parseRoster(serializeRoster(r.state)).status).toBe("ok");
  });
});

describe("suggestNames", () => {
  const registered = ["山田 太郎", "山本", "佐藤", "Suzuki"];

  it("lists everyone in registered order for an empty query", () => {
    expect(suggestNames(registered, "", [])).toEqual(registered);
    expect(suggestNames(registered, "  ", [])).toEqual(registered);
  });

  it("filters by partial match", () => {
    expect(suggestNames(registered, "山", [])).toEqual(["山田 太郎", "山本"]);
    expect(suggestNames(registered, "太郎", [])).toEqual(["山田 太郎"]);
    expect(suggestNames(registered, "zuk", [])).toEqual(["Suzuki"]);
    expect(suggestNames(registered, "ＳＵＺ", [])).toEqual(["Suzuki"]);
    expect(suggestNames(registered, "鈴木", [])).toEqual([]);
  });

  it("leaves out names already used in the match", () => {
    expect(suggestNames(registered, "", ["佐藤", " 山本 ", "A", ""])).toEqual(["山田 太郎", "Suzuki"]);
    expect(suggestNames(registered, "山", ["山田 太郎"])).toEqual(["山本"]);
  });

  it("returns nothing when no one is registered", () => {
    expect(suggestNames([], "", [])).toEqual([]);
    expect(suggestNames([], "山", [])).toEqual([]);
  });
});

describe("picking registered players for a league match", () => {
  const players = [p("a1", "山田"), p("b2", "佐藤"), p("c3", "鈴木"), p("d4", "高橋")];

  it("toggles picks in the order they were made", () => {
    let picks = togglePick([], "c3");
    picks = togglePick(picks, "a1");
    picks = togglePick(picks, "d4");
    expect(picks).toEqual(["c3", "a1", "d4"]);
    expect(pickedNames(picks, players)).toEqual(["鈴木", "山田", "高橋"]);
    picks = togglePick(picks, "a1");
    expect(picks).toEqual(["c3", "d4"]);
    expect(togglePick(picks, "a1")).toEqual(["c3", "d4", "a1"]);
  });

  it("does not pick more than the player limit", () => {
    const full = Array.from({ length: MAX_PLAYERS }, (_, i) => `p${i}`);
    expect(togglePick(full, "extra")).toEqual(full);
    expect(togglePick(full, "p3")).toHaveLength(MAX_PLAYERS - 1);
    expect(togglePick(["a1", "b2"], "c3", 2)).toEqual(["a1", "b2"]);
  });

  it("drops players removed in another tab and follows renames", () => {
    const picks = ["c3", "a1", "b2"];
    const now = [p("a1", "山田 太郎"), p("c3", "鈴木")];
    expect(livePicks(picks, now)).toEqual(["c3", "a1"]);
    expect(pickedNames(picks, now)).toEqual(["鈴木", "山田 太郎"]);
    expect(livePicks(picks, [])).toEqual([]);
  });

  it("picks no more than the player count", () => {
    let picks = togglePick([], "a1", 3);
    picks = togglePick(picks, "b2", 3);
    picks = togglePick(picks, "c3", 3);
    expect(togglePick(picks, "d4", 3)).toEqual(["a1", "b2", "c3"]);
    expect(togglePick(picks, "d4", 5)).toEqual(["a1", "b2", "c3", "d4"]);
    expect(togglePick(picks, "b2", 3)).toEqual(["a1", "c3"]);
  });

  it("fills the picked names from the first player and keeps letters for the rest", () => {
    expect(matchNames(5, ["鈴木", "山田"])).toEqual(["鈴木", "山田", "C", "D", "E"]);
    expect(matchNames(3)).toEqual(["A", "B", "C"]);
    expect(matchNames(2, ["鈴木", "山田"])).toEqual(["鈴木", "山田"]);
  });

  it("creates a match with the picked names", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const names = pickedNames(["c3", "a1", "b2"], players);
    const m = createMatch({ id: "m1", n: 3, name: "", now, names });
    expect(m.names).toEqual(["鈴木", "山田", "佐藤"]);
    expect(createMatch({ id: "m2", n: 4, name: "", now, names }).names).toEqual(["鈴木", "山田", "佐藤", "D"]);
    expect(createMatch({ id: "m3", n: 3, name: "", now, names: [] }).names).toEqual(["A", "B", "C"]);
    expect(() => createMatch({ id: "m4", n: 2, name: "", now, names })).toThrow(RangeError);
  });
});

describe("filtering the registered players on the league create panel", () => {
  const players = [p("a1", "山田 太郎"), p("b2", "やまだ"), p("c3", "Suzuki"), p("d4", "佐藤")];

  it("matches like the suggestion list", () => {
    expect(matchesName("山田 太郎", "")).toBe(true);
    expect(matchesName("山田 太郎", "  ")).toBe(true);
    expect(matchesName("山田 太郎", "田太")).toBe(true);
    expect(matchesName("Suzuki", "ＳＵＺ")).toBe(true);
    expect(matchesName("Suzuki", "zuk")).toBe(true);
    expect(matchesName("やまだ", "まだ")).toBe(true);
    expect(matchesName("やまだ", "ヤマ")).toBe(false);
    expect(matchesName("佐藤", "鈴木")).toBe(false);
  });

  it("lists only the players not picked yet, in registered order", () => {
    expect(unpickedPlayers(players, ["c3", "a1"])).toEqual([p("b2", "やまだ"), p("d4", "佐藤")]);
    expect(unpickedPlayers(players, [])).toEqual(players);
    expect(unpickedPlayers(players, ["a1", "b2", "c3", "d4"])).toEqual([]);
  });
});
