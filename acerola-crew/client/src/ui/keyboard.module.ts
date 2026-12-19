// Keyboard shortcuts of the UI: Escape closes things in a fixed order; the letters and brackets are a table of actions.
import { access } from '../net/access.module';
import type { UiContext } from './context.type';
import { focusPermission, nextPermissionAgent } from './permission/permission.component';
import { TERMINAL_UNAVAILABLE_HINT } from './terminal/terminal.component';
import type { UiRuntime } from './runtime.module';
import { tr } from '../../../shared/i18n.module';

/** What a shortcut needs to act. */
interface KeyContext {
  runtime: UiRuntime;
  ctx: UiContext;
}

type KeyAction = (context: KeyContext, event: KeyboardEvent) => void;

/** Focus is in a field where typing must not trigger shortcuts. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** The id of the selected agent, if the selection is an agent. */
function selectedAgentId({ runtime }: KeyContext): string | undefined {
  const { selection } = runtime.state;
  return selection?.type === 'agent' ? selection.id : undefined;
}

/** Shortcut T with nothing selected: closes the terminal that is open, or says what to do. */
function closeTerminalWithoutSelection({ runtime, ctx }: KeyContext): void {
  const { pty, terminal } = runtime.parts;
  if (pty.isOpen) pty.close();
  else if (terminal.isOpen) terminal.close();
  else ctx.announce(tr('Selecione um agente para abrir o terminal.'));
}

/** Shortcut T on a selected agent that has no interactive terminal: the read-only one, if there is one to show. */
function toggleReadOnlyTerminal({ runtime, ctx }: KeyContext, id: string): void {
  const { terminal } = runtime.parts;
  if (terminal.isOpen && terminal.agentId === id) terminal.close();
  else if (!runtime.store.snapshot?.meta.terminal || !access().terminal) ctx.announce(`${TERMINAL_UNAVAILABLE_HINT}.`);
  else if (!ctx.agent(id)) ctx.announce(tr('O agente já saiu do escritório.'));
  else terminal.open(id);
}

/** Shortcut T: opens the terminal window of the selected agent (see `router`) or closes the one that is open. */
function toggleTerminal(context: KeyContext): void {
  const id = selectedAgentId(context);
  if (id === undefined) return closeTerminalWithoutSelection(context);
  const { pty, router } = context.runtime.parts;
  if (pty.enabled && context.ctx.agent(id)?.kind === 'main') return router.toggle(id);
  toggleReadOnlyTerminal(context, id);
}

/** Shortcut P: goes to the next permission request or question to answer from the office (only takes you there: never approves). */
function goToNextPermission(context: KeyContext): void {
  const { runtime, ctx } = context;
  const next = nextPermissionAgent(runtime.store.snapshot?.agents ?? [], selectedAgentId(context));
  if (next) focusPermission(ctx, next.id);
  else ctx.announce(tr('Nenhum pedido de permissão ou pergunta para responder agora.'));
}

/** Shortcut F: follows the selected agent with the camera. */
function followSelected({ runtime, ctx }: KeyContext): void {
  if (runtime.state.selection?.type === 'agent') runtime.parts.drawer.toggleFollow();
  else ctx.announce(tr('Selecione um agente para seguir.'));
}

/** Shortcut L: the timelapse of the day (not in the simulation). */
function toggleTimelapse({ runtime, ctx }: KeyContext, event: KeyboardEvent): void {
  if (runtime.store.mock) return;
  event.preventDefault();
  ctx.toggleTimelapse();
}

/** Every shortcut here prevents the browser default; the table says what it then does. */
const PLAIN_ACTIONS = new Map<string, KeyAction>([
  ['/', ({ ctx }) => ctx.focusSearch()],
  ['?', ({ runtime }) => runtime.parts.help.open()],
  ['f', followSelected],
  ['t', toggleTerminal],
  ['p', goToNextPermission],
  ['o', ({ ctx }) => ctx.camera('overview')],
  ['m', ({ runtime }) => runtime.parts.day.toggle()],
  ['[', ({ ctx }) => ctx.togglePanel('sidebar')],
  [']', ({ ctx }) => ctx.togglePanel('feed')],
]);

/** Escape closes, in this order: the terminal (its search, then it), the sidebar drawer, the selection. */
function closeStep(context: KeyContext): (() => void) | undefined {
  const { runtime, ctx } = context;
  const { terminal } = runtime.parts;
  if (terminal.isOpen) return () => terminal.escape();
  if (ctx.isNarrow() && runtime.state.panels.sidebar) return () => ctx.togglePanel('sidebar', false);
  if (runtime.state.selection) return () => ctx.select(null);
  return undefined;
}

function onEscape(context: KeyContext, event: KeyboardEvent): void {
  const { help, settings, history } = context.runtime.parts;
  if (help.isOpen || settings.isOpen || history.isOpen) return; // the dialog and the popovers handle their own Esc
  // The terminal floats over everything: it closes first (its search, then it; the drawer stays open).
  const step = closeStep(context);
  if (!step) return;
  step();
  event.preventDefault();
}

/** The keydown handler of the page. */
export function createKeyHandler(runtime: UiRuntime, ctx: UiContext): (event: KeyboardEvent) => void {
  const context: KeyContext = { runtime, ctx };
  return (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') return onEscape(context, event);
    if (isTypingTarget(event.target) || runtime.parts.help.isOpen) return;
    const key = event.key.toLowerCase();
    if (key === 'l') return toggleTimelapse(context, event);
    const action = PLAIN_ACTIONS.get(key);
    if (!action) return;
    event.preventDefault();
    action(context, event);
  };
}
