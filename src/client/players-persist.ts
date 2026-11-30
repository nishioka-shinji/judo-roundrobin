import { type Roster, MAX_ROSTER } from "./players-domain";
import { type RosterLoad, PLAYERS_STORAGE_KEY, mergeRosters, parseRoster, serializeRoster } from "./players-storage";
import { toast } from "./ui";

export interface RosterBookOptions {
  store: Storage | null;
  onBroken(): void;
  onExternal(): void;
}

export class RosterBook {
  state: Roster = { players: [] };
  broken = false;
  private marks = { known: new Set<string>(), dirty: new Set<string>(), deleted: new Set<string>(), reordered: false };

  constructor(private readonly o: RosterBookOptions) {
    const loaded = this.readDisk();
    if (loaded.status === "invalid") this.broken = true;
    else this.state = loaded.state;
    this.markSynced();
    addEventListener("storage", (e) => {
      if (!o.store || e.storageArea !== o.store) return;
      if (e.key !== null && e.key !== PLAYERS_STORAGE_KEY) return;
      const disk = this.readDisk();
      if (disk.status === "invalid") {
        if (!this.broken) this.becomeBroken();
        return;
      }
      this.broken = false;
      this.state = mergeRosters(disk.state, this.state, this.marks).state;
      this.marks.known = new Set(this.state.players.map((p) => p.id));
      o.onExternal();
    });
  }

  private readDisk(): RosterLoad {
    if (!this.o.store) return { status: "empty", state: { players: [] } };
    try {
      return parseRoster(this.o.store.getItem(PLAYERS_STORAGE_KEY));
    } catch {
      return { status: "invalid" };
    }
  }

  private markSynced(): void {
    this.marks.known = new Set(this.state.players.map((p) => p.id));
    this.marks.dirty.clear();
    this.marks.deleted.clear();
    this.marks.reordered = false;
  }

  private becomeBroken(): void {
    this.broken = true;
    this.o.onBroken();
  }

  commit(): void {
    const store = this.o.store;
    if (!store) {
      this.markSynced();
      return;
    }
    if (this.broken) return;
    const disk = this.readDisk();
    if (disk.status === "invalid") {
      this.becomeBroken();
      return;
    }
    const merged = mergeRosters(disk.state, this.state, this.marks);
    this.state = merged.state;
    try {
      store.setItem(PLAYERS_STORAGE_KEY, serializeRoster(this.state));
    } catch {
      toast("保存できませんでした。端末の空き容量を確認してください");
      return;
    }
    this.markSynced();
    if (merged.dropped) toast(`登録できる選手は${MAX_ROSTER}人までです。新しい選手は保存されませんでした`);
    else if (merged.merged) toast("別のタブで同じ名前が登録されていたため、1人にまとめました");
  }

  touch(id: string): void {
    this.marks.dirty.add(id);
    this.commit();
  }

  reorder(): void {
    this.marks.reordered = true;
    this.commit();
  }

  remove(id: string): void {
    this.state.players = this.state.players.filter((p) => p.id !== id);
    this.marks.deleted.add(id);
    this.marks.dirty.delete(id);
    this.commit();
  }

  reset(): void {
    try {
      this.o.store?.removeItem(PLAYERS_STORAGE_KEY);
    } catch {}
    this.broken = false;
    this.state = { players: [] };
    this.markSynced();
  }
}
