// Help ("?"): legend of status and icons, controls, what the office shows, accounts and usage, and the Codex.
import type { HelpSection } from './context.type';
import { h, iconButton, prefersReducedMotion } from './dom.component';
import {
  CODEX_HELP,
  CONTROLS_HELP,
  GITHUB_HELP,
  GITHUB_LEAD,
  ICON_HELP,
  INTRO,
  SAMPLE_CLAUDE_COLOR,
  SAMPLE_CODEX_COLOR,
  SHELL_END_HELP,
  SHELL_LEAD,
  SHORTCUTS,
  SOCIAL_HELP,
  SOCIAL_LEAD,
  STATUS_HELP,
} from './help.data';
import { ICONS } from './icons/icons.module';
import { SHELL_STAGES, STATUS_LABEL } from './model.module';
import { createUsageSetup, richText } from './usage/usage.component';
import { createAccountChip, updateAccountChip } from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** A row of keycaps ("Ctrl" "F"). */
function keycaps(keys: string[]): HTMLElement {
  return h('span', { class: 'ui-keys' }, ...keys.map((key) => h('kbd', { class: 'ui-kbd', text: key })));
}

/** One legend line: an emoji and its meaning. */
function legendItem(emoji: string, text: string): HTMLElement {
  return h('li', {}, h('span', { class: 'ui-icon-legend__icon', text: emoji, attrs: { 'aria-hidden': 'true' } }), h('span', { text }));
}

/** A legend section: heading, lead paragraph and a list of emoji + meaning. */
function legendSection(heading: string, lead: string, items: [string, string][]): HTMLElement {
  return h(
    'section',
    { class: 'ui-help__shell' },
    h('h3', { text: heading }),
    h('p', { class: 'ui-help__lead', text: lead }),
    h('ul', { class: 'ui-shell-legend' }, ...items.map(([emoji, text]) => legendItem(emoji, text))),
  );
}

/** A sample account chip for the legend. */
function accountSample(short: string, color: string, codex = false): HTMLElement {
  const chip = createAccountChip('sm');
  updateAccountChip(chip, {
    id: short,
    short,
    name: codex ? 'Codex' : tr('Conta {0}', [short]),
    color,
    configDir: '',
    sessions: 0,
    usageStatus: 'disabled',
    ...(codex ? { provider: 'codex' as const } : {}),
  });
  chip.setAttribute('aria-hidden', 'true');
  return chip;
}

function statusSection(): HTMLElement {
  const rows = STATUS_HELP.map(([status, text]) =>
    h(
      'li',
      {},
      h('span', { class: `ui-status-dot is-${status}`, attrs: { 'aria-hidden': 'true' } }),
      h('strong', { text: STATUS_LABEL[status] }),
      h('span', { text }),
    ),
  );
  return h('section', {}, h('h3', { text: 'Status' }), h('ul', { class: 'ui-legend' }, ...rows));
}

function activitiesSection(): HTMLElement {
  return h(
    'section',
    {},
    h('h3', { text: tr('Atividades') }),
    h(
      'ul',
      { class: 'ui-icon-legend' },
      ...ICON_HELP.map(([icon, text]) =>
        h('li', {}, h('span', { class: 'ui-icon-legend__icon', text: icon, attrs: { 'aria-hidden': 'true' } }), h('span', { text })),
      ),
    ),
  );
}

/** Legend of the shell wait: the character's "comic escalation" as the shell takes longer. */
function shellSection(): HTMLElement {
  const stages: [string, string][] = SHELL_STAGES.map((stage) => [stage.emoji, stage.help]);
  return legendSection(tr('Esperando o shell'), SHELL_LEAD, [...stages, ...SHELL_END_HELP]);
}

/** Legend of the social life: the idle rounds, the personalities and the coins. */
function socialSection(): HTMLElement {
  return legendSection(tr('Vida social'), SOCIAL_LEAD, SOCIAL_HELP);
}

/** Legend of GitHub in the office: party and alarm in the rooms. */
function githubSection(): HTMLElement {
  return legendSection(tr('GitHub no escritório'), GITHUB_LEAD, GITHUB_HELP);
}

function controlsSection(): HTMLElement {
  const shortcuts = h(
    'dl',
    { class: 'ui-shortcuts' },
    ...SHORTCUTS.flatMap(([keys, text]) => [h('dt', {}, keycaps(keys)), h('dd', { text })]),
  );
  return h(
    'section',
    { class: 'ui-help__shell' },
    h('h3', { text: tr('Controles') }),
    h('ul', { class: 'ui-help__list' }, ...CONTROLS_HELP.map((text) => h('li', { text }))),
    shortcuts,
  );
}

/** The "accounts and usage" list: the chip legend, the usage bars and how numbers age. */
function usageList(): HTMLElement {
  return h(
    'ul',
    { class: 'ui-help__list' },
    h('li', {
      text: tr(
        'O chip colorido com a letra (C, D…) mostra de qual conta do Claude Code é cada agente: cada atalho de terminal usa uma pasta de configuração diferente.',
      ),
    }),
    h(
      'li',
      {},
      accountSample('C', SAMPLE_CLAUDE_COLOR),
      tr(' Conta do Claude Code · '),
      accountSample('X', SAMPLE_CODEX_COLOR, true),
      tr(' Conta do Codex (chip vazado, com o selo CODEX onde há espaço).'),
    ),
    h('li', {
      text: tr(
        'No topo, cada conta mostra o uso das janelas do plano. O ↻ indica quando cada limite reinicia (contagem regressiva se faltar menos de um dia). Verde abaixo de 50%, âmbar até 80% e vermelho a partir daí.',
      ),
    }),
    h('li', {
      text: tr(
        'Números antigos ficam acinzentados com a idade ao lado (ex.: “há 3 h”); uma janela que já reiniciou desde a leitura mostra “—” e “renovada”.',
      ),
    }),
  );
}

/** The help dialog: a modal with the legends, controls, accounts and the Codex. */
export class HelpDialog {
  readonly el: HTMLDialogElement;
  private sections = new Map<HelpSection, HTMLElement>();

  constructor() {
    const close = iconButton(ICONS.close, tr('Fechar ajuda'), () => this.el.close(), 'ui-icon-btn--sm');
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-help', attrs: { 'aria-labelledby': 'ui-help-title' } },
      h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr('Como ler o escritório'), attrs: { id: 'ui-help-title' } }), close),
      this.createBody(),
    );
    // A click on the backdrop (outside the content) closes it.
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) this.el.close();
    });
  }

  private createBody(): HTMLElement {
    return h(
      'div',
      { class: 'ui-dialog__body' },
      h('section', { class: 'ui-help__intro' }, h('p', { text: INTRO })),
      statusSection(),
      activitiesSection(),
      shellSection(),
      socialSection(),
      githubSection(),
      controlsSection(),
      this.usageSection(),
      this.codexSection(),
    );
  }

  /** Opens the dialog; with `section`, scrolls to it and highlights it for a moment. */
  open(section?: HelpSection): void {
    if (!this.el.open) this.el.showModal();
    const target = section ? this.sections.get(section) : undefined;
    if (!target) return;
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      target.classList.remove('is-highlight');
      void target.offsetWidth;
      target.classList.add('is-highlight');
      const heading = target.querySelector<HTMLElement>('h3');
      heading?.focus({ preventScroll: true });
    });
  }

  private usageSection(): HTMLElement {
    const section = h(
      'section',
      { class: 'ui-help__usage', attrs: { 'aria-labelledby': 'ui-help-usage' } },
      h('h3', { text: tr('Contas e uso'), tabIndex: -1, attrs: { id: 'ui-help-usage' } }),
      usageList(),
      h('p', { class: 'ui-help__lead', text: tr('Para ver o uso de uma conta (“sem dados de uso”), em ordem de preferência:') }),
      createUsageSetup(),
    );
    this.sections.set('usage', section);
    return section;
  }

  /** The Codex in the office (the "How it works" of a Codex account's usage card opens here). */
  private codexSection(): HTMLElement {
    const section = h(
      'section',
      { class: 'ui-help__usage', attrs: { 'aria-labelledby': 'ui-help-codex' } },
      h('h3', { text: 'Codex', tabIndex: -1, attrs: { id: 'ui-help-codex' } }),
      h('ul', { class: 'ui-help__list' }, ...CODEX_HELP.map((text) => h('li', {}, ...richText(text)))),
    );
    this.sections.set('codex', section);
    return section;
  }

  get isOpen(): boolean {
    return this.el.open;
  }
}
