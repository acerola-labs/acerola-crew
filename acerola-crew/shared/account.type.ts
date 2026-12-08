// Protocol types about accounts and their usage limits. Pure code: no Node or DOM APIs.
import type { Provider } from './agent.type';

/** A plan usage limit window (e.g. the 5h session, the week). */
export interface UsageWindow {
  /** Percentage used, 0–100. */
  utilization: number;
  /** When the window resets (epoch ms). */
  resetsAt?: number;
}

/** A usage window as Codex reports it in `rate_limits` (identified by its duration, not by its position). */
export interface UsageWindowInfo {
  /** Duration of the window in minutes (300 = 5 h, 10080 = week). */
  windowMinutes: number;
  usedPercent: number;
  /** Epoch ms of the reset, if Codex reported it. */
  resetsAt?: number;
}

/** The usage numbers of an account. */
export interface AccountUsage {
  /** The 5-hour session. */
  fiveHour?: UsageWindow;
  /** The weekly limit (all models). */
  sevenDay?: UsageWindow;
  sevenDayOpus?: UsageWindow;
  sevenDaySonnet?: UsageWindow;
  /**
   * Origin of the numbers (all are local files written by the tool itself):
   * - 'statusline': captured live and written to ~/.crew/usage/<account>.json by the Crew mod (mod/crew, recommended)
   *   (the statusline `rate_limits` field);
   * - 'cache': `cachedUsageUtilization` written by Claude Code itself (updates when someone runs /usage);
   * - 'codex': `rate_limits` from the Codex session files (they only renew while some session is running).
   */
  source: 'cache' | 'statusline' | 'codex';
  /** Who wrote the live file ('statusline'): the Crew mod in Claude Code. */
  via?: 'mod' | 'tap';
  /**
   * Account without quota or credits to use right now (Codex: null `rate_limits.primary`, e.g. workspace credits used up).
   * It is not "0% used": the windows are absent.
   */
  noQuota?: boolean;
  /** Codex: the meters the plan has, in the order of the rate_limits (primary, secondary). Absent = use fiveHour/sevenDay. */
  windows?: UsageWindowInfo[];
  /** When the numbers were obtained at the origin (epoch ms). */
  fetchedAt: number;
}

/** A Claude account (a config dir: ~/.claude, ~/.claude-conta2, ...) or a Codex one (a CODEX_HOME: ~/.codex). */
export interface AccountInfo {
  /** = AgentInfo.account (basename of the config dir, e.g. ".claude"); unique among the accounts of every tool. */
  id: string;
  /** The account's tool; absent = 'claude'. */
  provider?: Provider;
  /** Very short label (1–3 characters), e.g. "C" and "D" — shortcuts detected in the shell — or derived. */
  short: string;
  /** Friendly name. E.g. "Account C" (in PT). */
  name: string;
  email?: string;
  organization?: string;
  /** Plan, when known (e.g. "Max", "Pro"). */
  plan?: string;
  /** Identification color of the account (hex). */
  color: string;
  configDir: string;
  /** Sessions open right now in this account. */
  sessions: number;
  usage?: AccountUsage;
  /**
   * - ok: recent numbers;
   * - stale: old numbers (e.g. the /usage cache from hours ago);
   * - disabled: no numbers (mod not installed and no /usage cache).
   */
  usageStatus: 'ok' | 'stale' | 'disabled';
}
