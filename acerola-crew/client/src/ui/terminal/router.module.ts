// One terminal window per agent: the interactive one when the session runs inside Crew (pty); otherwise the read-only one
// (with "Take over from here" to become interactive). Also opens the agent named in the page link (?agent=).
import type { OfficeStore } from '../../net/store/store.component';
import type { TerminalRouter, UiContext } from '../context.type';
import type { PtyPanel } from '../pty.component';
import type { TerminalPanel } from './terminal.component';

/** Wait after the first snapshot before opening the agent of the link, so the world has drawn it. */
const LINK_OPEN_DELAY_MS = 300;

/** Joins the interactive and the read-only terminal into the single router the panels use. */
export function createTerminalRouter(deps: { ctx: UiContext; store: OfficeStore; pty: PtyPanel; terminal: TerminalPanel }): TerminalRouter {
  const { ctx, store, pty, terminal } = deps;
  const readOnlyAvailable = () => !!store.snapshot?.meta.terminal && !store.replaying;
  const router: TerminalRouter = {
    get openAgentId() {
      return pty.isOpen ? pty.agentId : terminal.agentId;
    },
    get available() {
      return pty.enabled || readOnlyAvailable();
    },
    interactive: (id) => !!pty.ptyOf(id),
    get interactiveEnabled() {
      return pty.enabled;
    },
    newSession: (cwd, account) => pty.newSession(cwd, account),
    open(id, opener) {
      if (pty.ptyOf(id) || (pty.enabled && !readOnlyAvailable() && ctx.agent(id)?.kind === 'main')) pty.openAgent(id);
      else {
        pty.close();
        terminal.open(id, opener);
      }
    },
    toggle(id, opener) {
      if (router.openAgentId === id) {
        pty.close();
        terminal.close();
      } else router.open(id, opener);
    },
  };
  return router;
}

/** Links with ?agent= open the agent when the page loads (and clean the address bar). */
export function openAgentLink(deps: { ctx: UiContext; store: OfficeStore }, url: URL): void {
  const { ctx, store } = deps;
  const agent = url.searchParams.get('agent');
  if (!agent) return;
  const open = () => {
    if (ctx.agent(agent)) ctx.select({ type: 'agent', id: agent }, { focus: true });
  };
  if (store.snapshot) open();
  else {
    const stopListening = store.on('snapshot', () => {
      stopListening();
      setTimeout(open, LINK_OPEN_DELAY_MS);
    });
  }
  if (url.search && location.search === url.search) window.history.replaceState(null, '', location.pathname);
}
