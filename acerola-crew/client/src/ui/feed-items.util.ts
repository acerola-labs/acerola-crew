// Pure helpers of the activity feed: social events as feed items and the tooltip of a row.
import type { AgentInfo, FeedItem } from '../../../shared/types.type';
import type { SocialEvent } from '../world/api.module';
import { formatClock } from './format.module';
import { tr } from '../../../shared/i18n.module';

/** A social event of the office as a feed item (the id keeps the "social:" prefix the world gives it). */
export function feedItemOfSocialEvent(event: SocialEvent, agent: AgentInfo): FeedItem {
  return {
    id: event.id,
    agentId: agent.id,
    roomId: agent.roomId,
    agentName: agent.name,
    roomName: event.place,
    account: agent.account,
    activity: { id: event.id, kind: 'other', icon: event.icon, text: event.text, at: event.at },
  };
}

/** Tooltip of a feed row: time, who and where, what happened and the detail. */
export function rowTitle(item: FeedItem): string {
  const detail = item.activity.detail ? `\n${item.activity.detail}` : '';
  return `${formatClock(item.activity.at)} · ${tr('{0} em {1}', [item.agentName, item.roomName])}\n${item.activity.text}${detail}`;
}
