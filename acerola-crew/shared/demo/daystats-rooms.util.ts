import type { StatsView } from '../daystats.module';
import { pickName } from '../names.module';
import { DEMO_PROJECT_NAMES } from './simulator/simulator.module';

/** Returns a random number in [low, high). */
export type Between = (low: number, high: number) => number;

/** An account of the demo as the history seeding sees it. */
export interface DemoAccount {
  id: string;
  /** An account of the Codex provider: tokens only, no cost. */
  codex: boolean;
  meta: { name: string; short: string; color: string };
}

/** A fictitious project with the traits that shape its history. */
export interface FakeRoom {
  id: string;
  name: string;
  account: string;
  accountMeta?: { name: string; short: string; color: string };
  /** Room of the Codex account: tokens, no cost. */
  codex: boolean;
  /** Weight of the movement of the room and how much it usually waits for you. */
  weight: number;
  waitiness: number;
  people: string[];
}

/** Accounts counted per room: how many agents each account has in each room. */
type AccountsByRoom = Map<string, Map<string, number>>;

const AGENTS_PER_ROOM = 3;
/** Share of the extra projects given to the first Claude Code account, and up to which share to the last one. */
const FIRST_CLAUDE_SHARE = 0.5;
const LAST_CLAUDE_SHARE = 0.8;
/** Without a Codex account (or without a Claude one), the share of the extra projects that goes to the first account. */
const FIRST_ACCOUNT_SHARE = 0.6;

/** The accounts of the view in the shape the seeding uses. */
export function demoAccountsOf(view: StatsView): DemoAccount[] {
  return view.accounts.map((account) => ({
    id: account.id,
    codex: 'provider' in account && account.provider === 'codex',
    meta: { name: account.name, short: account.short, color: account.color },
  }));
}

/** Picks the account of an extra project from a random draw: half on the first Claude Code account, 30% on the last, 20% on Codex. */
export function accountPicker(accounts: readonly DemoAccount[]): (draw: number) => DemoAccount {
  const claude = accounts.filter((account) => !account.codex);
  const codex = accounts.find((account) => account.codex);
  return (draw) => {
    if (codex && claude.length) {
      if (draw < FIRST_CLAUDE_SHARE) return claude[0];
      return draw < LAST_CLAUDE_SHARE ? claude[claude.length - 1] : codex;
    }
    return accounts[draw < FIRST_ACCOUNT_SHARE ? 0 : accounts.length - 1];
  };
}

/** Rooms that have agents now, with how many agents each account has in them. */
export function accountsByRoom(view: StatsView): AccountsByRoom {
  const byRoom: AccountsByRoom = new Map();
  for (const agent of view.agents) {
    const counts = byRoom.get(agent.roomId) ?? new Map<string, number>();
    counts.set(agent.account, (counts.get(agent.account) ?? 0) + 1);
    byRoom.set(agent.roomId, counts);
  }
  return byRoom;
}

/** Adds, next to the rooms with agents, the other projects of the demo (so the panel has more to show). */
export function addExtraProjects(byRoom: AccountsByRoom, accounts: readonly DemoAccount[], rng: () => number): void {
  const first = [...byRoom.keys()][0];
  const base = first.slice(0, first.lastIndexOf('/'));
  const pick = accountPicker(accounts);
  const extra: string[] = [];
  for (const name of DEMO_PROJECT_NAMES) {
    const id = `${base}/${name}`;
    if (byRoom.has(id)) continue;
    byRoom.set(id, new Map([[pick(rng()).id, 1]]));
    extra.push(id);
  }
  // Codex always has some project in the history (the panel shows its tokens, without cost).
  const codex = accounts.find((account) => account.codex);
  const extraCodex = extra.some((id) => byRoom.get(id)!.has(codex?.id ?? ''));
  if (codex && extra.length && !extraCodex) byRoom.set(extra[extra.length - 1], new Map([[codex.id, 1]]));
}

/** The fictitious people of a room, each with a name no other person uses. */
function peopleOf(roomId: string, seed: number, usedNames: Set<string>): string[] {
  return Array.from({ length: AGENTS_PER_ROOM }, (_, k) => {
    const person = pickName(`${roomId}:${k}:${seed}`, usedNames);
    usedNames.add(person.name);
    return person.name;
  });
}

/** What the seeding needs to turn the rooms of the demo into fictitious projects. */
export interface RoomSeedInput {
  view: StatsView;
  accounts: readonly DemoAccount[];
  byRoom: AccountsByRoom;
  seed: number;
  between: Between;
}

/** Builds the fictitious projects: main account (the most common among their agents), traits and people. */
export function buildFakeRooms(input: RoomSeedInput): FakeRoom[] {
  const { view, accounts, byRoom, seed, between } = input;
  const roomNames = new Map(view.rooms.map((room) => [room.id, room.name]));
  const usedNames = new Set(view.agents.map((agent) => agent.name));
  return [...byRoom].map(([id, counts]) => {
    const account = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] ?? accounts[0].id;
    const people = peopleOf(id, seed, usedNames);
    const info = accounts.find((candidate) => candidate.id === account);
    const room: FakeRoom = {
      id,
      name: roomNames.get(id) ?? id.split('/').pop() ?? id,
      account,
      codex: !!info?.codex,
      weight: between(0.35, 1.1),
      waitiness: between(0.05, 0.3),
      people,
    };
    if (info?.meta) room.accountMeta = info.meta;
    return room;
  });
}
