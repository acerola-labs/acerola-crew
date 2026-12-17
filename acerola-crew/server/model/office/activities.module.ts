// Activities of the office model: recording an activity in an agent's bubble, recent list, history and the feed, the older
// history read in the background, the transcript summary and the filler bubble of a busy agent.
import { SPECIAL } from '../../../shared/activity/activity.module';
import type { Activity, AgentInfo, FeedItem } from '../../../shared/types.type';
import { HISTORY_LIMIT, RECENT_LIMIT } from './limits.data';
import type { OfficeState } from './state.module';
import type { AgentRecord, TranscriptSummary } from './types.type';

/** An activity to record: whose, whether it becomes the current bubble, and how it travels. */
export interface ActivityRequest {
  id: string;
  activity: Activity;
  current: boolean;
  /** false = history only (re-reading an old transcript is not news for the live feed). */
  feed?: boolean;
  /** Only fills the character's bubble: never goes to the feed. */
  filler?: boolean;
  /** Swaps in place the one with the same id that is already there (without it, the first one stays). */
  replace?: boolean;
}

/** Same list with the entry of id `id` swapped for `replaced`. */
function swapEntry(list: Activity[], id: string, replaced: Activity): Activity[] {
  return list.map((entry) => (entry.id === id ? replaced : entry));
}

/** "Done" coming from the transcript replaces the one we synthesized from the status change; true when it did. */
function replaceSynthesizedDone(state: OfficeState, rec: AgentRecord, request: ActivityRequest): boolean {
  const { activity, current } = request;
  const info = rec.info;
  if (activity.kind !== 'done' || !rec.synthDone || activity.at - rec.synthDone.at >= 60_000) return false;
  const synthId = rec.synthDone.id;
  const replaced: Activity = { ...activity, id: synthId };
  info.recent = swapEntry(info.recent, synthId, replaced);
  rec.history = swapEntry(rec.history, synthId, replaced);
  // Subagent delivered: the final answer (read after the synthesized "Done") is the current activity; the bubble goes back to "Done".
  if (info.activity?.id === synthId || (current && info.status === 'done')) info.activity = replaced;
  // Codex: the synthesized feed item also starts showing the one from the rollout (Claude stays as it always was).
  if (info.provider === 'codex') state.updateFeed(synthId, replaced);
  delete rec.synthDone;
  state.markDirty();
  return true;
}

/** The same call described better (Codex: the parsed_cmd of the finished command): in place, with the earlier time and no new feed item. */
function replaceInPlace(state: OfficeState, rec: AgentRecord, activity: Activity, old: Activity): void {
  const replaced: Activity = { ...activity, at: old.at };
  rec.info.recent = swapEntry(rec.info.recent, replaced.id, replaced);
  rec.history = swapEntry(rec.history, replaced.id, replaced);
  if (rec.info.activity?.id === replaced.id) rec.info.activity = replaced;
  state.markDirty();
}

/** Puts a new activity in the recent list, the history and the bubble, and updates the turn bookkeeping. */
function append(rec: AgentRecord, activity: Activity, current: boolean): void {
  const info = rec.info;
  // Subagent delivered ('done' only exists in it): what arrives until it returns belongs to the same turn, and the synthesized one counts.
  if (activity.kind !== 'done' && info.status !== 'done') delete rec.synthDone;
  info.recent = [...info.recent, activity].slice(-RECENT_LIMIT);
  rec.history.push(activity);
  if (rec.history.length > HISTORY_LIMIT) rec.history.splice(0, rec.history.length - HISTORY_LIMIT);
  if (current || !info.activity) info.activity = activity;
  if (activity.at > info.lastEventAt) info.lastEventAt = activity.at;
  // A new instruction starts a turn (basis of "Finished in X").
  if (activity.kind === 'prompt') rec.turnStart = activity.at;
}

/** Sends the activity to the feed (or to the boot feed), unless it is only a filler or history only. */
function publish(state: OfficeState, rec: AgentRecord, request: ActivityRequest): void {
  if (request.filler) return;
  const info = rec.info;
  const item: FeedItem = {
    id: request.activity.id,
    agentId: request.id,
    roomId: info.roomId,
    agentName: info.name,
    roomName: state.roomName(info.roomId),
    account: info.account,
    activity: request.activity,
  };
  if (state.booting) state.bootFeed.push(item);
  else if (request.feed !== false) state.pushFeed([item]);
}

/**
 * Records an activity. `feed: false` = history only (e.g. re-reading the end of an old transcript when a resumed session
 * opens — it is not news for the live feed). `replace`: swaps in place the one with the same id that is already there
 * (without it, the first one stays).
 */
export function addActivity(state: OfficeState, request: ActivityRequest): void {
  const rec = state.agents.get(request.id);
  if (!rec) return;
  if (replaceSynthesizedDone(state, rec, request)) return;
  // Re-reading a rewritten transcript: does not duplicate what is already in the history.
  const old = rec.info.recent.find((entry) => entry.id === request.activity.id);
  if (old) {
    if (request.replace) replaceInPlace(state, rec, request.activity, old);
    return;
  }
  append(rec, request.activity, request.current);
  publish(state, rec, request);
  state.markDirty();
}

/**
 * Activities older than the window read at boot (from the start of the transcript, read in the background): they go only
 * into the long history (GET /api/agents/:id), with no feed and without changing the current activity.
 */
export function mergeHistory(state: OfficeState, id: string, older: readonly Activity[]): void {
  const rec = state.agents.get(id);
  if (!rec || !older.length) return;
  const seen = new Set(rec.history.map((entry) => entry.id));
  const add = older.filter((entry) => !seen.has(entry.id));
  if (!add.length) return;
  rec.history = [...add, ...rec.history].sort((first, second) => first.at - second.at).slice(-HISTORY_LIMIT);
}

/** Sets (or removes, when undefined) a field of the agent; true when the value changed. */
function setField<K extends keyof AgentInfo>(info: AgentInfo, key: K, value: AgentInfo[K] | undefined): boolean {
  if (JSON.stringify(info[key]) === JSON.stringify(value)) return false;
  if (value === undefined) delete info[key];
  else info[key] = value;
  return true;
}

/** Copies the numbers and times of the summary (start of a subagent, last event); true when anything changed. */
function applyTimes(info: AgentInfo, summary: TranscriptSummary): boolean {
  let changed = false;
  if (info.kind === 'sub' && summary.firstAt !== undefined && summary.firstAt < info.startedAt) {
    info.startedAt = summary.firstAt;
    changed = true;
  }
  if (summary.lastAt !== undefined && summary.lastAt > info.lastEventAt) {
    info.lastEventAt = summary.lastAt;
    changed = true;
  }
  return changed;
}

/** What the transcript knows about the agent, applied at once. */
export function applyTranscript(state: OfficeState, id: string, summary: TranscriptSummary): void {
  const rec = state.agents.get(id);
  if (!rec) return;
  const info = rec.info;
  let changed = false;
  if (info.kind === 'main') {
    const titleChanged = setField(info, 'title', summary.title);
    if (titleChanged && state.deps.roomTitles) state.recomputeRoomNames();
    changed = titleChanged;
  }
  const reply = summary.reply ? { ...summary.reply, options: summary.reply.options.map((option) => ({ ...option })) } : undefined;
  const fields = [
    setField(
      info,
      'tasks',
      summary.tasks.map((task) => ({ ...task })),
    ),
    setField(info, 'reply', reply),
    setField(info, 'stats', { ...summary.stats }),
    setField(info, 'model', summary.model),
    setField(info, 'gitBranch', summary.gitBranch),
    setField(info, 'permissionMode', summary.permissionMode),
  ];
  const timesChanged = applyTimes(info, summary);
  if (changed || fields.includes(true) || timesChanged) state.markDirty();
}

/**
 * Busy, but the transcript has said nothing new for a while (the last activity is the end of the previous turn, e.g.
 * waiting for background subagents): shows something coherent with "working".
 */
export function fillWorkingActivity(state: OfficeState, id: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.status !== 'working') return;
  const cur = rec.info.activity;
  const now = state.now();
  if (cur && (cur.kind !== 'done' || now - cur.at < 15_000)) return;
  // Stuck on a foreground command (no result yet): it is not "thinking", it is waiting for the command.
  if (rec.info.shells?.some((j) => !j.background)) return;
  const busySubs = [...state.agents.values()].some((record) => record.info.parentId === id && record.info.status === 'working');
  const desc = busySubs ? SPECIAL.supervising() : SPECIAL.think();
  addActivity(state, { id, activity: { id: `${id}#busy:${state.nextSeq()}`, at: now, ...desc }, current: true, filler: true });
}

/** The "Needs you" bubble of an agent that is waiting for you: `feed: false` keeps it out of the feed (boot). */
export function showWaitingBubble(
  state: OfficeState,
  rec: AgentRecord,
  bubble: { at: number; reason: string | undefined; feed?: boolean },
): void {
  const info = rec.info;
  const prev = info.activity;
  const activity: Activity = { id: `${info.id}#wait:${state.nextSeq()}`, at: bubble.at, ...SPECIAL.waiting(bubble.reason) };
  addActivity(state, { id: info.id, activity, current: true, ...(bubble.feed === false ? { feed: false } : {}) });
  rec.synthWait = prev ? { id: activity.id, prev } : { id: activity.id };
}
