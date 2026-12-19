// Integration test against a real S3-compatible store (Garage, see .config/docker/compose.dev.yml). Skipped without
// CREW_TEST_S3_ENDPOINT, CREW_TEST_S3_ACCESS_KEY and CREW_TEST_S3_SECRET_KEY (bucket: CREW_TEST_S3_BUCKET, default "crew").
// Every object the test writes goes under a prefix of its own and is deleted at the end.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgFileRegistry } from '../db/repositories/files.module';
import { adminUrl, throwawayDatabase } from '../db/test-database.module';
import { setQuiet } from '../log.module';
import { fakePng, PNG_1X1 } from '../test/png.module';
import { BrandStore } from './brand.module';
import { FileStore } from './file-store.module';
import { S3ObjectStore, type S3Config } from './object-store.module';

setQuiet(true);

const endpoint = process.env.CREW_TEST_S3_ENDPOINT;
const accessKey = process.env.CREW_TEST_S3_ACCESS_KEY;
const secretKey = process.env.CREW_TEST_S3_SECRET_KEY;
const config: S3Config | null =
  endpoint && accessKey && secretKey
    ? { endpoint, region: 'garage', bucket: process.env.CREW_TEST_S3_BUCKET || 'crew', accessKey, secretKey }
    : null;
const prefix = `test-${randomBytes(4).toString('hex')}`;

describe.skipIf(!config)('S3ObjectStore against a real store', () => {
  // The body of a skipped describe still runs while the file is collected: nothing here may need the configuration yet.
  let store: S3ObjectStore;
  beforeAll(() => {
    store = new S3ObjectStore(config!);
  });
  const written: string[] = [];
  const key = (name: string) => {
    const k = `${prefix}/${name}`;
    written.push(k);
    return k;
  };
  afterAll(async () => {
    for (const k of written) await store.delete(k);
    store.close();
  });

  it('reaches the bucket', async () => {
    await expect(store.check()).resolves.toBeUndefined();
  });

  it('puts, gets (bytes and type) and deletes an object', async () => {
    const k = key('a.png');
    await store.put(k, PNG_1X1, 'image/png');
    const got = await store.get(k);
    expect(got?.body).toEqual(PNG_1X1);
    expect(got?.contentType).toBe('image/png');
    await store.delete(k);
    expect(await store.get(k)).toBeNull();
    // Deleting what is not there is not an error.
    await expect(store.delete(k)).resolves.toBeUndefined();
  });

  it('an object that was never there is null, not an error', async () => {
    expect(await store.get(`${prefix}/nao-existe.png`)).toBeNull();
  });

  it('overwrites an object and carries a body of a megabyte', async () => {
    const k = key('big.bin');
    await store.put(k, Buffer.from('um'), 'text/plain');
    const big = randomBytes(1024 * 1024);
    await store.put(k, big, 'application/octet-stream');
    expect((await store.get(k))?.body.equals(big)).toBe(true);
  });

  it('a wrong secret or a missing bucket fails loudly instead of looking like "no object"', async () => {
    const wrongSecret = new S3ObjectStore({ ...config!, secretKey: '0'.repeat(64) });
    await expect(wrongSecret.check()).rejects.toThrow();
    await expect(wrongSecret.get(`${prefix}/x`)).rejects.toThrow();
    wrongSecret.close();
    const missing = new S3ObjectStore({ ...config!, bucket: `nao-existe-${prefix}` });
    await expect(missing.check()).rejects.toThrow();
    missing.close();
  });
});

describe.skipIf(!config || !adminUrl)('the brand through the real store and Postgres', () => {
  const database = throwawayDatabase();
  let objects: S3ObjectStore;
  beforeAll(() => {
    objects = new S3ObjectStore(config!);
  });
  afterAll(async () => {
    await objects.delete('brand/logo.png');
    await objects.delete('brand/signage.png');
    objects.close();
  });

  it('keeps the brand across a restart: the bytes in the bucket, the row in storage.files', async () => {
    const a = new BrandStore(new FileStore(objects, new PgFileRegistry(database.db)));
    await a.set('logo', PNG_1X1);
    await a.set('signage', fakePng(2, 2, 10));

    const b = new BrandStore(new FileStore(objects, new PgFileRegistry(database.db)));
    await b.load();
    expect(b.get('logo')?.body).toEqual(PNG_1X1);
    expect(b.get('signage')?.body).toEqual(fakePng(2, 2, 10));
    const { rows } = await database.pool.query(
      'select object_key, purpose, content_type, size_bytes::int as n from storage.files order by object_key',
    );
    expect(rows).toEqual([
      { object_key: 'brand/logo.png', purpose: 'brand', content_type: 'image/png', n: PNG_1X1.length },
      { object_key: 'brand/signage.png', purpose: 'brand', content_type: 'image/png', n: fakePng(2, 2, 10).length },
    ]);

    expect(await b.remove('logo')).toBe(true);
    expect(await objects.get('brand/logo.png')).toBeNull();
    expect((await database.pool.query('select 1 from storage.files')).rowCount).toBe(1);
  });
});
