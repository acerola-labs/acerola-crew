import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { setQuiet } from '../log.module';
import { EngineStore, MemoryEngineStorage } from '../model/engines.module';
import { fakePng, PNG_1X1 } from '../test/png.module';
import { BRAND_MAX_BYTES, BrandStore } from './brand.module';
import { ENGINE_ICON_MAX_BYTES, EngineIcons } from './engine-icons.module';
import { FileStore, MemoryFileRegistry } from './file-store.module';
import { importBrandFiles } from './import-brand.util';
import { MAX_SIDE, parsePngUpload, uploadBodyLimit } from './images.module';
import { MemoryObjectStore, parseS3Config } from './object-store.module';

setQuiet(true);

const memory = () => {
  const objects = new MemoryObjectStore();
  const registry = new MemoryFileRegistry();
  return { objects, registry, files: new FileStore(objects, registry) };
};

describe('parsePngUpload', () => {
  const body = (png: Buffer) => ({ data: png.toString('base64') });

  it('accepts a real PNG and reports its size', () => {
    expect(parsePngUpload(body(PNG_1X1), 1024)).toMatchObject({ width: 1, height: 1 });
  });

  it('refuses what is not a PNG, is too big, has an absurd size or is not base64', () => {
    const cases: Array<[unknown, RegExp]> = [
      [null, /esperado/],
      [{ data: '' }, /esperado/],
      [{ data: 5 }, /esperado/],
      [{ data: 'não é base64!' }, /base64/],
      [body(Buffer.from('GIF89a'.padEnd(60))), /PNG/],
      [body(fakePng(10, 10, 5_000)), /grande demais/],
      [body(fakePng(0, 10)), /tamanho inválido/],
      [body(fakePng(MAX_SIDE + 1, 10)), /tamanho inválido/],
    ];
    for (const [input, message] of cases) {
      const r = parsePngUpload(input, 1024);
      expect('error' in r && r.error, JSON.stringify(input)?.slice(0, 40)).toMatch(message);
    }
  });

  it('the body limit leaves room for base64 and the JSON around it', () => {
    expect(uploadBodyLimit(300)).toBeGreaterThan(400);
    expect(uploadBodyLimit(BRAND_MAX_BYTES)).toBeGreaterThan(Math.ceil((BRAND_MAX_BYTES * 4) / 3));
  });
});

describe('parseS3Config', () => {
  it('is off without any CREW_S3_* value', () => {
    expect(parseS3Config({})).toEqual({});
  });

  it('reads the settings, with the defaults for region and bucket', () => {
    expect(parseS3Config({ CREW_S3_ENDPOINT: 'http://garage:3900', CREW_S3_ACCESS_KEY: 'GKx', CREW_S3_SECRET_KEY: 's' })).toEqual({
      config: { endpoint: 'http://garage:3900', region: 'garage', bucket: 'crew', accessKey: 'GKx', secretKey: 's' },
    });
    expect(
      parseS3Config({
        CREW_S3_ENDPOINT: 'https://s3.example.org',
        CREW_S3_ACCESS_KEY: 'a',
        CREW_S3_SECRET_KEY: 'b',
        CREW_S3_REGION: 'eu-1',
        CREW_S3_BUCKET: 'meu',
      }).config,
    ).toMatchObject({ region: 'eu-1', bucket: 'meu' });
  });

  it('a half-filled or malformed configuration stays off and says why', () => {
    expect(parseS3Config({ CREW_S3_ENDPOINT: 'http://garage:3900' }).warning).toMatch(/together/);
    expect(parseS3Config({ CREW_S3_ACCESS_KEY: 'a' }).config).toBeUndefined();
    expect(parseS3Config({ CREW_S3_ENDPOINT: 'nao-e-url', CREW_S3_ACCESS_KEY: 'a', CREW_S3_SECRET_KEY: 'b' }).warning).toMatch(/not a URL/);
  });
});

describe('FileStore', () => {
  it('stores the bytes and registers them; replacing keeps the id and changes the hash', async () => {
    const { objects, files } = memory();
    const a = await files.put({ objectKey: 'brand/logo.png', purpose: 'brand', contentType: 'image/png', body: PNG_1X1 });
    expect(a).toMatchObject({ objectKey: 'brand/logo.png', purpose: 'brand', sizeBytes: PNG_1X1.length });
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await files.read(a)).toEqual(PNG_1X1);
    const b = await files.put({ objectKey: 'brand/logo.png', purpose: 'brand', contentType: 'image/png', body: fakePng(2, 2, 10) });
    expect(b.id).toBe(a.id);
    expect(b.sha256).not.toBe(a.sha256);
    expect(objects.objects.size).toBe(1);
  });

  it('removing takes the row and the object, and removing again is harmless', async () => {
    const { objects, files } = memory();
    const rec = await files.put({ objectKey: 'x/y.png', purpose: 'brand', contentType: 'image/png', body: PNG_1X1 });
    await files.remove(rec);
    expect(await files.record(rec.id)).toBeNull();
    expect(objects.objects.size).toBe(0);
    await expect(files.remove(rec)).resolves.toBeUndefined();
  });
});

describe('BrandStore', () => {
  it('keeps the brand in memory after set, survives a restart, and remove goes back to the default', async () => {
    const { files } = memory();
    const a = new BrandStore(files);
    await a.load();
    expect(a.get('logo')).toBeUndefined();
    await a.set('logo', PNG_1X1);
    expect(a.get('logo')?.body).toEqual(PNG_1X1);

    const b = new BrandStore(files);
    await b.load();
    expect(b.get('logo')?.sha256).toBe(a.get('logo')?.sha256);
    expect(b.get('signage')).toBeUndefined();

    expect(await b.remove('logo')).toBe(true);
    expect(await b.remove('logo')).toBe(false);
    expect(b.get('logo')).toBeUndefined();
    const c = new BrandStore(files);
    await c.load();
    expect(c.get('logo')).toBeUndefined();
  });
});

describe('EngineIcons', () => {
  const setup = () => {
    const { files, objects } = memory();
    const engines = new EngineStore(new MemoryEngineStorage());
    let changes = 0;
    return { files, objects, engines, icons: new EngineIcons(files, engines, () => changes++), changes: () => changes };
  };

  it('sets an icon: the engine gets a versioned URL, the page is told, and the bytes can be read back', async () => {
    const { icons, engines, changes, objects } = setup();
    expect(engines.get('codex')?.icon).toBeUndefined();
    const info = await icons.set('codex', PNG_1X1);
    expect(info?.icon).toMatch(/^\/api\/engines\/codex\/icon\?v=[0-9a-f]{12}$/);
    expect(engines.get('codex')?.icon).toBe(info?.icon);
    expect(changes()).toBe(1);
    expect(objects.objects.has('engines/codex/icon.png')).toBe(true);
    expect((await icons.read('codex'))?.body).toEqual(PNG_1X1);
    expect(await icons.read('claude')).toBeNull();
  });

  it('a new icon changes the URL (so caches refresh); removing goes back to the built-in one and deletes the file', async () => {
    const { icons, engines, objects } = setup();
    const first = (await icons.set('claude', PNG_1X1))?.icon;
    const second = (await icons.set('claude', fakePng(2, 2, 10)))?.icon;
    expect(second).not.toBe(first);
    expect((await icons.remove('claude'))?.icon).toBeUndefined();
    expect(engines.get('claude')?.icon).toBeUndefined();
    expect(objects.objects.size).toBe(0);
    expect(await icons.read('claude')).toBeNull();
  });

  it('an unknown engine is undefined, and its limit is smaller than the brand one', async () => {
    const { icons } = setup();
    expect(await icons.set('nope', PNG_1X1)).toBeUndefined();
    expect(await icons.remove('nope')).toBeUndefined();
    expect(ENGINE_ICON_MAX_BYTES).toBeLessThan(BRAND_MAX_BYTES);
  });
});

describe('importBrandFiles', () => {
  const tmp: string[] = [];
  const dir = () => {
    const d = mkdtempSync(join(tmpdir(), 'crew-brand-'));
    tmp.push(d);
    mkdirSync(join(d, 'brand'));
    return d;
  };

  it('moves the brand PNGs to the store and renames the files; a second run does nothing', async () => {
    const d = dir();
    writeFileSync(join(d, 'brand', 'logo.png'), PNG_1X1);
    writeFileSync(join(d, 'brand', 'signage.png'), PNG_1X1);
    writeFileSync(join(d, 'brand', 'outro.txt'), 'não mexe');
    const brand = new BrandStore(memory().files);
    expect(await importBrandFiles([d, d], brand)).toBe(2);
    expect(brand.get('logo')?.body).toEqual(PNG_1X1);
    expect(readdirSync(join(d, 'brand')).sort()).toEqual(['logo.png.imported', 'outro.txt', 'signage.png.imported']);
    expect(await importBrandFiles([d], brand)).toBe(0);
    for (const x of tmp.splice(0)) rmSync(x, { recursive: true, force: true });
  });

  it('leaves a file that is not a PNG, and one whose name the store already has, where it is', async () => {
    const d = dir();
    writeFileSync(join(d, 'brand', 'logo.png'), 'isto não é uma imagem');
    writeFileSync(join(d, 'brand', 'signage.png'), PNG_1X1);
    const brand = new BrandStore(memory().files);
    await brand.set('signage', fakePng(3, 3, 10));
    expect(await importBrandFiles([d, join(d, 'nao-existe')], brand)).toBe(0);
    expect(readdirSync(join(d, 'brand')).sort()).toEqual(['logo.png', 'signage.png']);
    expect(brand.get('signage')?.body).toEqual(fakePng(3, 3, 10));
    for (const x of tmp.splice(0)) rmSync(x, { recursive: true, force: true });
  });
});
