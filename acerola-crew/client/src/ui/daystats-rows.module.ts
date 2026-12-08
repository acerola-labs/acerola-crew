// "Meu dia": the per-project bars, the per-account cards, the longest-waits ranking and the accessible tables that mirror the
// charts. Pure functions (no DOM), tested through ui/daystats-model.module.test.ts.
import {
  TIMED_STATUSES,
  totalMs,
  type AccountDayStats,
  type RoomDayStats,
  type StatusMs,
  type WaitDayStats,
} from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import { formatAgentTime, segments, STATUS_TEXT, statusSummary, visibleTotal, type Segment, type Visible } from './daystats-status.module';
import { formatInt, formatTokens, formatUSD } from './format.module';

const PERCENT = 100;
/** The narrowest width (%) a wait bar gets, so the shortest wait is still visible. */
const MIN_WAIT_BAR_PCT = 2;

/** One bar of the per-project chart. */
export interface RoomRow {
  id: string;
  name: string;
  ms: StatusMs;
  total: number;
  segments: Segment[];
  /** Time the room waited for the user, as text. */
  waiting: string;
  /** Total visible time of the room, as text. */
  totalText: string;
  label: string;
}

/** Bars per project: common scale (the largest visible total), in the API order (whoever waited for you longest first). */
export function roomRows(rooms: readonly RoomDayStats[], visible: Visible): RoomRow[] {
  const scale = Math.max(0, ...rooms.map((room) => visibleTotal(room.ms, visible)));
  return rooms
    .filter((room) => totalMs(room.ms) > 0)
    .map((room) => {
      const total = visibleTotal(room.ms, visible);
      return {
        id: room.id,
        name: room.name,
        ms: room.ms,
        total,
        segments: segments(room.ms, visible, scale),
        waiting: tr('{0} esperando você', [formatAgentTime(room.ms.waiting)]),
        totalText: tr('{0} no total', [formatAgentTime(total)]),
        label: `${room.name}: ${statusSummary(room.ms, visible)}`,
      };
    });
}

/** One account card of the per-account section. */
export interface AccountCard {
  id: string;
  name: string;
  short: string;
  color: string;
  /** Share of the day's work time (0-100). */
  share: number;
  shareText: string;
  working: string;
  waiting: string;
  sessions: string;
  tokens: string;
  /** null = Codex account (it does not record cost: the card shows only the tokens). */
  cost: string | null;
  /** Codex account (hollow chip). */
  codex: boolean;
}

/** The cost text of an account card: nothing for Codex, a dash when there is no cost. */
function accountCost(account: AccountDayStats, codex: boolean): string | null {
  if (codex) return null;
  return account.counts.costUSD > 0 ? formatUSD(account.counts.costUSD) : '—';
}

/** The sessions line of an account card: sessions, then subagents when there are any. */
function sessionsText(account: AccountDayStats): string {
  const subagents = account.subagents ? ` · ${formatInt(account.subagents)} sub` : '';
  return `${formatInt(account.sessions)} ${account.sessions === 1 ? tr('sessão') : tr('sessões')}${subagents}`;
}

/** `isCodex` says which accounts are Codex's (the day protocol does not carry the tool: it comes from the snapshot or the id). */
export function accountCards(accounts: readonly AccountDayStats[], isCodex: (id: string) => boolean = () => false): AccountCard[] {
  const work = accounts.reduce((total, account) => total + account.ms.working, 0);
  return accounts
    .filter((account) => totalMs(account.ms) > 0 || account.counts.tokensIn > 0)
    .map((account) => {
      const share = work > 0 ? Math.round((account.ms.working / work) * PERCENT) : 0;
      const codex = isCodex(account.id);
      return {
        id: account.id,
        name: account.name,
        short: account.short,
        color: account.color,
        share,
        shareText: tr('{0}% do trabalho do dia', [share]),
        working: formatAgentTime(account.ms.working),
        waiting: formatAgentTime(account.ms.waiting),
        sessions: sessionsText(account),
        tokens: formatTokens(account.counts.tokensIn + account.counts.tokensOut),
        cost: accountCost(account, codex),
        codex,
      };
    });
}

/** One line of the longest-waits ranking. */
export interface WaitRow {
  key: string;
  rank: number;
  duration: string;
  /** Width of the little bar (% of the longest wait). */
  pct: number;
  agentName: string;
  roomName: string;
  account: string;
  /** "14:32–14:44" */
  when: string;
  reason?: string;
  ongoing: boolean;
  label: string;
}

/** The screen-reader sentence of a wait: rank, duration, who, where, when, then the reason and whether it is still going. */
function waitLabel(wait: WaitDayStats, rank: number, when: string): string {
  const base = tr('{0}º: {1}, {2} em {3}, {4}', [rank, formatAgentTime(wait.ms), wait.agentName, wait.roomName, when]);
  const reason = wait.reason ? tr(', para {0}', [wait.reason]) : '';
  const ongoing = wait.ongoing ? tr(', ainda esperando') : '';
  return `${base}${reason}${ongoing}`;
}

/** The ranking lines of the longest waits, longest first. */
export function waitRows(waits: readonly WaitDayStats[], clock: (time: number) => string): WaitRow[] {
  const longest = Math.max(1, ...waits.map((wait) => wait.ms));
  return waits.map((wait, index) => {
    const when = wait.ongoing ? tr('desde {0}', [clock(wait.start)]) : `${clock(wait.start)}–${clock(wait.end)}`;
    const row: WaitRow = {
      key: `${wait.agentId}|${wait.start}`,
      rank: index + 1,
      duration: formatAgentTime(wait.ms),
      pct: Math.max(MIN_WAIT_BAR_PCT, (wait.ms / longest) * PERCENT),
      agentName: wait.agentName,
      roomName: wait.roomName,
      account: wait.account,
      when,
      ongoing: !!wait.ongoing,
      label: waitLabel(wait, index + 1, when),
    };
    if (wait.reason) row.reason = wait.reason;
    return row;
  });
}

/** Rows of a status table: [name, each visible status..., total]. */
export function statusTable<T extends { ms: StatusMs }>(
  items: readonly T[],
  name: (item: T) => string,
  visible: Visible,
): { head: string[]; rows: string[][] } {
  const columns = TIMED_STATUSES.filter((status) => visible.has(status));
  return {
    head: [...columns.map((status) => STATUS_TEXT[status]), 'Total'],
    rows: items.map((item) => [
      name(item),
      ...columns.map((status) => (item.ms[status] > 0 ? formatAgentTime(item.ms[status]) : '—')),
      formatAgentTime(visibleTotal(item.ms, visible)),
    ]),
  };
}
