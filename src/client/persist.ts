import { MAX_MATCHES } from "./domain";
import { type LoadResult, type Store, mergeStates, serializeState } from "./storage";
import { toast } from "./ui";

export interface PersistOptions<M> {
  key: string;
  store: Storage | null;
  parse(raw: string | null): LoadResult<M>;
  onBroken(): void;
  onExternal(): void;
}

export class Persist<M extends { id: string }> {
  state: Store<M> = { matches: [] };
  broken = false;
  private sync = { known: new Set<string>(), dirty: new Set<string>(), deleted: new Set<string>() };

  constructor(private readonly o: PersistOptions<M>) {
    const loaded = this.readDisk();
    if (loaded.status === "invalid") this.broken = true;
    else this.state = loaded.state;
    this.markSynced();
    addEventListener("storage", (e) => {
      if (!o.store || e.storageArea !== o.store) return;
      if (e.key !== null && e.key !== o.key) return;
      const disk = this.readDisk();
      if (disk.status === "invalid") {
        if (!this.broken) this.becomeBroken();
        return;
      }
      this.broken = false;
      this.state = mergeStates(disk.state, this.state, this.sync).state;
      this.sync.known = new Set(this.state.matches.map((m) => m.id));
      o.onExternal();
    });
  }

  private readDisk(): LoadResult<M> {
    if (!this.o.store) return { status: "empty", state: { matches: [] } };
    try {
      return this.o.parse(this.o.store.getItem(this.o.key));
    } catch {
      return { status: "invalid" };
    }
  }

  private markSynced(): void {
    this.sync.known = new Set(this.state.matches.map((m) => m.id));
    this.sync.dirty.clear();
    this.sync.deleted.clear();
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
    const merged = mergeStates(disk.state, this.state, this.sync);
    this.state = merged.state;
    try {
      store.setItem(this.o.key, serializeState(this.state));
    } catch {
      toast("保存できませんでした。端末の空き容量を確認してください");
      return;
    }
    this.markSynced();
    if (merged.dropped) toast(`保存できる試合は${MAX_MATCHES}件までです。新しい試合は保存されませんでした`);
  }

  touch(id: string): void {
    this.sync.dirty.add(id);
    this.commit();
  }

  remove(id: string): void {
    this.state.matches = this.state.matches.filter((x) => x.id !== id);
    this.sync.deleted.add(id);
    this.sync.dirty.delete(id);
    this.commit();
  }

  reset(): void {
    try {
      this.o.store?.removeItem(this.o.key);
    } catch {}
    this.broken = false;
    this.state = { matches: [] };
    this.markSynced();
  }
}
