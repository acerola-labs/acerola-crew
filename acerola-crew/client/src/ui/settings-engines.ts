// Grupo "Ferramentas" das configurações: o nome e a cor de cada engine (Claude Code, Codex, OpenCode). Ficam no servidor
// (POST /api/engines/update, model/engines.ts) e valem para todas as abas.
import { DEFAULT_ENGINES, engine } from '../../../shared/engines';
import { tr } from '../../../shared/i18n';
import type { Provider } from '../../../shared/types';
import type { UiContext } from './context';
import { h, setAttr } from './dom';
import { canSaveLocally } from './rename';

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
      this.rows.set(id, { name, color });
      list.append(h('div', { class: 'ui-engine' }, color, name));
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
      setAttr(row.name, 'title', editable ? null : tr('Só dá para editar abrindo o Crew pelo próprio computador.'));
    }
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
