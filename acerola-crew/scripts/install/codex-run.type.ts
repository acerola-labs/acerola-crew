// Types shared by the steps of the Codex installer run.
import type { RunOptions } from './codex-args.util';
import type { Health } from './codex-hook-file.util';
import type { NodeProbe } from './codex-node.util';

/** Everything the installer reads from the machine, injected so that tests never touch the real one. */
export interface RunContext {
  env: NodeJS.ProcessEnv;
  home: string;
  now: Date;
  hookPath: string;
  out: (line: string) => void;
  /** Asks the /api/health of Crew (tests inject a fake). */
  health?: (port: number) => Promise<Health | undefined>;
  /** Platform where Codex runs the hooks (absent = process.platform). win32: windowsHookCommand. */
  platform?: NodeJS.Platform;
  /** Version of a Node (see chooseNode and createNodeProbe); absent = it does not ask and uses `node` (tests run no shells). */
  nodeProbe?: NodeProbe;
  /** Node candidates when the login shell's one (on Windows, the PATH one) is old. */
  nodeCandidates?: readonly string[];
}

/** What every step of one run knows: the options, the context and the hook command line. */
export interface RunScope {
  opts: RunOptions;
  ctx: RunContext;
  /** The command written into the hooks. */
  command: string;
}

/** What the folders of one run add up to. */
export interface RunTotals {
  failures: number;
  changed: number;
  /** Events with a new or changed hook, to approve in /hooks. */
  approve: Set<string>;
  /** Commands that were replaced by the new one. */
  replaced: Set<string>;
}
