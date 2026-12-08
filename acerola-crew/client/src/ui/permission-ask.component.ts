// Questions form of the permission card (AskUserQuestion): option boxes and an "Other" box with free text per question.
import { ANSWER_OTHER_MAX } from '../../../shared/answers.module';
import type { AskQuestion, PermissionAnswer, PermissionRequestInfo } from '../../../shared/types.type';
import { h } from './dom.component';
import { buildAnswers, type AskChoice } from './permission-model.module';
import { tr } from '../../../shared/i18n.module';

/** One question on the card: the option boxes and "Other" (box and text). */
interface AskRefs {
  question: AskQuestion;
  el: HTMLElement;
  options: HTMLInputElement[];
  other: HTMLInputElement;
  text: HTMLInputElement;
}

/** Callbacks the form raises. */
export interface AskHandlers {
  /** A box or the "Other" text changed. */
  onChange(): void;
  /** The user asked to send the answers (Enter or submit). */
  onSubmit(): void;
}

/** A radio (single choice) or checkbox (several) input of a question. */
function choiceInput(question: AskQuestion, name: string, value: string): HTMLInputElement {
  return h('input', { class: 'ui-perm-ask__input', type: question.multiSelect ? 'checkbox' : 'radio', attrs: { name, value } });
}

/** An option's label with its optional description. */
function optionText(label: string, description?: string): HTMLElement {
  return h(
    'span',
    { class: 'ui-perm-ask__opt-text' },
    h('strong', { text: label }),
    description ? h('span', { class: 'ui-ask__desc', text: description }) : null,
  );
}

/** The questions form, built once per request (the selection survives snapshots). */
export class AskForm {
  /** The `<form>` element, hidden until there is a question. */
  readonly el: HTMLFormElement;
  private builtFor = '';
  private refs: AskRefs[] = [];

  constructor(private readonly handlers: AskHandlers) {
    this.el = h('form', { class: 'ui-perm-ask', hidden: true, attrs: { 'aria-label': tr('Perguntas do agente') } });
    this.el.addEventListener('submit', (event) => {
      event.preventDefault();
      handlers.onSubmit();
    });
    this.el.addEventListener('change', () => handlers.onChange());
  }

  /** Id of the request the form was built for ('' = none). */
  get requestId(): string {
    return this.builtFor;
  }

  /** Builds the questions of a request. */
  build(request: PermissionRequestInfo): void {
    this.builtFor = request.id;
    this.refs = (request.questions ?? []).map((question) => this.buildQuestion(request.id, question));
    this.el.replaceChildren(...this.refs.map((refs) => refs.el));
  }

  /** Empties the form. */
  reset(): void {
    this.builtFor = '';
    this.refs = [];
    this.el.replaceChildren();
  }

  /** Enables or disables every input. */
  setDisabled(disabled: boolean): void {
    for (const input of this.el.querySelectorAll('input')) input.disabled = disabled;
  }

  /** The answers when all questions are answered, otherwise undefined. */
  answers(): PermissionAnswer[] | undefined {
    return buildAnswers(
      this.refs.map((refs) => refs.question),
      this.choices(),
    );
  }

  /** What is ticked in each question. */
  private choices(): Map<number, AskChoice> {
    return new Map(
      this.refs.map((refs) => [
        refs.question.index,
        {
          options: refs.options.filter((input) => input.checked).map((input) => Number(input.value)),
          otherOn: refs.other.checked,
          otherText: refs.text.value,
        },
      ]),
    );
  }

  /** The free-text field of "Other": typing ticks "Other", Enter sends, Esc leaves the field (without closing the drawer). */
  private otherText(question: AskQuestion, other: HTMLInputElement): HTMLInputElement {
    const text = h('input', {
      class: 'ui-perm-ask__text',
      type: 'text',
      attrs: {
        maxlength: ANSWER_OTHER_MAX,
        placeholder: tr('Escreva a sua resposta'),
        autocomplete: 'off',
        'aria-label': tr('Outra resposta para: {0}', [question.question]),
      },
    });
    text.addEventListener('input', () => {
      if (text.value.trim() && !other.checked) other.checked = true;
      this.handlers.onChange();
    });
    text.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.handlers.onSubmit();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        text.blur();
      }
    });
    return text;
  }

  /** One question: radios (single choice) or boxes (several), each option with its description, and "Other" with text. */
  private buildQuestion(requestId: string, question: AskQuestion): AskRefs {
    const name = `ask-${requestId}-${question.index}`;
    const options = question.options.map((option) => ({ input: choiceInput(question, name, String(option.index)), option }));
    const other = choiceInput(question, name, 'other');
    const text = this.otherText(question, other);
    const fieldset = h(
      'fieldset',
      { class: 'ui-perm-ask__q' },
      h(
        'legend',
        { class: 'ui-perm-ask__legend' },
        question.header ? h('span', { class: 'ui-ask__tag', text: question.header }) : null,
        h('span', { class: 'ui-ask__question', text: question.question }),
      ),
      h('p', { class: 'ui-ask__hint', text: question.multiSelect ? tr('Pode escolher mais de uma') : tr('Escolha uma') }),
      ...options.map(({ input, option }) => h('label', { class: 'ui-perm-ask__opt' }, input, optionText(option.label, option.description))),
      h('div', { class: 'ui-perm-ask__other' }, h('label', { class: 'ui-perm-ask__opt' }, other, optionText(tr('Outro'))), text),
    );
    return { question, el: fieldset, options: options.map((entry) => entry.input), other, text };
  }
}
