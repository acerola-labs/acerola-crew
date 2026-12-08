// New agent (button in the top bar): starts a Claude Code session in the background on the Mac, in the chosen folder and
// with the request (POST /api/spawn; server/spawn/spawn.ts). The folders are the computer's recent projects
// (GET /api/spawn/folders: session history + rooms), to pick with one tap; "Other folder" accepts a typed path. The
// request can carry attachments (POST /api/spawn/attachments, one per file, before the request) and be dictated
// (ui/dictation.component.ts, local Whisper on the Mac). A folder Claude Code does not know falls back to the app (Enter there).
import { tr } from '../../../shared/i18n.module';
import type { UiContext } from './context.type';
import { DictationButton, dictationAvailable, insertDictation } from './dictation.component';
import { h, iconButton, setHidden, setText } from './dom.component';
import { ICONS } from './icons.module';
import { AttachmentList } from './spawn-attachments.component';
import { api, startSpawn, writeLastFolder } from './spawn-api.service';
import { FolderPicker } from './spawn-folders.component';
import { spawnFolders } from './spawn-format.util';
import { SPAWN_PROMPT_MAX } from './spawn.config';
import type { FolderOption, SpawnInfo } from './spawn.type';

export { fileToBase64 } from './spawn-api.service';
export { ago, formatBytes, shortPath, spawnFolders } from './spawn-format.util';
export { MAX_FILE_BYTES, MAX_FILES, SPAWN_PROMPT_MAX } from './spawn.config';
export type { FolderOption } from './spawn.type';

const POPOVER_GAP = 8;
const POPOVER_EDGE = 8;

/** The folder name shown in the list: the last path segment. */
function folderLabel(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** The "New agent" popover. */
export class SpawnPanel {
  readonly el: HTMLElement;
  private readonly picker = new FolderPicker();
  private readonly attachments = new AttachmentList((text) => this.say(text, true));
  private readonly prompt: HTMLTextAreaElement;
  private readonly dictate: DictationButton;
  private readonly submitButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private anchor?: HTMLElement;
  private busy = false;

  constructor(private readonly ctx: UiContext) {
    this.prompt = h('textarea', {
      class: 'ui-rename__input ui-spawn__prompt',
      attrs: { id: 'ui-spawn-prompt', rows: 5, maxlength: SPAWN_PROMPT_MAX, placeholder: tr('O que o agente deve fazer (opcional)') },
    });
    this.dictate = new DictationButton(
      (dictation) => this.insertDictated(dictation.text),
      (text, error) => this.say(text, error),
    );
    setHidden(this.dictate.el, true);
    this.submitButton = h(
      'button',
      { class: 'ui-btn ui-perm__btn ui-perm__btn--allow ui-spawn__go', type: 'button', on: { click: () => void this.submit() } },
      tr('Começar'),
    );
    this.status = h('p', { class: 'ui-rename__hint ui-spawn__status', attrs: { role: 'status', 'aria-live': 'polite' } });
    for (const field of [this.picker.pathInput, this.prompt] as HTMLElement[]) this.guardKeys(field);
    this.el = this.buildPopover();
    this.el.addEventListener('toggle', () => {
      this.anchor?.setAttribute('aria-expanded', String(this.isOpen));
      if (!this.isOpen) this.dictate.cancel();
    });
  }

  /** Whether the popover is showing. */
  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  /** Opens the popover under the anchor button, or closes it when already open. */
  toggle(anchor: HTMLElement): void {
    this.anchor = anchor;
    if (this.isOpen) return this.hide();
    // First with what the office already knows; the server list (history) arrives right after.
    if (!this.picker.hasFolders)
      this.picker.setFolders(spawnFolders(this.ctx.store.snapshot).map((path) => ({ path, name: folderLabel(path), lastAt: 0 })));
    void this.loadFolders();
    void this.checkDictation();
    if (!this.busy) setText(this.status, '');
    this.placeUnder(anchor);
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    // On a phone, focusing the field would open the keyboard over the project list.
    if (!matchMedia('(pointer: coarse)').matches) this.prompt.focus();
  }

  /** Closes the popover and stops any dictation. */
  hide(): void {
    this.dictate.cancel();
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
  }

  /** Builds the popover tree. */
  private buildPopover(): HTMLElement {
    const close = iconButton(ICONS.close, tr('Fechar'), () => this.hide(), 'ui-icon-btn--sm');
    return h(
      'div',
      {
        class: 'ui-popover ui-spawn',
        role: 'dialog',
        tabIndex: -1,
        attrs: { 'aria-label': tr('Novo agente'), id: 'ui-spawn', popover: 'auto' },
      },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Novo agente') }), close),
      h(
        'div',
        { class: 'ui-set-group ui-spawn__body' },
        h('p', { class: 'ui-spawn__label', attrs: { id: 'ui-spawn-folders-label' }, text: tr('Projeto') }),
        this.picker.listEl,
        this.picker.otherButton,
        this.picker.pathInput,
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-spawn-prompt' }, text: tr('Pedido') }),
        this.prompt,
        h('div', { class: 'ui-spawn__tools' }, this.dictate.el, this.attachments.attachButton, this.attachments.fileInput),
        this.attachments.listEl,
        h('p', {
          class: 'ui-rename__hint',
          text: tr(
            'Começa na hora uma sessão do Claude Code em segundo plano no computador, na pasta escolhida; as permissões chegam aqui. Pasta que o Claude Code ainda não conhece abre no app do Claude e espera o Enter lá. Anexos vão para ~/.crew/attachments e o pedido leva os caminhos.',
          ),
        }),
        this.submitButton,
        this.status,
      ),
    );
  }

  /** Keeps field keys from reaching the app shortcuts; Cmd/Ctrl+Enter submits. */
  private guardKeys(field: HTMLElement): void {
    field.addEventListener('keydown', (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void this.submit();
      }
    });
    field.addEventListener('keyup', (event) => event.stopPropagation());
  }

  /** Inserts dictated text at the caret of the request field. */
  private insertDictated(text: string): void {
    const start = this.prompt.selectionStart ?? this.prompt.value.length;
    const end = this.prompt.selectionEnd ?? this.prompt.value.length;
    const { value, caret } = insertDictation(this.prompt.value, start, end, text);
    this.prompt.value = value.slice(0, SPAWN_PROMPT_MAX);
    this.prompt.setSelectionRange(caret, caret);
  }

  private placeUnder(anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    this.el.style.top = `${Math.round(rect.bottom + POPOVER_GAP)}px`;
    this.el.style.right = `${Math.max(POPOVER_EDGE, Math.round(innerWidth - rect.right - 4))}px`;
  }

  private async loadFolders(): Promise<void> {
    try {
      const reply = await api<{ folders: FolderOption[] }>('/api/spawn/folders');
      if (Array.isArray(reply.folders) && reply.folders.length) this.picker.setFolders(reply.folders);
    } catch {
      // The room list stays.
    }
  }

  private async checkDictation(): Promise<void> {
    setHidden(this.dictate.el, !(await dictationAvailable()));
  }

  private say(text: string, error = false): void {
    setText(this.status, text);
    this.status.classList.toggle('is-error', error);
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    if (this.dictate.busy) return this.say(tr('Espere o ditado terminar.'), true);
    const folder = this.picker.chosenFolder();
    if (!folder) return this.say(tr('Escolha o projeto.'), true);
    this.busy = true;
    this.submitButton.disabled = true;
    try {
      this.report(await this.send(folder), folder);
    } catch (error) {
      this.say(tr('Não abriu: {0}', [(error as Error).message]), true);
    } finally {
      this.busy = false;
      this.submitButton.disabled = false;
    }
  }

  /** Uploads the attachments, then starts the session and waits for it. */
  private async send(folder: string): Promise<SpawnInfo> {
    const attachmentIds = await this.attachments.uploadAll((index, total) => {
      this.say(total > 1 ? tr('Enviando anexos ({0} de {1})…', [index + 1, total]) : tr('Enviando o anexo…'));
    });
    this.say(tr('Começando no computador…'));
    return startSpawn({ folder, prompt: this.prompt.value, attachmentIds });
  }

  /** Shows the outcome of the start request. */
  private report(info: SpawnInfo, folder: string): void {
    if (info.status !== 'opened') {
      this.say(info.error ? tr('Não abriu: {0}', [info.error]) : tr('O computador não confirmou a abertura.'), true);
      return;
    }
    const running = info.how === 'cli';
    this.say(this.openedMessage(info, running), !running && !!info.note);
    this.prompt.value = '';
    this.attachments.clear();
    writeLastFolder(folder);
    this.ctx.announce(running ? tr('Agente novo rodando.') : tr('Agente novo aberto no app do Claude.'));
  }

  private openedMessage(info: SpawnInfo, running: boolean): string {
    if (running) return tr('Rodando: a sessão já começou no computador e aparece no escritório em instantes.');
    if (info.note) return tr('Abri no app do Claude: aperte Enter lá para começar. Não rodou sozinho: {0}.', [info.note]);
    return tr('Abri no app do Claude: aperte Enter lá para começar.');
  }
}
