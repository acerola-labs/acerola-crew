// Room view of the details drawer: the room hero (name, path, rename), accounts in the room, its agents, tasks and the
// recent activity feed.
import type { AgentInfo, FeedItem, RoomInfo, TaskItem } from '../../../../shared/types.type';
import { roomTheme } from '../../art/art.module';
import type { UiContext } from '../context.type';
import { copyButton, section } from './parts.component';
import { createTimelineItem, updateTimelineItem } from './timeline-item.component';
import { h, iconButton, KeyedList, setHidden, setStyleVar, setText, setTitle } from '../dom.component';
import { favorites } from '../favorites.component';
import { createFavStar, favoriteSessionOf, updateFavStar } from '../favstar.component';
import { shortPath } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { accountsOf, aggregateTasks, sortByUrgency } from '../model.module';
import { accountChipLabel, accountProvider } from '../provider.module';
import type { PtyControl } from '../pty.component';
import { ptyControllable } from '../ptyapi.module';
import { canRenameRoom } from '../rename.component';
import { createAgentRow, updateAgentRow } from '../rows.component';
import { createAccountChip, createProgress, createTaskItem, updateAccountChip, updateProgress, updateTaskItem } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

const ROOM_FEED_LIMIT = 15;
const RENAME_FIELD_OFFSET = 6;

/** A task of the room with the agent that owns it. */
interface RoomTask {
  task: TaskItem;
  owner: string;
  key: string;
}

/** The list of accounts present in the room. */
function accountList(ctx: UiContext): { el: HTMLElement; list: KeyedList<string> } {
  const container = h('div', { class: 'ui-acc-list' });
  const list = new KeyedList<string>(container, {
    animate: false,
    key: (id) => id,
    create: () => h('span', { class: 'ui-acc-item' }, createAccountChip('sm'), h('span')),
    update: (item, id) => {
      const account = ctx.account(id);
      updateAccountChip(item.firstElementChild as HTMLElement, account, id);
      // "Account C · dev@x.com"; on Codex, "Codex · plan Team".
      setText(item.lastElementChild!, accountChipLabel(account, id, accountProvider(account, id)).replace(/ \((.+)\)$/, ' · $1'));
    },
  });
  return { el: container, list };
}

/** The list of the room's agents, each with a favorite star beside the row. */
function agentList(ctx: UiContext, container: HTMLElement): KeyedList<AgentInfo> {
  return new KeyedList<AgentInfo>(container, {
    key: (agent) => agent.id,
    // The star sits beside the row (a button inside a button is not valid) and does not select the agent.
    create: (agent) =>
      h(
        'div',
        { class: 'ui-agent-slot' },
        createAgentRow(agent, (id) => ctx.select({ type: 'agent', id }, { focus: true }), 'sm'),
        createFavStar('ui-agent-slot__star'),
      ),
    update: (slot, agent) => {
      updateAgentRow(
        slot.firstElementChild as HTMLElement,
        agent,
        ctx.account(agent.account),
        false,
        ctx.now(),
        ctx.store.snapshot?.agents,
      );
      updateFavStar(slot.lastElementChild as HTMLButtonElement, favoriteSessionOf(ctx, agent));
    },
  });
}

/** The list of the room's tasks, each labelled with its owner. */
function taskList(container: HTMLElement): KeyedList<RoomTask> {
  return new KeyedList<RoomTask>(container, {
    key: (entry) => entry.key,
    create: createTaskItem,
    update: (item, entry) => updateTaskItem(item, entry.task, entry.owner),
  });
}

/** The room's recent activity, each line prefixed with the agent's name. */
function feedList(ctx: UiContext, container: HTMLElement): KeyedList<FeedItem> {
  return new KeyedList<FeedItem>(container, {
    key: (entry) => entry.id,
    create: createTimelineItem,
    update: (item, entry) => updateTimelineItem(item, entry.activity, ctx.now(), entry.agentName),
  });
}

/** The "New session" button. */
function newSessionButton(onClick: () => void): HTMLButtonElement {
  return h('button', {
    class: 'ui-btn',
    type: 'button',
    text: tr('Nova sessão'),
    title: tr('Abre um Claude Code novo nesta pasta, num terminal interativo'),
    on: { click: onClick },
  });
}

/** The button that takes the camera to the room. */
function centerRoomButton(ctx: UiContext): HTMLButtonElement {
  const button = h('button', {
    class: 'ui-btn',
    type: 'button',
    title: tr('Levar a câmera até a sala'),
    on: { click: () => ctx.focusSelection() },
  });
  button.innerHTML = ICONS.center;
  button.append(h('span', { text: tr('Centralizar') }));
  return button;
}

/** The details of the selected room. */
export class RoomView {
  /** The view element. */
  readonly el: HTMLElement;
  private id = '';
  private last: RoomInfo | null = null;
  private readonly swatch = h('span', { class: 'ui-room-hero__swatch', attrs: { 'aria-hidden': 'true' } });
  private readonly name = h('h2', { class: 'ui-hero__name' });
  private readonly renameButton: HTMLButtonElement;
  private readonly path = h('span', { class: 'ui-room-hero__path' });
  private readonly gone = h('p', { class: 'ui-gone', text: tr('Esta sala foi fechada: todos os agentes saíram.'), hidden: true });
  private readonly accounts: KeyedList<string>;
  private readonly agents: KeyedList<AgentInfo>;
  private readonly agentsSection: ReturnType<typeof section>;
  private readonly agentsEmpty = h('p', { class: 'ui-muted ui-small', text: tr('Ninguém na sala agora.') });
  private readonly tasksSection: ReturnType<typeof section>;
  private readonly tasksBar = createProgress(tr('Progresso das tarefas da sala'));
  private readonly tasks: KeyedList<RoomTask>;
  private readonly feed: KeyedList<FeedItem>;
  private readonly feedSection: ReturnType<typeof section>;
  private readonly newButton: HTMLButtonElement;
  private readonly newMessage = h('p', { class: 'ui-actions__msg is-error', role: 'status', hidden: true });

  constructor(
    private readonly ctx: UiContext,
    private readonly pty: PtyControl,
  ) {
    favorites.subscribe(() => this.render());
    this.newButton = newSessionButton(() => this.newSession());
    // Pencil: the same field as the right click on the room (ui/rename.component.ts), opened under the name.
    this.renameButton = iconButton(ICONS.pencil, tr('Renomear sala'), () => this.openRename(), 'ui-icon-btn--sm ui-room-hero__rename');
    const centerButton = centerRoomButton(ctx);
    const accountsView = accountList(ctx);
    this.accounts = accountsView.list;
    const agentsContainer = h('div', { class: 'ui-team' });
    this.agentsSection = section(tr('Agentes'), agentsContainer, this.agentsEmpty);
    this.agents = agentList(ctx, agentsContainer);
    const tasksContainer = h('ul', { class: 'ui-tasks' });
    this.tasksSection = section(tr('Tarefas'), this.tasksBar, tasksContainer);
    this.tasks = taskList(tasksContainer);
    const feedContainer = h('ol', { class: 'ui-timeline' });
    this.feedSection = section(tr('Atividade recente'), feedContainer);
    this.feed = feedList(ctx, feedContainer);
    this.el = h(
      'div',
      { class: 'ui-drawer__view ui-room-view' },
      this.hero(),
      this.gone,
      h('div', { class: 'ui-status' }, accountsView.el, h('span', { class: 'ui-status__actions' }, this.newButton, centerButton)),
      this.newMessage,
      this.agentsSection.el,
      this.tasksSection.el,
      this.feedSection.el,
    );
  }

  /** Id of the selected room. */
  get roomId(): string {
    return this.id;
  }

  /** Selects the room to show (no-op when it is already shown). */
  open(id: string): void {
    if (this.id === id) return;
    this.id = id;
    this.last = null;
    this.agents.clear();
    this.tasks.clear();
    this.feed.clear();
  }

  /** Redraws the room. */
  render(): void {
    const live = this.ctx.store.room(this.id);
    if (live) this.last = live;
    const room = this.last;
    if (!room) return;
    this.renderHero(room, live);
    const snapshot = this.ctx.store.snapshot;
    const agents = (snapshot?.agents ?? []).filter((agent) => agent.roomId === room.id);
    this.accounts.sync(accountsOf(agents, snapshot?.accounts ?? []));
    setText(this.agentsSection.extra, agents.length ? String(agents.length) : '');
    setHidden(this.agentsEmpty, agents.length > 0);
    this.agents.sync(sortByUrgency(agents));
    this.renderTasks(agents);
    const feed = this.ctx.store.feed
      .filter((entry) => entry.roomId === room.id)
      .slice(-ROOM_FEED_LIMIT)
      .reverse();
    setHidden(this.feedSection.el, feed.length === 0);
    this.feed.sync(feed);
  }

  /** The room hero: swatch, name with the rename pencil, and the path with its copy button. */
  private hero(): HTMLElement {
    return h(
      'div',
      { class: 'ui-room-hero' },
      this.swatch,
      h(
        'div',
        { class: 'ui-hero__text' },
        h('div', { class: 'ui-room-hero__title' }, this.name, this.renameButton),
        h(
          'span',
          { class: 'ui-copy-row' },
          this.path,
          copyButton(() => this.last?.path ?? '', tr('Copiar caminho')),
        ),
      ),
    );
  }

  private renderHero(room: RoomInfo, live: RoomInfo | undefined): void {
    setText(this.name, room.name);
    setText(this.path, shortPath(room.path));
    setTitle(this.path, room.path);
    try {
      setStyleVar(this.swatch, '--room', roomTheme(room.seed).accent);
    } catch {
      // No theme: default color.
    }
    setHidden(this.gone, !!live);
    setHidden(this.renameButton, !live || !canRenameRoom(this.ctx, room.id));
    setHidden(this.newButton, !this.pty.enabled);
  }

  private renderTasks(agents: AgentInfo[]): void {
    const progress = aggregateTasks(agents);
    setHidden(this.tasksSection.el, progress.total === 0);
    updateProgress(this.tasksBar, progress.completed, progress.total, progress.inProgress);
    setText(this.tasksSection.extra, `${progress.completed}/${progress.total}`);
    this.tasks.sync(agents.flatMap((agent) => agent.tasks.map((task) => ({ task, owner: agent.name, key: `${agent.id}#${task.id}` }))));
  }

  private openRename(): void {
    const rect = this.name.getBoundingClientRect();
    this.ctx.renameRoom?.(this.id, { x: rect.left, y: rect.bottom + RENAME_FIELD_OFFSET });
  }

  /** New session in the room's folder, on the account of whoever is in it (or the default one). */
  private newSession(): void {
    const room = this.last;
    if (!room) return;
    // Only a Claude Code account (neither Codex nor demo); with none in the room, the server uses the default one.
    const account = (this.ctx.store.snapshot?.agents ?? []).find((agent) => agent.roomId === room.id && ptyControllable(agent))?.account;
    setHidden(this.newMessage, true);
    this.pty.newSession(room.path, account).catch((error: Error) => {
      setText(this.newMessage, tr('Não deu: {0}', [error.message]));
      setHidden(this.newMessage, false);
    });
  }
}
