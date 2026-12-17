// Tables of the `history` schema: the daily statistics ("where did my day go"). Column documentation lives in the
// migration (COMMENT ON), next to the DDL. A day is stored as rows, never as a JSON blob, so it can be queried:
// per hour the time of every agent in each state and the counts, then the same split by room and by account.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { TimelineRecord } from '../../../shared/timeline/timeline.module';
import { history } from './namespaces.data';

/** Time spent in each state (milliseconds of agent time: two agents working 1 h = 2 h) and the counts of an hour. */
const measures = () => ({
  msWaiting: doublePrecision('ms_waiting').notNull().default(0),
  msWorking: doublePrecision('ms_working').notNull().default(0),
  msIdle: doublePrecision('ms_idle').notNull().default(0),
  msShell: doublePrecision('ms_shell').notNull().default(0),
  prompts: doublePrecision('prompts').notNull().default(0),
  toolCalls: doublePrecision('tool_calls').notNull().default(0),
  tasksDone: doublePrecision('tasks_done').notNull().default(0),
  tokensIn: doublePrecision('tokens_in').notNull().default(0),
  tokensOut: doublePrecision('tokens_out').notNull().default(0),
  costUsd: doublePrecision('cost_usd').notNull().default(0),
});

/** One row per day of the statistics (the parent of the hours and the labels). */
export const dayStats = history.table('day_stats', {
  day: date('day', { mode: 'string' }).primaryKey(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Totals per hour of a day: the measures and the wait time of each hour. */
export const dayStatsHours = history.table(
  'day_stats_hours',
  {
    day: date('day', { mode: 'string' })
      .notNull()
      .references(() => dayStats.day, { onDelete: 'cascade' }),
    hourStart: timestamp('hour_start', { withTimezone: true }).notNull(),
    waitWallMs: doublePrecision('wait_wall_ms').notNull().default(0),
    ...measures(),
  },
  (table) => [primaryKey({ name: 'day_stats_hours_pkey', columns: [table.day, table.hourStart] })],
);

/** The totals of an hour split by room or by account (kind says which). */
export const dayStatsParts = history.table(
  'day_stats_parts',
  {
    day: date('day', { mode: 'string' }).notNull(),
    hourStart: timestamp('hour_start', { withTimezone: true }).notNull(),
    kind: text('kind').notNull(),
    itemKey: text('item_key').notNull(),
    ...measures(),
  },
  (table) => [
    primaryKey({ name: 'day_stats_parts_pkey', columns: [table.day, table.hourStart, table.kind, table.itemKey] }),
    foreignKey({
      name: 'day_stats_parts_hour_fk',
      columns: [table.day, table.hourStart],
      foreignColumns: [dayStatsHours.day, dayStatsHours.hourStart],
    }).onDelete('cascade'),
    check('day_stats_parts_kind_valid', sql`${table.kind} in ('room', 'account')`),
  ],
);

/** Which agent was in which room and account during each hour. */
export const dayStatsPresence = history.table(
  'day_stats_presence',
  {
    day: date('day', { mode: 'string' }).notNull(),
    hourStart: timestamp('hour_start', { withTimezone: true }).notNull(),
    agentKey: text('agent_key').notNull(),
    roomKey: text('room_key').notNull(),
    accountKey: text('account_key').notNull(),
  },
  (table) => [
    primaryKey({ name: 'day_stats_presence_pkey', columns: [table.day, table.hourStart, table.agentKey] }),
    foreignKey({
      name: 'day_stats_presence_hour_fk',
      columns: [table.day, table.hourStart],
      foreignColumns: [dayStatsHours.day, dayStatsHours.hourStart],
    }).onDelete('cascade'),
  ],
);

/** Display names of the rooms and accounts of a day (and the short name and color of each account). */
export const dayStatsLabels = history.table(
  'day_stats_labels',
  {
    day: date('day', { mode: 'string' })
      .notNull()
      .references(() => dayStats.day, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    itemKey: text('item_key').notNull(),
    name: text('name').notNull(),
    short: text('short'),
    color: text('color'),
  },
  (table) => [
    primaryKey({ name: 'day_stats_labels_pkey', columns: [table.day, table.kind, table.itemKey] }),
    check('day_stats_labels_kind_valid', sql`${table.kind} in ('room', 'account')`),
  ],
);

/** Each wait period of an agent in the day, with its start, end and reason (when known). */
export const dayStatsWaits = history.table(
  'day_stats_waits',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    day: date('day', { mode: 'string' })
      .notNull()
      .references(() => dayStats.day, { onDelete: 'cascade' }),
    agentKey: text('agent_key').notNull(),
    agentName: text('agent_name').notNull(),
    roomKey: text('room_key').notNull(),
    accountKey: text('account_key').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }).notNull(),
    reason: text('reason'),
    isOpen: boolean('is_open').notNull().default(false),
  },
  (table) => [index('day_stats_waits_day_idx').on(table.day), check('day_stats_waits_range', sql`${table.endedAt} >= ${table.startedAt}`)],
);

/** The office timeline the timelapse plays: a keyframe now and then and a delta for every change in between. */
export const timelineFrames = history.table(
  'timeline_frames',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    day: date('day', { mode: 'string' }).notNull(),
    at: timestamp('at', { withTimezone: true }).notNull(),
    kind: text('kind').notNull(),
    bytes: integer('bytes').notNull(),
    payload: jsonb('payload').$type<TimelineRecord>().notNull(),
  },
  (table) => [
    index('timeline_frames_day_idx').on(table.day, table.id),
    check('timeline_frames_kind_valid', sql`${table.kind} in ('k', 'd', 'end')`),
    check('timeline_frames_bytes_positive', sql`${table.bytes} > 0`),
  ],
);
