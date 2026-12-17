// The Codex accounts of the source (source.module.ts): the ones detected from the folders, their final ids in the
// AccountsService and the per-account state (rollout index, locks, usage) that the source keeps between cycles.
import type { SourceInfo } from '../../../../shared/types.type';
import type { DetectedAccount } from '../../../accounts/detect.module';
import type { AccountEntry } from '../../../accounts/service.module';
import { detectCodexAccounts } from '../accounts.util';
import { RolloutIndex } from '../files.module';
import type { CodexAccount, CodexSourceOptions, ThreadTracker } from './types.util';

/** Keeps the Codex accounts of a source and registers them in the AccountsService. */
export class CodexAccounts {
  /** The accounts with their state, in the order of the folders. */
  accs: CodexAccount[] = [];
  /** The accounts as the AccountsService knows them (final ids). */
  entries: readonly AccountEntry[] = [];
  /** What was detected from each folder (name, color, config folder). */
  detected: DetectedAccount[] = [];

  constructor(
    private readonly opts: CodexSourceOptions,
    private readonly now: () => number,
  ) {}

  /** Detects the accounts of the folders, avoiding the short names and colors of the Claude Code accounts. */
  detect(env: NodeJS.ProcessEnv): void {
    const claude = this.opts.accounts.entries();
    this.detected = detectCodexAccounts(this.opts.dirs, {
      env,
      home: this.opts.home,
      taken: { shorts: claude.map((entry) => entry.detected.short), colors: claude.map((entry) => entry.detected.color) },
    });
  }

  /** Registers the accounts again in the AccountsService, always in the same order: the ids do not change. */
  register(): void {
    const entries = this.opts.accounts.setProviderAccounts(
      'codex',
      this.opts.dirs.map((dir, i) => ({ dir, detected: this.detected[i] })),
    );
    this.entries = entries;
    const prev = new Map(this.accs.map((acc) => [acc.dir, acc]));
    this.accs = entries.map((entry) => this.accountOf(entry, prev.get(entry.dir)));
  }

  /** The account of an entry: the one already known (with its id updated) or a new one. */
  private accountOf(entry: AccountEntry, old: CodexAccount | undefined): CodexAccount {
    if (old) {
      old.id = entry.id;
      old.configDir = entry.detected.configDir;
      return old;
    }
    return {
      id: entry.id,
      dir: entry.dir,
      configDir: entry.detected.configDir,
      index: new RolloutIndex(entry.dir, this.now),
      locks: null,
      recent: new Set(),
      recentAt: -Infinity,
      usageScanAt: -Infinity,
    };
  }

  /** One line per account for the sources list: its folder, how many main sessions are in the office and whether it reads. */
  sources(threads: Map<string, ThreadTracker>): SourceInfo[] {
    return this.accs.map((acc) => {
      let sessions = 0;
      for (const thread of threads.values()) if (thread.acc === acc && thread.kind === 'main' && thread.inOffice) sessions++;
      const info: SourceInfo = { label: acc.id, provider: 'codex', path: acc.configDir, sessions, ok: !acc.error };
      if (acc.error) info.error = acc.error;
      return info;
    });
  }
}
