// Observed accounts + the usage of each one: the Crew mod (recommended) and the /usage cache
// written in .claude.json. Local files only: no credentials and no network calls.
//
// The Claude Code accounts come from the config dirs (detectAccounts). Those of other tools (Codex) arrive from
// outside, discovered by their source (setProviderAccounts), with ids unique across all accounts; their usage is also
// pushed by the source (setUsage), alongside the statusline and the Claude Code /usage cache.
import { basename, resolve } from 'node:path';
import type { AccountInfo, AccountUsage, Provider } from '../../shared/types.type';
import { log } from '../log.module';
import { detectAccounts, type DetectedAccount } from './detect.module';
import type { AccountNames } from './names.module';
import { StatuslineUsageReader, type StatuslineUsage } from './statusline.module';
import { usageFromCache, UsageStore, type UsageSource, type UsageView } from './usage.module';
import { tr } from '../../shared/i18n.module';

/** An account observed by the service: its id, tool, config dir and detected metadata. */
export interface AccountEntry {
  id: string;
  /** The account's tool. */
  provider: Provider;
  /** Config dir read by this process (in Docker, the mounted path). */
  dir: string;
  detected: DetectedAccount;
}

/** Account of another tool (e.g. a CODEX_HOME), discovered by its source. */
export interface ProviderAccountInput {
  /** Folder read by this process (in Docker, the mounted path). */
  dir: string;
  /**
   * Metadata for display. `id` is the desired one (e.g. ".codex"): if another account already uses this id, it gets "~2", "~3"...
   * (the final id comes back in setProviderAccounts). `provider` is filled in by the service.
   */
  detected: DetectedAccount;
}

/** Options for AccountsService: which dirs to watch, where to read the usage from, and the timers. */
export interface AccountsServiceOptions {
  /** Names the user chose for the accounts; without it every account shows the name detected from its config dir. */
  names?: AccountNames;
  dirs: string[];
  home: string;
  env: NodeJS.ProcessEnv;
  onChange: () => void;
  now?: () => number;
  /** Reload interval of .claude.json (usage cache). */
  refreshMs?: number;
  /** Folder with the usage captured from the statusline (the Crew mod). Without it, the source is off. */
  usageDir?: string;
  /** Reload interval of the statusline folder (default 5 s). */
  statuslineMs?: number;
}

/** Keeps the observed accounts (Claude Code and other tools) and their usage, notifying onChange when something changes. */
export class AccountsService {
  readonly usage = new UsageStore();
  /** Claude Code accounts (config dirs). */
  private list_: AccountEntry[] = [];
  /** Accounts of the other tools, per tool (setProviderAccounts). */
  private external = new Map<Provider, AccountEntry[]>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private statuslineTimer: ReturnType<typeof setInterval> | null = null;
  private readonly statusline: StatuslineUsageReader | null;
  /** Signature of the usage shown (the status changes on its own with time: ok -> stale, windows reset). */
  private usageSig = '';
  private readonly now: () => number;

  constructor(private readonly opts: AccountsServiceOptions) {
    this.now = opts.now ?? Date.now;
    this.statusline = opts.usageDir ? new StatuslineUsageReader(opts.usageDir) : null;
    this.refresh();
    this.refreshStatusline();
  }

  /** Rereads metadata and the usage cache (cheap: two or three small JSONs). */
  refresh(): void {
    let detected: DetectedAccount[];
    try {
      detected = detectAccounts(this.opts.dirs, { home: this.opts.home, env: this.opts.env });
    } catch (err) {
      log.warnOnce('detect-accounts', tr('Falha ao detectar contas: {0}', [String(err).slice(0, 120)]));
      return;
    }
    const next = this.opts.dirs.map((dir, i): AccountEntry => ({ id: detected[i].id, provider: 'claude', dir, detected: detected[i] }));
    let changed =
      JSON.stringify(next.map((entry) => ({ ...entry.detected, cachedUsage: undefined }))) !==
      JSON.stringify(this.list_.map((entry) => ({ ...entry.detected, cachedUsage: undefined })));
    this.list_ = next;
    for (const entry of next) {
      const cache = usageFromCache(entry.detected.cachedUsage);
      if (cache) changed = this.usage.set(entry.id, cache) || changed;
      else changed = this.usage.clear(entry.id, 'cache') || changed;
    }
    if (this.usageViewChanged()) changed = true;
    if (changed) this.opts.onChange();
  }

  /**
   * Rereads the files of the Crew mod and applies to each account the most recent one that matches
   * (by config dir; otherwise by id/basename). An account with no file loses the 'statusline' source.
   */
  refreshStatusline(): void {
    if (!this.statusline) return;
    let files: StatuslineUsage[];
    try {
      files = this.statusline.read(this.now());
    } catch (err) {
      log.warnOnce('statusline-read', tr('Falha ao ler o uso do statusline: {0}', [String(err).slice(0, 120)]));
      return;
    }
    let changed = false;
    for (const entry of this.list_) {
      const mine = files.filter((file) => this.fileMatches(entry, file));
      const best = mine.reduce<StatuslineUsage | undefined>(
        (acc, file) => (!acc || file.usage.fetchedAt > acc.usage.fetchedAt ? file : acc),
        undefined,
      );
      if (best) changed = this.usage.set(entry.id, best.usage) || changed;
      else changed = this.usage.clear(entry.id, 'statusline') || changed;
    }
    if (this.usageViewChanged()) changed = true;
    if (changed) this.opts.onChange();
  }

  private fileMatches(entry: AccountEntry, file: StatuslineUsage): boolean {
    if (file.configDir) {
      const dir = resolve(file.configDir);
      if (dir === resolve(entry.detected.configDir) || dir === resolve(entry.dir)) return true;
      // Same folder name but a different path: only valid if no other account has that path.
      if (this.list_.some((other) => resolve(other.detected.configDir) === dir || resolve(other.dir) === dir)) return false;
      return basename(dir) === entry.id;
    }
    return !!file.accountId && file.accountId === entry.id;
  }

  /**
   * Replaces the accounts of a tool that is not Claude Code (its source calls it at each discovery). Unique ids
   * across all accounts: an id already used (by a Claude Code account, by another tool, or repeated in the
   * list) gets "~2", "~3"... in list order. Returns the entries with the final ids, in the same order: these are
   * the ones that go into AgentInfo.account. An account that left loses its stored usage.
   */
  setProviderAccounts(provider: Exclude<Provider, 'claude'>, list: readonly ProviderAccountInput[]): readonly AccountEntry[] {
    const next = this.uniqueEntries(provider, list);
    const prev = this.external.get(provider) ?? [];
    let changed = JSON.stringify(prev) !== JSON.stringify(next);
    for (const entry of prev) if (!next.some((nextEntry) => nextEntry.id === entry.id)) changed = this.usage.forget(entry.id) || changed;
    if (next.length) this.external.set(provider, next);
    else this.external.delete(provider);
    if (this.usageViewChanged()) changed = true;
    if (changed) this.opts.onChange();
    return next;
  }

  /** Entries of a tool's accounts with ids unique across every other account (a repeated id gets "~2", "~3"...). */
  private uniqueEntries(provider: Exclude<Provider, 'claude'>, list: readonly ProviderAccountInput[]): AccountEntry[] {
    const taken = new Set(this.list_.map((entry) => entry.id));
    for (const [otherProvider, entries] of this.external) if (otherProvider !== provider) for (const entry of entries) taken.add(entry.id);
    return list.map((input): AccountEntry => {
      const base = input.detected.id || basename(input.dir) || input.dir;
      let id = base;
      for (let suffix = 2; taken.has(id); suffix++) id = `${base}~${suffix}`;
      taken.add(id);
      return { id, provider, dir: input.dir, detected: { ...input.detected, id, provider } };
    });
  }

  /**
   * Usage pushed by a source (e.g. Codex's, read from the session files): stored by its origin
   * (`usage.source`), alongside the others; the most recent one counts (highest fetchedAt). Returns true if something changed.
   */
  setUsage(accountId: string, usage: AccountUsage): boolean {
    const changed = this.usage.set(accountId, usage);
    const viewChanged = this.usageViewChanged();
    if (changed || viewChanged) this.opts.onChange();
    return changed;
  }

  /** Forgets the usage of an origin of the account (e.g. the source no longer has numbers). Returns true if something changed. */
  clearUsage(accountId: string, source: UsageSource): boolean {
    const changed = this.usage.clear(accountId, source);
    const viewChanged = this.usageViewChanged();
    if (changed || viewChanged) this.opts.onChange();
    return changed;
  }

  /** Has the usage shown changed (even on its own, with time: ok -> stale, windows reset)? */
  private usageViewChanged(): boolean {
    const now = this.now();
    const sig = JSON.stringify(this.allEntries().map((entry) => this.usage.view(entry.id, now)));
    if (sig === this.usageSig) return false;
    this.usageSig = sig;
    return true;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.refresh(), this.opts.refreshMs ?? 60_000);
    this.timer.unref?.();
    if (this.statusline) {
      this.statuslineTimer = setInterval(() => this.refreshStatusline(), this.opts.statuslineMs ?? 5_000);
      this.statuslineTimer.unref?.();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.statuslineTimer) clearInterval(this.statuslineTimer);
    this.timer = null;
    this.statuslineTimer = null;
  }

  /** Claude Code accounts (the watcher, the history and the statusline are only theirs). */
  entries(): readonly AccountEntry[] {
    return this.list_;
  }

  /** Accounts of one tool. */
  entriesOf(provider: Provider): readonly AccountEntry[] {
    return provider === 'claude' ? this.list_ : (this.external.get(provider) ?? []);
  }

  /** Accounts of all tools: the Claude Code ones first. */
  allEntries(): readonly AccountEntry[] {
    if (!this.external.size) return this.list_;
    return [...this.list_, ...[...this.external.values()].flat()];
  }

  idForDir(dir: string): string | undefined {
    const abs = resolve(dir);
    return this.allEntries().find((entry) => resolve(entry.dir) === abs)?.id;
  }

  find(id: string): AccountEntry | undefined {
    return this.allEntries().find((entry) => entry.id === id);
  }

  /** Name shown for the account: the one the user chose, or the detected one. */
  displayName(id: string): string | undefined {
    return this.opts.names?.get(id) ?? this.find(id)?.detected.name;
  }

  /** Sets the name of the account (empty goes back to the detected name). Returns the name now shown, or undefined if there is no such account. */
  rename(id: string, name: string): string | undefined {
    const entry = this.find(id);
    if (!entry || !this.opts.names) return undefined;
    this.opts.names.set(id, entry.provider, name);
    this.opts.onChange();
    return this.displayName(id);
  }

  usageView(id: string): UsageView {
    return this.usage.view(id, this.now());
  }

  /** Accounts (of all tools) in the protocol format; `sessions` = open sessions per account. */
  list(sessions: ReadonlyMap<string, number>): AccountInfo[] {
    const now = this.now();
    return this.allEntries().map((entry) => {
      const detected = entry.detected;
      const view = this.usage.view(entry.id, now);
      const info: AccountInfo = {
        id: entry.id,
        short: detected.short,
        name: this.opts.names?.get(entry.id) ?? detected.name,
        color: detected.color,
        configDir: detected.configDir,
        sessions: sessions.get(entry.id) ?? 0,
        usageStatus: view.status,
      };
      // Absent = 'claude' (the snapshot of the Claude Code accounts does not change).
      if (entry.provider !== 'claude') info.provider = entry.provider;
      if (detected.email) info.email = detected.email;
      if (detected.organization) info.organization = detected.organization;
      if (detected.plan) info.plan = detected.plan;
      if (view.usage) info.usage = view.usage;
      return info;
    });
  }
}
