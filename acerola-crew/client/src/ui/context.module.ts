// The UiContext the panels receive: preferences, selection, panels, camera, announcements and the windows they open. It
// works on the shared UiRuntime; every method is an arrow function so the panels can pass them around as callbacks.
import type { AccountInfo, AgentInfo } from '../../../shared/types.type';
import type { OfficeStore } from '../net/store/store.component';
import type { Selection, WorldApi } from '../world/api.module';
import type { HelpSection, PanelName, TerminalRouter, UiContext } from './context.type';
import { savePrefs, worldOptionsFrom, type UiPrefs } from './prefs.module';
import type { UiRuntime } from './runtime.module';

/** How much each zoom step scales the camera. */
const ZOOM_STEP = 1.25;

type CameraAction = Parameters<UiContext['camera']>[0];

/** What each camera command does to the world. */
const CAMERA_ACTIONS: Record<CameraAction, (world: WorldApi) => void> = {
  overview: (world) => world.overview(),
  zoomIn: (world) => world.zoomBy(ZOOM_STEP),
  zoomOut: (world) => world.zoomBy(1 / ZOOM_STEP),
};

/** The preference that remembers whether each panel is open. */
const PANEL_PREFERENCE: Record<PanelName, 'sidebarOpen' | 'feedOpen'> = { sidebar: 'sidebarOpen', feed: 'feedOpen' };

/** The context of the UI shell, built on the runtime. */
export class UiContextImpl implements UiContext {
  readonly store: OfficeStore;
  readonly world: WorldApi;
  readonly root: HTMLElement;
  terminals?: TerminalRouter;
  renameRoom?: (roomId: string, at: { x: number; y: number }) => void;
  renameAccount?: (accountId: string, at: { x: number; y: number }) => void;

  constructor(private runtime: UiRuntime) {
    this.store = runtime.store;
    this.world = runtime.world;
    this.root = runtime.root;
  }

  get prefs(): Readonly<UiPrefs> {
    return this.runtime.state.prefs;
  }

  get dismissed(): ReadonlySet<string> {
    return this.runtime.state.dismissed;
  }

  updatePrefs = (patch: Partial<UiPrefs>): void => {
    const { state, storage, world } = this.runtime;
    state.prefs = { ...state.prefs, ...patch };
    savePrefs(storage, state.prefs);
    world.setOptions(worldOptionsFrom(state.prefs));
    this.invalidate();
  };

  dismissAgent = (id: string): void => {
    const agent = this.runtime.store.agent(id);
    if (!agent || agent.kind !== 'main') return;
    const { selection } = this.runtime.state;
    // The drawer would keep showing an agent that is no longer in sight.
    if (selection?.type === 'agent' && selection.id === id) this.select(null);
    this.updatePrefs({
      dismissedAgents: [...this.prefs.dismissedAgents.filter((dismissal) => dismissal.id !== id), { id, at: this.now() }],
    });
  };

  restoreDismissed = (): void => {
    this.updatePrefs({ dismissedAgents: [] });
  };

  now = (): number => this.runtime.parts.timelapse?.replayTime ?? Date.now() + this.runtime.state.skew;

  account = (id: string): AccountInfo | undefined => this.runtime.store.snapshot?.accounts.find((account) => account.id === id);

  agent = (id: string): AgentInfo | undefined => this.runtime.store.agent(id);

  selection = (): Selection => this.runtime.state.selection;

  select = (selection: Selection, options?: { focus?: boolean }): void => {
    const { state, parts, world } = this.runtime;
    if (selection && options?.focus) parts.area.setIntent(selection);
    else parts.area.clearIntent();
    // The drawer starts counting in the free area BEFORE the focus: the world centers on the visible part.
    const previous = state.selection;
    state.selection = selection;
    parts.area.selectingFromUi();
    this.runtime.applyLayout({ refocus: false });
    state.uiSelecting = true;
    try {
      world.select(selection, options);
    } catch (error) {
      state.selection = previous;
      this.runtime.applyLayout();
      throw error;
    } finally {
      state.uiSelecting = false;
    }
  };

  focusSelection = (): void => {
    const { selection } = this.runtime.state;
    if (selection) this.select(selection, { focus: true });
  };

  camera = (action: CameraAction): void => {
    this.runtime.parts.area.clearIntent();
    CAMERA_ACTIONS[action](this.runtime.world);
  };

  invalidate = (): void => this.runtime.loop.invalidate();

  togglePanel = (name: PanelName, open?: boolean): void => {
    const { panels } = this.runtime.state;
    const next = open ?? !panels[name];
    if (panels[name] === next) return;
    panels[name] = next;
    if (!this.isNarrow()) this.updatePrefs({ [PANEL_PREFERENCE[name]]: next });
    this.runtime.applyLayout();
    this.invalidate();
  };

  isPanelOpen = (name: PanelName): boolean => this.runtime.state.panels[name];

  isNarrow = (): boolean => this.runtime.isNarrow();

  announce = (text: string): void => {
    const { live } = this.runtime;
    live.textContent = '';
    requestAnimationFrame(() => (live.textContent = text));
  };

  focusSearch = (): void => {
    if (!this.runtime.state.panels.sidebar) this.togglePanel('sidebar', true);
    requestAnimationFrame(() => this.runtime.parts.sidebar.focusSearch());
  };

  openHelp = (section?: HelpSection): void => this.runtime.parts.help.open(section);

  toggleSettings = (): void => this.runtime.parts.settings.toggle(this.runtime.parts.topbar.settingsBtn);

  openAbout = (): void => this.runtime.parts.settings.showAbout(this.runtime.parts.topbar.settingsBtn);

  toggleTimelapse = (): void => {
    const { timelapse, terminal } = this.runtime.parts;
    // The terminal shows the conversation of now: it does not go with the replayed day.
    if (!timelapse.isOpen && terminal.isOpen) terminal.close();
    timelapse.toggle();
  };

  isTimelapseOpen = (): boolean => this.runtime.parts.timelapse.isOpen;
}
