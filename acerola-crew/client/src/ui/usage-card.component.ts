// One usage card of the top bar: the account chip and name, the plan meters, the "no data" message with its help button and
// the tooltip. Built once per account and updated in place.
import { tr } from '../../../shared/i18n.module';
import type { AccountInfo } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { h, iconButton, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom.component';
import { relativeTime } from './format.module';
import { ICONS } from './icons.module';
import { isCodex } from './provider.module';
import { canRenameAccount } from './rename.component';
import {
  cardState,
  codexUsageNote,
  hasWindows,
  showsUsageAge,
  usageMessage,
  usageSubtitle,
  type CardState,
} from './usage-card-state.module';
import { createMeter, syncMeters, type Meter } from './usage-meter.component';
import { usageMeters, type UsageMeter } from './usage-meters.module';
import { createUsageTip, updateUsageTip, type TipRefs } from './usage-tip.component';
import { createAccountChip, createProviderTag, updateAccountChip, updateProviderTag } from './widgets.component';

/** Pixels between the account name and the rename field that opens under it. */
const RENAME_FIELD_OFFSET = 8;

/** The head of the card: chip, stale flag, name, rename pencil, tool tag, e-mail and age. */
interface HeadRefs {
  chip: HTMLElement;
  flag: HTMLElement;
  name: HTMLElement;
  rename: HTMLButtonElement;
  prov: HTMLElement;
  email: HTMLElement;
  state: HTMLElement;
  stateText: HTMLElement;
  head: HTMLElement;
}

/** The meters block. */
interface MetersRefs {
  meters: HTMLElement;
  /** One meter per window, in order (the extra ones stay hidden). */
  meterList: Meter[];
}

/** The "no data" message and its help button. */
interface MessageRefs {
  msg: HTMLElement;
  msgLong: HTMLElement;
  msgShort: HTMLElement;
  how: HTMLButtonElement;
  howLong: HTMLElement;
  howShort: HTMLElement;
}

/** Everything the card updates after it is built. */
export type CardRefs = Omit<HeadRefs, 'head'> & MetersRefs & MessageRefs & TipRefs;

let tipSequence = 0;

/** The pencil: the account name is whatever the user chooses (ui/rename.component.ts); it shows on mouse or card focus. */
function createRenameButton(ctx: UiContext, name: HTMLElement): HTMLButtonElement {
  const rename = iconButton(
    ICONS.pencil,
    tr('Nome da conta'),
    (event) => {
      event.stopPropagation();
      const id = rename.dataset.account;
      if (!id) return;
      const box = name.getBoundingClientRect();
      ctx.renameAccount?.(id, { x: box.left, y: box.bottom + RENAME_FIELD_OFFSET });
    },
    'ui-icon-btn--sm ui-usage-card__rename',
  );
  rename.hidden = true;
  return rename;
}

/** The head of the card. */
function createHead(ctx: UiContext): HeadRefs {
  const chip = createAccountChip('lg');
  const flag = h('span', { class: 'ui-usage-card__flag', hidden: true, attrs: { 'aria-hidden': 'true' } });
  flag.innerHTML = ICONS.clock;
  const name = h('span', { class: 'ui-usage-card__name' });
  const rename = createRenameButton(ctx, name);
  const prov = createProviderTag('ui-prov--xs');
  const email = h('span', { class: 'ui-usage-card__email' });
  const stateIcon = h('span', { class: 'ui-usage-card__state-icon', attrs: { 'aria-hidden': 'true' } });
  stateIcon.innerHTML = ICONS.clock;
  const stateText = h('span');
  const state = h('span', { class: 'ui-usage-card__state' }, stateIcon, stateText);
  const head = h('div', { class: 'ui-usage-card__head' }, name, rename, prov, email, state);
  return { chip, flag, name, rename, prov, email, state, stateText, head };
}

/** The meters block, starting with the 5-hour and weekly meters. */
function createMetersBlock(): MetersRefs {
  const five = createMeter({ long: '5h', short: '5h', title: tr('Sessão de 5 horas') });
  const week = createMeter({ long: tr('Semana'), short: tr('Sem.'), title: tr('Limite semanal') });
  const meters = h('div', { class: 'ui-usage-card__meters' }, five.el, week.el);
  return { meters, meterList: [five, week] };
}

/** The "no data" message and the button that opens the help. */
function createMessage(ctx: UiContext): MessageRefs {
  const msgLong = h('span', { class: 'ui-usage-card__msg-long', text: tr('sem dados de uso') });
  const msgShort = h('span', { class: 'ui-usage-card__msg-short', text: tr('sem dados'), attrs: { 'aria-hidden': 'true' } });
  const howLong = h('span', { class: 'ui-usage-card__how-long', text: tr('Como ativar') });
  const howShort = h('span', { class: 'ui-usage-card__how-short', text: tr('Ativar'), attrs: { 'aria-hidden': 'true' } });
  const how = h(
    'button',
    {
      class: 'ui-usage-card__how',
      type: 'button',
      title: tr('Como mostrar o uso desta conta (abre a ajuda em “Contas e uso”)'),
      on: { click: () => ctx.openHelp(how.dataset.help === 'codex' ? 'codex' : 'usage') },
    },
    howLong,
    howShort,
  );
  const msg = h('div', { class: 'ui-usage-card__msg' }, h('span', { class: 'ui-usage-card__msg-text' }, msgLong, msgShort), how);
  return { msg, msgLong, msgShort, how, howLong, howShort };
}

/** Builds a usage card and the references to what it updates. */
export function createUsageCard(ctx: UiContext): { card: HTMLElement; refs: CardRefs } {
  const tipId = `ui-usage-tip-${++tipSequence}`;
  const { head, ...headRefs } = createHead(ctx);
  const metersRefs = createMetersBlock();
  const messageRefs = createMessage(ctx);
  const tipRefs = createUsageTip(tipId);
  const card = h(
    'div',
    { class: 'ui-usage-card', tabIndex: 0, attrs: { 'aria-describedby': tipId } },
    headRefs.chip,
    headRefs.flag,
    h('div', { class: 'ui-usage-card__body' }, head, metersRefs.meters, messageRefs.msg),
    tipRefs.tip,
  );
  return { card, refs: { ...headRefs, ...metersRefs, ...messageRefs, ...tipRefs } };
}

/** The identity part of the card: chip, color, name, rename pencil, tool tag, subtitle and accessible label. */
function updateIdentity(ctx: UiContext, card: HTMLElement, refs: CardRefs, account: AccountInfo): void {
  updateAccountChip(refs.chip, account);
  setStyleVar(card, '--acc', account.color);
  setText(refs.name, account.name);
  refs.rename.dataset.account = account.id;
  setHidden(refs.rename, !canRenameAccount(ctx, account.id));
  updateProviderTag(refs.prov, isCodex(account) ? 'codex' : 'claude', account.name);
  setText(refs.email, usageSubtitle(account));
  setAttr(card, 'aria-label', tr('{0}{1}: uso do plano', [account.name, isCodex(account) ? ' (Codex)' : '']));
}

/** The age of old numbers in the head (on a phone, a badge on the chip does that). On Codex the age is always shown. */
function updateAge(refs: CardRefs, account: AccountInfo, state: CardState, now: number): void {
  const showAge = showsUsageAge(account);
  setHidden(refs.state, !showAge);
  setHidden(refs.flag, state !== 'stale');
  refs.state.classList.toggle('is-fresh', showAge && account.usageStatus === 'ok');
  if (!showAge || !account.usage) return;
  const age = relativeTime(account.usage.fetchedAt, now);
  setText(refs.stateText, age);
  setTitle(
    refs.state,
    isCodex(account)
      ? tr('Atualizado {0}: o Codex só grava o uso enquanto alguma sessão roda.', [age])
      : tr('Números de {0}: podem não refletir o uso atual.', [age]),
  );
}

/** The "no data" message: "sem dados de uso" and "Como ativar" (Codex: "Como funciona", nothing to install); no quota: only the message. */
function updateMessage(refs: CardRefs, account: AccountInfo, state: CardState, now: number): void {
  const codex = isCodex(account);
  const [long, short] = usageMessage(account);
  setText(refs.msgLong, long);
  setText(refs.msgShort, short);
  setHidden(refs.msg, state !== 'empty' && state !== 'noquota');
  setHidden(refs.how, state === 'noquota');
  refs.msg.classList.toggle('is-noquota', state === 'noquota');
  setTitle(refs.msg, state === 'noquota' ? codexUsageNote(account, now) : '');
  setText(refs.howLong, codex ? tr('Como funciona') : tr('Como ativar'));
  setText(refs.howShort, codex ? tr('Saber') : tr('Ativar'));
  refs.how.dataset.help = codex ? 'codex' : 'usage';
  setTitle(
    refs.how,
    codex
      ? tr('Como o uso do Codex chega ao Crew (abre a ajuda em “Codex”)')
      : tr('Como mostrar o uso desta conta (abre a ajuda em “Contas e uso”)'),
  );
}

/** Updates a usage card for its account. */
export function updateUsageCard(ctx: UiContext, card: HTMLElement, refs: CardRefs, account: AccountInfo): void {
  const now = ctx.now();
  updateIdentity(ctx, card, refs, account);
  const state = cardState(account);
  setVariant(card, 'is-', state);
  // Only the windows the plan has (Codex with windows); without windows, 5 h and week.
  const meters: UsageMeter[] = usageMeters(account, now);
  const showMeters = hasWindows(account);
  setHidden(refs.meters, !showMeters);
  if (showMeters) syncMeters(refs.meters, refs.meterList, meters);
  refs.meters.classList.toggle('is-dim', state !== 'ok');
  updateAge(refs, account, state, now);
  updateMessage(refs, account, state, now);
  updateUsageTip(refs, { account, state, meters, now });
}
