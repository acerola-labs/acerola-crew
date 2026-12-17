// Plan usage of the Codex accounts (source.ts): the newest among the sessions goes to the AccountsService, with the plan; an
// account with no open session re-reads it from the recent rollouts at boot and every USAGE_RESCAN_MS. The accounts and the
// detected ones come from the source and are read at the time of the call (registering the accounts again replaces the
// list); nothing here reads `auth.json`.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountUsage } from '../../../../shared/types.type';
import type { DetectedAccount } from '../../../accounts/detect.module';
import { FileTail } from '../../tail.module';
import { codexPlanLabel } from '../accounts.util';
import { parseRolloutName, rolloutDirs } from '../files.module';
import { createCodexState, parseRolloutLine } from '../rollout/rollout.util';
import type { CodexAccount, CodexSourceOptions, ThreadTracker } from './types.util';

/** Account without an open session (at boot and on the re-read): how many recent rollouts to try until one with the plan usage is found. */
const SEED_USAGE_FILES = 8;
/**
 * Account without an open session: the plan usage is re-read from the rollouts every so often (a short session, such as a
 * `codex exec`, may have run and been archived between two cycles without ever entering the office).
 */
export const USAGE_RESCAN_MS = 60_000;

/** What the plan usage reads and changes in the Codex source. */
export interface UsageHost {
  readonly opts: Pick<CodexSourceOptions, 'accounts'>;
  readonly threads: Map<string, ThreadTracker>;
  now(): number;
  accs(): CodexAccount[];
  detected(): DetectedAccount[];
  register(): void;
}

/** Keeps the plan usage of each Codex account up to date, from its sessions and its rollouts. */
export class CodexUsage {
  constructor(private readonly src: UsageHost) {}

  // ---------------------------------------------------------------- plan usage

  /**
   * Accounts without an open session: re-reads the usage every USAGE_RESCAN_MS with the boot scan (all date folders and the
   * archived ones). The mtime only chooses the files to open; the newest usage wins by the line's time (pushUsage).
   */
  rescanUsage(now: number): void {
    for (const acc of this.src.accs()) {
      if (now - acc.usageScanAt < USAGE_RESCAN_MS) continue;
      acc.usageScanAt = now;
      if (!this.hasOpenSession(acc)) this.seedUsage(acc);
    }
  }

  /** The account has a main agent in the office (its usage arrives through the session's new lines). */
  hasOpenSession(acc: CodexAccount): boolean {
    for (const tracker of this.src.threads.values()) if (tracker.acc === acc && tracker.kind === 'main' && tracker.inOffice) return true;
    return false;
  }

  /** Usage of the account (and the plan along with it): the most recent among its sessions wins. */
  pushUsage(acc: CodexAccount, usage: AccountUsage, plan: string | undefined): void {
    if (acc.usage && usage.fetchedAt < acc.usage.fetchedAt) return;
    acc.usage = usage;
    this.src.opts.accounts.setUsage(acc.id, usage);
    this.pushPlan(acc, plan);
  }

  /** The plan (rate_limits.plan_type) goes into the account. */
  pushPlan(acc: CodexAccount, plan: string | undefined): void {
    const label = codexPlanLabel(plan);
    if (label && label !== acc.plan) {
      acc.plan = label;
      const index = this.src.accs().indexOf(acc);
      if (index >= 0 && this.src.detected()[index]) {
        this.src.detected()[index] = { ...this.src.detected()[index], plan: label };
        this.src.register();
      }
    }
  }

  /**
   * Account without an open session (at boot and every USAGE_RESCAN_MS): the newest usage by the line's time among the
   * rollouts read (and only if it is newer than the current one; it becomes "stale" with age: the Codex numbers only renew
   * while some session is running). The mtime only chooses the SEED_USAGE_FILES files to open, across ALL date folders (a
   * resumed session keeps going in the file of the old folder) and in the archived ones; all of them are read, because the
   * last one may have no `token_count` at all (a session with no reply, or archived right away) and a file touched now may
   * have older numbers than another's.
   */
  seedUsage(acc: CodexAccount): void {
    const files: Array<{ path: string; mtimeMs: number }> = [];
    for (const dir of rolloutDirs(acc.dir)) {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const parsedName = parseRolloutName(name);
        if (!parsedName || parsedName.compressed) continue;
        try {
          files.push({ path: join(dir, name), mtimeMs: statSync(join(dir, name)).mtimeMs });
        } catch {
          // gone
        }
      }
    }
    files.sort((left, right) => right.mtimeMs - left.mtimeMs);
    let plan: string | undefined;
    // Every candidate is read: a file with a newer mtime may have an older usage line than another's.
    let best: { usage: AccountUsage; plan?: string } | undefined;
    for (const file of files.slice(0, SEED_USAGE_FILES)) {
      try {
        const tail = new FileTail(file.path);
        tail.seekTail(256 * 1024);
        const state = createCodexState();
        for (let i = 0; i < 4; i++) {
          const result = tail.read();
          for (const line of result.lines) parseRolloutLine(state, line, { idPrefix: '', now: this.src.now(), activities: false });
          if (!result.more) break;
        }
        plan ??= state.planType;
        if (state.usage && (!best || state.usage.fetchedAt > best.usage.fetchedAt)) best = { usage: state.usage, plan: state.planType };
      } catch {
        // unreadable right now: try the next one
      }
    }
    if (best) return this.pushUsage(acc, best.usage, best.plan ?? plan);
    if (!acc.plan) this.pushPlan(acc, plan);
  }
}
