import { tr } from '../i18n.module';
import { DayData, newBucket } from './stats-day-data.module';
import type { AccountMeta, HourBucket, StatsPart, WaitRecord } from './stats-day-data.type';
import type { StatsCounts, StatusMs } from './stats-keys.data';
import { DEFAULT_ACCOUNT_COLOR, DEFAULT_ACCOUNT_SHORT, HOUR_MS, MAX_WAITS_PER_DAY } from './stats-limits.config';
import { finiteNonNegative } from './stats-numbers.util';

/** Defensive reading: the file may be truncated, edited by hand or from another version. */
const READ_LIMITS = { hours: 30, parts: 500, agents: 5_000, text: 512, name: 120, short: 3, color: 32 };
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;

function cleanText(value: unknown, max = READ_LIMITS.text): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** The entries of `value` when it is an array, limited to `max`; otherwise nothing. */
function entriesOf(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function msFrom(value: unknown): StatusMs {
  const source = asRecord(value) ?? {};
  return {
    waiting: finiteNonNegative(source.waiting),
    working: finiteNonNegative(source.working),
    idle: finiteNonNegative(source.idle),
    shell: finiteNonNegative(source.shell),
  };
}

function countsFrom(value: unknown): StatsCounts {
  const source = asRecord(value) ?? {};
  return {
    prompts: finiteNonNegative(source.prompts),
    toolCalls: finiteNonNegative(source.toolCalls),
    tasksDone: finiteNonNegative(source.tasksDone),
    tokensIn: finiteNonNegative(source.tokensIn),
    tokensOut: finiteNonNegative(source.tokensOut),
    costUSD: finiteNonNegative(source.costUSD),
  };
}

function partsFrom(value: unknown): Map<string, StatsPart> {
  const parts = new Map<string, StatsPart>();
  for (const item of entriesOf(value, READ_LIMITS.parts)) {
    if (!Array.isArray(item)) continue;
    const key = cleanText(item[0]);
    const part = asRecord(item[1]);
    if (key && part) parts.set(key, { ms: msFrom(part.ms), counts: countsFrom(part.counts) });
  }
  return parts;
}

function agentsFrom(value: unknown): Map<string, [string, string]> {
  const agents = new Map<string, [string, string]>();
  for (const item of entriesOf(value, READ_LIMITS.agents)) {
    if (!Array.isArray(item)) continue;
    const key = cleanText(item[0]);
    if (key) agents.set(key, [cleanText(item[1]) ?? '', cleanText(item[2]) ?? '']);
  }
  return agents;
}

function hourFrom(value: unknown): HourBucket | undefined {
  const source = asRecord(value);
  if (!source || typeof source.t !== 'number' || !Number.isFinite(source.t) || source.t % HOUR_MS !== 0) return undefined;
  const bucket = newBucket(source.t);
  bucket.ms = msFrom(source.ms);
  bucket.waitWallMs = finiteNonNegative(source.waitWallMs);
  bucket.counts = countsFrom(source.counts);
  bucket.rooms = partsFrom(source.rooms);
  bucket.accounts = partsFrom(source.accounts);
  bucket.agents = agentsFrom(source.agents);
  return bucket;
}

function readRooms(day: DayData, value: unknown): void {
  for (const item of entriesOf(value, READ_LIMITS.parts)) {
    if (!Array.isArray(item)) continue;
    const id = cleanText(item[0]);
    const name = cleanText(item[1], READ_LIMITS.name);
    if (id && name) day.rooms.set(id, name);
  }
}

function accountMetaFrom(meta: Record<string, unknown>, id: string): AccountMeta {
  const color = cleanText(meta.color, READ_LIMITS.color);
  return {
    name: cleanText(meta.name, READ_LIMITS.name) ?? id,
    short: cleanText(meta.short, READ_LIMITS.short) ?? DEFAULT_ACCOUNT_SHORT,
    color: color && HEX_COLOR.test(color) ? color : DEFAULT_ACCOUNT_COLOR,
  };
}

function readAccounts(day: DayData, value: unknown): void {
  for (const item of entriesOf(value, READ_LIMITS.parts)) {
    if (!Array.isArray(item)) continue;
    const id = cleanText(item[0]);
    const meta = asRecord(item[1]);
    if (id && meta) day.accounts.set(id, accountMetaFrom(meta, id));
  }
}

function waitFrom(value: unknown): WaitRecord | undefined {
  const source = asRecord(value);
  if (!source) return undefined;
  const agentId = cleanText(source.agentId);
  const start = finiteNonNegative(source.start);
  const end = finiteNonNegative(source.end);
  if (!agentId || !start || end < start) return undefined;
  const wait: WaitRecord = {
    agentId,
    agentName: cleanText(source.agentName, READ_LIMITS.name) ?? tr('Agente'),
    roomId: cleanText(source.roomId) ?? '',
    account: cleanText(source.account) ?? '',
    start,
    end,
  };
  const reason = cleanText(source.reason, READ_LIMITS.name);
  if (reason) wait.reason = reason;
  if (source.open === true) wait.open = true;
  return wait;
}

function readWaits(day: DayData, value: unknown): void {
  for (const item of entriesOf(value, MAX_WAITS_PER_DAY)) {
    const wait = waitFrom(item);
    if (wait) day.waits.push(wait);
  }
}

/** Builds the DayData from the JSON of the file; null when it is not recognizable. */
export function parseDayFile(raw: unknown, key: string): DayData | null {
  const source = asRecord(raw);
  if (!source || source.version !== 1 || !Array.isArray(source.hours)) return null;
  const day = new DayData(key);
  day.updatedAt = finiteNonNegative(source.updatedAt);
  for (const item of source.hours.slice(0, READ_LIMITS.hours)) {
    const bucket = hourFrom(item);
    if (bucket) day.hours.set(bucket.t, bucket);
  }
  readRooms(day, source.rooms);
  readAccounts(day, source.accounts);
  readWaits(day, source.waits);
  return day;
}
