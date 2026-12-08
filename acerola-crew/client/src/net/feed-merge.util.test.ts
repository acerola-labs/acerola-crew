// Merging incoming feed items into the held feed.
import { describe, expect, it } from 'vitest';
import type { FeedItem } from '../../../shared/types.type';
import { appendLimited, classifyFeed, replaceUpdated } from './feed-merge.util';

const item = (id: string, text: string): FeedItem =>
  ({ id, agentId: 'a', roomId: 'r', agentName: 'Ana', roomName: 'x', activity: { id, at: 0, kind: 'read', icon: '.', text } }) as FeedItem;

describe('feed merge', () => {
  it('splits new items, changed items and identical repeats', () => {
    const current = [item('a', 'one'), item('b', 'two')];
    const { fresh, updated } = classifyFeed(current, [item('a', 'one'), item('b', 'changed'), item('c', 'three')]);
    expect(fresh.map((entry) => entry.id)).toEqual(['c']);
    expect(updated.map((entry) => entry.id)).toEqual(['b']);
  });

  it('replaces updated items in place, keeping the order', () => {
    const merged = replaceUpdated([item('a', 'one'), item('b', 'two')], [item('b', 'changed')]);
    expect(merged.map((entry) => entry.activity.text)).toEqual(['one', 'changed']);
  });

  it('keeps only the latest items up to the limit', () => {
    const merged = appendLimited([item('a', '1'), item('b', '2')], [item('c', '3'), item('d', '4')], 3);
    expect(merged.map((entry) => entry.id)).toEqual(['b', 'c', 'd']);
  });
});
