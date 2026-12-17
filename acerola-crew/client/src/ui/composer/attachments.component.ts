// Attachments of the message composer (ui/composer.component.ts): images and files pasted or dropped on the box wait here,
// per agent (like the draft), with a thumbnail and a remove button, until the message is sent.
import { acceptFiles, fileBadge } from './model.module';
import { h, iconButton } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { formatBytes } from '../spawn/spawn.component';
import { tr } from '../../../../shared/i18n.module';

/** An attachment waiting to be sent: the file, the thumbnail (image) and its row in the list. */
export interface PendingFile {
  file: File;
  url?: string;
  el: HTMLElement;
}

/** What the attachments need from the composer. */
export interface AttachmentsHost {
  /** The key of the conversation shown in the box (the agent id, or the conversation key in the history terminal). */
  currentKey(): string;
  /** The number of attachments of the current conversation changed. */
  changed(): void;
  /** Some files were left out: the reason. */
  problem(text: string): void;
}

/** The pending attachments of every conversation, and the list of the current one. */
export class ComposerAttachments {
  /** The list element shown above the box. */
  readonly el: HTMLElement;
  private readonly byKey = new Map<string, PendingFile[]>();

  constructor(private readonly host: AttachmentsHost) {
    this.el = h('ul', { class: 'ui-spawn__files ui-msg__files', attrs: { 'aria-label': tr('Anexos') } });
  }

  /** How many attachments the conversation has. */
  count(key: string): number {
    return this.byKey.get(key)?.length ?? 0;
  }

  /** A copy of the conversation attachments. */
  pending(key: string): PendingFile[] {
    return [...(this.byKey.get(key) ?? [])];
  }

  /** Shows the list of the conversation (empty when the box is not ready). */
  show(key: string, visible: boolean): void {
    this.el.replaceChildren(...(visible ? (this.byKey.get(key) ?? []).map((item) => item.el) : []));
  }

  /** Pasted or dropped files become attachments of the current conversation (the ones that fit; the reason for the others is shown). */
  add(files: File[]): void {
    const key = this.host.currentKey();
    const list = this.byKey.get(key) ?? [];
    const { accepted, problem } = acceptFiles(files, list.length);
    for (const file of accepted) {
      const item = this.createItem(key, file);
      list.push(item);
      if (key === this.host.currentKey()) this.el.append(item.el);
    }
    if (list.length) this.byKey.set(key, list);
    if (problem) this.host.problem(problem);
    this.host.changed();
  }

  /** Takes an attachment out (and frees its thumbnail). */
  remove(key: string, item: PendingFile): void {
    if (item.url) URL.revokeObjectURL(item.url);
    item.el.remove();
    const rest = (this.byKey.get(key) ?? []).filter((pending) => pending !== item);
    if (rest.length) this.byKey.set(key, rest);
    else this.byKey.delete(key);
    if (key === this.host.currentKey()) this.host.changed();
  }

  /**
   * Dragging files onto `target` adds them as attachments (a dragged text follows the normal browser path). `accepts`
   * says whether the box takes files now; `dropped` runs after a drop (the box takes the focus).
   */
  watchDrops(target: HTMLElement, accepts: () => boolean, dropped: () => void): void {
    const dragging = (event: DragEvent) => accepts() && !!event.dataTransfer?.types.includes('Files');
    target.addEventListener('dragover', (event) => {
      if (!dragging(event)) return;
      event.preventDefault();
      target.classList.add('is-dragover');
    });
    target.addEventListener('dragleave', (event) => {
      if (!target.contains(event.relatedTarget as Node | null)) target.classList.remove('is-dragover');
    });
    target.addEventListener('drop', (event) => {
      target.classList.remove('is-dragover');
      if (!dragging(event)) return;
      event.preventDefault();
      this.add([...(event.dataTransfer?.files ?? [])]);
      dropped();
    });
  }

  private createItem(key: string, file: File): PendingFile {
    const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    const item: PendingFile = { file, url, el: h('li', { class: 'ui-spawn__file' }) };
    const thumb = url
      ? h('img', { class: 'ui-spawn__thumb', attrs: { src: url, alt: '' } })
      : h('span', { class: 'ui-spawn__thumb ui-spawn__thumb--doc', attrs: { 'aria-hidden': 'true' }, text: fileBadge(file.name) });
    const remove = iconButton(ICONS.close, tr('Tirar {0}', [file.name]), () => this.remove(key, item), 'ui-icon-btn--sm ui-spawn__file-x');
    item.el.append(
      thumb,
      h('span', { class: 'ui-spawn__file-name', text: file.name, attrs: { title: file.name } }),
      h('span', { class: 'ui-spawn__file-size', text: formatBytes(file.size) }),
      remove,
    );
    return item;
  }
}
