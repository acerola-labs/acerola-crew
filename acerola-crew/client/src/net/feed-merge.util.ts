// Pure rules to merge feed items arriving from the server into the feed the page already holds.
import type { FeedItem } from '../../../shared/types.type';

/** Splits incoming items into new ones and known ones whose content changed (same id; identical repeats, e.g. on reconnection, are dropped). */
export function classifyFeed(current: readonly FeedItem[], incoming: readonly FeedItem[]): { fresh: FeedItem[]; updated: FeedItem[] } {
  const known = new Map(current.map((item) => [item.id, item]));
  const fresh = incoming.filter((item) => !known.has(item.id));
  // Same id with other content (e.g. Codex's "Done" replaced by the rollout's one); an identical item does not count.
  const updated = incoming.filter((item) => known.has(item.id) && JSON.stringify(known.get(item.id)) !== JSON.stringify(item));
  return { fresh, updated };
}

/** The feed with each updated item swapped in place for its new version. */
export function replaceUpdated(current: readonly FeedItem[], updated: readonly FeedItem[]): FeedItem[] {
  const byId = new Map(updated.map((item) => [item.id, item]));
  return current.map((item) => byId.get(item.id) ?? item);
}

/** The feed with the new items appended, keeping only the latest `limit` ones. */
export function appendLimited(current: readonly FeedItem[], fresh: readonly FeedItem[], limit: number): FeedItem[] {
  return [...current, ...fresh].slice(-limit);
}
