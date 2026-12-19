// The engines the office shows (Claude Code, Codex, OpenCode): the user can rename them and pick their color. Kept in
// memory and saved through `EngineStorage` (Postgres). Without storage the built-in list is used (tests).
import { DEFAULT_ENGINES } from '../../shared/engines.module';
import type { EngineInfo, Provider } from '../../shared/types.type';
import { errMsg, log } from '../log.module';

// The built-in list lives in shared/ (the page needs it too); the store and its tests start from it.
/** The built-in list of engines, shared with the page. */
export { DEFAULT_ENGINES };

/** Largest length of an engine name, in characters. */
export const ENGINE_NAME_MAX = 24;
const COLOR = /^#[0-9a-f]{6}$/i;
// eslint-disable-next-line no-control-regex -- control characters are exactly what a display name must not have
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A partial change to an engine: the new name and/or color. */
export type EnginePatch = { name?: string; color?: string };

/** An engine as the storage keeps it: the icon is a file registered in storage.files. */
export interface EngineRecord {
  id: Provider;
  name: string;
  color: string;
  /** The uploaded icon (storage.files), if any. `sha256` versions the icon's URL. */
  icon?: { fileId: string; sha256: string };
}

/** Persistence of the engines (Postgres in production, memory in tests). */
export interface EngineStorage {
  /** Every engine, in display order. */
  load(): Promise<EngineRecord[]>;
  update(id: Provider, patch: EnginePatch): Promise<void>;
  /** Points the engine at an icon file; null goes back to the built-in icon. */
  setIcon(id: Provider, fileId: string | null): Promise<void>;
}

/** Storage that lives only in this process: tests. */
export class MemoryEngineStorage implements EngineStorage {
  readonly data = new Map<Provider, EngineRecord>(
    DEFAULT_ENGINES.map((engine): [Provider, EngineRecord] => [engine.id, { id: engine.id, name: engine.name, color: engine.color }]),
  );

  async load(): Promise<EngineRecord[]> {
    return [...this.data.values()].map((engine) => ({ ...engine }));
  }

  async update(id: Provider, patch: EnginePatch): Promise<void> {
    const existing = this.data.get(id);
    if (existing) this.data.set(id, { ...existing, ...patch });
  }

  /** The tests set the icon through the store, which hands the sha along; here only the id is kept. */
  async setIcon(id: Provider, fileId: string | null): Promise<void> {
    const existing = this.data.get(id);
    if (!existing) return;
    if (fileId) this.data.set(id, { ...existing, icon: { fileId, sha256: existing.icon?.sha256 ?? '' } });
    else this.data.set(id, { id: existing.id, name: existing.name, color: existing.color });
  }
}

/** A clean display name, or null when it is empty, too long or has control characters. */
export function parseEngineName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name || CONTROL.test(name) || [...name].length > ENGINE_NAME_MAX) return null;
  return name;
}

/** What the page gets: the record without the file id, with the icon as a URL that changes when the icon does. */
function toInfo(record: EngineRecord): EngineInfo {
  const info: EngineInfo = { id: record.id, name: record.name, color: record.color };
  if (record.icon?.sha256) info.icon = `/api/engines/${record.id}/icon?v=${record.icon.sha256.slice(0, 12)}`;
  return info;
}

/** Keeps the engines in memory and saves changes through the storage. */
export class EngineStore {
  private engines = new Map<Provider, EngineRecord>(
    DEFAULT_ENGINES.map((engine): [Provider, EngineRecord] => [engine.id, { id: engine.id, name: engine.name, color: engine.color }]),
  );
  private queue: Promise<void> = Promise.resolve();

  /** `storage` null = memory only (tests). */
  constructor(private readonly storage: EngineStorage | null = null) {}

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      const rows = await this.storage.load();
      // A row the code does not know is ignored; an engine missing from the database keeps its built-in values.
      for (const row of rows) if (this.engines.has(row.id)) this.engines.set(row.id, { ...row });
    } catch (err) {
      log.warn(`could not read the engines (${errMsg(err)}); using the built-in names.`);
    }
  }

  list(): EngineInfo[] {
    return [...this.engines.values()].map(toInfo);
  }

  get(id: string): EngineInfo | undefined {
    const engine = this.engines.get(id as Provider);
    return engine ? toInfo(engine) : undefined;
  }

  /** The file the icon of an engine is stored as, if the user uploaded one. */
  iconFile(id: string): { fileId: string; sha256: string } | undefined {
    return this.engines.get(id as Provider)?.icon;
  }

  /** Points the engine at an icon file (null: back to the built-in one). Returns the engine, or undefined if it does not exist. */
  setIcon(id: string, file: { fileId: string; sha256: string } | null): EngineInfo | undefined {
    const current = this.engines.get(id as Provider);
    if (!current) return undefined;
    const next: EngineRecord = file ? { ...current, icon: file } : { id: current.id, name: current.name, color: current.color };
    this.engines.set(current.id, next);
    const storage = this.storage;
    if (storage)
      this.queue = this.queue
        .then(() => storage.setIcon(current.id, file?.fileId ?? null))
        .catch((err) => log.warn(`could not save the engine icon (${errMsg(err)}).`));
    return toInfo(next);
  }

  /** Changes the name and/or color. Returns the engine after the change, or undefined if it does not exist; throws on a bad value. */
  update(id: string, patch: { name?: unknown; color?: unknown }): EngineInfo | undefined {
    const current = this.engines.get(id as Provider);
    if (!current) return undefined;
    const next: EnginePatch = {};
    if (patch.name !== undefined) {
      const name = parseEngineName(patch.name);
      if (!name) throw new RangeError(`name must be 1 to ${ENGINE_NAME_MAX} characters without control characters`);
      next.name = name;
    }
    if (patch.color !== undefined) {
      if (typeof patch.color !== 'string' || !COLOR.test(patch.color)) throw new RangeError('color must be #rrggbb');
      next.color = patch.color.toLowerCase();
    }
    const updated: EngineRecord = { ...current, ...next };
    this.engines.set(current.id, updated);
    const storage = this.storage;
    if (storage)
      this.queue = this.queue
        .then(() => storage.update(current.id, next))
        .catch((err) => log.warn(`could not save the engine (${errMsg(err)}).`));
    return toInfo(updated);
  }

  /** Resolves when every write made so far has finished (shutdown, tests). */
  flush(): Promise<void> {
    return this.queue;
  }
}
