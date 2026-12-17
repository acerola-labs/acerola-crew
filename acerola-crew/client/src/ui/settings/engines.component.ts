// "Tools" group of the settings: the name and color of each engine (Claude Code, Codex, OpenCode). They live on the server
// (POST /api/engines/update, model/engines.ts) and apply to all tabs.
import { DEFAULT_ENGINES, engine } from '../../../../shared/engines.module';
import { tr } from '../../../../shared/i18n.module';
import type { Provider } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { h, iconButton, setAttr, setHidden } from '../dom.component';
import { canSaveLocally } from '../rename.component';
import { ICONS } from '../icons/icons.module';
import { removeEngineIcon, uploadEngineIcon } from '../../net/engine-icon.module';

/** Longest engine name the field accepts. */
const NAME_MAX = 24;

/** The fields of an engine the server can change. */
type EnginePatch = { name?: string; color?: string };

async function updateEngine(id: Provider, patch: EnginePatch): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/engines/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  if (!response.ok)
    throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? tr('erro {0}', [response.status]));
}

interface Row {
  name: HTMLInputElement;
  color: HTMLInputElement;
  preview: HTMLElement;
  img: HTMLImageElement;
  file: HTMLInputElement;
  upload: HTMLButtonElement;
  remove: HTMLButtonElement;
}

/** The "Tools" group: one row per engine with its name, color and icon. */
export class EnginesSettingsGroup {
  readonly el: HTMLElement;
  private rows = new Map<Provider, Row>();
  private hint: HTMLElement;

  constructor(private ctx: UiContext) {
    this.hint = h('span', {
      class: 'ui-set__hint',
      text: tr('O nome e a cor de cada ferramenta nos cartões, nas etiquetas e no histórico.'),
    });
    const list = h('div', { class: 'ui-engines' });
    for (const { id } of DEFAULT_ENGINES) {
      const row = this.createRow(id);
      this.rows.set(id, row);
      list.append(h('div', { class: 'ui-engine' }, row.color, row.name, row.preview, row.upload, row.remove, row.file));
    }
    this.el = h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Ferramentas') }), list, this.hint);
  }

  private createRow(id: Provider): Row {
    const name = this.createNameField(id);
    const color = h('input', { class: 'ui-engine__color', type: 'color', attrs: { 'aria-label': tr('Cor da ferramenta') } });
    color.addEventListener('change', () => void this.save(id, { color: color.value }, color));
    return { name, color, ...this.createIconControls(id) };
  }

  private createNameField(id: Provider): HTMLInputElement {
    const name = h('input', {
      class: 'ui-engine__name',
      type: 'text',
      attrs: { maxlength: NAME_MAX, spellcheck: 'false', 'aria-label': tr('Nome da ferramenta') },
    });
    name.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') name.blur();
      else if (event.key === 'Escape') {
        name.value = engine(id).name;
        name.blur();
      }
    });
    name.addEventListener('keyup', (event) => event.stopPropagation());
    // `change` fires when leaving the field (or on Enter), not at every key.
    name.addEventListener('change', () => void this.save(id, { name: name.value.trim() }, name));
    return name;
  }

  /** Icon: a PNG you send; it stays in the server's file storage (server/storage/engine-icons.ts). */
  private createIconControls(id: Provider): Pick<Row, 'preview' | 'img' | 'file' | 'upload' | 'remove'> {
    const img = h('img', { class: 'ui-engine__img', attrs: { alt: '' } });
    const preview = h('span', { class: 'ui-engine__icon', attrs: { 'aria-hidden': 'true' } }, img);
    const file = h('input', {
      class: 'ui-engine__file',
      type: 'file',
      hidden: true,
      attrs: { accept: 'image/png', 'aria-label': tr('Ícone da ferramenta') },
    });
    const upload = iconButton(ICONS.attach, tr('Enviar ícone (PNG)'), () => file.click(), 'ui-icon-btn--sm');
    const remove = iconButton(
      ICONS.close,
      tr('Voltar ao ícone de fábrica'),
      () => void this.changeIcon(id, null),
      'ui-icon-btn--sm ui-engine__remove',
    );
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (chosen) void this.changeIcon(id, chosen);
    });
    return { preview, img, file, upload, remove };
  }

  /** Updates the fields with what is in the snapshot (except the one being typed in). */
  render(): void {
    const editable = canSaveLocally(this.ctx);
    for (const [id, row] of this.rows) {
      const current = engine(id);
      if (document.activeElement !== row.name) row.name.value = current.name;
      row.color.value = current.color;
      row.name.disabled = !editable;
      row.color.disabled = !editable;
      // The icon can only be sent with the file storage on (meta.files); with an icon already set, it shows and can be removed.
      const canSendIcon = editable && !!this.ctx.store.snapshot?.meta.files;
      setAttr(row.img, 'src', current.icon ?? null);
      // Without an icon, the preview and the X stay invisible but keep their place: the three rows keep their columns aligned.
      row.preview.classList.toggle('is-empty', !current.icon);
      setHidden(row.upload, !canSendIcon);
      setHidden(row.remove, !canSendIcon);
      row.remove.classList.toggle('is-empty', !current.icon);
      row.remove.disabled = !current.icon;
      setAttr(row.name, 'title', editable ? null : tr('Só dá para editar abrindo o Crew pelo próprio computador.'));
    }
  }

  private async changeIcon(id: Provider, file: Blob | null): Promise<void> {
    const error = file ? await uploadEngineIcon(id, file) : await removeEngineIcon(id);
    this.ctx.announce(
      error
        ? tr('Não deu: {0}', [error])
        : file
          ? tr('Ícone atualizado: {0}.', [engine(id).name])
          : tr('A ferramenta voltou ao ícone de fábrica.'),
    );
  }

  private async save(id: Provider, patch: EnginePatch, field: HTMLInputElement): Promise<void> {
    try {
      await updateEngine(id, patch);
      this.ctx.announce(tr('Ferramenta atualizada: {0}.', [patch.name ?? engine(id).name]));
    } catch (error) {
      // Goes back to the value that holds and says why.
      this.render();
      field.focus();
      this.ctx.announce(tr('Não deu: {0}', [(error as Error).message]));
    }
  }
}
