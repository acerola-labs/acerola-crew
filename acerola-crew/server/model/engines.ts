// The engines the office shows (Claude Code, Codex, OpenCode): the user can rename them and pick their color. Kept in
// memory and saved through `EngineStorage` (Postgres). Without storage the built-in list is used (tests).
import type { EngineInfo, Provider } from '../../shared/types';
import { errMsg, log } from '../log';

export const ENGINE_NAME_MAX = 24;
const COLOR = /^#[0-9a-f]{6}$/i;
// eslint-disable-next-line no-control-regex -- control characters are exactly what a display name must not have
const CONTROL = /[\u0000-\u001f\u007f]/;

/** The three engines the app knows, in the order they are listed. Mirrors the rows the migration inserts. */
export const DEFAULT_ENGINES: readonly EngineInfo[] = [
  { id: 'claude', name: 'Claude Code', color: '#e07a5f' },
  { id: 'codex', name: 'Codex', color: '#4f8fe0' },
  { id: 'opencode', name: 'OpenCode', color: '#8a7fd8' },
];

export type EnginePatch = { name?: string; color?: string };

export interface EngineStorage {
  /** Every engine, in display order. */
  load(): Promise<EngineInfo[]>;
  update(id: Provider, patch: EnginePatch): Promise<void>;
}

/** Storage that lives only in this process: tests. */
export class MemoryEngineStorage implements EngineStorage {
  readonly data = new Map<Provider, EngineInfo>(DEFAULT_ENGINES.map((e) => [e.id, { ...e }]));

  async load(): Promise<EngineInfo[]> {
    return [...this.data.values()].map((e) => ({ ...e }));
  }

  async update(id: Provider, patch: EnginePatch): Promise<void> {
    const e = this.data.get(id);
    if (e) this.data.set(id, { ...e, ...patch });
  }
}

/** A clean display name, or null when it is empty, too long or has control characters. */
export function parseEngineName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name || CONTROL.test(name) || [...name].length > ENGINE_NAME_MAX) return null;
  return name;
}

export class EngineStore {
  private engines = new Map<Provider, EngineInfo>(DEFAULT_ENGINES.map((e) => [e.id, { ...e }]));
  private queue: Promise<void> = Promise.resolve();

  /** `storage` null = memory only (tests). */
  constructor(private readonly storage: EngineStorage | null = null) {}

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      const rows = await this.storage.load();
      // A row the code does not know is ignored; an engine missing from the database keeps its built-in values.
      for (const r of rows) if (this.engines.has(r.id)) this.engines.set(r.id, { ...r });
    } catch (err) {
      log.warn(`could not read the engines (${errMsg(err)}); using the built-in names.`);
    }
  }

  list(): EngineInfo[] {
    return [...this.engines.values()].map((e) => ({ ...e }));
  }

  get(id: string): EngineInfo | undefined {
    const e = this.engines.get(id as Provider);
    return e ? { ...e } : undefined;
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
    const updated = { ...current, ...next };
    this.engines.set(current.id, updated);
    const storage = this.storage;
    if (storage) this.queue = this.queue.then(() => storage.update(current.id, next)).catch((err) => log.warn(`could not save the engine (${errMsg(err)}).`));
    return { ...updated };
  }

  /** Resolves when every write made so far has finished (shutdown, tests). */
  flush(): Promise<void> {
    return this.queue;
  }
}
