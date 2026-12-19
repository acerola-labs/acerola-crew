// Builds the components of the UI, in the order they have always been built (the order matters: some subscribe to events and
// to each other in their constructors), and mounts them under the root.
import type { UiComponent } from './context.type';
import { DayLauncher } from './daystats/launcher.component';
import { Renamer } from './rename.component';
import { h } from './dom.component';
import { Drawer } from './drawer/drawer.component';
import { FeedPanel } from './feed.component';
import { HelpDialog } from './help.component';
import { HistoryPopover } from './history/history.component';
import { HoverTip } from './hovertip.component';
import { Notifier } from './notify.component';
import { QuotaToaster } from './quota-watch.module';
import { ConnectionBanner, EmptyState, Splash } from './overlays.component';
import { SettingsPopover } from './settings/settings.component';
import { Sidebar } from './sidebar/sidebar.component';
import { SoundControl } from './sound.component';
import { TerminalPanel } from './terminal/terminal.component';
import { PtyPanel } from './pty.component';
import { TimelapseLauncher } from './timelapse/launcher.module';
import { Toasts } from './toasts.component';
import { TopBar } from './topbar/topbar.component';
import { UpdateBanner } from './update.component';
import { FreeArea } from './viewport/viewport.component';
import type { UiContextImpl } from './context.module';
import { createTerminalRouter, openAgentLink } from './terminal/router.module';
import type { UiParts, UiRuntime } from './runtime.module';

/** Sound, notices, top bar, sidebar and the two terminals, joined by the router. */
function buildTerminalStack(runtime: UiRuntime, ctx: UiContextImpl): void {
  const { parts, store } = runtime;
  parts.sound = new SoundControl(ctx);
  parts.notifier = new Notifier(ctx, parts.sound.board);
  parts.topbar = new TopBar(ctx);
  parts.sidebar = new Sidebar(ctx);
  // Interactive terminal (the real Claude Code, inside the browser): open, take over and end sessions.
  parts.pty = new PtyPanel(ctx);
  parts.terminal = new TerminalPanel(ctx, parts.pty);
  // Session history (terminal): button in the panel group of the top bar.
  parts.history = new HistoryPopover(ctx, parts.terminal);
  parts.topbar.panelGroup.prepend(parts.history.button);
  // Terminal of the agent: the interactive one if the session runs here; otherwise the read-only one, with "Take over from here"
  // to continue in this window (without the read-only one, the interactive one shows the "in another terminal" notice).
  const { pty, terminal } = parts;
  pty.onShow = () => terminal.close();
  // And the other way around: the read-only one opened outside the router (sub-agent, History) does not stay behind the interactive one.
  terminal.onShow = () => pty.close();
  parts.router = createTerminalRouter({ ctx, store, pty, terminal });
  ctx.terminals = parts.router;
  if (typeof location !== 'undefined') openAgentLink({ ctx, store }, new URL(location.href));
}

/** The remaining panels: drawer, feed, notices, settings, help, day, rename, state layers, tip and timelapse. */
function buildPanels(runtime: UiRuntime, ctx: UiContextImpl): void {
  const { parts, root, world } = runtime;
  parts.drawer = new Drawer(ctx, parts.terminal, parts.pty);
  parts.feed = new FeedPanel(ctx);
  parts.toasts = new Toasts(ctx);
  const { toasts } = parts;
  parts.quotaToaster = new QuotaToaster(ctx, (notice) => toasts.push(notice));
  parts.settings = new SettingsPopover(ctx, parts.notifier, parts.sound);
  parts.help = new HelpDialog();
  parts.day = new DayLauncher(ctx, (element) => root.append(element));
  parts.topbar.addPanelButton(parts.day.button);
  // Right click on a room (side list or office): rename.
  parts.renamer = new Renamer(ctx);
  const { renamer } = parts;
  ctx.renameRoom = (id, position) => renamer.openRoom(id, position);
  ctx.renameAccount = (id, position) => renamer.openAccount(id, position);
  world.onRoomContextMenu?.((id, position) => renamer.openRoom(id, position));
  parts.empty = new EmptyState(ctx);
  parts.banner = new ConnectionBanner(ctx);
  parts.update = new UpdateBanner(runtime.store);
  parts.tip = new HoverTip(ctx);
  parts.splash = new Splash(ctx);
  parts.timelapse = new TimelapseLauncher(ctx, (player) => {
    // Same positions as before: the vignette behind the top bar, the bar and the badge before the notices.
    root.insertBefore(player.vignette, parts.topbar.el);
    root.insertBefore(player.el, toasts.el);
    root.insertBefore(player.badge, toasts.el);
  });
}

/** The panels under the root, in this order (it is also the tab and stacking order). */
function appendPanels(runtime: UiRuntime, scrim: HTMLElement): void {
  const { parts, root } = runtime;
  root.classList.add('ui-root');
  root.append(
    parts.topbar.el,
    parts.sidebar.el,
    scrim,
    parts.feed.el,
    parts.drawer.el,
    parts.terminal.el,
    parts.pty.el,
    parts.toasts.el,
    parts.banner.el,
    parts.update.el,
    parts.empty.el,
    parts.tip.el,
    parts.settings.el,
    parts.history.el,
    parts.help.el,
    parts.renamer.el,
    runtime.live,
    parts.splash.el,
  );
}

/** The components that render every frame, in the order they render. */
function renderOrder(parts: UiParts): UiComponent[] {
  return [
    parts.topbar,
    parts.sidebar,
    parts.drawer,
    parts.terminal,
    parts.pty,
    parts.history,
    parts.feed,
    parts.toasts,
    parts.settings,
    parts.empty,
    parts.banner,
    parts.tip,
    parts.notifier,
    parts.splash,
    parts.timelapse,
    parts.sound,
    parts.day,
    parts.quotaToaster,
  ];
}

/** Puts the panels under the root, creates the free-area tracker and lists the components that render every frame. */
function mountParts(runtime: UiRuntime, ctx: UiContextImpl): void {
  const { parts, root, world, state } = runtime;
  const scrim = h('div', { class: 'ui-scrim', attrs: { 'aria-hidden': 'true' }, on: { click: () => ctx.togglePanel('sidebar', false) } });
  appendPanels(runtime, scrim);
  const panels = { root, topbar: parts.topbar.el, sidebar: parts.sidebar.el, drawer: parts.drawer.el, feed: parts.feed.el };
  parts.area = new FreeArea(world, panels, () => ({
    sidebar: state.panels.sidebar,
    feed: state.panels.feed,
    drawer: runtime.hasDrawerOpen(),
    narrow: ctx.isNarrow(),
  }));
  parts.drawer.onLayoutChange = () => runtime.applyLayout();
  runtime.components = renderOrder(parts);
}

/** Builds every component and mounts them; afterwards `runtime.parts` is complete. */
export function buildParts(runtime: UiRuntime, ctx: UiContextImpl): void {
  buildTerminalStack(runtime, ctx);
  buildPanels(runtime, ctx);
  mountParts(runtime, ctx);
}
