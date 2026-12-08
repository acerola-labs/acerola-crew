// Attachment area of the "New agent" panel: the attach button, the hidden file input and the list of pending files.
import { tr } from '../../../shared/i18n.module';
import { h, iconButton } from './dom.component';
import { ICONS } from './icons.module';
import { uploadAttachment } from './spawn-api.service';
import { formatBytes } from './spawn-format.util';
import { MAX_FILE_BYTES, MAX_FILES } from './spawn.config';
import type { PendingFile } from './spawn.type';

const EXTENSION_BADGE_LENGTH = 4;
const BYTES_PER_MB = 1024 * 1024;

/** Text of the thumbnail badge for a non-image file: its extension, upper case. */
function extensionBadge(name: string): string {
  return (name.split('.').pop() ?? '').slice(0, EXTENSION_BADGE_LENGTH).toUpperCase() || tr('ARQ');
}

/** Pending attachments of a request. */
export class AttachmentList {
  /** The "Attach" button. */
  readonly attachButton: HTMLButtonElement;
  /** The hidden file input the button opens. */
  readonly fileInput: HTMLInputElement;
  /** The list of pending files. */
  readonly listEl: HTMLElement;
  private files: PendingFile[] = [];

  constructor(private readonly onProblem: (text: string) => void) {
    this.fileInput = h('input', { type: 'file', hidden: true, attrs: { multiple: true, 'aria-hidden': 'true', tabindex: '-1' } });
    this.fileInput.addEventListener('change', () => {
      this.add([...(this.fileInput.files ?? [])]);
      this.fileInput.value = '';
    });
    this.attachButton = h('button', {
      class: 'ui-btn ui-spawn__attach',
      type: 'button',
      attrs: { title: tr('Anexar imagens ou arquivos ao pedido') },
      on: { click: () => this.fileInput.click() },
    });
    const clip = h('span', { attrs: { 'aria-hidden': 'true' } });
    clip.innerHTML = ICONS.attach;
    this.attachButton.append(clip, h('span', { text: tr('Anexar') }));
    this.listEl = h('ul', { class: 'ui-spawn__files', attrs: { 'aria-label': tr('Anexos') } });
  }

  /** Adds files, rejecting the extra, the oversized and the empty ones. */
  add(list: File[]): void {
    for (const file of list) {
      if (this.files.length >= MAX_FILES) {
        this.onProblem(tr('No máximo {0} anexos por pedido.', [MAX_FILES]));
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        this.onProblem(tr('{0} passa de {1} MB.', [file.name, MAX_FILE_BYTES / BYTES_PER_MB]));
        continue;
      }
      if (!file.size) continue;
      this.append(file);
    }
  }

  /** Uploads every file in order and returns their ids; `onStep` runs before each upload. */
  async uploadAll(onStep: (index: number, total: number) => void): Promise<string[]> {
    const ids: string[] = [];
    for (const [index, pending] of this.files.entries()) {
      onStep(index, this.files.length);
      ids.push(await uploadAttachment(pending.file));
    }
    return ids;
  }

  /** Removes every pending file. */
  clear(): void {
    for (const pending of [...this.files]) this.remove(pending);
  }

  private append(file: File): void {
    const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    const item: PendingFile = { file, url, el: h('li', { class: 'ui-spawn__file' }) };
    const thumb = url
      ? h('img', { class: 'ui-spawn__thumb', attrs: { src: url, alt: '' } })
      : h('span', { class: 'ui-spawn__thumb ui-spawn__thumb--doc', attrs: { 'aria-hidden': 'true' }, text: extensionBadge(file.name) });
    const removeButton = iconButton(ICONS.close, tr('Tirar {0}', [file.name]), () => this.remove(item), 'ui-icon-btn--sm ui-spawn__file-x');
    item.el.append(
      thumb,
      h('span', { class: 'ui-spawn__file-name', text: file.name, attrs: { title: file.name } }),
      h('span', { class: 'ui-spawn__file-size', text: formatBytes(file.size) }),
      removeButton,
    );
    this.files.push(item);
    this.listEl.append(item.el);
  }

  private remove(item: PendingFile): void {
    if (item.url) URL.revokeObjectURL(item.url);
    item.el.remove();
    this.files = this.files.filter((pending) => pending !== item);
  }
}
