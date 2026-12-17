// Star to favorite a session (drawer and terminal): toggles the same "Favorites" list as the History (favorites.component.ts).
import type { AgentInfo, RecentSession } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { iconButton, setAttr, setHidden, setTitle } from './dom.component';
import { agentSession, favorites, sessionKey } from './favorites.component';
import { ICONS } from './icons/icons.module';
import { tr } from '../../../shared/i18n.module';

/** Snapshot of the agent's session for the star (null: subagent or demo, no star). */
export function favoriteSessionOf(ctx: UiContext, agent: AgentInfo): RecentSession | null {
  const snap = ctx.store.snapshot;
  return agentSession(agent, ctx.store.room(agent.roomId), ctx.store.mock || !!snap?.meta.demo);
}

/** The session the star toggles right now (the star lives in reused rows). */
const starTarget = new WeakMap<HTMLElement, RecentSession>();

/** Star that favorites the session: the same "Favorites" list as the History. Does not select the row it sits in. */
export function createFavStar(extraClass = ''): HTMLButtonElement {
  const star = iconButton(
    ICONS.star,
    tr('Favoritar sessão'),
    (event) => {
      event.stopPropagation();
      const session = starTarget.get(star);
      if (session) favorites.toggle(session);
    },
    `ui-fav-star ${extraClass}`.trim(),
  );
  setHidden(star, true);
  return star;
}

/** Points the star at a session (or hides it when null) and syncs its on/off look and labels. */
export function updateFavStar(star: HTMLButtonElement, session: RecentSession | null): void {
  setHidden(star, !session);
  if (!session) {
    starTarget.delete(star);
    return;
  }
  starTarget.set(star, session);
  const starred = favorites.has(sessionKey(session));
  const label = starred ? tr('Tirar dos favoritos') : tr('Favoritar sessão');
  if (star.dataset.on !== String(starred)) {
    star.dataset.on = String(starred);
    star.innerHTML = starred ? ICONS.starFilled : ICONS.star;
  }
  star.classList.toggle('is-on', starred);
  setAttr(star, 'aria-pressed', String(starred));
  setAttr(star, 'aria-label', label);
  setTitle(star, label);
}
