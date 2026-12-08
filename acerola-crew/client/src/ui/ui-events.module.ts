// What makes the UI react: store events, selection in the world, media queries, tab visibility, clocks and the keyboard.
import { onAccessChange } from '../net/access.module';
import type { UiContext } from './context.type';
import { hasRunningShells } from './model.module';
import { hasCodexPermission } from './provider.module';
import { createKeyHandler } from './ui-keyboard.module';
import type { UiRuntime } from './ui-runtime.module';

/** Clock of the relative times ("5 s ago"). */
const CLOCK_MS = 5_000;
/** Clock of the shell stopwatch ("12:31") and of the Codex request deadline, running only while there is one of the two. */
const SHELL_CLOCK_MS = 1_000;

function wireStoreEvents(runtime: UiRuntime): void {
  const { store, state, loop } = runtime;
  store.on('snapshot', (snapshot) => {
    // Live, the UI's "now" follows the server clock (the device may be ahead or behind).
    // In the timelapse, the instant replayed by the player rules (stopped while paused).
    if (store.connection === 'open' && !store.replaying) state.skew = snapshot.serverTime - Date.now();
    loop.invalidate();
  });
  store.on('connection', () => loop.invalidate());
  onAccessChange(() => loop.invalidate());
}

function wireWorldSelection(runtime: UiRuntime): void {
  const { world, state, parts, loop } = runtime;
  world.onSelect((selection) => {
    const previous = state.selection;
    state.selection = selection;
    // Click on the canvas (or an agent that left): the drawer waits for the double-click window before touching the camera.
    if (!state.uiSelecting) parts.area.selectionChangedExternally(previous, selection);
    runtime.applyLayout(state.uiSelecting ? { refocus: false } : {});
    loop.invalidate();
  });
}

function wireMediaQueries(runtime: UiRuntime): void {
  const { narrowMq, phoneMq, state, loop } = runtime;
  narrowMq?.addEventListener('change', (event) => {
    state.panels.sidebar = event.matches ? false : state.prefs.sidebarOpen;
    state.panels.feed = event.matches ? false : state.prefs.feedOpen;
    runtime.applyLayout();
    loop.invalidate();
  });
  phoneMq?.addEventListener('change', () => loop.invalidate());
}

function wireClocks(runtime: UiRuntime): void {
  const { store, loop } = runtime;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loop.invalidate();
  });
  setInterval(() => {
    if (!document.hidden) loop.invalidate();
  }, CLOCK_MS);
  setInterval(() => {
    // Shells running (stopwatch) or a Codex request waiting (deadline in seconds).
    if (!document.hidden && (hasRunningShells(store.snapshot) || hasCodexPermission(store.snapshot))) loop.invalidate();
  }, SHELL_CLOCK_MS);
}

/** Subscribes the UI to everything that makes it render or change layout. */
export function wireEvents(runtime: UiRuntime, ctx: UiContext): void {
  wireStoreEvents(runtime);
  wireWorldSelection(runtime);
  wireMediaQueries(runtime);
  wireClocks(runtime);
  const onKey = createKeyHandler(runtime, ctx);
  addEventListener('keydown', (event) => onKey(event));
}
