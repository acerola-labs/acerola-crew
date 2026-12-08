// Rows of the terminal conversation: the DOM of each prompt, answer, tool call, result and event.
import type { TerminalInputKind } from '../../../shared/types.type';
import { h } from './dom.component';
import { renderMarkdown } from './markdown.component';
import { collapsible, expander, fillDiff, fillPlain } from './terminal-collapsible.component';
import { copyTextOf } from './termtools.component';
import {
  DOT,
  INPUT_PREVIEW_CHARS,
  INPUT_PREVIEW_LINES,
  OK_RESULT_PREVIEW_LINES,
  PROMPT_PREVIEW_LINES,
  RESULT_PREVIEW_LINES,
} from './terminal.config';
import type { PlainEntry, ResultEntry, TerminalItem, ToolEntry } from './terminal-entry.type';
import { entryTimeTitle, showToolInput, splitToolTitle } from './terminal-preview.util';
import { tr } from '../../../shared/i18n.module';

/** Creates the copy button of an entry (`what` = "prompt", "resposta", "comando", "resultado"...). */
export type Copier = (text: string, what: string) => HTMLElement;

/** The parts of a tool row that change when its result arrives. */
export interface ToolRefs {
  row: HTMLElement;
  slot: HTMLElement;
}

/** What building a row needs besides the entry itself. */
export interface RowContext {
  /** Server clock, for the time tooltip. */
  now: number;
  copy: Copier;
}

/** A built row, with the refs of its result slot when it is a tool row. */
export interface BuiltRow {
  element: HTMLElement;
  tool?: ToolRefs;
}

/** Builds the block of a tool input from its text. */
type InputBuilder = (input: string) => HTMLElement;

function collapsedInput(input: string, className: string, fill = fillPlain): HTMLElement {
  return collapsible({ text: input, maxLines: INPUT_PREVIEW_LINES, className, fill, maxChars: INPUT_PREVIEW_CHARS });
}

function commandInput(input: string): HTMLElement {
  const box = collapsedInput(input, 'ui-term__in ui-term__in--command');
  box.prepend(h('span', { class: 'ui-term__dollar', text: '$', attrs: { 'aria-hidden': 'true' } }));
  return box;
}

/** How each kind of tool input is drawn. */
const INPUT_BUILDERS: Record<TerminalInputKind, InputBuilder> = {
  diff: (input) => collapsedInput(input, 'ui-term__in ui-term__in--diff', fillDiff),
  command: commandInput,
  json: (input) => collapsedInput(input, 'ui-term__in ui-term__in--json'),
  text: (input) => collapsedInput(input, 'ui-term__in ui-term__in--text'),
};

function mark(text: string, extra = ''): HTMLElement {
  return h('span', { class: `ui-term__mark ${extra}`.trim(), text, attrs: { 'aria-hidden': 'true' } });
}

function row(kind: string, timestamp: number, now: number, ...children: (Node | null)[]): HTMLElement {
  return h('div', { class: `ui-term__row ui-term__row--${kind}`, title: entryTimeTitle(timestamp, now) }, ...children);
}

function resultBody(result: ResultEntry, text: string): HTMLElement {
  const out = h('div', { class: 'ui-term__out' });
  if (text) {
    out.append(
      collapsible({ text, maxLines: result.error ? RESULT_PREVIEW_LINES : OK_RESULT_PREVIEW_LINES, className: 'ui-term__res-text' }),
    );
  } else {
    out.append(
      h('span', {
        class: 'ui-term__empty',
        text: result.error ? tr('(erro sem mensagem)') : tr('(sem saída)'),
        attrs: { 'data-chrome': '' },
      }),
    );
  }
  if (result.truncated) out.append(h('span', { class: 'ui-term__cut', text: tr('(resultado cortado)'), attrs: { 'data-chrome': '' } }));
  return out;
}

/** "  ⎿  result" (first lines, "… +N lines", the cut notice and the copy button). */
function resultBlock(result: ResultEntry, copy: Copier): HTMLElement {
  const text = result.text.replace(/\s+$/, '');
  const elbow = h('span', { class: 'ui-term__elbow', text: '⎿', attrs: { 'aria-hidden': 'true' } });
  const element = h('div', { class: `ui-term__result${result.error ? ' is-error' : ''}` }, elbow, resultBody(result, text));
  if (text) element.append(copy(copyTextOf(result), tr('resultado')));
  return element;
}

function toolInput(tool: ToolEntry): HTMLElement | null {
  if (!showToolInput(tool)) return null;
  const build = INPUT_BUILDERS[tool.inputKind ?? 'text'] ?? INPUT_BUILDERS.text;
  return build(tool.input!.replace(/\s+$/, ''));
}

function copyLabelOfTool(tool: ToolEntry, input: HTMLElement | null): string {
  if (tool.inputKind === 'command' || tool.tool === 'Bash') return tr('comando');
  return input ? tr('entrada da ferramenta') : tr('ferramenta');
}

function toolRow(tool: ToolEntry, context: RowContext): ToolRefs {
  const { name, args } = splitToolTitle(tool.title);
  const title = h('div', { class: 'ui-term__title' }, h('strong', { text: name }), args ? document.createTextNode(args) : null);
  const input = toolInput(tool);
  // Title + arguments with their own copy button (the command; without arguments, the title).
  const call = h('div', { class: 'ui-term__call' }, title, input, context.copy(copyTextOf(tool), copyLabelOfTool(tool, input)));
  const slot = h('div', { class: 'ui-term__slot' });
  const element = row('tool', tool.at, context.now, mark(DOT, 'ui-term__dot'), h('div', { class: 'ui-term__col' }, call, slot));
  element.classList.add('is-pending');
  return { row: element, slot };
}

/** Puts the result of a tool into its row and marks the row as done (or failed). */
export function attachResult(refs: ToolRefs, result: ResultEntry, copy: Copier): void {
  refs.row.classList.remove('is-pending');
  refs.row.classList.toggle('is-error', !!result.error);
  refs.row.classList.toggle('is-ok', !result.error);
  refs.slot.replaceChildren(resultBlock(result, copy));
}

type RowBuilder<K extends PlainEntry['kind']> = (entry: Extract<PlainEntry, { kind: K }>, context: RowContext) => HTMLElement;

function userRow(entry: Extract<PlainEntry, { kind: 'user' }>, context: RowContext): HTMLElement {
  const text = collapsible({ text: entry.text, maxLines: PROMPT_PREVIEW_LINES, className: 'ui-term__user-text' });
  const element = row('user', entry.at, context.now, mark('>'), h('div', { class: 'ui-term__col' }, text));
  element.append(context.copy(copyTextOf(entry), 'prompt'));
  return element;
}

function assistantRow(entry: Extract<PlainEntry, { kind: 'assistant' }>, context: RowContext): HTMLElement {
  const body = h('div', { class: 'ui-term__col ui-md' });
  body.append(renderMarkdown(entry.text));
  const element = row('assistant', entry.at, context.now, mark(DOT, 'ui-term__dot'), body);
  element.append(context.copy(copyTextOf(entry), tr('resposta')));
  return element;
}

function thinkingRow(entry: Extract<PlainEntry, { kind: 'thinking' }>, context: RowContext): HTMLElement {
  const text = entry.text?.trim();
  const content = text
    ? expander(tr('Pensando…'), 'ui-term__think', text, 'ui-term__think-text')
    : h('span', { class: 'ui-term__think', text: tr('Pensando…'), attrs: { 'data-chrome': '' } });
  return row('thinking', entry.at, context.now, mark('✻'), h('div', { class: 'ui-term__col' }, content));
}

function systemRow(entry: Extract<PlainEntry, { kind: 'system' }>, context: RowContext): HTMLElement {
  const column = h('div', { class: 'ui-term__col' }, h('span', { class: 'ui-term__sys-text', text: entry.text }));
  if (entry.detail?.trim()) column.append(expander(tr('detalhes'), 'ui-term__sys-more', entry.detail.trim(), 'ui-term__sys-detail'));
  const element = row('system', entry.at, context.now, mark('※'), column);
  if (entry.level === 'warn' || entry.level === 'error') element.classList.add(`is-${entry.level}`);
  return element;
}

/** How each kind of plain entry is drawn. */
const ENTRY_ROWS: { [K in PlainEntry['kind']]: RowBuilder<K> } = {
  user: userRow,
  assistant: assistantRow,
  thinking: thinkingRow,
  system: systemRow,
};

function plainRow(entry: PlainEntry, context: RowContext): HTMLElement {
  return (ENTRY_ROWS[entry.kind] as (entry: PlainEntry, context: RowContext) => HTMLElement)(entry, context);
}

function orphanRow(result: ResultEntry, context: RowContext): HTMLElement {
  const element = row('orphan', result.at, context.now, mark(''), h('div', { class: 'ui-term__col' }, resultBlock(result, context.copy)));
  if (!element.title) element.title = tr('Resultado de uma ferramenta anterior');
  return element;
}

/** Builds the row of an item; a tool row also returns the refs that receive its result later. */
export function buildItemRow(item: TerminalItem, context: RowContext): BuiltRow {
  if (item.type === 'entry') return { element: plainRow(item.entry, context) };
  if (item.type === 'orphan') return { element: orphanRow(item.result, context) };
  const tool = toolRow(item.tool, context);
  if (item.result) attachResult(tool, item.result, context.copy);
  return { element: tool.row, tool };
}
