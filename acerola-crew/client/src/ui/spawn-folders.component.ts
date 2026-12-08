// Project picker of the "New agent" panel: radio list of recent folders plus an "Other folder" typed path.
import { tr } from '../../../shared/i18n.module';
import { h, setHidden } from './dom.component';
import { readLastFolder } from './spawn-api.service';
import { ago, shortPath } from './spawn-format.util';
import type { FolderOption } from './spawn.type';

/** Radio list of project folders with a free-text fallback. */
export class FolderPicker {
  /** The folder list, a radio group. */
  readonly listEl: HTMLElement;
  /** The "+ Other folder" button. */
  readonly otherButton: HTMLButtonElement;
  /** The typed path field, hidden until "Other folder". */
  readonly pathInput: HTMLInputElement;
  private folders: FolderOption[] = [];
  private selected = '';
  private typing = false;

  constructor() {
    this.listEl = h('div', { class: 'ui-spawn__folders', role: 'radiogroup', attrs: { 'aria-label': tr('Projetos recentes') } });
    this.otherButton = h(
      'button',
      { class: 'ui-spawn__other', type: 'button', on: { click: () => this.showPathInput() } },
      tr('+ Outra pasta'),
    );
    this.pathInput = h('input', {
      class: 'ui-rename__input ui-spawn__path',
      type: 'text',
      hidden: true,
      attrs: {
        id: 'ui-spawn-folder',
        placeholder: '/Users/voce/projeto',
        spellcheck: 'false',
        autocomplete: 'off',
        autocapitalize: 'none',
        'aria-label': tr('Caminho da pasta'),
      },
    });
    this.pathInput.addEventListener('input', () => {
      this.selected = this.pathInput.value.trim();
      this.render();
    });
  }

  /** Whether the list already has folders. */
  get hasFolders(): boolean {
    return this.folders.length > 0;
  }

  /** The folder to start in: the typed path or the selected row. */
  chosenFolder(): string {
    return (this.typing ? this.pathInput.value : this.selected).trim();
  }

  /** Replaces the list, selecting the remembered folder (or the first) when nothing is selected yet. */
  setFolders(list: FolderOption[]): void {
    this.folders = list;
    if (!this.selected) {
      const remembered = readLastFolder();
      this.selected = list.some((folder) => folder.path === remembered) ? remembered : (list[0]?.path ?? '');
    }
    this.render();
  }

  private render(): void {
    const now = Date.now();
    const known = this.folders.some((folder) => folder.path === this.selected);
    this.listEl.replaceChildren(...this.folders.map((folder) => this.folderRow(folder, now)));
    if (!this.folders.length) this.showPathInput();
    else if (!known && this.selected && !this.typing) this.showPathInput(this.selected);
  }

  private folderRow(folder: FolderOption, now: number): HTMLElement {
    const selected = folder.path === this.selected && !this.typing;
    const when = ago(folder.lastAt, now);
    return h(
      'button',
      {
        class: `ui-spawn__folder${selected ? ' is-on' : ''}`,
        type: 'button',
        role: 'radio',
        attrs: { 'aria-checked': String(selected), title: folder.path },
        on: { click: () => this.pick(folder.path) },
      },
      h('span', { class: 'ui-spawn__folder-name', text: folder.name }),
      h('span', { class: 'ui-spawn__folder-path', text: shortPath(folder.path) }),
      when ? h('span', { class: 'ui-spawn__folder-when', text: when }) : null,
    );
  }

  private pick(path: string): void {
    this.selected = path;
    this.typing = false;
    setHidden(this.pathInput, true);
    this.otherButton.classList.remove('is-on');
    this.render();
  }

  /** Shows the typed-path field (optionally filled) and deselects the list rows. */
  private showPathInput(value?: string): void {
    this.typing = true;
    setHidden(this.pathInput, false);
    this.otherButton.classList.add('is-on');
    if (value !== undefined) this.pathInput.value = value;
    this.selected = this.pathInput.value.trim();
    this.listEl.querySelectorAll('.ui-spawn__folder').forEach((row) => {
      row.classList.remove('is-on');
      row.setAttribute('aria-checked', 'false');
    });
    if (value === undefined) this.pathInput.focus();
  }
}
