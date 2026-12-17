// A terminal opened through an intermediary (a .bat, a wrapper) adopts the PID of the Claude Code that the intermediary started.
import { tr } from '../../../shared/i18n.module';
import { log } from '../../log.module';
import { descendsFrom, type ProcParent } from '../procinfo.util';
import type { Pty, PtyAccount } from './types.type';

/**
 * When the opened process is not Claude Code itself (a .bat, a wrapper): how long to look, in the session
 * registry, for a new PID that descends from it, and how often to check.
 */
const ADOPT_EVERY_MS = 1_000;
const ADOPT_TRIES = 120;

/** What adopting needs from the outside: the registry's PIDs, the process tree, a pause and a change notice. */
export interface AdoptDeps {
  sessionPids: (accountDir: string) => number[];
  parents: () => Promise<Map<number, ProcParent>>;
  sleep: (delayMs: number) => Promise<void>;
  onChange: () => void;
}

/** What one round of the search looks at: the opened PID, the PIDs known so far and the ones in the registry now. */
interface Round {
  own: number;
  known: Set<number>;
  pids: number[];
}

/** One round: the first new PID that descends from the opened process becomes the terminal's agent (true = adopted). */
async function adoptChild(pty: Pty, account: PtyAccount, round: Round, deps: AdoptDeps): Promise<boolean> {
  const fresh = round.pids.filter((pid) => !round.known.has(pid));
  if (!fresh.length) return false;
  for (const pid of fresh) round.known.add(pid);
  const parents = await deps.parents();
  const child = fresh.find((pid) => descendsFrom(pid, round.own, parents));
  if (child === undefined || pty.info.exitedAt !== undefined) return false;
  pty.info.pid = child;
  pty.info.agentId = `${account.id}:${child}`;
  log.info(tr('Terminal {0}: o Claude Code é o processo {1} (aberto por um intermediário).', [pty.info.id, child]));
  deps.onChange();
  return true;
}

/**
 * The agent of this terminal is `<account>:<pid of Claude Code>`. Usually the process opened is Claude Code itself;
 * with an intermediary (a .bat, a wrapper), the one writing `<account>/sessions/<pid>.json` is a child process of it.
 * Then the terminal becomes the first new PID in the registry that descends from the opened process.
 */
export async function adoptClaudePid(pty: Pty, account: PtyAccount, deps: AdoptDeps): Promise<void> {
  const own = pty.proc.pid;
  // Before the first await: the records that already existed do not belong to this terminal.
  const known = new Set(deps.sessionPids(account.dir));
  for (let i = 0; i < ADOPT_TRIES && pty.info.exitedAt === undefined; i++) {
    await deps.sleep(ADOPT_EVERY_MS);
    const pids = deps.sessionPids(account.dir);
    if (pids.includes(own)) return;
    if (await adoptChild(pty, account, { own, known, pids }, deps)) return;
  }
}
