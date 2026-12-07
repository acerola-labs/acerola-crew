// Editor do personagem na gaveta do agente: nome, "Sortear" e as peças (pele, cabelo, roupa...) com prévia de corpo
// inteiro (appearance-fields.ts, o mesmo do personagem do Crew World). "Salvar" grava o personagem do projeto (a
// sala) no servidor; as regras puras (quando aparece, rótulos, o que vai em `parts`) estão em character-model.ts.
import { NAME_MAX } from '../../../shared/appearance';
import type { AgentInfo } from '../../../shared/types';
import { appearanceFromSeed } from '../art/art.module';
import type { Appearance } from '../art/api.type';
import { AppearanceFields } from './appearance-fields.component';
import { canEditCharacter, changedParts } from './character-model.module';
import { applyStyle, CharacterStyles } from './character-styles.component';
import type { UiContext } from './context.type';
import { h, iconButton, setAttr, setHidden, setText } from './dom.component';
import { ICONS } from './icons.module';
import { access } from '../net/access.module';
import type { SavedStyle } from '../net/styles.util';
import { tr } from '../../../shared/i18n';

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export class CharacterEditor {
  /** Lápis "Editar personagem", ao lado do nome no topo da gaveta. */
  readonly button: HTMLButtonElement;
  /** Dialog do editor (modal; fechado enquanto não está editando). */
  readonly el: HTMLDialogElement;
  private agentId = '';
  private editId = 0;
  private editing = false;
  private busy = false;
  private confirmingReset = false;
  private seed = 0;
  private look: 'f' | 'm' = 'f';
  /** Aparência sorteada pela seed (sem peças): o que não mudar não vai em `parts`. */
  private base: Appearance | null = null;
  private readonly fields = new AppearanceFields();
  private readonly styles: CharacterStyles;
  private readonly nameInput: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.button = iconButton(ICONS.pencil, tr('Editar personagem'), () => (this.editing ? this.cancel() : this.start()), 'ui-icon-btn--sm ui-char-edit');
    setAttr(this.button, 'aria-expanded', 'false');
    this.button.hidden = true;

    this.styles = new CharacterStyles(
      () => {
        const draft = this.fields.value;
        return this.editing && this.base && draft ? { look: this.look, seed: this.seed, parts: changedParts(this.base, draft) } : null;
      },
      (style) => this.useStyle(style),
      (text) => ctx.announce(text),
      // O armário abre à direita das peças: o diálogo fica mais largo enquanto ele está aberto.
      (open) => this.el.classList.toggle('is-wardrobe', open),
    );
    this.nameInput = h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: NAME_MAX, autocomplete: 'off', spellcheck: 'false' } });
    const roll = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Sortear'), title: tr('Sortear outra aparência (desfaz as peças escolhidas)'), on: { click: () => this.roll() } });
    this.error = h('p', { class: 'ui-char__error', role: 'alert', hidden: true });
    this.saveBtn = h('button', { class: 'ui-btn ui-btn--primary', type: 'button', text: tr('Salvar'), on: { click: () => void this.save() } });
    const cancel = h('button', { class: 'ui-btn', type: 'button', text: tr('Cancelar'), on: { click: () => this.cancel() } });
    this.resetBtn = h('button', { class: 'ui-link-btn ui-char__reset', type: 'button', text: tr('Voltar ao sorteio'), on: { click: () => void this.reset() } });
    const close = iconButton(ICONS.close, tr('Fechar'), () => this.cancel(), 'ui-icon-btn--sm');
    this.el = h(
      'dialog',
      {
        class: 'ui-dialog ui-char-dialog',
        attrs: { 'aria-labelledby': 'ui-char-title' },
        on: {
          keydown: (ev) => this.onKey(ev),
          cancel: (ev) => {
            ev.preventDefault();
            this.cancel();
          },
          click: (ev) => {
            if (ev.target === this.el) this.cancel();
          },
        },
      },
      h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr('Editar personagem'), attrs: { id: 'ui-char-title' } }), close),
      h(
        'div',
        { class: 'ui-char' },
        h(
          'div',
          { class: 'ui-char__side' },
          this.fields.preview,
          h('label', { class: 'ui-char__label' }, h('span', { text: tr('Nome') }), this.nameInput),
          roll,
          h('p', { class: 'ui-muted ui-small', text: tr('Vale para o projeto: a próxima sessão nesta sala chega com este personagem.') }),
        ),
        h('div', { class: 'ui-char__main' }, this.styles.el, h('hr', { class: 'ui-char__divider' }), this.fields.groups),
        this.styles.wardrobe,
      ),
      h('div', { class: 'ui-char__footer' }, this.error, h('div', { class: 'ui-char__actions' }, this.saveBtn, cancel, this.resetBtn)),
    );
  }

  /** Outro agente na gaveta: descarta a edição em andamento. */
  open(id: string): void {
    if (id !== this.agentId) this.close();
    this.agentId = id;
  }

  /** A cada render da gaveta: o lápis só aparece quando dá para editar; o editor fecha se o agente saiu. */
  render(a: AgentInfo, live: boolean): void {
    const store = this.ctx.store;
    const allowed = canEditCharacter(a, {
      live,
      terminal: !!store.snapshot?.meta.terminal,
      local: access().local,
      replaying: store.replaying,
      mock: store.mock,
    });
    setHidden(this.button, !allowed);
    if (this.editing && !allowed) {
      this.close();
      if (!live || a.status === 'offline') this.ctx.announce(tr('O agente saiu do escritório.'));
    }
    if (this.editing && !this.confirmingReset) setHidden(this.resetBtn, !a.custom);
  }

  private start(): void {
    const a = this.ctx.agent(this.agentId);
    if (!a) return;
    this.editId++;
    this.seed = a.seed;
    this.look = a.look;
    this.base = appearanceFromSeed(a.seed, { look: a.look });
    this.nameInput.value = a.name;
    this.confirmingReset = false;
    setText(this.resetBtn, tr('Voltar ao sorteio'));
    setHidden(this.resetBtn, !a.custom);
    this.showError(null);
    this.editing = true;
    if (!this.el.open) this.el.showModal();
    setAttr(this.button, 'aria-expanded', 'true');
    this.fields.set({ ...this.base, ...a.parts });
    this.styles.close();
    void this.styles.refresh();
    this.nameInput.focus();
    this.nameInput.select();
  }

  /** Fecha o editor e descarta o rascunho (também quando a gaveta fecha ou sai do agente). */
  close(): void {
    if (!this.editing) return;
    this.editing = false;
    this.busy = false;
    this.saveBtn.disabled = false;
    if (this.el.open) this.el.close();
    setAttr(this.button, 'aria-expanded', 'false');
  }

  private cancel(): void {
    this.close();
    this.button.focus();
  }

  private roll(): void {
    this.seed = randomSeed();
    this.base = appearanceFromSeed(this.seed, { look: this.look });
    this.fields.set({ ...this.base });
  }

  /** Aplica um estilo salvo ao rascunho: as peças e cores dele; o nome e o corpo do agente ficam. */
  private useStyle(style: SavedStyle): void {
    const applied = applyStyle(style, this.look);
    this.seed = applied.seed;
    this.base = applied.base;
    this.fields.set(applied.draft);
    this.ctx.announce(tr('Estilo aplicado: {0}.', [style.name]));
  }

  private async save(): Promise<void> {
    const draft = this.fields.value;
    if (this.busy || !this.base || !draft) return;
    const name = this.nameInput.value.trim();
    if (!name) return this.showError(tr('Dê um nome ao personagem.'));
    const id = this.agentId;
    const editId = this.editId;
    this.busy = true;
    this.saveBtn.disabled = true;
    const err = await this.ctx.store.saveCharacter(id, { name, seed: this.seed, parts: changedParts(this.base, draft) });
    if (!this.editing || this.agentId !== id || this.editId !== editId) return;
    this.busy = false;
    this.saveBtn.disabled = false;
    if (err) return this.showError(err);
    this.close();
    this.button.focus();
    this.ctx.announce(tr('Personagem salvo: {0}.', [name]));
  }

  private async reset(): Promise<void> {
    if (this.busy) return;
    if (!this.confirmingReset) {
      this.confirmingReset = true;
      setText(this.resetBtn, tr('Confirmar: voltar ao sorteio'));
      return;
    }
    const id = this.agentId;
    const editId = this.editId;
    this.busy = true;
    const err = await this.ctx.store.resetCharacter(id);
    if (!this.editing || this.agentId !== id || this.editId !== editId) return;
    this.busy = false;
    if (err) return this.showError(err);
    this.close();
    this.button.focus();
    this.ctx.announce(tr('O personagem voltou ao sorteio.'));
  }

  private showError(message: string | null): void {
    setText(this.error, message ?? '');
    setHidden(this.error, !message);
    if (message) this.nameInput.focus();
  }

  private onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      this.cancel();
    } else if (ev.key === 'Enter' && ev.target === this.nameInput) {
      ev.preventDefault();
      void this.save();
    }
  }
}
