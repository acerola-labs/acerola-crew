// Usage limit warning: decides, for each account and window (5 h session or week), whether a threshold (80% and 95%)
// was crossed just now and has not been warned about in this cycle. Pure functions: no DOM, clock or storage
// (the quota-watch.module.ts component handles the storage and the push). Tests in ui/quota-alert.module.test.ts.
import { tr } from '../../../shared/i18n.module';
import { isDemoId } from '../../../shared/timeline/timeline.module';
import type { AccountInfo, Notice } from '../../../shared/types.type';
import { FIVE_HOURS_MS, formatResetAt, usageWindowView, WEEK_MS } from './format.module';
import { providerOf, showsProviderTag } from './provider.module';
import { cardState } from './usage-card-state.module';

/** A usage percentage that triggers a warning. */
export type QuotaThreshold = 80 | 95;
/** The usage window of an account that is being watched. */
export type QuotaWindowKey = 'fiveHour' | 'sevenDay';

/** Thresholds that are warned about, in increasing order. */
export const QUOTA_THRESHOLDS = [80, 95] as const;
/** Difference of `resetsAt` up to which two readings are still the same cycle. */
export const CYCLE_TOLERANCE_MS = 10 * 60_000;
/** `localStorage` key with the state of the cycles. */
export const QUOTA_KEY = 'crew:quota-alerts';

const MAX_STATE_ENTRIES = 40;

/** A stored cycle: the resetsAt that identifies it and the thresholds already handled (warned or only recorded). */
export interface QuotaCycle {
  resetsAt: number;
  done: QuotaThreshold[];
}
/** `localStorage` `crew:quota-alerts`: key `${accountId}|${window}`. At most 40 entries. */
export type QuotaState = Record<string, QuotaCycle>;
/** In memory only: last valid percentage seen by this page, per `${accountId}|${window}`. */
export type QuotaLast = Record<string, number>;

/** One reading of a usage window, with what was known before it. */
export interface QuotaSample {
  pct: number;
  resetsAt: number | undefined;
  prevPct: number | undefined;
  cycle: QuotaCycle | undefined;
}
/** What to do with a reading: which threshold to warn about, the cycle to remember and whether to ignore it. */
export interface QuotaDecision {
  notify: QuotaThreshold | null;
  cycle: QuotaCycle | undefined;
  /** Reading from a cycle older than the stored one: ignored, it does not update the previous reading. */
  skip: boolean;
}

/** The threshold to warn about: the highest one just reached, only when the cycle is not new and the percentage rose past it. */
function thresholdToNotify(reached: readonly QuotaThreshold[], fresh: boolean, prevPct: number | undefined): QuotaThreshold | null {
  const top = reached.length > 0 ? reached[reached.length - 1] : undefined;
  if (top === undefined || fresh || prevPct === undefined) return null;
  return prevPct < top ? top : null;
}

/** Decides whether this reading crossed a threshold not yet handled in the cycle. Pure: does not mutate the input. */
export function decideQuota(sample: QuotaSample): QuotaDecision {
  const { pct, resetsAt, prevPct, cycle } = sample;
  if (resetsAt === undefined || !Number.isFinite(resetsAt)) return { notify: null, cycle, skip: false };
  const fresh = !cycle || resetsAt - cycle.resetsAt > CYCLE_TOLERANCE_MS;
  if (!fresh && cycle.resetsAt - resetsAt > CYCLE_TOLERANCE_MS) return { notify: null, cycle, skip: true };
  const base: QuotaCycle = fresh ? { resetsAt, done: [] } : cycle;
  const reached = QUOTA_THRESHOLDS.filter((threshold) => pct >= threshold && !base.done.includes(threshold));
  const next: QuotaCycle = reached.length === 0 ? base : { resetsAt: base.resetsAt, done: [...base.done, ...reached] };
  return { notify: thresholdToNotify(reached, fresh, prevPct), cycle: next, skip: false };
}

type NoticeBuilder = (label: string, pct: number, reset: string) => string;

/** Warning text per threshold and window. */
const NOTICE_TEXT: Record<QuotaThreshold, Record<QuotaWindowKey, NoticeBuilder>> = {
  80: {
    fiveHour: (label, pct, reset) => tr('⚠️ {0}: {1}% da sessão de 5 h usados (reinicia {2})', [label, pct, reset]),
    sevenDay: (label, pct, reset) => tr('⚠️ {0}: {1}% da semana usados (reinicia {2})', [label, pct, reset]),
  },
  95: {
    fiveHour: (label, pct, reset) => tr('🚨 {0}: perto do limite, {1}% da sessão de 5 h usados (reinicia {2})', [label, pct, reset]),
    sevenDay: (label, pct, reset) => tr('🚨 {0}: perto do limite, {1}% da semana usados (reinicia {2})', [label, pct, reset]),
  },
};

/** The text of the warning: `label` is the account, `pct` the real percentage read, `reset` the reset time from `formatResetAt`. */
// quality-allow: positional signature fixed by the existing tests that call it
export function quotaNoticeText(label: string, key: QuotaWindowKey, threshold: QuotaThreshold, pct: number, reset: string): string {
  return NOTICE_TEXT[threshold][key](label, pct, reset);
}

/** The fields of an account that the quota watch reads. */
export type QuotaAccount = Pick<AccountInfo, 'id' | 'name' | 'provider' | 'usage' | 'usageStatus'>;
/** Everything `evaluateQuota` needs to look at one frame of the snapshot. */
export interface QuotaInput {
  accounts: readonly QuotaAccount[];
  now: number;
  hidden: readonly string[];
  state: QuotaState;
  last: QuotaLast;
}
/** The warnings to show and the updated state. */
export interface QuotaResult {
  notices: Notice[];
  state: QuotaState;
  last: QuotaLast;
  /** The returned state differs from the received one (only then is it worth storing). */
  changed: boolean;
}

const QUOTA_WINDOWS: readonly (readonly [QuotaWindowKey, number])[] = [
  ['fiveHour', FIVE_HOURS_MS],
  ['sevenDay', WEEK_MS],
];

/** The mutable result being built while the accounts are walked (copies of the inputs). */
interface QuotaAccumulator {
  state: QuotaState;
  last: QuotaLast;
  notices: Notice[];
  now: number;
}

/** Key of an account window in the state and in the last readings. */
function windowKey(accountId: string, key: QuotaWindowKey): string {
  return `${accountId}|${key}`;
}

/** Looks at one window of one account: updates the last reading and cycle, and adds a warning when due. */
function evaluateWindow(account: QuotaAccount, window: { key: QuotaWindowKey; windowMs: number }, acc: QuotaAccumulator): void {
  const usage = account.usage;
  const win = usage?.[window.key];
  if (!usage || !win) return;
  const view = usageWindowView(win, usage.fetchedAt, acc.now, window.windowMs);
  if (!view || view.pct === null) return;
  const stateKey = windowKey(account.id, window.key);
  const decision = decideQuota({ pct: view.pct, resetsAt: win.resetsAt, prevPct: acc.last[stateKey], cycle: acc.state[stateKey] });
  if (decision.skip) return;
  acc.last[stateKey] = view.pct;
  if (decision.cycle) acc.state[stateKey] = decision.cycle;
  if (decision.notify === null || win.resetsAt === undefined) return;
  const label = account.name + (showsProviderTag(providerOf(account), account.name) ? ' · Codex' : '');
  acc.notices.push({
    id: `quota:${account.id}:${window.key}:${decision.notify}:${win.resetsAt}`,
    level: 'warn',
    text: quotaNoticeText(label, window.key, decision.notify, view.pct, formatResetAt(win.resetsAt, acc.now)),
    at: acc.now,
  });
}

/** Looks at the windows of one account that is not hidden and has a usable usage card. */
function evaluateAccount(account: QuotaAccount, acc: QuotaAccumulator): void {
  if (cardState(account) !== 'ok' || !account.usage) return;
  for (const [key, windowMs] of QUOTA_WINDOWS) evaluateWindow(account, { key, windowMs }, acc);
}

/**
 * Evaluates the accounts of a frame of the snapshot and returns the warnings to show, with the state of the cycles and
 * the previous readings updated. Skips a `demo:` account, a hidden one or one whose card is not `ok`; a renewed window
 * does not count. Does not mutate the inputs.
 */
export function evaluateQuota(input: QuotaInput): QuotaResult {
  const acc: QuotaAccumulator = { state: { ...input.state }, last: { ...input.last }, notices: [], now: input.now };
  for (const account of input.accounts) {
    if (isDemoId(account.id)) continue;
    if (input.hidden.includes(account.id)) {
      // Hidden does not warn and forgets the previous reading: when shown again, the first reading is only a baseline (QUOTA-17).
      for (const [key] of QUOTA_WINDOWS) delete acc.last[windowKey(account.id, key)];
      continue;
    }
    evaluateAccount(account, acc);
  }
  // A cycle that already ended does not need to be remembered any more.
  for (const key of Object.keys(acc.state)) if (acc.state[key].resetsAt + CYCLE_TOLERANCE_MS <= input.now) delete acc.state[key];
  return { notices: acc.notices, state: acc.state, last: acc.last, changed: JSON.stringify(acc.state) !== JSON.stringify(input.state) };
}

/** Reads one stored cycle, or undefined when it is not `{resetsAt: finite number, done: list}`. */
function sanitizeCycle(raw: unknown): QuotaCycle | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const { resetsAt, done } = raw as { resetsAt?: unknown; done?: unknown };
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || !Array.isArray(done)) return undefined;
  return { resetsAt, done: QUOTA_THRESHOLDS.filter((threshold) => done.includes(threshold)) };
}

/** Validates what came from `localStorage`: only `{resetsAt: finite number, done: list of 80 and 95}` per key; the rest is dropped. */
export function sanitizeQuotaState(raw: unknown): QuotaState {
  const out: QuotaState = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_STATE_ENTRIES) break;
    const cycle = sanitizeCycle(value);
    if (cycle) out[key] = cycle;
  }
  return out;
}
