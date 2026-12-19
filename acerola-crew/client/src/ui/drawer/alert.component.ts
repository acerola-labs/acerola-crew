// "Needs you" alert of the agent view: where to answer, the pending questions (read only) and the hint about answering here.
import { access } from '../../net/access.module';
import type { Activity, AskQuestion } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import type { AgentViewData } from './drawer.type';
import { h, setHidden, setText } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { tr } from '../../../../shared/i18n.module';

/** One pending question with its options, read only. */
function questionBlock(question: AskQuestion): HTMLElement {
  return h(
    'div',
    { class: 'ui-ask__q' },
    question.header ? h('span', { class: 'ui-ask__tag', text: question.header }) : null,
    h('p', { class: 'ui-ask__question', text: question.question }),
    question.multiSelect ? h('p', { class: 'ui-ask__hint', text: tr('Pode escolher mais de uma') }) : null,
    h(
      'ol',
      { class: 'ui-ask__opts' },
      ...question.options.map((option) =>
        h(
          'li',
          {},
          h('strong', { text: option.label }),
          option.description ? h('span', { class: 'ui-ask__desc', text: option.description }) : null,
        ),
      ),
    ),
  );
}

/** The alert box. */
export class AgentAlert {
  /** The alert element, hidden unless the agent is waiting for the user. */
  readonly el: HTMLElement;
  private readonly text = h('p', { class: 'ui-alert__text' });
  /**
   * Questions and options of the pending AskUserQuestion, read only: with the request in the office (permission hook),
   * the answer card shows instead of the alert.
   */
  private readonly questions = h('div', { class: 'ui-ask', hidden: true });
  private questionsKey = '';
  /** Hint on how to answer the questions from here (the permissions plugin). */
  private readonly answerHint = h('p', {
    class: 'ui-ask__answer-hint',
    hidden: true,
    text: tr('Com o plugin crew-permissoes (npm run mod:install), dá para responder as perguntas por aqui.'),
  });

  constructor(private readonly ctx: UiContext) {
    const icon = h('span', { class: 'ui-alert__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.hand;
    this.el = h(
      'div',
      { class: 'ui-alert', role: 'alert', hidden: true },
      icon,
      h('div', {}, h('strong', { class: 'ui-alert__title', text: tr('Precisa de você') }), this.text, this.questions, this.answerHint),
    );
  }

  /** Redraws the alert; `permissionVisible` is true when the permission card already shows for this agent. */
  render(data: AgentViewData, permissionVisible: boolean): void {
    const { agent, live, codex } = data;
    const waiting = agent.status === 'waiting' && !!live;
    setHidden(this.el, !waiting || permissionVisible);
    if (waiting) setText(this.text, this.whereToAnswer(data));
    // AskUserQuestion questions (read only): Codex does not ask through the office.
    const asking = waiting && !codex && agent.activity?.kind === 'ask' ? agent.activity : undefined;
    this.renderQuestions(asking);
    this.renderAnswerHint(asking, { codex, permissionVisible });
  }

  /** "Go to the terminal of account X in room Y to answer: what it waits for". */
  private whereToAnswer(data: AgentViewData): string {
    const { agent, account, room, codex } = data;
    const accountName = account?.name ?? agent.account;
    // Codex: "Go to Codex (Account X)"; without repeating when the account is already called "Codex".
    const where = codex
      ? tr('ao Codex{0}', [/codex/i.test(accountName) ? '' : ` (${accountName})`])
      : tr('ao terminal da {0}', [accountName]);
    return tr('Vá {0} em {1} para responder{2}', [
      where,
      room?.name ?? tr('seu projeto'),
      agent.waitingFor ? `: ${agent.waitingFor}` : '.',
    ]);
  }

  /** Lists the pending questions with their options, read only (without the request in the office, the answer is in Claude Code). */
  private renderQuestions(activity: Activity | undefined): void {
    const questions = activity?.questions ?? [];
    setHidden(this.questions, questions.length === 0);
    const key = questions.length ? `${activity!.id}|${questions.length}` : '';
    if (key === this.questionsKey) return;
    this.questionsKey = key;
    this.questions.replaceChildren(...questions.map(questionBlock));
  }

  /**
   * Without the request in the office, answering here works with the plugin (only with the local lock, like the card).
   * Too many questions for the office to show: answering here is not possible, and the page says so instead of suggesting
   * a plugin that is already installed. The hook only answers when ALL questions have an answer.
   */
  private renderAnswerHint(asking: Activity | undefined, state: { codex: boolean; permissionVisible: boolean }): void {
    const shown = asking?.questions?.length ?? 0;
    const hidden = this.hiddenQuestions(asking);
    setText(
      this.answerHint,
      hidden > 0
        ? tr('Esta pergunta só se responde no terminal: são {0} perguntas e o escritório mostra {1}.', [hidden + shown, shown])
        : tr('Com o plugin crew-permissoes (npm run mod:install), dá para responder as perguntas por aqui.'),
    );
    setHidden(this.answerHint, !this.canAnswerHere(asking, state) && !(hidden > 0 && !state.permissionVisible));
  }

  /** Whether the questions can be answered from here with the permissions plugin. */
  private canAnswerHere(asking: Activity | undefined, state: { codex: boolean; permissionVisible: boolean }): boolean {
    const store = this.ctx.store;
    return (
      !state.codex &&
      !!asking?.questions?.length &&
      !state.permissionVisible &&
      !store.mock &&
      !!store.snapshot?.meta.terminal &&
      access().permissions
    );
  }

  /**
   * How many questions the office could not show. The sentence only makes sense with questions on display: with zero
   * shown there is nothing for it to fit. Mock mode has no terminal, so it does not show it either.
   */
  private hiddenQuestions(asking: Activity | undefined): number {
    const shown = asking?.questions?.length ?? 0;
    return shown > 0 && !this.ctx.store.mock ? (asking?.questionsHidden ?? 0) : 0;
  }
}
