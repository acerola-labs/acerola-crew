// One row of the session history: the session button, the favorite star and the button that copies the resume command.
import type { AccountInfo, RecentSession } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { copyText, h, iconButton, setAttr, setTitle } from '../dom.component';
import { favorites, sessionKey } from '../favorites.component';
import { calendarDayDiff, formatClock, formatDateTime, shortPath } from '../format.module';
import { dayLabel, formatSize } from './model.util';
import { ICONS } from '../icons/icons.module';
import { isCodex } from '../provider.module';
import { resumeCommand } from '../resume.util';
import { sessionProjectName } from '../terminal/terminal.component';
import { createAccountChip, updateAccountChip } from '../widgets.component';
import { engineName } from '../../../../shared/engines.module';
import { tr } from '../../../../shared/i18n.module';

/** How long the copy button shows "copied" before going back to normal. */
const COPY_FEEDBACK_MS = 1_400;

/** What a row needs from the popover that owns it. */
export interface HistoryRowDeps {
  ctx: UiContext;
  /** The list the rows live in (the star gives the focus back to its own row after the list is redrawn). */
  list: HTMLElement;
  /** Opens the conversation of the session (and closes the popover). */
  openSession(session: RecentSession): void;
}

/** "first → last" of a session, with dates only when it spans more than one day. */
function sessionTimeRange(session: RecentSession): string {
  if (session.firstAt === undefined) return formatDateTime(session.lastAt);
  const lastPart =
    calendarDayDiff(session.firstAt, session.lastAt) !== 0 ? formatDateTime(session.lastAt) : formatClock(session.lastAt, false);
  return `${formatDateTime(session.firstAt)} → ${lastPart}`;
}

/** Time shown on the right of the row: the clock, with the day when it is a favorite from another day. */
function rowTime(session: RecentSession, now: number, favorite: boolean): string {
  if (favorite && calendarDayDiff(session.lastAt, now) !== 0)
    return `${dayLabel(session.lastAt, now)}, ${formatClock(session.lastAt, false)}`;
  return formatClock(session.lastAt, false);
}

function createMeta(input: { session: RecentSession; now: number; favorite: boolean; live: boolean }): HTMLElement {
  const { session, now, favorite, live } = input;
  const meta = h(
    'span',
    { class: 'ui-hist__meta' },
    isCodex(session) ? h('span', { class: 'ui-prov ui-prov--xs', text: engineName('codex') }) : null,
    h('span', { class: 'ui-hist__project', text: sessionProjectName(session) }),
    h('span', { class: 'ui-hist__time', text: rowTime(session, now, favorite) }),
  );
  if (live) meta.append(h('span', { class: 'ui-hist__live', text: tr('aberta') }));
  return meta;
}

/** Tooltip and accessible name of a session button. */
function itemTexts(input: { session: RecentSession; now: number; live: boolean; account: AccountInfo | undefined }): {
  tooltip: string;
  ariaLabel: string;
} {
  const { session, now, live, account } = input;
  const title = session.title?.trim() || tr('Sessão sem título');
  const accountName = account?.name ?? session.account;
  const codexSuffix = isCodex(session) ? ' (Codex)' : '';
  const state = live ? tr('Ainda aberta: abre o terminal ao vivo do agente') : tr('Encerrada: abre a conversa no terminal');
  const details = `${accountName}${codexSuffix} · ${sessionTimeRange(session)} · ${formatSize(session.size)}`;
  const tooltip = [title, shortPath(session.project ?? session.projectDir), details, state].join('\n');
  const lastActivity = live
    ? tr('aberta')
    : tr('última atividade {0} às {1}', [dayLabel(session.lastAt, now).toLowerCase(), formatClock(session.lastAt, false)]);
  const ariaLabel = `${title}, ${sessionProjectName(session)}, ${accountName}${isCodex(session) ? ', Codex' : ''}, ${lastActivity}`;
  return { tooltip, ariaLabel };
}

function createItem(deps: HistoryRowDeps, input: { session: RecentSession; now: number; favorite: boolean }): HTMLButtonElement {
  const { session, now, favorite } = input;
  const account = deps.ctx.account(session.account);
  const chip = createAccountChip('sm');
  updateAccountChip(chip, account, session.account, session.provider);
  const title = session.title?.trim() || tr('Sessão sem título');
  const live = session.open && !!session.agentId && !!deps.ctx.agent(session.agentId);
  const meta = createMeta({ session, now, favorite, live });
  const button = h(
    'button',
    { class: `ui-hist__item${live ? ' is-live' : ''}`, type: 'button' },
    chip,
    h('span', { class: 'ui-hist__text' }, h('span', { class: 'ui-hist__title', text: title }), meta),
  );
  button.dataset.session = `${session.account}:${session.sessionId}`;
  const texts = itemTexts({ session, now, live, account });
  setTitle(button, texts.tooltip);
  setAttr(button, 'aria-label', texts.ariaLabel);
  button.addEventListener('click', () => deps.openSession(session));
  return button;
}

/** Without a clipboard the command is shown in a selected field instead. */
function showFallback(row: HTMLElement, command: string): void {
  let field = row.querySelector<HTMLInputElement>('.ui-hist__fallback');
  if (!field) {
    field = h('input', { class: 'ui-hist__fallback', type: 'text', attrs: { 'aria-label': tr('Comando para retomar a sessão') } });
    field.readOnly = true;
    row.append(field);
  }
  field.value = command;
  field.focus();
  field.select();
}

/** Copies the resume command (text only; nothing is executed or sent to the server). */
function createCopyButton(ctx: UiContext, row: HTMLElement, command: string): HTMLButtonElement {
  const label = tr('Copiar comando para retomar');
  let timer: number | undefined;
  const button = iconButton(
    ICONS.copy,
    label,
    async () => {
      const copied = await copyText(command);
      window.clearTimeout(timer);
      button.classList.toggle('is-done', copied);
      button.innerHTML = copied ? ICONS.check : ICONS.copy;
      setTitle(button, copied ? tr('Copiado!') : tr('Não foi possível copiar'));
      if (copied) ctx.announce(tr('Copiado!'));
      else showFallback(row, command);
      timer = window.setTimeout(() => {
        button.classList.remove('is-done');
        button.innerHTML = ICONS.copy;
        setTitle(button, label);
      }, COPY_FEEDBACK_MS);
    },
    'ui-icon-btn--sm ui-hist__copy',
  );
  return button;
}

function createStar(deps: HistoryRowDeps, session: RecentSession): HTMLButtonElement {
  const key = sessionKey(session);
  const pinned = favorites.has(key);
  const star = iconButton(
    pinned ? ICONS.starFilled : ICONS.star,
    pinned ? tr('Tirar dos favoritos') : tr('Favoritar sessão'),
    () => {
      favorites.toggle(session);
      deps.list.querySelector<HTMLElement>(`.ui-hist__fav[data-fav="${CSS.escape(key)}"]`)?.focus();
    },
    `ui-hist__fav${pinned ? ' is-on' : ''}`,
  );
  star.dataset.fav = key;
  setAttr(star, 'aria-pressed', String(pinned));
  return star;
}

/** The row of a session: the item, the favorite star and the button that copies the resume command. */
export function createSessionRow(deps: HistoryRowDeps, input: { session: RecentSession; now: number; favorite?: boolean }): HTMLElement {
  const { session, now, favorite = false } = input;
  const item = createItem(deps, { session, now, favorite });
  const star = createStar(deps, session);
  const command = resumeCommand(session, deps.ctx.account(session.account));
  const row = h('div', { class: `ui-hist__row${command ? ' has-copy' : ''}` }, item, star);
  if (command) row.append(createCopyButton(deps.ctx, row, command));
  return row;
}
