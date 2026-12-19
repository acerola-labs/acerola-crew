// The state every part of the office model works on (agents, rooms, feed, notices, demo, boot) and the services they share:
// notices with dedupe, the feed, room names, the family of an agent and the names already taken.
import type { Activity, FeedItem, Notice, OfficeSnapshot } from '../../../shared/types.type';
import { nameKey } from '../../../shared/appearance/appearance.module';
import type { DemoSimulator } from '../../../shared/demo/simulator/simulator.module';
import { RoomEffects } from '../../../shared/github.module';
import { tr } from '../../../shared/i18n.module';
import { ROOM_NAME_MAX } from '../room-aliases.module';
import { roomDisplayNames, SlotAllocator } from '../rooms.module';
import { FEED_LIMIT, NOTICE_DEDUPE_MS, SHELL_NOTICE_DEDUPE_MS, SLOT_COOLDOWN_MS } from './limits.data';
import type { AgentRecord, NoticeInput, OfficeDeps } from './types.type';

/** Notices remembered for the dedupe before the old ones are forgotten. */
const NOTICE_MEMORY_MAX = 2_000;

/**
 * Names in use, compared without distinguishing case or Unicode form: pickName and NameStore.assign only call `has`, so
 * "Ana" (saved or from the pool) counts as taken when "ana" was chosen for a room.
 */
class NameSet extends Set<string> {
  private folded = new Set<string>();
  override add(name: string): this {
    // The Set constructor calls add before the fields exist: only use `new NameSet()` without arguments.
    this.folded?.add(nameKey(name));
    return super.add(name);
  }
  override has(name: string): boolean {
    return this.folded.has(nameKey(name));
  }
}

/** The mutable state of the office and the services its parts share. */
export class OfficeState {
  /** Real agents by id (including those in the grace period before leaving). */
  readonly agents = new Map<string, AgentRecord>();
  /** Rooms with their folder and creation time. */
  readonly rooms = new Map<string, { path: string; createdAt: number }>();
  /** Slot of each room in the office. */
  readonly slots = new SlotAllocator(SLOT_COOLDOWN_MS);
  /** Display names of the rooms. */
  roomNames = new Map<string, string>();
  /** The last FEED_LIMIT feed items. */
  readonly feed: FeedItem[] = [];
  /** Feed items not yet handed to the hub. */
  pendingFeed: FeedItem[] = [];
  /** Notices not yet handed to the hub. */
  pendingNotices: Notice[] = [];
  private readonly noticeAt = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  /** Revision of the last snapshot. */
  rev = 0;
  /** Something changed since the last snapshot. */
  dirty = true;
  /** The last snapshot built. */
  last: OfficeSnapshot | null = null;
  /** The demo simulator, when the demo is on. */
  demo: DemoSimulator | null = null;
  /** The last snapshot of the demo. */
  demoSnap: OfficeSnapshot | null = null;
  /** Some source is still booting. */
  booting = false;
  /** Sessions booting now (beginBoot/endBoot counted): the boot only ends when all of them are done. */
  bootDepth = 0;
  /** Feed items read during the boot, sorted when it ends. */
  bootFeed: FeedItem[] = [];
  /** Party/alarm of the rooms (GitHub events). */
  readonly effects = new RoomEffects();
  private seq = 0;
  readonly now: () => number;

  constructor(readonly deps: OfficeDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Called (synchronously) whenever something changes; the hub decides when to call commit(). */
  onChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => void this.listeners.delete(callback);
  }

  /** Marks the snapshot as outdated and tells the listeners. */
  markDirty(): void {
    this.dirty = true;
    this.listeners.forEach((callback) => callback());
  }

  /** Next number of the sequence that makes ids unique. */
  nextSeq(): number {
    return ++this.seq;
  }

  /** Display name of a room (alias, title or the folder's name). */
  roomName(roomId: string): string {
    return this.roomNames.get(roomId) ?? roomId.split('/').filter(Boolean).pop() ?? roomId;
  }

  /** Adds items to the feed (and to what goes to the hub), keeping the feed at FEED_LIMIT. */
  pushFeed(items: FeedItem[]): void {
    this.pendingFeed.push(...items);
    this.feed.push(...items);
    if (this.feed.length > FEED_LIMIT) this.feed.splice(0, this.feed.length - FEED_LIMIT);
  }

  /**
   * Swaps in place the activity of the feed item of id `id`. Not yet sent, it goes out already swapped; already sent, it goes out
   * again with the same id, which the client treats as an update.
   */
  updateFeed(id: string, activity: Activity): void {
    const i = this.feed.findIndex((entry) => entry.id === id);
    if (i < 0) return;
    const item: FeedItem = { ...this.feed[i], activity };
    this.feed[i] = item;
    const pendingIndex = this.pendingFeed.findIndex((entry) => entry.id === id);
    if (pendingIndex >= 0) this.pendingFeed[pendingIndex] = item;
    else this.pendingFeed.push(item);
  }

  /** Raises a notice, unless the boot is on or the same one was raised within its dedupe window. */
  notice(input: NoticeInput): void {
    if (this.booting) return;
    const now = this.now();
    if (!this.remember(input, now)) return;
    const entry: Notice = { id: `n-${now.toString(36)}-${++this.seq}`, level: input.level, text: input.text, at: now };
    if (input.kind !== 'room') entry.agentId = input.key;
    if (input.roomId) entry.roomId = input.roomId;
    this.pendingNotices.push(entry);
  }

  /** Records the notice for the dedupe; false when the same one was seen within its window. */
  private remember(input: NoticeInput, now: number): boolean {
    const dedupeKey = input.dedupeKey ?? `${input.key}|${input.kind}`;
    const dedupeWindowMs = input.dedupeMs ?? NOTICE_DEDUPE_MS;
    const last = this.noticeAt.get(dedupeKey);
    if (last !== undefined && now - last < dedupeWindowMs) return false;
    this.noticeAt.set(dedupeKey, now);
    if (this.noticeAt.size > NOTICE_MEMORY_MAX) {
      // Only forgets what is already past the longest window (the shell notice's).
      for (const [noticeKey, seenAt] of this.noticeAt)
        if (now - seenAt > Math.max(NOTICE_DEDUPE_MS, SHELL_NOTICE_DEDUPE_MS)) this.noticeAt.delete(noticeKey);
    }
    return true;
  }

  /** All the agents below `id` in the tree of subagents, parents before children. */
  descendants(id: string): AgentRecord[] {
    const out: AgentRecord[] = [];
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const rec of this.agents.values()) {
        if (rec.info.parentId === cur) {
          out.push(rec);
          queue.push(rec.info.id);
        }
      }
    }
    return out;
  }

  /**
   * Names the draw cannot give: those of whoever is in the office (except `exceptId` and the main agents of the session
   * `exceptSession`) and the ones chosen for the rooms.
   */
  takenNames(exceptId?: string, exceptSession?: string): Set<string> {
    const used = new NameSet();
    for (const record of this.agents.values()) {
      if (record.info.id === exceptId || (exceptSession && record.info.kind === 'main' && record.info.sessionId === exceptSession))
        continue;
      used.add(record.info.name);
    }
    for (const agent of this.demoSnap?.agents ?? []) used.add(agent.name);
    // A room's character is not "taken" for the session that owns it (e.g. the session that saved it in a worktree and came back to
    // the main folder): without this, it would lose its own name on restart.
    for (const reservedName of this.deps.names.reservedNames(undefined, exceptSession).keys()) used.add(reservedName);
    return used;
  }

  /** Removes the rooms with nobody (not even in the grace period). */
  dropEmptyRooms(): void {
    const occupied = new Set([...this.agents.values()].map((record) => record.info.roomId));
    for (const id of [...this.rooms.keys()]) if (!occupied.has(id)) this.rooms.delete(id);
    this.recomputeRoomNames();
  }

  /** Creates the room if it does not exist yet, and announces it. */
  ensureRoom(roomId: string, now: number): void {
    if (this.rooms.has(roomId)) return;
    this.rooms.set(roomId, { path: roomId, createdAt: now });
    this.recomputeRoomNames();
    this.notice({ kind: 'room', key: roomId, level: 'info', text: tr('🏗️ Nova sala: {0}', [this.roomName(roomId)]), roomId });
  }

  /** Works out the display name of every room (folder names, aliases, session titles). */
  recomputeRoomNames(): void {
    const paths = new Map([...this.rooms].map(([id, room]) => [id, room.path]));
    for (const demoRoom of this.demoSnap?.rooms ?? []) paths.set(demoRoom.id, demoRoom.path);
    this.roomNames = roomDisplayNames(paths);
    for (const [id, path] of paths) {
      const alias = this.deps.roomAlias?.(path) ?? (this.deps.roomTitles ? this.sessionRoomTitle(id) : undefined);
      if (alias) this.roomNames.set(id, alias);
    }
  }

  /** Title of the room's main agent session (the first to arrive, if there are several), in place of the folder's name. */
  private sessionRoomTitle(roomId: string): string | undefined {
    for (const { info } of this.agents.values()) {
      if (info.roomId !== roomId || info.kind !== 'main' || !info.title) continue;
      const title = info.title.replace(/\s+/g, ' ').trim();
      return title.length > ROOM_NAME_MAX ? `${title.slice(0, ROOM_NAME_MAX - 1)}…` : title || undefined;
    }
    return undefined;
  }
}
