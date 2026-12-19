// Account names chosen by the user (the usage card), kept per account id. Without a name the account shows the name
// detected from its config dir. Kept in memory and saved through `AccountNameStorage` (Postgres).
import type { Provider } from '../../shared/types.type';
import { errMsg, log } from '../log.module';

/** Longest account name accepted, in characters. */
export const ACCOUNT_NAME_MAX = 40;

/** Persistence port for the account names chosen by the user. */
export interface AccountNameStorage {
  /** Every chosen name, by account id. */
  load(): Promise<Map<string, string>>;
  /** Stores the name of the account; null removes it. */
  save(id: string, provider: Provider, name: string | null): Promise<void>;
}

/** Storage that lives only in this process: tests. */
export class MemoryAccountNameStorage implements AccountNameStorage {
  readonly data = new Map<string, string>();

  async load(): Promise<Map<string, string>> {
    return new Map(this.data);
  }

  async save(id: string, _provider: Provider, name: string | null): Promise<void> {
    if (name) this.data.set(id, name);
    else this.data.delete(id);
  }
}

/** Holds the account names in memory and saves every change through the storage, in order. */
export class AccountNames {
  private names = new Map<string, string>();
  private queue: Promise<void> = Promise.resolve();

  /** `storage` null = memory only (tests). */
  constructor(private readonly storage: AccountNameStorage | null = null) {}

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      this.names = await this.storage.load();
    } catch (err) {
      log.warn(`could not read the account names (${errMsg(err)}); using the detected names.`);
    }
  }

  get(id: string): string | undefined {
    return this.names.get(id);
  }

  /** Sets the name of the account; empty goes back to the detected name. Returns what was stored (undefined = detected name). */
  set(id: string, provider: Provider, name: string): string | undefined {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_NAME_MAX);
    if (clean) this.names.set(id, clean);
    else this.names.delete(id);
    const storage = this.storage;
    if (storage)
      this.queue = this.queue
        .then(() => storage.save(id, provider, clean || null))
        .catch((err) => log.warn(`could not save the account name (${errMsg(err)}).`));
    return clean || undefined;
  }

  /** Resolves when every write made so far has finished (shutdown, tests). */
  flush(): Promise<void> {
    return this.queue;
  }
}
