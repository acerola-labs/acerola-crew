// Where the bytes of the app's files live: an S3-compatible bucket (Garage in the compose; any S3 works). The rest of the
// app talks to `ObjectStore`, never to the SDK.
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** An object read from the store: its bytes and its content type. */
export interface StoredObject {
  body: Buffer;
  contentType: string;
}

/** Where the bytes of the app's files live: put, get, delete and a health check. */
export interface ObjectStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** The object, or null when there is none under that key. */
  get(key: string): Promise<StoredObject | null>;
  /** Deletes the object; deleting one that is not there is not an error. */
  delete(key: string): Promise<void>;
  /** Throws when the store cannot be reached or the bucket is missing. */
  check(): Promise<void>;
}

/** Store that lives only in this process (tests). */
export class MemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, StoredObject>();

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body: Buffer.from(body), contentType });
  }

  async get(key: string): Promise<StoredObject | null> {
    const stored = this.objects.get(key);
    return stored ? { body: Buffer.from(stored.body), contentType: stored.contentType } : null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async check(): Promise<void> {}
}

/** Connection settings of the S3 store. */
export interface S3Config {
  /** Base URL of the S3 API (http://garage:3900 in the compose). */
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

const NOT_FOUND = new Set(['NoSuchKey', 'NotFound']);

/** The S3-backed object store (Garage or any S3-compatible service). */
export class S3ObjectStore implements ObjectStore {
  private readonly client: S3Client;

  constructor(private readonly config: S3Config) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
      // Garage and most self-hosted stores answer on one host: the bucket goes in the path, not in the host name.
      forcePathStyle: true,
      // Fail in seconds, not minutes, when the store is down: the page waits for these calls.
      requestHandler: { requestTimeout: 10_000, connectionTimeout: 3_000 },
      maxAttempts: 2,
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async get(key: string): Promise<StoredObject | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      return { body: Buffer.from(await res.Body!.transformToByteArray()), contentType: res.ContentType ?? 'application/octet-stream' };
    } catch (err) {
      if (
        NOT_FOUND.has((err as { name?: string }).name ?? '') ||
        (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404
      )
        return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  async check(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.config.bucket }));
  }

  /** Closes the idle connections (shutdown, tests). */
  close(): void {
    this.client.destroy();
  }
}

/**
 * The S3 settings from the environment, or undefined when the object store is not configured (the app then runs without
 * stored files). A configuration with only part of the values is a mistake worth saying out loud.
 */
export function parseS3Config(env: NodeJS.ProcessEnv): { config?: S3Config; warning?: string } {
  const endpoint = env.CREW_S3_ENDPOINT?.trim();
  const accessKey = env.CREW_S3_ACCESS_KEY?.trim();
  const secretKey = env.CREW_S3_SECRET_KEY?.trim();
  if (!endpoint && !accessKey && !secretKey) return {};
  if (!endpoint || !accessKey || !secretKey)
    return { warning: 'CREW_S3_ENDPOINT, CREW_S3_ACCESS_KEY and CREW_S3_SECRET_KEY must be set together; the file store stays off.' };
  try {
    new URL(endpoint);
  } catch {
    return { warning: `CREW_S3_ENDPOINT is not a URL (${endpoint}); the file store stays off.` };
  }
  return {
    config: {
      endpoint,
      region: env.CREW_S3_REGION?.trim() || 'garage',
      bucket: env.CREW_S3_BUCKET?.trim() || 'crew',
      accessKey,
      secretKey,
    },
  };
}
