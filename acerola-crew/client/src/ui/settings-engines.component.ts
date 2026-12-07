// Grupo "Ferramentas" das configurações: o nome e a cor de cada engine (Claude Code, Codex, OpenCode). Ficam no servidor
// (POST /api/engines/update, model/engines.ts) e valem para todas as abas.
import { DEFAULT_ENGINES, engine } from '../../../shared/engines';
import { tr } from '../../../shared/i18n';
import type { Provider } from '../../../shared/types';
import type { UiContext } from './context.type';
import { h, iconButton, setAttr, setHidden } from './dom.component';
import { canSaveLocally } from './rename.component';
import { ICONS } from './icons.module';
import { removeEngineIcon, uploadEngineIcon } from '../net/engine-icon.module';

const NAME_MAX = 24;

async function updateEngine(id: Provider, patch: { name?: string; color?: string }): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/engines/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? tr('erro {0}', [res.status]));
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

export class EnginesSettingsGroup {
  readonly el: HTMLElement;
  private rows = new Map<Provider, Row>();
  private hint: HTMLElement;

  constructor(private ctx: UiContext) {
    this.hint = h('span', { class: 'ui-set__hint', text: tr('O nome e a cor de cada ferramenta nos cartões, nas etiquetas e no histórico.') });
    const list = h('div', { class: 'ui-engines' });
    for (const { id } of DEFAULT_ENGINES) {
      const name = h('input', { class: 'ui-engine__name', type: 'text', attrs: { maxlength: NAME_MAX, spellcheck: 'false', 'aria-label': tr('Nome da ferramenta') } });
      const color = h('input', { class: 'ui-engine__color', type: 'color', attrs: { 'aria-label': tr('Cor da ferramenta') } });
      name.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') name.blur();
        else if (e.key === 'Escape') {
          name.value = engine(id).name;
          name.blur();
        }
      });
      name.addEventListener('keyup', (e) => e.stopPropagation());
      // `change` dispara ao sair do campo (ou Enter), não a cada tecla.
      name.addEventListener('change', () => void this.save(id, { name: name.value.trim() }, name));
      color.addEventListener('change', () => void this.save(id, { color: color.value }, color));
      // Ícone: PNG que você envia; fica no armazenamento de arquivos do servidor (server/storage/engine-icons.ts).
      const img = h('img', { class: 'ui-engine__img', attrs: { alt: '' } });
      const preview = h('span', { class: 'ui-engine__icon', attrs: { 'aria-hidden': 'true' } }, img);
      const file = h('input', { class: 'ui-engine__file', type: 'file', hidden: true, attrs: { accept: 'image/png', 'aria-label': tr('Ícone da ferramenta') } });
      const upload = iconButton(ICONS.attach, tr('Enviar ícone (PNG)'), () => file.click(), 'ui-icon-btn--sm');
      const remove = iconButton(ICONS.close, tr('Voltar ao ícone de fábrica'), () => void this.changeIcon(id, null), 'ui-icon-btn--sm ui-engine__remove');
      file.addEventListener('change', () => {
        const chosen = file.files?.[0];
        file.value = '';
        if (chosen) void this.changeIcon(id, chosen);
      });
      this.rows.set(id, { name, color, preview, img, file, upload, remove });
      list.append(h('div', { class: 'ui-engine' }, color, name, preview, upload, remove, file));
    }
    this.el = h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Ferramentas') }), list, this.hint);
  }

  /** Atualiza os campos com o que está no snapshot (menos o que está sendo digitado). */
  render(): void {
    const editable = canSaveLocally(this.ctx);
    for (const [id, row] of this.rows) {
      const e = engine(id);
      if (document.activeElement !== row.name) row.name.value = e.name;
      row.color.value = e.color;
      row.name.disabled = !editable;
      row.color.disabled = !editable;
      // O ícone só se envia com o armazenamento de arquivos ligado (meta.files); com um ícone já posto, aparece e dá para tirar.
      const files = editable && !!this.ctx.store.snapshot?.meta.files;
      setAttr(row.img, 'src', e.icon ?? null);
      // Sem ícone, a prévia e o X ficam invisíveis mas ocupam o lugar: as três linhas mantêm as colunas alinhadas.
      row.preview.classList.toggle('is-empty', !e.icon);
      setHidden(row.upload, !files);
      setHidden(row.remove, !files);
      row.remove.classList.toggle('is-empty', !e.icon);
      row.remove.disabled = !e.icon;
      setAttr(row.name, 'title', editable ? null : tr('Só dá para editar abrindo o Crew pelo próprio computador.'));
    }
  }

  private async changeIcon(id: Provider, file: Blob | null): Promise<void> {
    const err = file ? await uploadEngineIcon(id, file) : await removeEngineIcon(id);
    this.ctx.announce(err ? tr('Não deu: {0}', [err]) : file ? tr('Ícone atualizado: {0}.', [engine(id).name]) : tr('A ferramenta voltou ao ícone de fábrica.'));
  }

  private async save(id: Provider, patch: { name?: string; color?: string }, field: HTMLInputElement): Promise<void> {
    try {
      await updateEngine(id, patch);
      this.ctx.announce(tr('Ferramenta atualizada: {0}.', [patch.name ?? engine(id).name]));
    } catch (err) {
      // volta ao valor que vale e diz por quê
      this.render();
      field.focus();
      this.ctx.announce(tr('Não deu: {0}', [(err as Error).message]));
    }
  }
}
