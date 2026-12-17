// Building blocks for the title and the arguments of a tool call: relative paths, text/JSON/diff inputs, todo and question lists.
import type { TerminalInputKind } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { INPUT_MAX, TITLE_ARG_MAX } from './limits.data';
import { clip, marked, oneLine, prepare, safeText } from './text.util';
import { rec, recList, str, type Rec } from './value.util';

/** Title and (optional) arguments of a tool call, as the terminal shows them. */
export interface ToolView {
  title: string;
  input?: string;
  inputKind?: TerminalInputKind;
}

/** The `input`/`inputKind` part of a tool view (empty when there is nothing to show). */
export type ToolInput = Pick<ToolView, 'input' | 'inputKind'>;

/** A path relative to the working directory, when it lies inside it. */
export function relPath(path: string, cwd: string | undefined): string {
  if (!cwd || !path.startsWith('/')) return path;
  const base = cwd.replace(/\/+$/, '');
  if (!base || path === base) return base ? '.' : path;
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

/** `Label(argument)`, with the argument cut to one line; just `Label` without argument. */
export function titled(label: string, arg: string | undefined): string {
  const shown = arg ? oneLine(arg, TITLE_ARG_MAX, false) : '';
  return shown ? `${label}(${shown})` : label;
}

/** The argument fits whole in the title (so it does not need to repeat in the JSON). */
export function fitsTitle(value: string): boolean {
  return !value.includes('\n') && value.trim().length <= TITLE_ARG_MAX;
}

/** The raw text as the input of the tool (nothing for a blank text). */
export function textInput(raw: string | undefined, kind: TerminalInputKind = 'text'): ToolInput {
  if (!raw?.trim()) return {};
  const input = marked(prepare(raw, INPUT_MAX, Infinity, false));
  return input ? { input, inputKind: kind } : {};
}

/** The arguments worth showing: no omitted keys, no empty values, `path` made relative. */
function shownFields(input: Rec, omit: readonly string[], cwd: string | undefined): Rec {
  const fields: Rec = {};
  for (const [key, value] of Object.entries(input)) {
    if (omit.includes(key) || value === undefined || value === null || value === '') continue;
    fields[key] = key === 'path' && typeof value === 'string' ? relPath(value, cwd) : value;
  }
  return fields;
}

/** Indented JSON of the arguments, without the keys already shown in the title; nothing if nothing is left. */
export function jsonInput(input: Rec, omit: readonly string[] = [], cwd?: string): ToolInput {
  const fields = shownFields(input, omit, cwd);
  if (!Object.keys(fields).length) return {};
  let json: string;
  try {
    json = JSON.stringify(fields, null, 2);
  } catch {
    return {};
  }
  return textInput(json, 'json');
}

/** Prefixes each line ("- " / "+ ") up to `budget` characters; the cut becomes a "<prefix>…" line. */
function prefixLines(text: string, prefix: string, budget: number, sourceCut: boolean): string {
  const src = text.replace(/\n$/, '');
  const out: string[] = [];
  let used = 0;
  let start = 0;
  for (;;) {
    const newline = src.indexOf('\n', start);
    const line = `${prefix}${src.slice(start, newline === -1 ? src.length : newline)}`;
    if (used + line.length > budget) {
      // A line that does not fit (e.g. minified content): shows its beginning.
      const room = Math.floor(budget - used);
      out.push(room > prefix.length + 20 ? `${line.slice(0, room).trimEnd()}…` : `${prefix}…`);
      return out.join('\n');
    }
    out.push(line);
    used += line.length + 1;
    if (newline === -1) break;
    start = newline + 1;
  }
  if (sourceCut) out.push(`${prefix}…`);
  return out.join('\n');
}

/** Masked (and cut) side of a diff; nothing for an empty side. */
function diffSide(raw: string, budget: number): { text: string; cut: boolean } {
  return raw ? safeText(raw, budget * 2, false) : { text: '', cut: false };
}

/** "- old" / "+ new" lines (masked before any cut). */
export function diffText(oldRaw: string, newRaw: string, budget = INPUT_MAX): string {
  const oldSafe = diffSide(oldRaw, budget);
  const newSafe = diffSide(newRaw, budget);
  const newCost = Math.min(budget, Math.ceil(newSafe.text.length * 1.1) + 8);
  const oldBudget = newSafe.text ? Math.max(budget / 2, budget - newCost) : budget;
  const oldPart = oldSafe.text ? prefixLines(oldSafe.text, '- ', oldBudget, oldSafe.cut) : '';
  const newPart = newSafe.text ? prefixLines(newSafe.text, '+ ', Math.max(budget / 4, budget - oldPart.length), newSafe.cut) : '';
  return [oldPart, newPart].filter(Boolean).join('\n');
}

/** The diff as the input of the tool. */
export function diffInput(oldRaw: string, newRaw: string): ToolInput {
  const text = diffText(oldRaw, newRaw);
  return text ? { input: text, inputKind: 'diff' } : {};
}

/** Several edits as one diff, separated by "@@" lines. */
export function multiEditInput(edits: Rec[]): ToolInput {
  const per = Math.max(200, Math.floor(INPUT_MAX / Math.max(1, edits.length)));
  const text = edits
    .slice(0, 12)
    .map((entry) =>
      diffText(
        typeof entry.old_string === 'string' ? entry.old_string : '',
        typeof entry.new_string === 'string' ? entry.new_string : '',
        per,
      ),
    )
    .filter(Boolean)
    .join('\n@@\n');
  return text ? { input: marked(clip(text, INPUT_MAX)), inputKind: 'diff' as const } : {};
}

const TODO_MARK: Record<string, string> = { completed: '☒', in_progress: '◐', pending: '☐' };

/** Task status as shown in the title of TaskUpdate. */
export const TASK_STATUS: Record<string, string> = {
  completed: tr('concluída'),
  in_progress: tr('em andamento'),
  pending: 'pendente',
  deleted: 'removida',
};

/** The todo items as a checklist, with how many are done. */
export function todoList(raw: unknown): { list: string; done: number; total: number } {
  const items = recList(raw);
  const lines = items.map(
    (item) => `${TODO_MARK[String(item.status)] ?? '☐'} ${str(item.content) ?? str(item.subject) ?? str(item.title) ?? tr('(sem título)')}`,
  );
  return { list: lines.join('\n'), done: items.filter((item) => item.status === 'completed').length, total: items.length };
}

/** App end-of-turn box: the recap, the question and the button labels, as Claude Code shows them. */
export function wrapUpText(input: Rec): string {
  const labels = recList(input.actions).map((action) => `  - ${str(action.label) ?? str(action.action) ?? tr('(sem rótulo)')}`);
  return [str(input.recap), str(input.ask), ...labels].filter(Boolean).join('\n');
}

/** One question and its options, as text. */
function questionText(question: Rec): string {
  const options = recList(question.options).map(
    (option) => `  - ${str(option.label) ?? ''}${str(option.description) ? `: ${option.description}` : ''}`,
  );
  return [str(question.question) ?? '', ...options].join('\n');
}

/** The questions of AskUserQuestion, each with its options. */
export function questionsText(raw: unknown): string {
  return recList(raw).map(questionText).join('\n\n');
}

/** The first question's text (for the title of AskUserQuestion). */
export function firstQuestion(raw: unknown): string | undefined {
  return Array.isArray(raw) ? str(rec(raw[0])?.question) : undefined;
}
