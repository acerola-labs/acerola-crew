// Events from outside that become notices in the office model: GitHub events seen in a transcript and permission requests
// coming from the hooks.
import { describeGitHubEvent, githubEventKey, type GitHubEvent } from '../../../shared/github.module';
import { tr } from '../../../shared/i18n.module';
import { addActivity } from './activities.module';
import { GITHUB_LIVE_MS, NOTICE_DEDUPE_MS } from './limits.data';
import type { OfficeState } from './state.module';

/** A GitHub event seen in a transcript: which call it came from (`key`), when, and whether the line is live. */
export interface GitHubEventOptions {
  key: string;
  at: number;
  live?: boolean;
}

/** How long the same CI result is not announced again (`gh run view` after the watch shows it twice). */
const CI_DEDUPE_MS = 120_000;

/**
 * GitHub event seen in the transcript (PR opened/merged, push, CI, release; see shared/github.ts): an activity in the
 * history and, live, a notice and an effect in the room (party or alarm). `key` (the tool_use) makes the activity
 * idempotent when re-read; `live: false` or an old line = history only.
 */
export function githubEvent(state: OfficeState, id: string, event: GitHubEvent, opts: GitHubEventOptions): void {
  const rec = state.agents.get(id);
  if (!rec) return;
  const info = rec.info;
  const now = state.now();
  const live = opts.live !== false && !state.booting && now - opts.at < GITHUB_LIVE_MS;
  const described = describeGitHubEvent(event, info.name, state.roomName(info.roomId));
  addActivity(state, {
    id,
    activity: { id: `${id}#gh:${opts.key}:${event.kind}`, at: opts.at, ...described.activity },
    current: true,
    feed: live,
  });
  if (!live) return;
  const isCiEvent = event.kind === 'ci_failed' || event.kind === 'ci_passed';
  state.notice({
    kind: 'github',
    key: id,
    level: described.level,
    text: described.notice,
    roomId: info.roomId,
    dedupeKey: `${info.roomId}|gh|${githubEventKey(event)}`,
    dedupeMs: isCiEvent ? CI_DEDUPE_MS : NOTICE_DEDUPE_MS,
  });
  if (state.effects.apply(info.roomId, event, now, id)) state.markDirty();
}

/**
 * Permission request notice (or AskUserQuestion question) coming from the hook; it uses the dedupe of "needs you"
 * (the same request, another path).
 */
export function noticePermission(state: OfficeState, id: string, what: string, kind: 'permission' | 'question' = 'permission'): void {
  const info = state.agents.get(id)?.info;
  if (!info) return;
  const room = state.roomName(info.roomId);
  const text =
    kind === 'question'
      ? tr('❓ {0} tem uma pergunta em {1}: {2}', [info.name, room, what])
      : tr('🔐 {0} pede permissão em {1}: {2}', [info.name, room, what]);
  state.notice({ kind: 'wait', key: id, level: 'alert', text, roomId: info.roomId });
  state.markDirty();
}
