// Fictitious "My day" history for the demo mode. Pure (no Node/DOM): the server uses it in the demo bucket and the browser in
// ?mock=1. It fills from yesterday (since midnight) up to now with plausible work days (busy morning and afternoon, calmer lunch,
// almost idle night) in the projects and accounts of the demo itself, so the panel has something to show as soon as the demo turns
// on. Deterministic by the seed; nothing here comes from real data.
// Rooms of the Codex account only add tokens (Codex does not record cost).
import {
  addDays,
  dayKeyOf,
  dayStart,
  HOUR_MS,
  hourStart,
  localHourOf,
  type AgentRef,
  type StatsBook,
  type StatsView,
  type TimedStatus,
} from '../daystats.module';
import { hash32, mulberry32 } from '../hash.util';
import { tr } from '../i18n.module';
import { accountsByRoom, addExtraProjects, buildFakeRooms, demoAccountsOf, type Between, type FakeRoom } from './daystats-rooms.util';

/** Work intensity per local hour (0 = idle, 1 = peak). */
const HOURLY_INTENSITY = [
  0.03, 0.01, 0, 0, 0, 0, 0.02, 0.1, 0.4, 0.75, 0.95, 0.85, 0.4, 0.55, 0.9, 1, 0.95, 0.8, 0.55, 0.35, 0.3, 0.25, 0.15, 0.06,
];

const WAIT_REASONS = [tr('aprovar uma permissão'), tr('responder uma pergunta'), tr('escolher uma opção'), tr('aprovar o plano')];

/** Below this level a room does nothing in the hour. */
const MIN_ROOM_LEVEL = 0.04;
/** Above this level a room has two main agents working instead of one. */
const TWO_MAINS_LEVEL = 0.6;
const MAX_WORKING_SHARE = 0.92;
/** Share of the hour an idle main agent is expected to be present (before subtracting the other statuses). */
const PRESENCE_SHARE = 0.9;
const MINUTE_MS = 60_000;
/** Waits shorter than this are not turned into episodes. */
const MIN_SEEDED_WAIT_MS = 30_000;
/** The remaining wait time below which no further episode is made. */
const MIN_EPISODE_MS = 5_000;
const MAX_EPISODES = 3;
const COST_ROUNDING = 10_000;
const PRICE_PER_INPUT_TOKEN = 0.3e-6;
const PRICE_PER_OUTPUT_TOKEN = 15e-6;

/** Everything the seeding of one hour shares between the rooms. */
interface SeedEnv {
  book: StatsBook;
  now: number;
  rng: () => number;
  between: Between;
}

/** One room in one hour: the fixed parts of the situation while its numbers are drawn. */
interface RoomHour {
  env: SeedEnv;
  room: FakeRoom;
  roomIndex: number;
  /** Start of the hour (epoch ms). */
  hour: number;
  /** How much of the hour has already happened (the current hour is partial). */
  span: number;
  /** Work level of the room in this hour (profile x weight x noise). */
  level: number;
}

/** What the time seeding of a room decided, for the counts and waits that follow. */
interface RoomTime {
  working: number;
  waiting: number;
  mainRefs: AgentRef[];
}

function agentRefOf(room: FakeRoom, key: string): AgentRef {
  const ref: AgentRef = { key, room: room.id, roomName: room.name, account: room.account };
  if (room.accountMeta) ref.accountMeta = room.accountMeta;
  return ref;
}

/** The time of the main agents (working, waiting, shell, idle) and of the subagents of a room in an hour. */
function addRoomTime(roomHour: RoomHour): RoomTime {
  const { env, room, roomIndex, hour, span, level } = roomHour;
  const { book, now, between } = env;
  const frac = span / HOUR_MS;
  const until = Math.min(now, hour + span);
  const mains = level > TWO_MAINS_LEVEL ? 2 : 1;
  const mainRefs = Array.from({ length: mains }, (_, k) => agentRefOf(room, `m:demo-dia-${roomIndex}-${k}`));
  const working = Math.min(MAX_WORKING_SHARE, level * between(0.55, 0.85)) * HOUR_MS * frac;
  const waiting = working * room.waitiness * between(0.5, 1.4);
  const shell = working * between(0, 0.12);
  const idle = Math.max(0, mains * HOUR_MS * frac * PRESENCE_SHARE - working - waiting - shell) * between(0.3, 0.7);
  const shares: Array<[TimedStatus, number]> = [
    ['working', working],
    ['waiting', waiting],
    ['shell', shell],
    ['idle', idle],
  ];
  for (const [status, shareMs] of shares) for (const ref of mainRefs) book.addMsAt(ref, status, { hour, ms: shareMs / mains, at: until });
  // Subagents: a little extra work, in busy hours.
  const subs = Math.round(level * between(0, 2.2));
  for (let j = 0; j < subs; j++) {
    const ref = agentRefOf(room, `s:demo-dia-${roomIndex}-${hour}-${j}`);
    book.addMsAt(ref, 'working', { hour, ms: working * between(0.15, 0.45), at: until });
  }
  return { working, waiting, mainRefs };
}

/** The counters of an hour (prompts, tools, tasks, tokens and cost), derived from the minutes of work. */
function addRoomCounts(roomHour: RoomHour, time: RoomTime): void {
  const { env, room, hour, span } = roomHour;
  const { book, between } = env;
  const workMinutes = time.working / MINUTE_MS;
  const middle = hour + span / 2;
  const main = time.mainRefs[0];
  book.addCount(main, 'prompts', Math.round((workMinutes / 7) * between(0.6, 1.4)), middle);
  book.addCount(main, 'toolCalls', Math.round(workMinutes * between(1.5, 3)), middle);
  book.addCount(main, 'tasksDone', Math.round((workMinutes / 12) * between(0.4, 1.2)), middle);
  const tokensIn = Math.round(workMinutes * between(90_000, 160_000));
  const tokensOut = Math.round(workMinutes * between(1_000, 2_200));
  book.addCount(main, 'tokensIn', tokensIn, middle);
  book.addCount(main, 'tokensOut', tokensOut, middle);
  if (!room.codex) {
    const cost = Math.round((tokensIn * PRICE_PER_INPUT_TOKEN + tokensOut * PRICE_PER_OUTPUT_TOKEN) * COST_ROUNDING) / COST_ROUNDING;
    book.addCount(main, 'costUSD', cost, middle);
  }
}

/** One wait episode of `duration` ms by one of the people of the room, somewhere in the hour. */
function addWaitEpisode(roomHour: RoomHour, duration: number): void {
  const { env, room, roomIndex, hour, span } = roomHour;
  const { book, rng } = env;
  const start = hour + rng() * Math.max(0, span - duration);
  const who = room.people[Math.floor(rng() * room.people.length)];
  // Codex only waits to approve (the draw happens all the same, so the rest does not change).
  const reason = WAIT_REASONS[Math.floor(rng() * WAIT_REASONS.length)];
  book.addWait({
    agentId: `demo-dia:${roomIndex}:${who}`,
    agentName: who,
    roomId: room.id,
    account: room.account,
    start: Math.round(start),
    end: Math.round(start + duration),
    reason: room.codex ? tr('aprovar um comando') : reason,
  });
}

/** The waits of the hour become 1 to 3 episodes of the people in the room. Returns the wall-clock time with someone waiting. */
function addRoomWaits(roomHour: RoomHour, waiting: number): number {
  if (waiting < MIN_SEEDED_WAIT_MS) return 0;
  const { rng, between } = roomHour.env;
  const episodes = 1 + Math.floor(rng() * Math.min(MAX_EPISODES, waiting / MINUTE_MS));
  let left = waiting;
  for (let k = 0; k < episodes && left >= MIN_EPISODE_MS; k++) {
    const duration = k === episodes - 1 ? left : left * between(0.3, 0.7);
    left -= duration;
    addWaitEpisode(roomHour, duration);
  }
  return waiting * between(0.75, 0.95);
}

function seedRoomHour(roomHour: RoomHour): number {
  const time = addRoomTime(roomHour);
  addRoomCounts(roomHour, time);
  return addRoomWaits(roomHour, time.waiting);
}

/** Seeds one hour for every room; returns the wall-clock time with someone waiting. */
function seedHour(env: SeedEnv, rooms: readonly FakeRoom[], hour: number, timeZone: string): number {
  const span = Math.min(HOUR_MS, env.now - hour);
  const profile = HOURLY_INTENSITY[localHourOf(hour, timeZone)] ?? 0;
  let wall = 0;
  rooms.forEach((room, roomIndex) => {
    const level = profile * room.weight * env.between(0.7, 1.3);
    if (level < MIN_ROOM_LEVEL) return;
    wall += seedRoomHour({ env, room, roomIndex, hour, span, level });
  });
  return wall;
}

/**
 * Seeds `book` with fictitious hours from yesterday 00:00 (in the time zone `timeZone`) up to `now`, for the projects of the demo (those
 * of `view` and the others in the simulator list) and the accounts of `view.accounts` (pass only the demo ones).
 * `timeZone` decides the "business hours" of the profile (the server time zone, or the browser one in ?mock=1).
 */
// quality-allow: public signature used by the server and the client (outside this module)
export function seedDemoHistory(
  book: StatsBook,
  view: StatsView,
  now: number,
  timeZone: string,
  seed = hash32(`meu-dia:${hourStart(now)}`),
): void {
  const rng = mulberry32(seed);
  const between: Between = (low, high) => low + rng() * (high - low);
  const accounts = demoAccountsOf(view);
  const byRoom = accountsByRoom(view);
  if (![...byRoom.keys()][0] || !accounts.length) return;
  addExtraProjects(byRoom, accounts, rng);
  const rooms = buildFakeRooms({ view, accounts, byRoom, seed, between });
  const env: SeedEnv = { book, now, rng, between };

  const from = hourStart(dayStart(addDays(dayKeyOf(now, timeZone), -1), timeZone));
  for (let hour = from; hour <= hourStart(now); hour += HOUR_MS) {
    const span = Math.min(HOUR_MS, now - hour);
    if (span <= 0) continue;
    const wall = seedHour(env, rooms, hour, timeZone);
    book.addWaitWallAt(hour, Math.min(wall, span), Math.min(now, hour + span));
  }
}
