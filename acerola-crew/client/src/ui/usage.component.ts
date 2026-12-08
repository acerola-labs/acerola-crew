// USAGE-PER-ACCOUNT cards of the top bar: the plan windows, with reset and the origin of the numbers.
// Presentation rules:
// - an old number never passes for a current one: a window that already renewed after the reading shows "—" and "renovada";
//   old numbers are grayed out with their age in the head or, on a phone, a badge on the chip;
// - the reset comes with an implicit verb in the icon and a countdown when less than a day is left;
// - an account without numbers says "sem dados de uso" and offers "Como ativar" (the Crew mod, recommended).
// Codex account: the numbers come from its session files, which only renew while some session runs; so the age stays always
// visible. No quota or credits ("sem cota") never turns into 0%. There is nothing to install for usage: "Como funciona" opens
// the help on the Codex section. No Opus/Sonnet and no e-mail (only the plan).
// The meters are only the windows the plan has (`windows`, in the order of rate_limits, labeled by duration): on a weekly-only
// plan, no "5h —". Without `windows` (Claude Code), 5 h and week.
// The card state, the meters, the tooltip and the card itself live in the usage-*.ts files next to this one; this file keeps
// the row of cards and re-exports what the rest of the app imports from here.
import type { AccountInfo } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { KeyedList, h, setStyleVar } from './dom.component';
import { tr } from '../../../shared/i18n.module';
import { createUsageCard, updateUsageCard, type CardRefs } from './usage-card.component';
import { usageCardAccounts } from './usage-card-state.module';
import { usageRowFits } from './usage-row.util';

export {
  cardState,
  codexUsageNote,
  showsUsageAge,
  SOURCE_LABEL,
  sourceLabel,
  usageCardAccounts,
  usageMessage,
  usageSubtitle,
  type CardState,
} from './usage-card-state.module';
export { usageMeters, windowLabel, type UsageMeter, type WindowLabel } from './usage-meters.module';
export { createUsageSetup, richText, USAGE_SETUP_STEPS } from './usage-tip.component';

/** Width of the screen (px) up to which the bar already has two rows by itself (own CSS block). */
const PHONE_MEDIA = '(max-width: 600px)';

/** Reads a CSS length in px; anything that is not a number counts as 0. */
function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

/** The row of usage cards of the top bar. */
export class UsageCards {
  readonly el: HTMLElement;
  private list: KeyedList<AccountInfo>;
  private refs = new WeakMap<HTMLElement, CardRefs>();
  /** Accounts of the last measurement in fit() (see render). */
  private fitKey = '';

  constructor(private ctx: UiContext) {
    this.el = h('div', { class: 'ui-usage', role: 'group', attrs: { 'aria-label': tr('Uso por conta') } });
    this.list = new KeyedList<AccountInfo>(this.el, {
      key: (account) => account.id,
      create: () => this.createCard(),
      update: (card, account) => this.updateCard(card, account),
    });
    // The window width changed: redo the fits-or-not count (see fit()).
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.fit()).observe(ctx.root);
  }

  /** Redraws the cards for the accounts of the snapshot. */
  render(): void {
    const accounts = usageCardAccounts(this.ctx.store.snapshot?.accounts ?? []);
    this.list.sync(accounts);
    this.el.classList.toggle('is-empty', accounts.length === 0);
    setStyleVar(this.el, '--count', String(accounts.length));
    // Measuring forces the page layout, and render runs every frame on replay: only when the accounts change (the window
    // width is left to the ResizeObserver of the constructor).
    const key = accounts.map((account) => account.id).join('|');
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.fit();
  }

  /** Natural width of the other bar items (scrollWidth): on the single row they shrink, on the second row they do not. */
  private otherItemWidths(bar: HTMLElement): number[] {
    return [...bar.children]
      .filter((child) => child !== this.el && getComputedStyle(child).display !== 'none')
      .map((child) => Math.max((child as HTMLElement).offsetWidth, child.scrollWidth));
  }

  /**
   * Do the cards not fit on the bar row (many accounts or a narrow window)? Then they go to a second row (`has-usage-row`
   * on the root, rules in styles.css). It only counts the minimum sizes, which do not depend on the row being on one line or
   * the other, so the result does not flip-flop. On a phone the bar already has two rows (own CSS block).
   */
  private fit(): void {
    const bar = this.el.parentElement;
    if (!bar) return;
    if (window.matchMedia(PHONE_MEDIA).matches) {
      this.ctx.root.classList.remove('has-usage-row');
      return;
    }
    const barStyle = getComputedStyle(bar);
    // The decision cannot depend on which of the two states (one row or two) the bar is in.
    const fits = usageRowFits({
      barWidth: bar.clientWidth - pixels(barStyle.paddingLeft) - pixels(barStyle.paddingRight),
      others: this.otherItemWidths(bar),
      gap: pixels(barStyle.columnGap),
      cardGap: pixels(getComputedStyle(this.el).columnGap),
      cards: [...this.el.children].map((card) => pixels(getComputedStyle(card).minWidth)),
    });
    this.ctx.root.classList.toggle('has-usage-row', !fits);
  }

  private createCard(): HTMLElement {
    const { card, refs } = createUsageCard(this.ctx);
    this.refs.set(card, refs);
    return card;
  }

  private updateCard(card: HTMLElement, account: AccountInfo): void {
    const refs = this.refs.get(card);
    if (refs) updateUsageCard(this.ctx, card, refs, account);
  }
}
