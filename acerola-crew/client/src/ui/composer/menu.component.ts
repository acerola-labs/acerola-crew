// Menu of the message composer (ui/composer.component.ts): with `/` at the start, the slash commands of the agent session
// (the list comes from the plugin, GET /api/messages/commands/:id): filtered while typing, arrows walk, Enter or Tab
// complete and Esc closes. With `@`, the project files of the agent that match what follows (GET /api/messages/files/:id);
// the chosen one goes in as `@path`. The pure rules are in ui/composer-model.module.ts.
import { MESSAGE_MAX } from '../../../../shared/messages.module';
import type { Provider, SessionCommand } from '../../../../shared/types.type';
import type { OfficeStore } from '../../net/store/store.component';
import {
  applyCommand,
  applyMention,
  commandOptions,
  commandQuery,
  COMMANDS_EMPTY_FRESH_MS,
  COMMANDS_FRESH_MS,
  FILE_SEARCH_CACHE,
  FILE_SEARCH_DELAY_MS,
  fileOptions,
  menuAction,
  mentionQuery,
  moveActive,
  splitPath,
  type CommandOption,
} from './model.module';
import { h, setAttr, setHidden } from '../dom.component';
import { tr } from '../../../../shared/i18n.module';

/** What the menu needs from the composer. */
export interface MenuHost {
  readonly box: HTMLTextAreaElement;
  readonly store: Pick<OfficeStore, 'projectFiles' | 'sessionCommands'>;
  /** The key of the conversation shown in the box (the agent id). */
  agentId(): string;
  /** The box can send messages now. */
  ready(): boolean;
  /** The tool of the agent in the box (only Claude Code has slash commands). */
  provider(): Provider;
  /** The text of the box was replaced by a pick: the composer keeps the draft. */
  saveDraft(): void;
  /** After a pick: the composer resizes the box and refreshes the send button. */
  refreshBox(): void;
}

/** The slash command list of one agent and when it was fetched. */
interface CommandList {
  at: number;
  list: SessionCommand[];
}

/** The `/` and `@` menu above the message box. */
export class ComposerMenu {
  readonly el: HTMLElement;
  private options: CommandOption[] = [];
  private active = 0;
  /** Closed with Esc: only opens again when the text changes. */
  private closed = false;
  private readonly commandLists = new Map<string, CommandList>();
  private readonly fetching = new Set<string>();
  /** File searches already done ("<agent>\n<text>"), the one on screen and the one waiting its turn. */
  private readonly fileHits = new Map<string, string[]>();
  private fileKey = '';
  private fileTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly host: MenuHost,
    variant: string,
  ) {
    this.el = h('ul', {
      class: 'ui-msg__menu',
      role: 'listbox',
      hidden: true,
      attrs: { id: `ui-msg-menu-${variant}`, 'aria-label': tr('Comandos de barra') },
    });
    setAttr(host.box, 'aria-controls', this.el.id);
    setAttr(host.box, 'aria-autocomplete', 'list');
  }

  /** The menu is open. */
  get isOpen(): boolean {
    return !this.el.hidden;
  }

  /** The user typed: a menu closed with Esc may open again. */
  reopen(): void {
    this.closed = false;
  }

  /**
   * Opens, updates or closes the menu according to the text and the caret, with the box focused: the slash commands
   * (Claude Code only: it is its plugin that sends the list) or the files mentioned with `@`. With no match, it stays closed.
   */
  sync(): void {
    const box = this.host.box;
    if (!this.host.ready() || document.activeElement !== box || this.closed) return this.show([]);
    const options = this.nextOptions(box.value, box.selectionStart ?? 0);
    if (!options) return;
    // The list is the same (the caret moved, the key was released): the highlight stays; it changed, back to the first.
    const same = options.length === this.options.length && options.every((option, index) => option.name === this.options[index].name);
    this.show(options, same ? this.active : 0);
  }

  /** The rows the box text asks for; `null` leaves the menu as it is (a file search is on its way). */
  private nextOptions(value: string, caret: number): CommandOption[] | null {
    const agentId = this.host.agentId();
    const query = this.host.provider() === 'claude' ? commandQuery(value, caret) : undefined;
    if (query !== undefined) {
      this.loadCommands(agentId);
      return commandOptions(this.commandLists.get(agentId)?.list ?? [], query);
    }
    const mention = mentionQuery(value, caret);
    if (!mention) return [];
    const hits = this.loadFiles(agentId, mention.query);
    // Search on its way: the file menu already on screen stays until it arrives (no flicker at every letter).
    if (!hits && this.options[0]?.file) return null;
    return fileOptions(hits ?? []);
  }

  /** A key with the menu open; returns whether the menu took it. */
  handleKey(event: KeyboardEvent): boolean {
    if (!this.isOpen) return false;
    const box = this.host.box;
    const caret = box.selectionStart ?? 0;
    const typed = this.options[0]?.file ? mentionQuery(box.value, caret)?.query : commandQuery(box.value, caret);
    const action = menuAction(event, typed ?? '', this.options[this.active]);
    if (!action) return false;
    // Esc closes only the menu (the next one leaves the box).
    event.preventDefault();
    event.stopPropagation();
    if (action === 'close') {
      this.closed = true;
      this.sync();
    } else if (action === 'pick') this.pick(this.active);
    else this.setActive(moveActive(this.active, this.options.length, action === 'next' ? 1 : -1));
    return true;
  }

  /**
   * The project files of the agent that match `query`, if the search was already done; otherwise undefined, and it is
   * requested when typing stops for a moment (the menu updates when it arrives). A failure = no files.
   */
  private loadFiles(agentId: string, query: string): string[] | undefined {
    const key = `${agentId}\n${query}`;
    const hit = this.fileHits.get(key);
    if (hit || key === this.fileKey) return hit;
    this.fileKey = key;
    if (this.fileTimer) clearTimeout(this.fileTimer);
    this.fileTimer = setTimeout(() => {
      this.fileTimer = null;
      this.host.store
        .projectFiles(agentId, query)
        .catch(() => [] as string[])
        .then((files) => this.receiveFiles(key, files));
    }, FILE_SEARCH_DELAY_MS);
    return undefined;
  }

  private receiveFiles(key: string, files: string[]): void {
    this.fileHits.set(key, files);
    if (this.fileHits.size > FILE_SEARCH_CACHE) this.fileHits.delete(this.fileHits.keys().next().value as string);
    if (key === this.fileKey) {
      this.fileKey = '';
      this.sync();
    }
  }

  /** Fetches the command list of the agent, if the one we have is old (or missing). A failure = the old one stays. */
  private loadCommands(agentId: string): void {
    const known = this.commandLists.get(agentId);
    const fresh = known && Date.now() - known.at < (known.list.length ? COMMANDS_FRESH_MS : COMMANDS_EMPTY_FRESH_MS);
    if (fresh || this.fetching.has(agentId)) return;
    this.fetching.add(agentId);
    this.host.store
      .sessionCommands(agentId)
      .then((list) => this.commandLists.set(agentId, { at: Date.now(), list }))
      .catch(() => undefined)
      .finally(() => {
        this.fetching.delete(agentId);
        if (agentId === this.host.agentId()) this.sync();
      });
  }

  private show(options: CommandOption[], active = 0): void {
    const same =
      options.length === this.options.length &&
      options.every((option, index) => option.name === this.options[index].name && option.description === this.options[index].description);
    this.options = options;
    const open = options.length > 0;
    setHidden(this.el, !open);
    setAttr(this.host.box, 'aria-expanded', String(open));
    if (open) setAttr(this.el, 'aria-label', options[0].file ? tr('Arquivos do projeto') : tr('Comandos de barra'));
    if (!same) this.el.replaceChildren(...options.map((option, index) => this.row(option, index)));
    this.setActive(open ? Math.min(active, options.length - 1) : 0);
  }

  /** One row: a file shows its name highlighted and its folder beside it; a command shows `/name` and the description. */
  private row(option: CommandOption, index: number): HTMLElement {
    const path = option.file ? splitPath(option.name) : undefined;
    const item = h(
      'li',
      {
        class: `ui-msg__opt${option.panel ? ' is-panel' : ''}`,
        role: 'option',
        title: path ? option.name : undefined,
        attrs: { id: `${this.el.id}-${index}` },
      },
      h('span', { class: 'ui-msg__opt-name', text: path ? path.name : `/${option.name}` }),
      h('span', { class: 'ui-msg__opt-desc', text: path ? path.dir : option.description }),
      option.panel
        ? h('span', {
            class: 'ui-msg__opt-tag',
            text: tr('só no terminal'),
            title: tr('Abre um painel no terminal da sessão, que o escritório não mostra'),
          })
        : null,
    );
    // mousedown (not click): the box keeps the focus, and the menu does not close before the choice.
    item.addEventListener('mousedown', (event) => {
      event.preventDefault();
      this.pick(index);
    });
    return item;
  }

  private setActive(index: number): void {
    this.active = index;
    const items = this.el.children;
    for (let position = 0; position < items.length; position++) {
      const selected = position === index;
      items[position].classList.toggle('is-active', selected);
      setAttr(items[position], 'aria-selected', String(selected));
      if (selected && !this.el.hidden) (items[position] as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
    setAttr(this.host.box, 'aria-activedescendant', this.el.hidden || !items[index] ? null : items[index].id);
  }

  /**
   * Completes the box with the chosen command or file; the menu closes (the caret stays after it, ready for the
   * argument or the rest of the message).
   */
  private pick(index: number): void {
    const option = this.options[index];
    if (!option) return;
    const box = this.host.box;
    const caret = box.selectionStart ?? box.value.length;
    const mention = option.file ? mentionQuery(box.value, caret) : undefined;
    if (option.file && !mention) return;
    const edit = mention ? applyMention(box.value, mention.start, caret, option.name) : applyCommand(box.value, option.name);
    box.value = edit.value.slice(0, MESSAGE_MAX);
    this.host.saveDraft();
    box.focus({ preventScroll: true });
    box.setSelectionRange(edit.caret, edit.caret);
    this.host.refreshBox();
    this.sync();
  }
}
