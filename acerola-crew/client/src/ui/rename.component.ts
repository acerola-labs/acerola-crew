// Rename a room (right click on the room, in the side list or in the office) or an account (pencil on the usage card): a
// floating field near the click. The name is kept on the server (POST /api/rooms/rename and /api/accounts/rename) and
// holds for all tabs; empty goes back to the original name (the room's folder, the account's detected name). Enter
// saves, Esc cancels, clicking outside saves. The room drawer also has a pencil next to the name.
import { isDemoId } from '../../../shared/timeline/timeline.module';
import type { UiContext } from './context.type';
import { h, setText } from './dom.component';
import { access } from '../net/access.module';
import { tr } from '../../../shared/i18n.module';

const ROOM_NAME_MAX = 40;
const ACCOUNT_NAME_MAX = 40;
const FIELD_MARGIN = 8;
const FALLBACK_FIELD_WIDTH = 260;
const FALLBACK_FIELD_HEIGHT = 80;

/** A point on the window, in px. */
type ScreenPoint = { x: number; y: number };

/** What the field is renaming. */
interface RenameTarget {
  title: string;
  inputLabel: string;
  current: string;
  max: number;
  hint: string;
  save(name: string): Promise<void>;
  /** Sentence announced to screen readers after saving. */
  announce(name: string): string;
}

/** Is there a local server to save to? Not in mock mode, not in the timelapse, and only with Crew opened on the same computer. */
export function canSaveLocally(ctx: UiContext): boolean {
  return !ctx.store.mock && !ctx.store.replaying && !!ctx.store.snapshot?.meta.terminal && access().local;
}

/**
 * Can this room be renamed from here? The server refuses demo ones, whoever did not open Crew on the same computer and
 * Crew exposed on the network (without the terminal lock); in mock mode and in the timelapse there is no server to save to.
 */
export function canRenameRoom(ctx: UiContext, roomId: string): boolean {
  return !!ctx.renameRoom && !isDemoId(roomId) && canSaveLocally(ctx);
}

/** Can the name of this account be chosen from here? Demo accounts do not exist on the server. */
export function canRenameAccount(ctx: UiContext, accountId: string): boolean {
  return !!ctx.renameAccount && !isDemoId(accountId) && canSaveLocally(ctx);
}

/** Sends the new name to the server; rejects with a readable reason. */
async function postName(endpoint: string, id: string, name: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name }),
    });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  if (!response.ok)
    throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? tr('erro {0}', [response.status]));
}

/** The last segment of a path (the room's folder name). */
function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Clamps a coordinate so the field stays inside the window. */
function clampToWindow(position: number, fieldSize: number, windowSize: number): number {
  return Math.max(FIELD_MARGIN, Math.min(position, windowSize - fieldSize - FIELD_MARGIN));
}

/** Floating field that renames a room or an account. */
export class Renamer {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private label: HTMLElement;
  private hint: HTMLElement;
  private target: RenameTarget | null = null;
  private original = '';
  private onDocumentDown = (event: PointerEvent) => {
    if (!this.el.contains(event.target as Node)) void this.commit();
  };

  constructor(private ctx: UiContext) {
    this.input = h('input', { class: 'ui-rename__input', type: 'text', attrs: { spellcheck: 'false' } });
    this.label = h('label', { class: 'ui-rename__label' });
    this.hint = h('p', { class: 'ui-rename__hint' });
    this.el = h('div', { class: 'ui-rename', role: 'dialog', hidden: true }, this.label, this.input, this.hint);
    this.input.addEventListener('keydown', (event) => this.onKeyDown(event));
    this.input.addEventListener('keyup', (event) => event.stopPropagation());
  }

  /** Opens the field for the room, near the point (window px). */
  openRoom(roomId: string, position: ScreenPoint): void {
    const room = this.ctx.store.room(roomId);
    if (!room) return;
    this.open(
      {
        title: tr('Renomear sala'),
        inputLabel: tr('Nome da sala'),
        current: room.name,
        max: ROOM_NAME_MAX,
        hint: tr('Enter salva · Esc cancela · vazio volta a “{0}”', [folderName(room.path)]),
        save: (name) => postName('/api/rooms/rename', roomId, name),
        announce: (name) => (name ? tr('Sala renomeada para {0}.', [name]) : tr('A sala voltou ao nome da pasta.')),
      },
      position,
    );
  }

  /** Opens the field for the account, near the point (window px). */
  openAccount(accountId: string, position: ScreenPoint): void {
    const account = this.ctx.store.snapshot?.accounts.find((candidate) => candidate.id === accountId);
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
      position,
    );
  }

  /** Closes the field without saving. */
  close(): void {
    this.el.hidden = true;
    this.ctx.root.classList.remove('is-renaming');
    this.target = null;
    document.removeEventListener('pointerdown', this.onDocumentDown, true);
  }

  private onKeyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      void this.commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  private open(target: RenameTarget, position: ScreenPoint): void {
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
    this.placeNear(position);
    this.input.focus();
    this.input.select();
    document.addEventListener('pointerdown', this.onDocumentDown, true);
  }

  /** Positions the field near the point without leaving the window. */
  private placeNear(position: ScreenPoint): void {
    const width = this.el.offsetWidth || FALLBACK_FIELD_WIDTH;
    const height = this.el.offsetHeight || FALLBACK_FIELD_HEIGHT;
    this.el.style.left = `${clampToWindow(position.x, width, innerWidth)}px`;
    this.el.style.top = `${clampToWindow(position.y, height, innerHeight)}px`;
  }

  private async commit(): Promise<void> {
    const target = this.target;
    const name = this.input.value.trim();
    if (!target || name === this.original) return this.close();
    try {
      await target.save(name);
      if (this.target === target) this.close();
      this.ctx.announce(target.announce(name));
    } catch (error) {
      // Stays open with the reason (e.g. demo room, Crew opened through another address).
      setText(this.hint, tr('Não deu: {0}', [(error as Error).message]));
      this.hint.classList.add('is-error');
    }
  }
}
