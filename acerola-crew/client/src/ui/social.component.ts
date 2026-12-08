// "Social life" section of the agent drawer: what it is doing in a round, coin wallet, scoreboard, personality,
// friendships/rivalries with whoever is in the office and the statement.
import type { AgentSocial } from '../world/api.module';
import type { UiContext } from './context.type';
import { h, setHidden, setText, setTitle } from './dom.component';
import { plural, relativeTime } from './format.module';
import { tr } from '../../../shared/i18n.module';

type Bond = AgentSocial['bonds'][number];

/** How many statement lines the drawer shows. */
const LEDGER_SHOWN = 6;
/** The statement redraws at least this often, so the relative times ("5 min ago") keep up. */
const LEDGER_REFRESH_MS = 30_000;

/** "+🪙10" / "−🪙10" (typographic minus sign). */
export function coinDelta(delta: number): string {
  return `${delta >= 0 ? '+' : '−'}🪙${Math.abs(delta)}`;
}

/** Wins and losses as visible text (or the "no matches yet" message when both are zero). */
export function recordText(wins: number, losses: number): string {
  if (!wins && !losses) return tr('Sem partidas ainda');
  return `${plural(wins, tr('vitória'), tr('vitórias'))} · ${plural(losses, tr('derrota'), tr('derrotas'))}`;
}

/** Signature of the traits shown (the list is only rebuilt when it changes). */
function traitsKey(social: AgentSocial): string {
  return social.traits.map((trait) => trait.label).join('|');
}

/** Signature of the bonds shown. */
function bondsKey(social: AgentSocial): string {
  return social.bonds.map((bond) => `${bond.id}:${bond.kind}:${bond.name}:${bond.record?.join('-') ?? ''}`).join('|');
}

/** Signature of the statement shown, with a time bucket so the relative times refresh. */
function ledgerKey(items: AgentSocial['ledger'], now: number): string {
  return `${items.map((entry) => `${entry.at}:${entry.delta}:${entry.text}`).join('|')}@${Math.floor(now / LEDGER_REFRESH_MS)}`;
}

/** The "Social life" block of the drawer: wallet, personality, bonds and statement of one agent. */
export class SocialSection {
  readonly el: HTMLElement;
  private extra: HTMLElement;
  private doing: HTMLElement;
  private coins: HTMLElement;
  private earned: HTMLElement;
  private record: HTMLElement;
  private traits: HTMLElement;
  private phrase: HTMLElement;
  private friends: HTMLElement;
  private rivals: HTMLElement;
  private friendsRow: HTMLElement;
  private rivalsRow: HTMLElement;
  private ledger: HTMLElement;
  private ledgerBox: HTMLDetailsElement;
  /** Signatures of what is already in the DOM (the lists are only rebuilt when they change). */
  private keys = { traits: '', bonds: '', ledger: '' };

  constructor(private ctx: UiContext) {
    const title = h('h3', { class: 'ui-sec__title', text: tr('Vida social') });
    this.extra = h('span', { class: 'ui-sec__extra ui-social__balance' });
    this.doing = h('p', { class: 'ui-social__doing' });
    this.coins = h('strong', { class: 'ui-social__coins' });
    this.earned = h('span', { class: 'ui-social__earned' });
    this.record = h('span', { class: 'ui-social__record' });
    this.traits = h('div', { class: 'ui-social__traits' });
    this.phrase = h('p', { class: 'ui-social__phrase' });
    this.friends = h('span', { class: 'ui-social__names' });
    this.rivals = h('span', { class: 'ui-social__names' });
    this.friendsRow = h(
      'p',
      { class: 'ui-social__bond' },
      h('span', { class: 'ui-social__bond-label', text: tr('💛 Amizades') }),
      this.friends,
    );
    this.rivalsRow = h(
      'p',
      { class: 'ui-social__bond' },
      h('span', { class: 'ui-social__bond-label', text: tr('⚔️ Rivalidades') }),
      this.rivals,
    );
    this.ledger = h('ol', { class: 'ui-social__ledger' });
    this.ledgerBox = h('details', { class: 'ui-social__extract' }, h('summary', { text: tr('Extrato') }), this.ledger);
    this.el = h(
      'section',
      { class: 'ui-sec ui-social' },
      h('div', { class: 'ui-sec__head' }, title, this.extra),
      this.doing,
      this.createWallet(),
      this.traits,
      this.phrase,
      this.friendsRow,
      this.rivalsRow,
      this.ledgerBox,
    );
  }

  private createWallet(): HTMLElement {
    const wallet = h(
      'div',
      { class: 'ui-social__wallet' },
      h('span', { class: 'ui-social__purse', attrs: { 'aria-hidden': 'true' }, text: '🪙' }),
      h('div', { class: 'ui-social__wallet-body' }, h('div', { class: 'ui-social__wallet-line' }, this.coins, this.record), this.earned),
    );
    setTitle(
      wallet,
      tr(
        'Moedinhas fictícias: entra no escritório com um saldo, ganha 🪙10 por tarefa concluída e 🪙5 por pedido atendido, e aposta com os colegas. Ficam salvas neste navegador.',
      ),
    );
    return wallet;
  }

  /** Updates with the agent `id`; hides when the world does not know it (it already left, or an old world). */
  render(id: string, now: number): void {
    const social: AgentSocial | null = this.ctx.world.social?.(id) ?? null;
    setHidden(this.el, !social);
    if (!social) return;
    this.renderSummary(social);
    this.renderTraits(social);
    this.renderBonds(social);
    this.renderLedger(social.ledger.slice(0, LEDGER_SHOWN), now);
  }

  private renderSummary(social: AgentSocial): void {
    setText(this.extra, `🪙 ${social.coins}`);
    setText(this.doing, social.doing ?? '');
    setHidden(this.doing, !social.doing);
    setText(this.coins, tr('{0} moedinhas', [social.coins]));
    setText(this.record, recordText(social.wins, social.losses));
    setText(this.earned, tr('{0} ganhos trabalhando', [coinDelta(social.earned)]));
    setText(this.phrase, tr('Bordão: “{0}”', [social.catchphrase]));
  }

  private renderTraits(social: AgentSocial): void {
    const key = traitsKey(social);
    if (key === this.keys.traits) return;
    this.keys.traits = key;
    this.traits.replaceChildren(
      ...social.traits.map((trait) => h('span', { class: 'ui-trait', title: trait.desc, text: `${trait.emoji} ${trait.label}` })),
    );
  }

  private renderBonds(social: AgentSocial): void {
    const key = bondsKey(social);
    if (key === this.keys.bonds) return;
    this.keys.bonds = key;
    const friends = social.bonds.filter((bond) => bond.kind === 'amizade');
    const rivals = social.bonds.filter((bond) => bond.kind === 'rivalidade');
    this.friends.replaceChildren(...friends.map((bond) => this.bondLink(bond)));
    this.rivals.replaceChildren(...rivals.map((bond) => this.bondLink(bond)));
    setHidden(this.friendsRow, !friends.length);
    setHidden(this.rivalsRow, !rivals.length);
  }

  private bondLink(bond: Bond): HTMLElement {
    const label = bond.record ? `${bond.name} (${bond.record[0]}×${bond.record[1]})` : bond.name;
    return h('button', {
      class: 'ui-social__name',
      type: 'button',
      text: label,
      title: bond.record
        ? tr('Retrospecto contra {0}: {1}', [bond.name, recordText(bond.record[0], bond.record[1])])
        : tr('Ver {0}', [bond.name]),
      on: { click: () => this.ctx.select({ type: 'agent', id: bond.id }, { focus: true }) },
    });
  }

  private renderLedger(items: AgentSocial['ledger'], now: number): void {
    const key = ledgerKey(items, now);
    if (key !== this.keys.ledger) {
      this.keys.ledger = key;
      this.ledger.replaceChildren(...items.map((entry) => this.ledgerEntry(entry, now)));
    }
    setHidden(this.ledgerBox, !items.length);
  }

  private ledgerEntry(entry: AgentSocial['ledger'][number], now: number): HTMLElement {
    return h(
      'li',
      { class: `ui-social__entry ${entry.delta >= 0 ? 'is-plus' : 'is-minus'}` },
      h('span', { class: 'ui-social__delta', text: coinDelta(entry.delta) }),
      h('span', { class: 'ui-social__what', text: `${entry.icon} ${entry.text}` }),
      h('time', { class: 'ui-social__when', text: relativeTime(entry.at, now) }),
    );
  }
}
