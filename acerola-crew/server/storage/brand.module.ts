// The custom brand (logo and signage PNGs) kept in the object store. Held in memory after the boot so the page's requests
// for the logo, the favicons and the app icons never wait on the bucket.
import type { FileStore } from './file-store.module';

/** The names of the custom brand images. */
export const BRAND_NAMES = ['logo', 'signage'] as const;
/** One of the custom brand image names. */
export type BrandName = (typeof BRAND_NAMES)[number];
/** Type guard: true when the value is a known brand image name. */
export const isBrandName = (value: unknown): value is BrandName => (BRAND_NAMES as readonly unknown[]).includes(value);

/** Largest brand PNG accepted. */
export const BRAND_MAX_BYTES = 1024 * 1024;

/** A brand image's bytes and their content hash. */
export interface BrandImage {
  body: Buffer;
  sha256: string;
}

const keyOf = (name: BrandName): string => `brand/${name}.png`;

/** Keeps the custom logo and signage images in memory, backed by the object store. */
export class BrandStore {
  private readonly cache = new Map<BrandName, BrandImage>();

  constructor(private readonly files: FileStore) {}

  /** Reads what the store already holds (boot). */
  async load(): Promise<void> {
    for (const name of BRAND_NAMES) {
      const record = await this.files.recordByKey(keyOf(name));
      const body = record ? await this.files.read(record) : null;
      if (record && body) this.cache.set(name, { body, sha256: record.sha256 });
      else this.cache.delete(name);
    }
  }

  get(name: BrandName): BrandImage | undefined {
    return this.cache.get(name);
  }

  async set(name: BrandName, png: Buffer): Promise<void> {
    const record = await this.files.put({ objectKey: keyOf(name), purpose: 'brand', contentType: 'image/png', body: png });
    this.cache.set(name, { body: Buffer.from(png), sha256: record.sha256 });
  }

  /** Goes back to the default image. Returns false if there was no custom one. */
  async remove(name: BrandName): Promise<boolean> {
    const record = await this.files.recordByKey(keyOf(name));
    this.cache.delete(name);
    if (!record) return false;
    await this.files.remove(record);
    return true;
  }
}
