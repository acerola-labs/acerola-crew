import { describe, expect, it } from 'vitest';
import type { AgentInfo, FeedItem } from '../../../shared/types.type';
import { feedItemOfSocialEvent, rowTitle } from './feed-items.util';

const AGENT = { id: 'ana', roomId: '/p/loja', name: 'Ana', account: '.claude' } as AgentInfo;

describe('feedItemOfSocialEvent', () => {
  it('keeps the event id and takes the room of the agent', () => {
    const item = feedItemOfSocialEvent(
      { id: 'social:1', agentId: 'ana', at: 5, icon: '🏓', text: 'Ganhou', place: 'Lounge' } as never,
      AGENT,
    );
    expect(item).toEqual({
      id: 'social:1',
      agentId: 'ana',
      roomId: '/p/loja',
      agentName: 'Ana',
      roomName: 'Lounge',
      account: '.claude',
      activity: { id: 'social:1', kind: 'other', icon: '🏓', text: 'Ganhou', at: 5 },
    });
  });
});

describe('rowTitle', () => {
  const base = {
    id: 'x',
    agentId: 'ana',
    agentName: 'Ana',
    roomId: 'r',
    roomName: 'Loja',
    activity: { id: 'x', kind: 'other', icon: '💬', text: 'Fez algo', at: 0 },
  } as FeedItem;

  it('lists who, where and what; the detail goes on its own line when there is one', () => {
    expect(rowTitle(base)).toMatch(/Ana em Loja\nFez algo$/);
    expect(rowTitle({ ...base, activity: { ...base.activity, detail: 'mais' } })).toMatch(/Fez algo\nmais$/);
  });
});
