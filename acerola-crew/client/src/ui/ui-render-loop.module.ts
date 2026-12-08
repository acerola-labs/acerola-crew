// Render loop of the UI: snapshots (up to ~5/s) only mark the UI as "dirty"; everything is reconciled once per frame.
import type { UiRuntime } from './ui-runtime.module';

/** With the tab hidden only the title and the alerts are kept up to date, at this interval. */
const HIDDEN_TICK_MS = 500;
/** With the terminal in a window the office stays in sight, but at this many frames per second (about half the drawing CPU). */
const TERMINAL_FRAME_CAP = 30;

/** Groups the render requests of all the components into one pass per frame. */
export class RenderLoop {
  private frameId = 0;
  private hiddenTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private runtime: UiRuntime) {}

  /** Asks for a render of the whole UI (once per frame; while the tab is hidden only the title and the alerts). */
  invalidate(): void {
    if (document.hidden) {
      // With the tab hidden the browser freezes rAF: keeps only the title and the alerts up to date.
      this.hiddenTimer ??= setTimeout(() => {
        this.hiddenTimer = null;
        this.runtime.parts.notifier.render();
        this.runtime.parts.toasts.render();
      }, HIDDEN_TICK_MS);
      return;
    }
    if (!this.frameId) this.frameId = requestAnimationFrame(() => this.renderAll());
  }

  /** Renders every component now (a failing one is logged and does not stop the others). */
  renderAll(): void {
    this.frameId = 0;
    const { runtime } = this;
    runtime.syncDismissed();
    for (const component of runtime.components) {
      try {
        component.render();
      } catch (error) {
        console.error('[ui] failed to render', component.constructor.name, error);
      }
    }
    const terminalOpen = runtime.parts.terminal.isOpen;
    // The world loop drawing behind a full-screen terminal freezes the phone (the keyboard arrives late).
    runtime.world.setSuspended?.(terminalOpen && !!runtime.phoneMq?.matches);
    runtime.world.setFrameCap?.(terminalOpen ? TERMINAL_FRAME_CAP : 0);
  }
}
