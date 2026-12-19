// The icon the user uploads for an engine: the PNG is a file in the object store, registered in storage.files, and the engine
// points at it (app.engines.icon_file_id). Reading goes through here too, so the page asks for /api/engines/:id/icon.
import type { EngineInfo } from '../../shared/types.type';
import type { EngineStore } from '../model/engines.module';
import type { FileStore } from './file-store.module';

/** Largest engine icon accepted. */
export const ENGINE_ICON_MAX_BYTES = 256 * 1024;

/** An engine icon's bytes and their content hash. */
export interface EngineIconImage {
  body: Buffer;
  sha256: string;
}

/** Stores, removes and reads the uploaded icon of each engine, through the file store. */
export class EngineIcons {
  /** Icons already read, by hash: the page asks for the same few images over and over. */
  private readonly cache = new Map<string, Buffer>();

  constructor(
    private readonly files: FileStore,
    private readonly engines: EngineStore,
    /** Called when an engine changed (so the office sends the new icon URL to every page). */
    private readonly changed: () => void,
  ) {}

  /** Stores the PNG as the engine's icon. Returns the engine, or undefined if there is no such engine. */
  async set(id: string, png: Buffer): Promise<EngineInfo | undefined> {
    if (!this.engines.get(id)) return undefined;
    const record = await this.files.put({
      objectKey: `engines/${id}/icon.png`,
      purpose: 'engine-icon',
      contentType: 'image/png',
      body: png,
    });
    this.cache.set(record.sha256, Buffer.from(png));
    const info = this.engines.setIcon(id, { fileId: record.id, sha256: record.sha256 });
    this.changed();
    return info;
  }

  /** Goes back to the built-in icon. Returns the engine, or undefined if there is no such engine. */
  async remove(id: string): Promise<EngineInfo | undefined> {
    const icon = this.engines.iconFile(id);
    const info = this.engines.setIcon(id, null);
    if (!info) return undefined;
    // The pointer goes first (setIcon), then the file: a failure in between leaves a file nothing points to.
    const record = icon ? await this.files.record(icon.fileId) : null;
    if (record) await this.files.remove(record);
    this.changed();
    return info;
  }

  /** The bytes of the engine's icon, or null when it has none. */
  async read(id: string): Promise<EngineIconImage | null> {
    const icon = this.engines.iconFile(id);
    if (!icon) return null;
    const cached = this.cache.get(icon.sha256);
    if (cached) return { body: cached, sha256: icon.sha256 };
    const record = await this.files.record(icon.fileId);
    const body = record ? await this.files.read(record) : null;
    if (!body) return null;
    this.cache.set(icon.sha256, body);
    return { body, sha256: icon.sha256 };
  }
}
