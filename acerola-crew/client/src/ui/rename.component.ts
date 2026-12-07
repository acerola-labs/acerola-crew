// Renomear uma sala (botão direito na sala, na lista lateral ou no escritório) ou uma conta (lápis no card de uso): um
// campo flutuante perto do clique. O nome fica no servidor (POST /api/rooms/rename e /api/accounts/rename) e vale para
// todas as abas; vazio volta ao nome de origem (a pasta da sala, o nome detectado da conta). Enter salva, Esc cancela,
// clicar fora salva. A gaveta da sala tem também um lápis ao lado do nome.
import { isDemoId } from '../../../shared/timeline';
import type { UiContext } from './context.type';
import { h, setText } from './dom.component';
import { access } from '../net/access.module';
import { tr } from '../../../shared/i18n';

const ROOM_NAME_MAX = 40;
const ACCOUNT_NAME_MAX = 40;

/** Há servidor local para gravar? Fora do modo mock, do timelapse, e só com o Crew aberto pelo próprio computador. */
export function canSaveLocally(ctx: UiContext): boolean {
  return !ctx.store.mock && !ctx.store.replaying && !!ctx.store.snapshot?.meta.terminal && access().local;
}

/**
 * Dá para renomear esta sala daqui? O servidor recusa as de demonstração, quem não abriu o Crew pelo próprio
 * computador e o Crew exposto na rede (sem a trava do terminal); no modo mock e no timelapse não há servidor para
 * gravar.
 */
export function canRenameRoom(ctx: UiContext, roomId: string): boolean {
  return !!ctx.renameRoom && !isDemoId(roomId) && canSaveLocally(ctx);
}

/** Dá para escolher o nome desta conta daqui? As contas de demonstração não existem no servidor. */
export function canRenameAccount(ctx: UiContext, accountId: string): boolean {
  return !!ctx.renameAccount && !isDemoId(accountId) && canSaveLocally(ctx);
}

async function postName(endpoint: string, id: string, name: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, name }) });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? tr('erro {0}', [res.status]));
}

/** O que o campo está renomeando. */
interface RenameTarget {
  title: string;
  inputLabel: string;
  current: string;
  max: number;
  hint: string;
  save(name: string): Promise<void>;
  /** Frase anunciada aos leitores de tela depois de salvar. */
  announce(name: string): string;
}

export class Renamer {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private label: HTMLElement;
  private hint: HTMLElement;
  private target: RenameTarget | null = null;
  private original = '';
  private onDocDown = (e: PointerEvent) => {
    if (!this.el.contains(e.target as Node)) void this.commit();
  };

  constructor(private ctx: UiContext) {
    this.input = h('input', { class: 'ui-rename__input', type: 'text', attrs: { spellcheck: 'false' } });
    this.label = h('label', { class: 'ui-rename__label' });
    this.hint = h('p', { class: 'ui-rename__hint' });
    this.el = h('div', { class: 'ui-rename', role: 'dialog', hidden: true }, this.label, this.input, this.hint);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
  }

  /** Abre o campo para a sala, perto do ponto (px da janela). */
  openRoom(roomId: string, at: { x: number; y: number }): void {
    const room = this.ctx.store.room(roomId);
    if (!room) return;
    this.open(
      {
        title: tr('Renomear sala'),
        inputLabel: tr('Nome da sala'),
        current: room.name,
        max: ROOM_NAME_MAX,
        hint: tr('Enter salva · Esc cancela · vazio volta a “{0}”', [room.path.split(/[\\/]/).filter(Boolean).pop() ?? room.path]),
        save: (name) => postName('/api/rooms/rename', roomId, name),
        announce: (name) => (name ? tr('Sala renomeada para {0}.', [name]) : tr('A sala voltou ao nome da pasta.')),
      },
      at,
    );
  }

  /** Abre o campo para a conta, perto do ponto (px da janela). */
  openAccount(accountId: string, at: { x: number; y: number }): void {
    const account = this.ctx.store.snapshot?.accounts.find((a) => a.id === accountId);
    if (!account) return;
    this.open(
      {
        title: tr('Nome da conta'),
        inputLabel: tr('Nome da conta'),
        current: account.name,
        max: ACCOUNT_NAME_MAX,
        hint: tr('Enter salva · Esc cancela · vazio volta ao nome detectado'),
        save: (name) => postName('/api/accounts/rename', accountId, name),
        announce: (name) => (name ? tr('Conta renomeada para {0}.', [name]) : tr('A conta voltou ao nome detectado.')),
      },
      at,
    );
  }

  private open(target: RenameTarget, at: { x: number; y: number }): void {
    this.target = target;
    this.original = target.current;
    setText(this.label, target.title);
    this.input.setAttribute('maxlength', String(target.max));
    this.input.setAttribute('aria-label', target.inputLabel);
    this.el.setAttribute('aria-label', target.title);
    this.input.value = target.current;
    setText(this.hint, target.hint);
    this.hint.classList.remove('is-error');
    this.el.hidden = false;
    this.ctx.root.classList.add('is-renaming');
    const w = this.el.offsetWidth || 260;
    const hgt = this.el.offsetHeight || 80;
    this.el.style.left = `${Math.max(8, Math.min(at.x, innerWidth - w - 8))}px`;
    this.el.style.top = `${Math.max(8, Math.min(at.y, innerHeight - hgt - 8))}px`;
    this.input.focus();
    this.input.select();
    document.addEventListener('pointerdown', this.onDocDown, true);
  }

  close(): void {
    this.el.hidden = true;
    this.ctx.root.classList.remove('is-renaming');
    this.target = null;
    document.removeEventListener('pointerdown', this.onDocDown, true);
  }

  private async commit(): Promise<void> {
    const target = this.target;
    const name = this.input.value.trim();
    if (!target || name === this.original) return this.close();
    try {
      await target.save(name);
      if (this.target === target) this.close();
      this.ctx.announce(target.announce(name));
    } catch (err) {
      // fica aberto com o motivo (ex.: sala de demonstração, Crew aberto por outro endereço)
      setText(this.hint, tr('Não deu: {0}', [(err as Error).message]));
      this.hint.classList.add('is-error');
    }
  }
}
