// Context shared among the interface components.
import type { AccountInfo, AgentInfo } from '../../../shared/types.type';
import type { OfficeStore } from '../net/store/store.component';
import type { Selection, WorldApi } from '../world/api.module';
import type { UiPrefs } from './prefs.module';

/** A piece of the interface that redraws itself. */
export interface UiComponent {
  /** Called at most once per frame, when something changed (snapshot, selection, clock...). */
  render(): void;
}

/** The side panels that can be opened and closed. */
export type PanelName = 'sidebar' | 'feed';

/**
 * A single terminal window per agent: the interactive one when the session runs inside Crew (pty); otherwise the
 * read-only one (with "Assumir daqui" to become interactive). Assembled in ui/create-ui.module.ts.
 */
export interface TerminalRouter {
  /** Agent with the terminal open (either kind), or null. */
  readonly openAgentId: string | null;
  open(agentId: string, opener?: HTMLElement | null): void;
  toggle(agentId: string, opener?: HTMLElement | null): void;
  /** This agent's terminal would be the interactive one. */
  interactive(agentId: string): boolean;
  /** Some terminal can be opened right now (local access, outside the timelapse). */
  readonly available: boolean;
  /** Interactive terminal enabled (open new sessions, take over, end). */
  readonly interactiveEnabled: boolean;
  /** New Claude Code session in the folder, opened in the interactive terminal. */
  newSession(cwd: string, account?: string): Promise<void>;
}

/** The sections of the help panel the UI can scroll to. */
export type HelpSection = 'usage' | 'codex';

/** Everything a component may ask of the rest of the interface: the store, the world, the preferences and the commands. */
export interface UiContext {
  readonly store: OfficeStore;
  /** Terminal window (set after the panels exist). */
  terminals?: TerminalRouter;
  readonly world: WorldApi;
  readonly root: HTMLElement;
  readonly prefs: Readonly<UiPrefs>;
  updatePrefs(patch: Partial<UiPrefs>): void;
  /** Agents dismissed right now (the dismissed main agent and its subagents); see ui/dismiss.util.ts. */
  readonly dismissed: ReadonlySet<string>;
  /** Dismisses a main agent: it leaves the office and the panels until the session does something new. */
  dismissAgent(id: string): void;
  /** Brings back every dismissed agent. */
  restoreDismissed(): void;
  /** Server clock (corrects the difference between the local clock and the server's). */
  now(): number;
  account(id: string): AccountInfo | undefined;
  agent(id: string): AgentInfo | undefined;
  selection(): Selection;
  /**
   * Selects in the world (the UI syncs through onSelect). With `focus`, the camera goes to the target inside the free
   * area (outside the panels) and the focus is redone when panels open/close, until the user moves the camera.
   */
  select(sel: Selection, opts?: { focus?: boolean }): void;
  /** Takes the camera back to the current selection (Centralizar button). */
  focusSelection(): void;
  /** Camera commands of the UI buttons/shortcuts (they cancel the held focus). */
  camera(action: 'overview' | 'zoomIn' | 'zoomOut'): void;
  /** Schedules a render on the next frame. */
  invalidate(): void;
  /** Opens/closes a panel (without an argument: toggles). */
  togglePanel(name: PanelName, open?: boolean): void;
  isPanelOpen(name: PanelName): boolean;
  /** Narrow screen: panels become overlapping drawers. */
  isNarrow(): boolean;
  /** Announces a text to screen readers. */
  announce(text: string): void;
  focusSearch(): void;
  /** Opens the help; with `section`, scrolls to it (e.g. "usage" = Accounts and usage). */
  openHelp(section?: HelpSection): void;
  toggleSettings(): void;
  /** Opens the room rename field near the point (window px); right click on the room (ui/rename.component.ts). */
  renameRoom?(roomId: string, at: { x: number; y: number }): void;
  /** Opens the account name field near the point (window px); pencil on the usage card (ui/rename.component.ts). */
  renameAccount?(accountId: string, at: { x: number; y: number }): void;
  /** Opens the settings on the "Sobre" section (version in use and new version). */
  openAbout(): void;
  /** Opens/closes the day timelapse (ui/timelapse.component.ts). */
  toggleTimelapse(): void;
  isTimelapseOpen(): boolean;
}
