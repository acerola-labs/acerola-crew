// Types shared by the steps of the mod installer run.
import type { ClaudeRunner } from './claude-cli.service';
import type { RunOptions } from './mod-args.util';

/** What the status uses from /api/health (`messages` only exists from the Crew with messages through the office). */
export interface HealthInfo {
  permissions?: boolean;
  messages?: boolean;
}

/** Everything the installer reads from the machine, injected so that tests never touch the real one. */
export interface RunContext {
  env: NodeJS.ProcessEnv;
  home: string;
  now: Date;
  /** Repository root (the marketplace). */
  root: string;
  /** Version of package.json. */
  version: string;
  claude: ClaudeRunner;
  out: (line: string) => void;
  /** Asks the /api/health of Crew in the status (tests inject a fake). */
  health?: (port: number) => Promise<HealthInfo | undefined>;
}

/** What every step of one run knows. */
export interface RunScope {
  opts: RunOptions;
  ctx: RunContext;
}

/** What the accounts of one run add up to. */
export interface RunTotals {
  failures: number;
  changed: number;
}

/** One account to work on: its folder, how it is called in the output and the environment of its CLI calls. */
export interface AccountRun {
  dir: string;
  label: string;
  env: NodeJS.ProcessEnv;
}
