// GitHub in the office: an opened or merged PR, a push, CI and releases become notices and effects in the project's
// room (party or alarm). Pure code, used by the server (events detected in the transcripts, see
// server/sources/github.ts) and by the demo simulator.
import { maskedCut, type MarkedDescription } from './activity/activity.module';
import type { NoticeLevel, RoomEffect } from './types.type';
import { tr } from './i18n.module';

/** The kinds of GitHub events the office reacts to. */
export type GitHubEventKind = 'pr_opened' | 'pr_merged' | 'push' | 'ci_failed' | 'ci_passed' | 'release';

/** A GitHub event seen in a transcript (or made up by the demo). */
export interface GitHubEvent {
  kind: GitHubEventKind;
  /** PR number (opened, merged or whose checks ran). */
  number?: number;
  /** "owner/repo", when it shows in the URL or the arguments. */
  repo?: string;
  /** Branch of the push or the CI. */
  branch?: string;
  /** Release tag. */
  tag?: string;
  /** CI workflow or check (e.g. "CI", "build-test"). */
  workflow?: string;
  url?: string;
}

/** Marker (Activity.tool) of the activities synthesized from GitHub events. */
export const GITHUB_TOOL = 'GitHub';
/** Duration of the party (PR, merge, release). */
export const PARTY_MS = 12_000;
/** The red-CI alarm ends with a green CI in the room or after this long. */
export const ALARM_MS = 600_000;

const MAX_TEXT = 46;
const MAX_BANNER = 30;
const MAX_WHERE = 28;
const MAX_TAG = 24;
const MAX_DETAIL = 300;

function clean(text: string, max: number): string {
  return maskedCut(text, max);
}

/** Where the CI ran, for the texts: branch, PR or workflow. */
function ciWhere(event: GitHubEvent): string | undefined {
  if (event.branch) return clean(event.branch, MAX_WHERE);
  if (event.number !== undefined) return `PR #${event.number}`;
  return event.workflow ? clean(event.workflow, MAX_WHERE) : undefined;
}

/** What ran, for the activity: the workflow (if it is not just "CI"), else where. */
function ciWhat(event: GitHubEvent): string | undefined {
  return event.workflow && !/^ci$/i.test(event.workflow.trim()) ? event.workflow : ciWhere(event);
}

/** "PR #12", or just "PR" when the number is unknown. */
function prLabel(event: GitHubEvent): string {
  return event.number !== undefined ? `PR #${event.number}` : 'PR';
}

/** How each kind of event builds its room banner (party or alarm text); undefined = it does not touch the room. */
const BANNERS: Record<GitHubEventKind, (event: GitHubEvent) => string | undefined> = {
  pr_opened: (event) => tr('{0} aberto!', [prLabel(event)]),
  pr_merged: (event) => tr('{0} mergeado!', [prLabel(event)]),
  release: (event) => (event.tag ? clean(tr('Release {0} no ar!', [event.tag]), MAX_BANNER) : tr('Release no ar!')),
  ci_failed: (event) => {
    const where = ciWhere(event);
    return clean(where ? tr('CI falhou ({0})', [where]) : tr('CI falhou'), MAX_BANNER);
  },
  ci_passed: () => tr('CI verde de novo!'),
  push: () => undefined,
};

/** Short banner of the party/alarm in the room (undefined = the event does not touch the room, e.g. push). */
export function bannerOf(event: GitHubEvent): string | undefined {
  return BANNERS[event.kind]?.(event);
}

/** Deduplication key of the notices (the same PR/branch seen by two consecutive commands). */
export function githubEventKey(event: GitHubEvent): string {
  return `${event.kind}:${event.number ?? ''}:${event.branch ?? ''}:${event.tag ?? ''}`;
}

/** The texts of a GitHub event: the notice (toast) and the agent activity. */
export interface GitHubEventText {
  /** Notice (toast). E.g. "🎉 Danilo abriu o PR #12 em crew". */
  notice: string;
  level: NoticeLevel;
  /** Agent activity (feed and timeline), with the GITHUB_TOOL marker. */
  activity: MarkedDescription;
}

/** Who and where of an event, for its texts. */
interface EventActors {
  agentName: string;
  roomName: string;
}

/** The marked activity of an event; the detail defaults to its URL or repo. */
function eventActivity(
  event: GitHubEvent,
  icon: string,
  text: string,
  extra: { detail?: string; error?: boolean } = {},
): MarkedDescription {
  const description: MarkedDescription = { kind: 'git', icon, text: clean(text, MAX_TEXT), tool: GITHUB_TOOL };
  const chosenDetail = extra.detail ?? event.url ?? event.repo;
  if (chosenDetail) description.detail = clean(chosenDetail, MAX_DETAIL);
  if (extra.error) description.error = true;
  return description;
}

/** "o PR #12", or "um PR" when the number is unknown (the object of "abriu"/"mergeou"). */
function prObject(event: GitHubEvent): string {
  return event.number !== undefined ? tr('o PR #{0}', [event.number]) : tr('um PR');
}

/** The detail of a CI activity: workflow, branch and URL joined, if any. */
function ciDetail(event: GitHubEvent): string | undefined {
  return [event.workflow, event.branch, event.url].filter(Boolean).join(' — ') || undefined;
}

function describePrOpened(event: GitHubEvent, { agentName, roomName }: EventActors): GitHubEventText {
  const prText = prObject(event);
  return {
    notice: tr('🎉 {0} abriu {1} em {2}', [agentName, prText, roomName]),
    level: 'success',
    activity: eventActivity(event, '🎉', tr('Abriu {0}', [prText])),
  };
}

function describePrMerged(event: GitHubEvent, { agentName, roomName }: EventActors): GitHubEventText {
  const prText = prObject(event);
  return {
    notice: tr('🎉 {0} mergeou {1} em {2}', [agentName, prText, roomName]),
    level: 'success',
    activity: eventActivity(event, '🎉', tr('Mergeou {0}', [prText])),
  };
}

function describeRelease(event: GitHubEvent, { agentName, roomName }: EventActors): GitHubEventText {
  const tag = event.tag ? clean(event.tag, MAX_TAG) : undefined;
  return {
    notice: tr('🎉 {0} publicou {1} em {2}', [agentName, tag ? tr('a release {0}', [tag]) : tr('uma release'), roomName]),
    level: 'success',
    activity: eventActivity(event, '🎉', tag ? tr('Publicou a release {0}', [tag]) : tr('Publicou uma release')),
  };
}

function describePush(event: GitHubEvent, { agentName, roomName }: EventActors): GitHubEventText {
  const branch = event.branch ? clean(event.branch, MAX_WHERE) : undefined;
  return {
    notice: tr('🚀 {0} enviou commits {1}em {2}', [agentName, branch ? tr('para {0} ', [branch]) : '', roomName]),
    level: 'info',
    activity: eventActivity(event, '🚀', branch ? tr('Enviou commits para {0}', [branch]) : tr('Enviou commits ao GitHub')),
  };
}

function describeCiFailed(event: GitHubEvent, { roomName }: EventActors): GitHubEventText {
  const where = ciWhere(event);
  const what = ciWhat(event);
  return {
    notice: tr('🚨 CI falhou em {0}{1}', [roomName, where ? ` (${where})` : '']),
    level: 'warn',
    activity: eventActivity(event, '🚨', what ? tr('CI falhou: {0}', [what]) : tr('CI falhou'), { detail: ciDetail(event), error: true }),
  };
}

function describeCiPassed(event: GitHubEvent, { roomName }: EventActors): GitHubEventText {
  const where = ciWhere(event);
  const what = ciWhat(event);
  return {
    notice: tr('✅ CI passou em {0}{1}', [roomName, where ? ` (${where})` : '']),
    level: 'success',
    activity: eventActivity(event, '✅', what ? tr('CI passou: {0}', [what]) : tr('CI passou'), { detail: ciDetail(event) }),
  };
}

/** How each kind of event builds its texts. */
const DESCRIBERS: Record<GitHubEventKind, (event: GitHubEvent, actors: EventActors) => GitHubEventText> = {
  pr_opened: describePrOpened,
  pr_merged: describePrMerged,
  release: describeRelease,
  push: describePush,
  ci_failed: describeCiFailed,
  ci_passed: describeCiPassed,
};

/** PT-BR texts of an event: notice and activity. */
export function describeGitHubEvent(event: GitHubEvent, agentName: string, roomName: string): GitHubEventText {
  return DESCRIBERS[event.kind](event, { agentName, roomName });
}

// ------------------------------------------------------------------ room effects

interface RoomSlots {
  party?: RoomEffect;
  alarm?: RoomEffect;
}

/** What an event needs to change the effects of a room. */
interface EffectContext {
  slots: RoomSlots;
  event: GitHubEvent;
  now: number;
  agentId?: string;
}

/** Builds a room effect of `kind` lasting `durationMs` from now, with the event banner as its text. */
function makeEffect(context: EffectContext, kind: RoomEffect['kind'], durationMs: number): RoomEffect {
  const effect: RoomEffect = { kind, text: bannerOf(context.event)!, at: context.now, until: context.now + durationMs };
  if (context.agentId) effect.agentId = context.agentId;
  return effect;
}

/** Starts a party in the room. */
function startParty(context: EffectContext): boolean {
  context.slots.party = makeEffect(context, 'party', PARTY_MS);
  return true;
}

/** The newest red CI counts right away (it ends a party in progress). */
function startAlarm(context: EffectContext): boolean {
  context.slots.alarm = makeEffect(context, 'alarm', ALARM_MS);
  delete context.slots.party;
  return true;
}

/** A green CI only changes the room if it clears an alarm (which then becomes a party). */
function clearAlarm(context: EffectContext): boolean {
  const { alarm } = context.slots;
  if (!alarm || alarm.until <= context.now) return false;
  delete context.slots.alarm;
  return startParty(context);
}

/** How each kind of event changes the effects of a room; returns whether the room's effects changed. */
const EFFECT_RULES: Record<GitHubEventKind, (context: EffectContext) => boolean> = {
  pr_opened: startParty,
  pr_merged: startParty,
  release: startParty,
  ci_failed: startAlarm,
  ci_passed: clearAlarm,
  push: () => false,
};

/**
 * Life cycle of the room effects: party (PR opened/merged, release; and a green CI that clears an alarm) for PARTY_MS;
 * alarm (red CI) until a green CI in the room or ALARM_MS. A party goes in front of the alarm while it lasts (the alarm
 * still counts underneath); a new red CI ends the party. A room that leaves and returns before the alarm expires comes
 * back with it (the CI is still red).
 */
export class RoomEffects {
  private rooms = new Map<string, RoomSlots>();

  /** Applies an event to the room; true if the visible effect changed. */
  apply(roomId: string, event: GitHubEvent, now: number, agentId?: string): boolean {
    const slots = this.rooms.get(roomId) ?? {};
    if (!EFFECT_RULES[event.kind]({ slots, event, now, agentId })) return false;
    this.rooms.set(roomId, slots);
    return true;
  }

  /** The visible effect of the room right now (the party in front of the alarm), or undefined. */
  get(roomId: string, now: number): RoomEffect | undefined {
    const slots = this.rooms.get(roomId);
    if (!slots) return undefined;
    if (slots.party && slots.party.until > now) return slots.party;
    if (slots.alarm && slots.alarm.until > now) return slots.alarm;
    return undefined;
  }

  /** Forgets the expired effects; true if any left (the snapshot must be rebuilt). */
  prune(now: number): boolean {
    let changed = false;
    for (const [id, slots] of this.rooms) {
      if (slots.party && slots.party.until <= now) {
        delete slots.party;
        changed = true;
      }
      if (slots.alarm && slots.alarm.until <= now) {
        delete slots.alarm;
        changed = true;
      }
      if (!slots.party && !slots.alarm) this.rooms.delete(id);
    }
    return changed;
  }
}
