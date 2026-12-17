// Asking the permission card of an agent to show up: the event, the request and the scroll-and-focus.
import type { UiContext } from '../context.type';

/** Event (on ctx.root) asking the card of an agent to show up: scroll to it and take focus. */
export const PERMISSION_FOCUS_EVENT = 'crew:permission-focus';

/** Selects the agent and asks the card to show up (scroll to it and take focus). */
export function focusPermission(ctx: UiContext, agentId: string): void {
  ctx.select({ type: 'agent', id: agentId }, { focus: true });
  ctx.root.dispatchEvent(new CustomEvent(PERMISSION_FOCUS_EVENT, { detail: agentId }));
}

/** Calls `onRequest` with the agent id each time a card is asked to show up. */
export function watchFocusRequests(ctx: UiContext, onRequest: (agentId: string) => void): void {
  ctx.root.addEventListener(PERMISSION_FOCUS_EVENT, (event) => {
    onRequest((event as CustomEvent<string>).detail);
    ctx.invalidate();
  });
}

/** Scrolls the card into view and focuses it, on the next frame. */
export function scrollAndFocus(card: HTMLElement): void {
  requestAnimationFrame(() => {
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card.focus({ preventScroll: true });
  });
}
