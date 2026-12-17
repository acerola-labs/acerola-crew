// Reads the delivery files for the office. In Node mode the server itself reads; in Docker, what sits in a mounted
// folder (the account folders, e.g. screenshots in projects/) is read here, and the rest is fetched by the host helper:
// POST /api/host/files/poll hands out the requested paths and /api/host/files/ack returns the content (base64). Every
// read goes through checkFile (deliveries/files.ts), here and in the helper. The files read are kept in a small
// in-memory cache.
// The file list of a project (the `@` in the message box, deliveries/project-files.ts) goes through the same path:
// the server lists in Node mode; in Docker, the request goes out in the same round with `list: true` and the helper
// returns the paths. The list of each project is fresh for LIST_FRESH_MS.
// And, in Docker, the attachments of a message in the box (spawn/attachments.ts): the request goes out with
// `write: true` and the files in base64; the helper writes them to ~/.crew/attachments/ and returns the paths.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tr } from '../../shared/i18n.module';
import { HostWait, pollWithWait } from '../host-wait.component';
import { checkFile } from './files.component';
import type { Attachment } from '../spawn/attachments.module';
import { ackEntries, fetchResultOf, listResultOf, writeResultOf, type AckEntry } from './fetcher/ack.util';
import type { FetchResult, HostFileRequest, ListResult, Pending, PendingList, PendingWrite, WriteResult } from './fetcher/types.type';
import { listProjectFiles, type ProjectFiles } from './project-files.module';

/** How long after its last round the host helper still counts as present. */
export const HOST_PRESENCE_MS = 10_000;
/** How long a request waits for the helper to answer before it times out. */
export const WAIT_MS = 20_000;
const CACHE_MAX_BYTES = 80 * 1024 * 1024;
const MAX_PENDING = 16;
/** A project's file list is fresh for this long; the lists of the last LIST_CACHE_MAX projects are kept. */
export const LIST_FRESH_MS = 30_000;
const LIST_CACHE_MAX = 8;

export type { FetchResult, HostFileRequest, ListResult, WriteResult } from './fetcher/types.type';

/** Options for FileFetcher: how to read, check and list files, and which clock to use. */
export interface FileFetcherOptions {
  /** Node mode: reads straight from disk. */
  direct?: boolean;
  /** Docker: the host path inside the container, when the folder is mounted (undefined = it is not). */
  mapHostPath?: (path: string) => string | undefined;
  read?: (path: string) => Buffer;
  check?: typeof checkFile;
  listFiles?: typeof listProjectFiles;
  now?: () => number;
}

/** Reads project files for the office: directly in Node mode, through the host helper in Docker, with small caches. */
export class FileFetcher {
  private readonly cache = new Map<string, Buffer>();
  private cacheBytes = 0;
  private readonly pending = new Map<string, Pending>();
  private readonly lists = new Map<string, { at: number; value: ProjectFiles }>();
  private readonly pendingLists = new Map<string, PendingList>();
  private readonly pendingWrites = new Map<string, PendingWrite>();
  /** In-progress listing per project: whoever asks again in the middle waits for the same one. */
  private readonly listing = new Map<string, Promise<ListResult>>();
  private readonly host: HostWait;
  private readonly now: () => number;

  constructor(private readonly opts: FileFetcherOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.host = new HostWait(HOST_PRESENCE_MS, this.now);
  }

  hostAvailable(): boolean {
    return this.host.present();
  }

  async get(path: string): Promise<FetchResult> {
    const hit = this.cache.get(path);
    if (hit) {
      this.cache.delete(path);
      this.cache.set(path, hit);
      return { data: hit };
    }
    const local = this.opts.direct ? path : this.opts.mapHostPath?.(path);
    if (local) {
      const localResult = this.readLocal(local);
      if ('data' in localResult || this.opts.direct) return localResult;
    }
    if (this.opts.direct) return { error: tr('arquivo não encontrado'), status: 404 };
    if (!this.hostAvailable()) return { error: tr('o auxiliar do computador (npm run codex:bridge) não está rodando'), status: 503 };
    if (this.pending.size >= MAX_PENDING) return { error: tr('arquivos demais sendo buscados: tente de novo'), status: 429 };
    const result = await new Promise<FetchResult>((done) => {
      const pendingFetch: Pending = { id: randomUUID(), path, sent: false, at: this.now(), done };
      this.enqueue(this.pending, pendingFetch, () => done({ error: tr('o computador não respondeu a tempo'), status: 504 }));
    });
    if ('data' in result) this.remember(path, result.data);
    return result;
  }

  /**
   * The files that can be cited in the project at `root` (the project folder on the computer). In Node mode the server
   * lists; in Docker, the host helper lists. The list is fresh for LIST_FRESH_MS.
   */
  list(root: string): Promise<ListResult> {
    const hit = this.lists.get(root);
    if (hit && this.now() - hit.at < LIST_FRESH_MS) return Promise.resolve(hit.value);
    const running = this.listing.get(root);
    if (running) return running;
    const request = this.listNow(root).then((listResult) => {
      this.listing.delete(root);
      if ('files' in listResult) {
        this.lists.delete(root);
        this.lists.set(root, { at: this.now(), value: listResult });
        if (this.lists.size > LIST_CACHE_MAX) this.lists.delete(this.lists.keys().next().value as string);
      }
      return listResult;
    });
    this.listing.set(root, request);
    return request;
  }

  private async listNow(root: string): Promise<ListResult> {
    if (this.opts.direct) {
      const listResult = (this.opts.listFiles ?? listProjectFiles)(root);
      return 'error' in listResult ? { error: listResult.error, status: 404 } : listResult;
    }
    if (!this.hostAvailable()) return { error: tr('o auxiliar do computador (npm run codex:bridge) não está rodando'), status: 503 };
    if (this.pendingLists.size >= MAX_PENDING) return { error: tr('arquivos demais sendo buscados: tente de novo'), status: 429 };
    return new Promise<ListResult>((done) => {
      const pendingList: PendingList = { id: randomUUID(), root, sent: false, done };
      this.enqueue(this.pendingLists, pendingList, () => done({ error: tr('o computador não respondeu a tempo'), status: 504 }));
    });
  }

  /**
   * Writes a message's attachments to the computer (Docker: through the host helper) and returns the paths, in order.
   * `id` identifies the message (it becomes part of the folder name).
   */
  write(id: string, files: readonly Attachment[]): Promise<WriteResult> {
    if (!this.hostAvailable()) return Promise.resolve({ error: tr('o auxiliar do computador (npm run codex:bridge) não está rodando') });
    if (this.pendingWrites.size >= MAX_PENDING) return Promise.resolve({ error: tr('arquivos demais sendo buscados: tente de novo') });
    return new Promise<WriteResult>((done) => {
      const pendingWrite: PendingWrite = { id: `${id}:${randomUUID()}`, files, sent: false, done };
      this.enqueue(this.pendingWrites, pendingWrite, () => done({ error: tr('o computador não respondeu a tempo') }));
    });
  }

  /** Parks a request until the helper answers: wakes the helper's wait and gives up (with `onTimeout`) after WAIT_MS. */
  private enqueue<T extends { id: string }>(table: Map<string, T>, entry: T, onTimeout: () => void): void {
    table.set(entry.id, entry);
    this.host.wake();
    setTimeout(() => {
      if (table.delete(entry.id)) onTimeout();
    }, WAIT_MS).unref?.();
  }

  /** Helper round: marks presence and hands out the requested paths (files to read and folders to list). */
  poll(): HostFileRequest[] {
    this.host.seen();
    const out: HostFileRequest[] = [];
    for (const pendingFetch of this.pending.values()) {
      if (pendingFetch.sent) continue;
      pendingFetch.sent = true;
      out.push({ id: pendingFetch.id, path: pendingFetch.path });
    }
    for (const pendingList of this.pendingLists.values()) {
      if (pendingList.sent) continue;
      pendingList.sent = true;
      out.push({ id: pendingList.id, path: pendingList.root, list: true });
    }
    for (const pendingWrite of this.pendingWrites.values()) {
      if (pendingWrite.sent) continue;
      pendingWrite.sent = true;
      out.push({
        id: pendingWrite.id,
        path: '',
        write: true,
        files: pendingWrite.files.map((file) => ({ name: file.name, type: file.type, data: file.data.toString('base64') })),
      });
    }
    return out;
  }

  /** Round with waiting (?wait=1): with nothing requested, it stays parked until a request arrives or `waitMs` passes. */
  pollWait(waitMs: number, signal?: AbortSignal): Promise<HostFileRequest[]> {
    return pollWithWait(this.host, () => this.poll(), waitMs, signal);
  }

  ack(raw: unknown): void {
    this.host.seen();
    for (const entry of ackEntries(raw)) this.settle(entry);
  }

  /** Hands the helper's result to the request it answers (a list, a write or a file); an unknown id is ignored. */
  private settle(entry: AckEntry): void {
    const id = typeof entry.id === 'string' ? entry.id : undefined;
    if (id === undefined) return;
    const listed = this.pendingLists.get(id);
    if (listed) {
      this.pendingLists.delete(listed.id);
      listed.done(listResultOf(entry));
      return;
    }
    const written = this.pendingWrites.get(id);
    if (written) {
      this.pendingWrites.delete(written.id);
      written.done(writeResultOf(entry, written.files.length));
      return;
    }
    const pendingFetch = this.pending.get(id);
    if (!pendingFetch) return;
    this.pending.delete(pendingFetch.id);
    pendingFetch.done(fetchResultOf(entry));
  }

  private readLocal(path: string): FetchResult {
    const checked = (this.opts.check ?? checkFile)(path);
    if ('error' in checked) return { error: checked.error, status: checked.error === tr('arquivo não encontrado') ? 404 : 403 };
    try {
      const data = (this.opts.read ?? readFileSync)(checked.path);
      this.remember(path, data);
      return { data };
    } catch {
      return { error: tr('arquivo ilegível'), status: 404 };
    }
  }

  private remember(path: string, data: Buffer): void {
    if (data.length > CACHE_MAX_BYTES / 4) return;
    // Reinserting a key that was already in the cache first removes the old entry:
    // a plain `set` would replace the value and its bytes would be counted twice.
    this.forget(path);
    this.cache.set(path, data);
    this.cacheBytes += data.length;
    for (const [k, cachedData] of this.cache) {
      if (this.cacheBytes <= CACHE_MAX_BYTES) break;
      this.cache.delete(k);
      // Each removed entry gives its bytes back to the total; without that the total
      // only grows and the cache starts evicting everything.
      this.cacheBytes -= cachedData.length;
    }
  }

  /** Removes the entry (if any) and gives its bytes back to the total. */
  private forget(path: string): void {
    const old = this.cache.get(path);
    if (!old) return;
    this.cache.delete(path);
    this.cacheBytes -= old.length;
  }
}
