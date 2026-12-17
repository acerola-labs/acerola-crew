// The boot of the office model: while the sources rebuild the open sessions there are no notices, and the feed is
// assembled in chronological order at the end.
import { FEED_LIMIT } from './limits.data';
import { isOpenQuestion } from './agent.util';
import { showWaitingBubble } from './activities.module';
import type { OfficeState } from './state.module';

/**
 * During the boot: no notices; the feed is assembled in chronological order at the end. Counted: each agent source
 * (sources/source.ts) calls beginBoot when it starts rebuilding the open sessions and endBoot when it finishes (in a
 * `finally`, including if the boot is async); the office only becomes "ready" (feed sorted, waiting bubbles, no late
 * notices) when the last one finishes.
 */
export function beginBoot(state: OfficeState): void {
  if (state.bootDepth++ > 0) return;
  state.booting = true;
  state.bootFeed = [];
}

/** Ends one boot; when it was the last one, the feed is sorted and whoever is waiting for you gets the bubble. */
export function endBoot(state: OfficeState): void {
  if (state.bootDepth === 0) return; // endBoot without beginBoot: ignored
  if (--state.bootDepth > 0) return;
  state.booting = false;
  const sorted = state.bootFeed.sort((first, second) => first.activity.at - second.activity.at).slice(-FEED_LIMIT);
  state.bootFeed = [];
  state.feed.splice(0, state.feed.length, ...[...state.feed, ...sorted].slice(-FEED_LIMIT));
  // Whoever was already waiting for you when the server came up gets the "Needs you" bubble
  // (during the boot nothing is synthesized; no notice, because it is not news).
  for (const rec of state.agents.values()) {
    const info = rec.info;
    if (info.status !== 'waiting' || rec.synthWait || isOpenQuestion(info.activity)) continue;
    showWaitingBubble(state, rec, { at: info.statusSince, reason: info.waitingFor, feed: false });
  }
  state.markDirty();
}
