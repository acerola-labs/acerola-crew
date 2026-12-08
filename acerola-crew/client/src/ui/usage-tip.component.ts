// The tooltip of a usage card: account details, the plan windows, where the numbers came from and, when they are not live,
// the steps to turn live usage on.
import { engineName } from '../../../shared/engines.module';
import { tr } from '../../../shared/i18n.module';
import type { AccountInfo } from '../../../shared/types.type';
import { h, setHidden, setText } from './dom.component';
import { relativeTime, usageWindowView, WEEK_MS } from './format.module';
import { cardState, codexUsageNote, hasWindows, sourceLabel, type CardState } from './usage-card-state.module';
import type { UsageMeter } from './usage-meters.module';
import { isCodex } from './provider.module';

/**
 * How to turn on the usage of an account, in order of preference (card tooltip and help).
 * Parts between backticks become code (no line break in the middle of the command).
 */
export const USAGE_SETUP_STEPS: readonly [string, string][] = [
  [
    'npm run mod:install',
    tr(
      'Recomendado: instala o mod do Crew no Claude Code (2.1.287 ou mais novo), que passa o uso de 5 h e da semana ao vivo. Rode na pasta do Crew, no computador onde o Claude Code roda; nas sessões já abertas, `/reload-plugins`.',
    ),
  ],
  [
    '/usage',
    tr('Sem instalar nada: rode `/usage` no Claude Code desta conta para atualizar o cache (os números envelhecem até a próxima vez).'),
  ],
];

/** Text with parts `like this` as code. */
export function richText(text: string): Node[] {
  return text
    .split('`')
    .map((part, index) => (index % 2 ? h('code', { class: 'ui-usage-setup__inline', text: part }) : document.createTextNode(part)));
}

/** Step by step to turn usage on (card tooltip and help). */
export function createUsageSetup(): HTMLElement {
  return h(
    'ol',
    { class: 'ui-usage-setup' },
    ...USAGE_SETUP_STEPS.map(([command, text]) =>
      h('li', {}, h('code', { class: 'ui-usage-setup__cmd', text: command }), h('span', {}, ...richText(text))),
    ),
  );
}

/** The parts of a tooltip that change after it is built. */
export interface TipRefs {
  tip: HTMLElement;
  tipTitle: HTMLElement;
  tipRows: HTMLElement;
  tipNote: HTMLElement;
  tipSetup: HTMLElement;
}

/** Creates the tooltip of a card; `tipId` is its id (the card points at it with aria-describedby). */
export function createUsageTip(tipId: string): TipRefs {
  const tipTitle = h('div', { class: 'ui-usage-tip__title' });
  const tipRows = h('dl', { class: 'ui-kv' });
  const tipNote = h('p', { class: 'ui-usage-tip__note' });
  const tipSetup = h(
    'div',
    { class: 'ui-usage-tip__setup' },
    h('p', { class: 'ui-usage-tip__setup-title', text: tr('Como ter o uso ao vivo') }),
    createUsageSetup(),
  );
  const tip = h('div', { class: 'ui-usage-tip', role: 'tooltip', attrs: { id: tipId } }, tipTitle, tipRows, tipNote, tipSetup);
  return { tip, tipTitle, tipRows, tipNote, tipSetup };
}

/** What a tooltip is updated from. */
export interface TipInput {
  account: AccountInfo;
  state: CardState;
  meters: UsageMeter[];
  now: number;
}

/** Rewrites the `dt`/`dd` pairs of the list in place (reusing the elements it already has). */
function syncRows(list: HTMLElement, rows: [string, string][]): void {
  while (list.children.length > rows.length * 2) list.lastElementChild!.remove();
  rows.forEach(([key, value], index) => {
    let term = list.children[index * 2] as HTMLElement | undefined;
    let description = list.children[index * 2 + 1] as HTMLElement | undefined;
    if (!term || !description) {
      term = h('dt');
      description = h('dd');
      list.append(term, description);
    }
    setText(term, key);
    setText(description, value);
  });
}

/** The tooltip title: the account name, the tool when it is Codex and not in the name, and the plan. */
function tipTitleText(account: AccountInfo): string {
  const tool = isCodex(account) && !/codex/i.test(account.name) ? ' · Codex' : '';
  return `${account.name}${tool}${account.plan ? tr(' · plano {0}', [account.plan]) : ''}`;
}

/** Who the account is: tool, e-mail, organization, plan, folder and open sessions. */
function identityRows(account: AccountInfo): [string, string][] {
  const rows: [string, string][] = [];
  if (isCodex(account)) rows.push([tr('Ferramenta'), engineName('codex')]);
  if (account.email) rows.push(['E-mail', account.email]);
  if (account.organization) rows.push([tr('Organização'), account.organization]);
  if (account.plan) rows.push([tr('Plano'), account.plan]);
  rows.push([tr('Pasta'), account.configDir]);
  rows.push([tr('Sessões abertas'), String(account.sessions)]);
  return rows;
}

/** The plan windows, and the Opus and Sonnet weekly windows (Claude only). */
function windowRows(account: AccountInfo, usage: NonNullable<AccountInfo['usage']>, input: TipInput): [string, string][] {
  const rows: [string, string][] = input.meters.map((meter) => [meter.row, meter.view?.summary ?? '—']);
  // Opus and Sonnet are Claude windows: they do not exist on Codex.
  if (isCodex(account)) return rows;
  const opus = usageWindowView(usage.sevenDayOpus, usage.fetchedAt, input.now, WEEK_MS);
  const sonnet = usageWindowView(usage.sevenDaySonnet, usage.fetchedAt, input.now, WEEK_MS);
  if (opus) rows.push([tr('Opus (semana)'), opus.summary]);
  if (sonnet) rows.push([tr('Sonnet (semana)'), sonnet.summary]);
  return rows;
}

/** All the rows of the tooltip. */
function tipRowsFor(input: TipInput): [string, string][] {
  const { account, state, now } = input;
  const rows = identityRows(account);
  const usage = account.usage;
  if (usage && hasWindows(account)) rows.push(...windowRows(account, usage, input));
  if (usage && state === 'noquota') rows.push([tr('Cota'), tr('sem cota nem créditos agora')]);
  if (usage && (state !== 'empty' || isCodex(account))) {
    rows.push([tr('Origem'), sourceLabel(usage)]);
    rows.push([tr('Atualizado'), relativeTime(usage.fetchedAt, now)]);
  }
  return rows;
}

/** The note of a Claude Code card: what is off with the numbers, if anything. */
function claudeNote(input: TipInput): string {
  const { account, state, meters, now } = input;
  const usage = account.usage;
  if (state === 'empty')
    return usage
      ? tr('A última leitura ({0}, {1}) não trouxe números de 5 h nem da semana.', [sourceLabel(usage), relativeTime(usage.fetchedAt, now)])
      : tr('Ainda não há números de uso para esta conta.');
  if (state === 'stale') return tr('Números antigos: refletem a última leitura, não o uso de agora.');
  if (usage?.source === 'cache') return tr('Cache do /usage: atualiza quando alguém roda /usage nesta conta.');
  if (meters.some((meter) => meter.view?.renewed)) return tr('Uma das janelas já reiniciou depois da última leitura.');
  return '';
}

/** Updates the tooltip of a card. */
export function updateUsageTip(refs: TipRefs, input: TipInput): void {
  const { account, state } = input;
  setText(refs.tipTitle, tipTitleText(account));
  syncRows(refs.tipRows, tipRowsFor(input));
  // Codex: its own explanation, without the Claude Code step by step (there is nothing to install for usage).
  const codex = isCodex(account);
  const note = codex ? codexUsageNote(account, input.now) : claudeNote(input);
  setText(refs.tipNote, note);
  setHidden(refs.tipNote, !note);
  // The step by step shows whenever the numbers are not live.
  const live = account.usage?.source === 'statusline' && state === 'ok';
  setHidden(refs.tipSetup, codex || live);
}
