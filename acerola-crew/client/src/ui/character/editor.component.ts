// Character editor in the agent drawer: name, "Sortear" and the parts (skin, hair, clothes...) with a full-body preview
// (appearance-fields.component.ts, the same one as the Crew World character). "Salvar" saves the project's character (the
// room) on the server; the pure rules (when it shows, labels, what goes in `parts`) are in character-model.module.ts.
import { NAME_MAX } from '../../../../shared/appearance/appearance.module';
import type { AgentInfo } from '../../../../shared/types.type';
import { appearanceFromSeed } from '../../art/art.module';
import type { Appearance } from '../../art/api.type';
import { AppearanceFields } from '../appearance-fields.component';
import { createEditorButton, createEditorDialog, createNameInput } from './editor-dialog.component';
import { canEditCharacter, changedParts } from './model.module';
import { applyStyle, CharacterStyles } from './styles.component';
import type { UiContext } from '../context.type';
import { h, iconButton, setAttr, setHidden, setText } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { access } from '../../net/access.module';
import type { SavedStyle } from '../../net/styles.util';
import { tr } from '../../../../shared/i18n.module';

/** A random 32-bit seed for the "Sortear" button. */
function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** The editor: a pencil button next to the agent's name and the modal dialog it opens. */
export class CharacterEditor {
  /** "Editar personagem" pencil, next to the name at the top of the drawer. */
  readonly button: HTMLButtonElement;
  /** Editor dialog (modal; closed while not editing). */
  readonly el: HTMLDialogElement;
  private agentId = '';
  private editId = 0;
  private editing = false;
  private busy = false;
  private confirmingReset = false;
  private seed = 0;
  private look: 'f' | 'm' = 'f';
  /** Appearance rolled by the seed (without parts): what does not change does not go in `parts`. */
  private base: Appearance | null = null;
  private readonly fields = new AppearanceFields();
  private readonly styles: CharacterStyles;
  private readonly nameInput: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.button = iconButton(
      ICONS.pencil,
      tr('Editar personagem'),
      () => (this.editing ? this.cancel() : this.start()),
      'ui-icon-btn--sm ui-char-edit',
    );
    setAttr(this.button, 'aria-expanded', 'false');
    this.button.hidden = true;
    this.styles = this.createStyles();
    this.nameInput = createNameInput(NAME_MAX);
    this.error = h('p', { class: 'ui-char__error', role: 'alert', hidden: true });
    this.saveBtn = createEditorButton('ui-btn ui-btn--primary', tr('Salvar'), () => void this.save());
    this.resetBtn = createEditorButton('ui-link-btn ui-char__reset', tr('Voltar ao sorteio'), () => void this.reset());
    this.el = createEditorDialog({
      fields: this.fields,
      styles: this.styles,
      nameInput: this.nameInput,
      error: this.error,
      saveBtn: this.saveBtn,
      resetBtn: this.resetBtn,
      rollBtn: createEditorButton(
        'ui-btn ui-btn--sm',
        tr('Sortear'),
        () => this.roll(),
        tr('Sortear outra aparência (desfaz as peças escolhidas)'),
      ),
      cancelBtn: createEditorButton('ui-btn', tr('Cancelar'), () => this.cancel()),
      onCancel: () => this.cancel(),
      onKey: (event) => this.onKey(event),
    });
  }

  /** Another agent in the drawer: drops the edit in progress. */
  open(id: string): void {
    if (id !== this.agentId) this.close();
    this.agentId = id;
  }

  /** On every drawer render: the pencil only shows when editing is possible; the editor closes if the agent left. */
  render(agent: AgentInfo, live: boolean): void {
    const store = this.ctx.store;
    const allowed = canEditCharacter(agent, {
      live,
      terminal: !!store.snapshot?.meta.terminal,
      local: access().local,
      replaying: store.replaying,
      mock: store.mock,
    });
    setHidden(this.button, !allowed);
    if (this.editing && !allowed) {
      this.close();
      if (!live || agent.status === 'offline') this.ctx.announce(tr('O agente saiu do escritório.'));
    }
    if (this.editing && !this.confirmingReset) setHidden(this.resetBtn, !agent.custom);
  }

  /** Closes the editor and discards the draft (also when the drawer closes or leaves the agent). */
  close(): void {
    if (!this.editing) return;
    this.editing = false;
    this.busy = false;
    this.saveBtn.disabled = false;
    if (this.el.open) this.el.close();
    setAttr(this.button, 'aria-expanded', 'false');
  }

  /** The saved styles section, wired to the draft (what to save, how to apply, how to announce, the dialog width). */
  private createStyles(): CharacterStyles {
    return new CharacterStyles(
      () => {
        const draft = this.fields.value;
        return this.editing && this.base && draft ? { look: this.look, seed: this.seed, parts: changedParts(this.base, draft) } : null;
      },
      (style) => this.useStyle(style),
      (text) => this.ctx.announce(text),
      // The wardrobe opens to the right of the parts: the dialog gets wider while it is open.
      (open) => this.el.classList.toggle('is-wardrobe', open),
    );
  }

  private start(): void {
    const agent = this.ctx.agent(this.agentId);
    if (!agent) return;
    this.editId++;
    this.seed = agent.seed;
    this.look = agent.look;
    this.base = appearanceFromSeed(agent.seed, { look: agent.look });
    this.nameInput.value = agent.name;
    this.confirmingReset = false;
    setText(this.resetBtn, tr('Voltar ao sorteio'));
    setHidden(this.resetBtn, !agent.custom);
    this.showError(null);
    this.editing = true;
    if (!this.el.open) this.el.showModal();
    setAttr(this.button, 'aria-expanded', 'true');
    this.fields.set({ ...this.base, ...agent.parts });
    this.styles.close();
    void this.styles.refresh();
    this.nameInput.focus();
    this.nameInput.select();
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

  /** Applies a saved style to the draft: its parts and colors; the agent's name and body stay. */
  private useStyle(style: SavedStyle): void {
    const applied = applyStyle(style, this.look);
    this.seed = applied.seed;
    this.base = applied.base;
    this.fields.set(applied.draft);
    this.ctx.announce(tr('Estilo aplicado: {0}.', [style.name]));
  }

  /** Whether the editor was closed or moved to another agent/edit while a request was in flight. */
  private isStale(agentId: string, editId: number): boolean {
    return !this.editing || this.agentId !== agentId || this.editId !== editId;
  }

  private async save(): Promise<void> {
    const draft = this.fields.value;
    if (this.busy || !this.base || !draft) return;
    const name = this.nameInput.value.trim();
    if (!name) return this.showError(tr('Dê um nome ao personagem.'));
    const agentId = this.agentId;
    const editId = this.editId;
    this.busy = true;
    this.saveBtn.disabled = true;
    const error = await this.ctx.store.saveCharacter(agentId, { name, seed: this.seed, parts: changedParts(this.base, draft) });
    if (this.isStale(agentId, editId)) return;
    this.busy = false;
    this.saveBtn.disabled = false;
    if (error) return this.showError(error);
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
    const agentId = this.agentId;
    const editId = this.editId;
    this.busy = true;
    const error = await this.ctx.store.resetCharacter(agentId);
    if (this.isStale(agentId, editId)) return;
    this.busy = false;
    if (error) return this.showError(error);
    this.close();
    this.button.focus();
    this.ctx.announce(tr('O personagem voltou ao sorteio.'));
  }

  private showError(message: string | null): void {
    setText(this.error, message ?? '');
    setHidden(this.error, !message);
    if (message) this.nameInput.focus();
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.cancel();
    } else if (event.key === 'Enter' && event.target === this.nameInput) {
      event.preventDefault();
      void this.save();
    }
  }
}
