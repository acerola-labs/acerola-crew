// What the UI shell shares while it runs: the mutable state (preferences, selection, open panels), the components once they
// are built, the media queries and the render loop. The context, the render loop, the keyboard and the event wiring all work
// on one runtime instead of on variables captured by a 400-line function.
import type { OfficeStore } from '../net/store/store.component';
import type { Selection, WorldApi } from '../world/api.module';
import type { PanelName, TerminalRouter, UiComponent } from './context.type';
import type { DayLauncher } from './daystats/launcher.component';
import type { Drawer } from './drawer/drawer.component';
import type { FeedPanel } from './feed.component';
import type { HelpDialog } from './help.component';
import type { HistoryPopover } from './history/history.component';
import type { HoverTip } from './hovertip.component';
import type { Notifier } from './notify.component';
import type { ConnectionBanner, EmptyState, Splash } from './overlays.component';
import { loadPrefs, safeLocalStorage, savePrefs, type UiPrefs } from './prefs.module';
import type { PtyPanel } from './pty.component';
import type { QuotaToaster } from './quota-watch.module';
import type { Renamer } from './rename.component';
import { RenderLoop } from './render-loop.module';
import { activeDismissals, expandDismissed } from './dismiss.util';
import { h } from './dom.component';
import type { SettingsPopover } from './settings/settings.component';
import type { Sidebar } from './sidebar/sidebar.component';
import type { SoundControl } from './sound.component';
import type { TerminalPanel } from './terminal/terminal.component';
import type { TimelapseLauncher } from './timelapse/launcher.module';
import type { Toasts } from './toasts.component';
import type { TopBar } from './topbar/topbar.component';
import type { UpdateBanner } from './update.component';
import type { FreeArea } from './viewport/viewport.component';

/** Below this width the panels become overlapping drawers. */
const NARROW_QUERY = '(max-width: 900px)';
/** Phone: the terminal takes the whole screen (styles.css), and the office behind it does not need to be drawn. */
const PHONE_QUERY = '(max-width: 600px)';

/** The mutable state of the UI shell. */
export interface UiState {
  prefs: UiPrefs;
  selection: Selection;
  /** Difference between the server clock and the device clock, in ms. */
  skew: number;
  panels: Record<PanelName, boolean>;
  /** Agents dismissed now (with their sub-agents); recomputed every frame by `syncDismissed`. */
  dismissed: ReadonlySet<string>;
  /** The selection in progress started from the UI (list, feed, notice...), not from a click on the canvas. */
  uiSelecting: boolean;
}

/** The components of the UI; filled in as they are built, in `buildParts` (nothing reads them before start-up ends). */
export interface UiParts {
  sound: SoundControl;
  notifier: Notifier;
  topbar: TopBar;
  sidebar: Sidebar;
  pty: PtyPanel;
  terminal: TerminalPanel;
  history: HistoryPopover;
  router: TerminalRouter;
  drawer: Drawer;
  feed: FeedPanel;
  toasts: Toasts;
  quotaToaster: QuotaToaster;
  settings: SettingsPopover;
  help: HelpDialog;
  day: DayLauncher;
  renamer: Renamer;
  empty: EmptyState;
  banner: ConnectionBanner;
  update: UpdateBanner;
  tip: HoverTip;
  splash: Splash;
  timelapse: TimelapseLauncher;
  area: FreeArea;
}

/** Options of `applyLayout`: `refocus: false` keeps the camera where it is. */
export interface LayoutOptions {
  refocus?: boolean;
}

/** The running UI: its state, its components and the pieces that tie them together. */
export class UiRuntime {
  readonly root: HTMLElement;
  readonly store: OfficeStore;
  readonly world: WorldApi;
  readonly storage: Storage | null;
  readonly state: UiState;
  /** Live region read by screen readers (`ctx.announce`). */
  readonly live: HTMLElement;
  readonly narrowMq: MediaQueryList | null;
  readonly phoneMq: MediaQueryList | null;
  readonly parts = {} as UiParts;
  /** The components that render every frame, in order. */
  components: UiComponent[] = [];
  readonly loop: RenderLoop;

  constructor(root: HTMLElement, store: OfficeStore, world: WorldApi) {
    this.root = root;
    this.store = store;
    this.world = world;
    this.storage = safeLocalStorage();
    const prefs = loadPrefs(this.storage);
    const selection = world.getSelection();
    this.narrowMq = typeof matchMedia === 'function' ? matchMedia(NARROW_QUERY) : null;
    this.phoneMq = typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY) : null;
    const narrow = !!this.narrowMq?.matches;
    this.state = {
      prefs,
      selection,
      skew: 0,
      panels: { sidebar: narrow ? false : prefs.sidebarOpen, feed: narrow ? false : prefs.feedOpen },
      dismissed: new Set(),
      uiSelecting: false,
    };
    this.live = h('div', { class: 'ui-sr', role: 'status', attrs: { 'aria-live': 'polite' } });
    this.loop = new RenderLoop(this);
  }

  /** Narrow screen: the panels become overlapping drawers. */
  isNarrow(): boolean {
    return !!this.narrowMq?.matches;
  }

  /** The drawer of the selection takes room from the free area (unless it floats over it). */
  hasDrawerOpen(): boolean {
    return this.state.selection !== null && !this.parts.drawer.floating;
  }

  /** Applies the layout classes and tells the world the free area (without waiting for the panel transitions). */
  applyLayout(options: LayoutOptions = {}): void {
    const { root, state } = this;
    root.classList.toggle('has-sidebar', state.panels.sidebar);
    root.classList.toggle('has-feed', state.panels.feed);
    root.classList.toggle('has-drawer', this.hasDrawerOpen());
    root.classList.toggle('is-narrow', this.isNarrow());
    this.parts.area.sync(options);
  }

  /**
   * Dismissed agents (ui/dismiss.ts): drops the dismissals that expired (the session did something new or left), saves what
   * is left and tells the world. Runs before the panels, which read ctx.dismissed.
   */
  syncDismissed(): void {
    const agents = this.store.snapshot?.agents ?? [];
    const active = activeDismissals(this.state.prefs.dismissedAgents, agents);
    if (active.length !== this.state.prefs.dismissedAgents.length) {
      this.state.prefs = { ...this.state.prefs, dismissedAgents: active };
      savePrefs(this.storage, this.state.prefs);
    }
    this.state.dismissed = expandDismissed(active, agents);
    this.world.setDismissed?.([...this.state.dismissed]);
  }
}
