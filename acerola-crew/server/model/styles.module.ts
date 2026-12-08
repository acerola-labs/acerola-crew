// Character styles the user saved in the editor to reuse on other agents: a name plus the look (body, seed and the
// parts chosen on top of it). Kept in memory and saved through `StyleStorage` (Postgres).
import { randomUUID } from 'node:crypto';
import { parseAppearanceParts, parseCharacterName, parseSeed, type AppearanceParts } from '../../shared/appearance.module';
import { errMsg, log } from '../log.module';

export const MAX_STYLES = 60;

export interface CharacterStyle {
  id: string;
  name: string;
  look: 'f' | 'm';
  seed: number;
  parts: AppearanceParts;
}

export interface StyleStorage {
  /** Every style, oldest first. */
  load(): Promise<CharacterStyle[]>;
  insert(style: CharacterStyle): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Storage that lives only in this process: tests. */
export class MemoryStyleStorage implements StyleStorage {
  readonly data = new Map<string, CharacterStyle>();

  async load(): Promise<CharacterStyle[]> {
    return [...this.data.values()].map((s) => structuredClone(s));
  }

  async insert(style: CharacterStyle): Promise<void> {
    this.data.set(style.id, structuredClone(style));
  }

  async remove(id: string): Promise<void> {
    this.data.delete(id);
  }
}

/** Thrown when the saved styles are at the limit. */
export class StyleLimitError extends Error {}

/** A style from a request body, or throws RangeError naming what is wrong. */
export function parseStyleInput(raw: unknown): Omit<CharacterStyle, 'id'> {
  if (!raw || typeof raw !== 'object') throw new RangeError('expected {name, look, seed, parts}');
  const v = raw as Record<string, unknown>;
  const name = parseCharacterName(v.name);
  if (!name) throw new RangeError('name must be 1 to 24 characters without control characters');
  if (v.look !== 'f' && v.look !== 'm') throw new RangeError("look must be 'f' or 'm'");
  const seed = parseSeed(v.seed);
  if (seed === null) throw new RangeError('seed must be an integer from 0 to 4294967295');
  const parts = v.parts === undefined ? {} : parseAppearanceParts(v.parts);
  if (!parts) throw new RangeError('parts has a value the editor does not offer');
  return { name, look: v.look, seed, parts };
}

export class StyleStore {
  private styles: CharacterStyle[] = [];
  private queue: Promise<void> = Promise.resolve();

  /** `storage` null = memory only (tests). */
  constructor(private readonly storage: StyleStorage | null = null) {}

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      this.styles = await this.storage.load();
    } catch (err) {
      log.warn(`could not read the saved styles (${errMsg(err)}); starting with none.`);
    }
  }

  list(): CharacterStyle[] {
    return this.styles.map((s) => ({ ...s, parts: { ...s.parts } }));
  }

  /** Saves a new style. Throws RangeError for a bad body and StyleLimitError at the limit. */
  add(raw: unknown): CharacterStyle {
    const input = parseStyleInput(raw);
    if (this.styles.length >= MAX_STYLES) throw new StyleLimitError(`at most ${MAX_STYLES} styles`);
    const style: CharacterStyle = { id: randomUUID(), ...input };
    this.styles.push(style);
    const storage = this.storage;
    if (storage) this.queue = this.queue.then(() => storage.insert(style)).catch((err) => log.warn(`could not save the style (${errMsg(err)}).`));
    return { ...style, parts: { ...style.parts } };
  }

  /** Deletes a style; false if there is none with that id. */
  remove(id: string): boolean {
    const i = this.styles.findIndex((s) => s.id === id);
    if (i < 0) return false;
    this.styles.splice(i, 1);
    const storage = this.storage;
    if (storage) this.queue = this.queue.then(() => storage.remove(id)).catch((err) => log.warn(`could not delete the style (${errMsg(err)}).`));
    return true;
  }

  /** Resolves when every write made so far has finished (shutdown, tests). */
  flush(): Promise<void> {
    return this.queue;
  }
}
