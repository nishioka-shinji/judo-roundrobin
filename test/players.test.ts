import { describe, expect, it } from "vitest";
import { PLAYER_NAME_MAX, createMatch, normalizePlayerName } from "../src/client/domain";
import {
  type Player,
  type Roster,
  MAX_ROSTER,
  addPlayer,
  checkNewName,
  checkRename,
  movePlayer,
  renamePlayer,
  suggestNames,
} from "../src/client/players-domain";
import { PLAYERS_STORAGE_KEY, mergeRosters, parseRoster, readRosterNames, rosterCache, serializeRoster } from "../src/client/players-storage";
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
    expect(reads).toBe(2);
  });

  it("gives no names without storage", () => {
    expect(rosterCache(null).names()).toEqual([]);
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
