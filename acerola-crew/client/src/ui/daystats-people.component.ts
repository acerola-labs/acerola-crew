// "Meu dia": the longest-waits ranking and the per-account cards.
import type { AccountDayStats, DayStatsResponse } from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import { createCard } from './daystats-card.component';
import type { DaySectionEnv } from './daystats-env.type';
import { accountCards, type AccountCard, type WaitRow } from './daystats-rows.module';
import { h, setStyleVar } from './dom.component';

/** The little chip of the account that a wait belongs to. */
function waitAccountChip(row: WaitRow, accounts: ReadonlyMap<string, AccountDayStats>, env: DaySectionEnv): HTMLElement {
  const account = accounts.get(row.account);
  const chip = h('span', { class: 'ui-acc-chip', text: account?.short ?? '?', title: account?.name ?? row.account });
  setStyleVar(chip, '--acc', account?.color ?? 'var(--muted-foreground)');
  if (env.isCodexAccount(row.account)) chip.dataset.provider = 'codex';
  return chip;
}

/** The first line of a wait: duration, the bar and the "waiting now" mark. */
function waitTop(row: WaitRow): HTMLElement {
  return h(
    'span',
    { class: 'ui-day__wait-top' },
    h('strong', { class: 'ui-day__wait-dur', text: row.duration }),
    h('span', { class: 'ui-day__wait-bar' }, h('span', { class: 'ui-day__seg is-waiting', style: `width:${row.pct}%` })),
    row.ongoing ? h('span', { class: 'ui-day__now', text: tr('esperando agora') }) : null,
  );
}

/** One line of the ranking. */
function waitItem(row: WaitRow, accounts: ReadonlyMap<string, AccountDayStats>, env: DaySectionEnv): HTMLElement {
  const where = `${tr('em {0}', [row.roomName])} · ${row.when}${row.reason ? ` · ${row.reason}` : ''}`;
  return h(
    'li',
    { class: `ui-day__wait${row.ongoing ? ' is-ongoing' : ''}`, attrs: { 'aria-label': row.label } },
    h('span', { class: 'ui-day__rank', text: `${row.rank}`, attrs: { 'aria-hidden': 'true' } }),
    h(
      'span',
      { class: 'ui-day__wait-main', attrs: { 'aria-hidden': 'true' } },
      waitTop(row),
      h(
        'span',
        { class: 'ui-day__wait-who' },
        waitAccountChip(row, accounts, env),
        h('span', { class: 'ui-day__wait-name', text: row.agentName }),
        h('span', { class: 'ui-day__muted', text: where }),
      ),
    ),
  );
}

/** The longest-waits card. */
export function waitsCard(rows: WaitRow[], response: DayStatsResponse, env: DaySectionEnv): HTMLElement {
  const card = createCard({
    key: 'waits',
    title: tr('Maiores esperas'),
    sub: tr('Quanto tempo cada agente ficou de mão levantada esperando você'),
    tables: env.tables,
    onToggleTable: env.toggleTable,
  });
  if (!rows.length) {
    card.body.append(h('p', { class: 'ui-day__muted', text: tr('Nenhuma espera por você neste dia.') }));
    return card.el;
  }
  const accounts = new Map(response.stats.accounts.map((account) => [account.id, account]));
  card.body.append(h('ol', { class: 'ui-day__waits' }, ...rows.map((row) => waitItem(row, accounts, env))));
  return card.el;
}

/** One "label, value" pair of an account card. */
function statPair(label: string, value: string): HTMLElement[] {
  return [h('dt', { text: label }), h('dd', { text: value })];
}

/** The cost pair of an account card: Codex records no cost, only tokens. */
function costPair(account: AccountCard): HTMLElement[] {
  if (account.cost !== null) return statPair(tr('Custo'), account.cost);
  return [h('dt', { text: tr('Custo') }), h('dd', { text: tr('só tokens'), title: tr('O Codex não grava custo, só tokens') })];
}

/** One account card: chip, name, share meter and the numbers. */
function accountElement(account: AccountCard): HTMLElement {
  const chip = h('span', {
    class: 'ui-acc-chip ui-acc-chip--md',
    text: account.short,
    attrs: { 'aria-hidden': 'true', ...(account.codex ? { 'data-provider': 'codex' } : {}) },
  });
  setStyleVar(chip, '--acc', account.color);
  const meter = h(
    'span',
    { class: 'ui-day__meter', role: 'img', attrs: { 'aria-label': account.shareText } },
    h('span', { class: 'ui-day__meter-fill', style: `width:${account.share}%` }),
  );
  const element = h(
    'article',
    { class: 'ui-day__account', attrs: { 'aria-label': account.name } },
    h(
      'div',
      { class: 'ui-day__account-head' },
      chip,
      h('strong', { class: 'ui-day__account-name', text: account.name }),
      h('span', { class: 'ui-day__muted', text: account.sessions }),
    ),
    meter,
    h('p', { class: 'ui-day__kpi-sub', text: account.shareText }),
    h(
      'dl',
      { class: 'ui-day__account-stats' },
      ...statPair(tr('Trabalhando'), account.working),
      ...statPair(tr('Esperando você'), account.waiting),
      ...statPair('Tokens', account.tokens),
      ...costPair(account),
    ),
  );
  setStyleVar(element, '--acc', account.color);
  return element;
}

/** The per-account card. */
export function accountsCard(response: DayStatsResponse, env: DaySectionEnv): HTMLElement {
  const accounts = accountCards(response.stats.accounts, env.isCodexAccount);
  const card = createCard({
    key: 'accounts',
    title: tr('Por conta'),
    sub: tr('Cada conta na cor dela, com a fatia do tempo de trabalho do dia'),
    tables: env.tables,
    onToggleTable: env.toggleTable,
  });
  if (!accounts.length) {
    card.body.append(h('p', { class: 'ui-day__muted', text: tr('Nenhuma conta com tempo neste dia.') }));
    return card.el;
  }
  card.body.append(h('div', { class: 'ui-day__accounts' }, ...accounts.map(accountElement)));
  return card.el;
}
