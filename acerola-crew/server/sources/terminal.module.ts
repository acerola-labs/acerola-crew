// Full view of the transcript for the terminal: converts the Claude Code JSONL lines into TerminalEntry (prompts, replies,
// tools and their results), with secrets masked and texts truncated. Independent of the activity parser (transcript.ts): here
// the goal is to show the conversation the way Claude Code displays it, not to summarize what the character is doing.
//
// What the transcripts carry (only the structure), and what shapes the rules below:
// - each assistant line carries ONE block (thinking, text or tool_use); the same message (message.id) is spread over several
//   lines. The thinking is almost always empty (only the signature);
// - a prompt typed while the agent is busy arrives as a `queued_command` attachment (commandMode 'prompt'), not as a user line;
//   background task notifications arrive as a user line or as a `queued_command` attachment (the queue-operation lines are only
//   the queue and are ignored);
// - local slash commands and their output come in system `local_command` lines (the output becomes a reply);
// - API errors: one system `api_error` line per attempt and, when Claude Code gives up, a synthetic assistant message with
//   `isApiErrorMessage`.
import type { TerminalEntry, TerminalInputKind } from '../../shared/types.type';
import { APP_PLAN_TOOL, APP_WRAP_UP_TOOL, formatDuration, maskSecrets, truncate } from '../../shared/activity/activity.module';
import { forkDirective, parseTaskNotification } from './transcript.util';
import { tr } from '../../shared/i18n.module';

/** Stateful parser that turns the lines of a Claude Code JSONL transcript into terminal entries. */
export interface TerminalParser {
  /** Interprets one JSONL line. Invalid or irrelevant lines return []. */
  push(line: string): TerminalEntry[];
}

// ------------------------------------------------------------------ limits (characters)

/** User prompts and agent replies. */
export const TEXT_MAX = 20_000;
/** Maximum length (characters) of a thinking block shown in the terminal. */
export const THINKING_MAX = 8_000;
/** Each line of the output of a slash command. */
export const COMMAND_LINE_MAX = 400;
/** Arguments of a tool (command, diff, JSON...). */
export const INPUT_MAX = 2_000;
/** Tool result: characters and lines (anything beyond that comes with `truncated`). */
export const RESULT_MAX = 4_000;
/** Maximum number of lines of a tool result shown in the terminal. */
export const RESULT_MAX_LINES = 120;
/** Detail of a 'system' entry (command output, compaction summary...). */
export const DETAIL_MAX = 4_000;
/** Argument shown in a tool's title: "Bash(…)". */
export const TITLE_ARG_MAX = 100;
/** Text (one line) of a 'system' entry. */
const SYSTEM_TEXT_MAX = 200;
/**
 * When a text is cut BEFORE being masked (so the expressions do not run over megabytes that will not be shown), the end of
 * the cut may hold half a secret that the expressions do not recognize: those last characters are discarded.
 */
const TAIL_GUARD = 256;
/** Ids already emitted that are remembered (duplicates are local: the same line or a repeated message). */
const SEEN_MAX = 20_000;
const MSG_BLOCKS_MAX = 64;

type Rec = Record<string, unknown>;
type Level = 'info' | 'warn' | 'error';
type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;
type ThinkingEntry = Extract<TerminalEntry, { kind: 'thinking' }>;
type SystemEntry = Extract<TerminalEntry, { kind: 'system' }>;

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function toMs(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

// ------------------------------------------------------------------ text: cleanup, masking and cutting

const REMINDER = /<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g;
// ANSI sequences (colors, cursor, OSC titles) and other control characters, except \t and \n.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-_]/g;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Strips system reminders (optional), ANSI colors and whatever a progress bar's \r overwrote. */
function clean(raw: string, reminders: boolean): string {
  let out = reminders && raw.includes('<system-reminder>') ? raw.replace(REMINDER, '') : raw;
  if (out.includes('\x1b')) out = out.replace(ANSI, '');
  if (out.includes('\r')) {
    out = out
      .replace(/\r+\n/g, '\n')
      .split('\n')
      .map((line) => {
        const i = line.replace(/\r+$/, '').lastIndexOf('\r');
        return i >= 0 ? line.slice(i + 1) : line.replace(/\r+$/, '');
      })
      .join('\n');
  }
  return out.replace(CONTROL, '');
}

/**
 * Cleans and masks at most `window` characters of `raw`. `cut` = the original text was larger (and the end of the cut, where
 * half a secret could be, was discarded). Every later cut is safe.
 */
function safeText(raw: string, window: number, reminders = true): { text: string; cut: boolean } {
  if (raw.length <= window) return { text: maskSecrets(clean(raw, reminders)), cut: false };
  const masked = maskSecrets(clean(raw.slice(0, window), reminders));
  return { text: masked.slice(0, Math.max(0, masked.length - TAIL_GUARD)), cut: true };
}

/** Cuts an already masked text to `max` characters and `maxLines` lines, keeping the line breaks. */
function clip(source: string, max: number, maxLines = Infinity): { text: string; truncated: boolean } {
  let end = Math.min(source.length, max);
  if (maxLines !== Infinity) {
    let newline = -1;
    for (let count = 0; count < maxLines; count++) {
      newline = source.indexOf('\n', newline + 1);
      if (newline === -1 || newline >= end) break;
    }
    if (newline !== -1 && newline < end) end = newline;
  }
  if (end >= source.length) return { text: source, truncated: false };
  // Does not cut a character outside the basic plane (emoji) in half.
  const code = source.charCodeAt(end - 1);
  if (end > 0 && code >= 0xd800 && code <= 0xdbff) end--;
  return { text: source.slice(0, end).trimEnd(), truncated: true };
}

/** Text ready to display, with a flag that says whether it was cut. */
export interface Prepared {
  text: string;
  truncated: boolean;
}

/**
 * Multi-line text ready to display: cleaned, masked, without empty lines at the ends, and cut. Also used by the Codex
 * terminal (sources/codex/terminal.ts), like `marked` and `oneLine`.
 */
export function prepare(raw: string, max: number, maxLines = Infinity, reminders = true): Prepared {
  const safe = safeText(raw, max * 2 + 1_024, reminders);
  const clipped = clip(safe.text.replace(/^(?:[ \t]*\n)+/, '').trimEnd(), max, maxLines);
  return { text: clipped.text, truncated: clipped.truncated || safe.cut };
}

/** For entries without the `truncated` field: the cut becomes a last "…" line. */
export function marked(prepared: Prepared): string {
  return prepared.truncated && prepared.text ? `${prepared.text}\n…` : prepared.text;
}

/** First non-empty line, masked and cut to `max` (with " …" if there were more lines). */
export function oneLine(raw: string, max: number, reminders = true): string {
  const { text, cut } = safeText(raw, max * 4 + TAIL_GUARD * 2, reminders);
  const lines = text.split('\n');
  const i = lines.findIndex((lineText) => lineText.trim());
  if (i < 0) return '';
  const line = truncate(lines[i], max);
  const more = cut || lines.slice(i + 1).some((lineText) => lineText.trim());
  return more && !line.endsWith('…') ? `${line} …` : line;
}

/** Output of a slash command: a line that is too long (a hook's command, for example) is shortened. */
function shortLines(raw: string): string {
  return raw
    .split('\n')
    .map((line) => (line.length > COMMAND_LINE_MAX ? `${line.slice(0, COMMAND_LINE_MAX).trimEnd()}…` : line))
    .join('\n');
}

/** One line for the `text` of a 'system' entry and, if it lost information, the whole text in the `detail`. */
function lineAndDetail(raw: string, max = SYSTEM_TEXT_MAX): { line: string; detail?: string } {
  const line = oneLine(raw, max);
  return line.endsWith('…') ? { line, detail: raw } : { line };
}

/** `<tag>content</tag>` (the first one). */
const TAGS = new Map<string, RegExp>();
function inner(text: string, tag: string): string | undefined {
  let pattern = TAGS.get(tag);
  if (!pattern) TAGS.set(tag, (pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)));
  return pattern.exec(text)?.[1];
}

// ------------------------------------------------------------------ tools

interface ToolView {
  title: string;
  input?: string;
  inputKind?: TerminalInputKind;
}

function relPath(path: string, cwd: string | undefined): string {
  if (!cwd || !path.startsWith('/')) return path;
  const base = cwd.replace(/\/+$/, '');
  if (!base || path === base) return base ? '.' : path;
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

function titled(label: string, arg: string | undefined): string {
  const shown = arg ? oneLine(arg, TITLE_ARG_MAX, false) : '';
  return shown ? `${label}(${shown})` : label;
}

/** The argument fits whole in the title (so it does not need to repeat in the JSON). */
function fitsTitle(value: string): boolean {
  return !value.includes('\n') && value.trim().length <= TITLE_ARG_MAX;
}

function textInput(raw: string | undefined, kind: TerminalInputKind = 'text'): Pick<ToolView, 'input' | 'inputKind'> {
  if (!raw?.trim()) return {};
  const input = marked(prepare(raw, INPUT_MAX, Infinity, false));
  return input ? { input, inputKind: kind } : {};
}

/** Indented JSON of the arguments, without the keys already shown in the title; nothing if nothing is left. */
function jsonInput(input: Rec, omit: readonly string[] = [], cwd?: string): Pick<ToolView, 'input' | 'inputKind'> {
  const restObj: Rec = {};
  let kept = 0;
  for (const [k, value] of Object.entries(input)) {
    if (omit.includes(k) || value === undefined || value === null || value === '') continue;
    restObj[k] = k === 'path' && typeof value === 'string' ? relPath(value, cwd) : value;
    kept++;
  }
  if (!kept) return {};
  let json: string;
  try {
    json = JSON.stringify(restObj, null, 2);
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

/** "- old" / "+ new" lines (masked before any cut). */
function diffText(oldRaw: string, newRaw: string, budget = INPUT_MAX): string {
  const oldSafe = oldRaw ? safeText(oldRaw, budget * 2, false) : { text: '', cut: false };
  const newSafe = newRaw ? safeText(newRaw, budget * 2, false) : { text: '', cut: false };
  const newCost = Math.min(budget, Math.ceil(newSafe.text.length * 1.1) + 8);
  const oldPart = oldSafe.text
    ? prefixLines(oldSafe.text, '- ', newSafe.text ? Math.max(budget / 2, budget - newCost) : budget, oldSafe.cut)
    : '';
  const newPart = newSafe.text ? prefixLines(newSafe.text, '+ ', Math.max(budget / 4, budget - oldPart.length), newSafe.cut) : '';
  return [oldPart, newPart].filter(Boolean).join('\n');
}

function diffInput(oldRaw: string, newRaw: string): Pick<ToolView, 'input' | 'inputKind'> {
  const text = diffText(oldRaw, newRaw);
  return text ? { input: text, inputKind: 'diff' } : {};
}

const TODO_MARK: Record<string, string> = { completed: '☒', in_progress: '◐', pending: '☐' };
const TASK_STATUS: Record<string, string> = {
  completed: tr('concluída'),
  in_progress: tr('em andamento'),
  pending: 'pendente',
  deleted: 'removida',
};

function todoList(raw: unknown): { list: string; done: number; total: number } {
  const items = Array.isArray(raw) ? raw.map(rec).filter((item): item is Rec => !!item) : [];
  const lines = items.map(
    (item) => `${TODO_MARK[String(item.status)] ?? '☐'} ${str(item.content) ?? str(item.subject) ?? str(item.title) ?? tr('(sem título)')}`,
  );
  return { list: lines.join('\n'), done: items.filter((item) => item.status === 'completed').length, total: items.length };
}

/** App end-of-turn box: the recap, the question and the button labels, as Claude Code shows them. */
function wrapUpText(input: Rec): string {
  const actions = Array.isArray(input.actions) ? input.actions.map(rec).filter((action): action is Rec => !!action) : [];
  const labels = actions.map((action) => `  - ${str(action.label) ?? str(action.action) ?? tr('(sem rótulo)')}`);
  return [str(input.recap), str(input.ask), ...labels].filter(Boolean).join('\n');
}

function questionsText(raw: unknown): string {
  const questions = Array.isArray(raw) ? raw.map(rec).filter((question): question is Rec => !!question) : [];
  return questions
    .map((question) => {
      const opts = Array.isArray(question.options) ? question.options.map(rec).filter((option): option is Rec => !!option) : [];
      return [
        str(question.question) ?? '',
        ...opts.map((option) => `  - ${str(option.label) ?? ''}${str(option.description) ? `: ${option.description}` : ''}`),
      ].join('\n');
    })
    .join('\n\n');
}

/**
 * Title and arguments of a tool call, in the Claude Code style: "Bash(npm test)". Also used by the permission requests
 * (server/permissions/).
 */
export function toolView(name: string, input: Rec, cwd?: string): ToolView {
  const field = (k: string) => str(input[k]);
  const path = field('file_path') ?? field('notebook_path') ?? field('path');
  const rel = path ? relPath(path, cwd) : undefined;
  switch (name) {
    case 'Bash':
      return { title: titled('Bash', field('command')), ...textInput(field('command'), 'command') };
    case 'Monitor':
      return { title: titled('Monitor', field('description') ?? field('command')), ...textInput(field('command'), 'command') };
    case 'Read':
    case 'LS':
      return { title: titled(name, rel), ...jsonInput(input, ['file_path', 'path'], cwd) };
    case 'Edit':
      return {
        title: titled('Edit', rel),
        ...diffInput(
          typeof input.old_string === 'string' ? input.old_string : '',
          typeof input.new_string === 'string' ? input.new_string : '',
        ),
      };
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? input.edits.map(rec).filter((entry): entry is Rec => !!entry) : [];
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
      return { title: titled('MultiEdit', rel), ...(text ? { input: marked(clip(text, INPUT_MAX)), inputKind: 'diff' as const } : {}) };
    }
    case 'Write':
      return { title: titled('Write', rel), ...diffInput('', typeof input.content === 'string' ? input.content : '') };
    case 'NotebookEdit':
      return { title: titled('NotebookEdit', rel), ...diffInput('', typeof input.new_source === 'string' ? input.new_source : '') };
    case 'Grep':
    case 'Glob':
      return { title: titled(name, field('pattern')), ...jsonInput(input, ['pattern'], cwd) };
    case 'WebFetch':
      return { title: titled('WebFetch', field('url')), ...textInput(field('prompt')) };
    case 'WebSearch':
      return { title: titled('WebSearch', field('query')), ...jsonInput(input, ['query'], cwd) };
    case 'Agent':
    case 'Task': {
      const type = field('subagent_type');
      const desc = field('description');
      const arg = type && desc ? `${type}: ${desc}` : (desc ?? type);
      return { title: titled(name, arg), ...textInput(field('prompt')) };
    }
    case 'TodoWrite': {
      const todo = todoList(input.todos);
      return { title: todo.total ? tr('TodoWrite({0}/{1} concluídas)', [todo.done, todo.total]) : 'TodoWrite', ...textInput(todo.list) };
    }
    case APP_PLAN_TOOL: {
      // The whole list becomes the marked lines; only what changed (`advance`, `done`/`start`) stays in the JSON.
      const todo = todoList(input.items);
      if (!todo.total) return { title: 'update_plan', ...jsonInput(input, [], cwd) };
      return { title: tr('{0}({1}/{2} concluídas)', ['update_plan', todo.done, todo.total]), ...textInput(todo.list) };
    }
    case 'TaskCreate':
      return { title: titled('TaskCreate', field('subject')), ...textInput(field('description')) };
    case 'TaskUpdate': {
      const id = field('taskId') ?? (typeof input.taskId === 'number' ? String(input.taskId) : undefined);
      const status = field('status');
      const arg = id ? `#${id}${status ? ` → ${TASK_STATUS[status] ?? status}` : ''}` : status;
      return { title: titled('TaskUpdate', arg), ...jsonInput(input, ['taskId', 'status'], cwd) };
    }
    case 'Skill':
      return { title: titled('Skill', field('skill') ?? field('command')), ...textInput(field('args')) };
    case 'SendMessage':
      return { title: titled('SendMessage', field('to')), ...textInput(field('message') ?? field('content')) };
    case 'AskUserQuestion': {
      const first = Array.isArray(input.questions) ? str(rec(input.questions[0])?.question) : undefined;
      return { title: titled('AskUserQuestion', first), ...textInput(questionsText(input.questions)) };
    }
    case 'ExitPlanMode':
      return { title: 'ExitPlanMode', ...textInput(field('plan')) };
    case APP_WRAP_UP_TOOL:
      return { title: titled('wrap_up', field('ask')), ...textInput(wrapUpText(input)) };
    case 'SubagentHandback':
    case 'StructuredOutput':
      return { title: name, ...(field('message') ? textInput(field('message')) : jsonInput(input, [], cwd)) };
    default:
      break;
  }
  if (name.startsWith('mcp__')) {
    const [, server = '', ...rest] = name.split('__');
    const srv = server.replace(/^claude_ai_/, '').replace(/_/g, ' ');
    return { title: `${srv} - ${rest.join('__') || '?'} (MCP)`, ...jsonInput(input, [], cwd) };
  }
  // Default: Name(first text argument) + the other arguments as JSON.
  const first = Object.entries(input).find(([, value]) => typeof value === 'string' && value.trim()) as [string, string] | undefined;
  return { title: titled(name, first?.[1]), ...jsonInput(input, first && fitsTitle(first[1]) ? [first[0]] : [], cwd) };
}

/** Text of a tool_result: a string or blocks (text; image -> "[imagem]"; tool reference -> name). */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const raw of content) {
    const block = rec(raw);
    if (!block) continue;
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    else if (block.type === 'image') parts.push(tr('[imagem]'));
    else if (block.type === 'document') parts.push('[documento]');
    else if (block.type === 'tool_reference' && typeof block.tool_name === 'string') parts.push(block.tool_name);
  }
  return parts.join('\n');
}

// ------------------------------------------------------------------ parser

const INTERRUPTED = /^\[Request interrupted by user/;
const REJECTED = /doesn't want to proceed|tool use was rejected|user rejected/i;
const NO_RESPONSE = /^No response requested\.?$/;
const OUTPUT_TAGS = ['local-command-stdout', 'local-command-stderr', 'command-stdout', 'command-stderr'] as const;

interface Ctx {
  j: Rec;
  at: number;
  uuid: string;
  cwd?: string;
}

class Parser implements TerminalParser {
  private out: TerminalEntry[] = [];
  private lastAt?: number;
  private seq = 0;
  private readonly seen = new Set<string>();
  /** Text/thinking blocks already seen per message (a repeated message does not duplicate entries). */
  private readonly msgBlocks = new Map<string, Set<string>>();
  /**
   * Transcript of a fork: it starts with 'fork-context-ref', the COPY of the parent's Agent call and its result, together with
   * the fork's instruction (after the <fork-boilerplate> block). The copy does not belong to the fork.
   */
  private fork?: 'expect-spawn' | 'expect-result';
  private inheritedSpawn?: string;

  push(line: string): TerminalEntry[] {
    this.out = [];
    try {
      this.line(line);
    } catch {
      // A line that is too strange: whatever already came out of it stays; the read goes on.
    }
    return this.out;
  }

  private emit(entry: TerminalEntry): void {
    if (this.seen.has(entry.id)) return;
    this.seen.add(entry.id);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value as string);
    this.out.push(entry);
  }

  private line(raw: string): void {
    if (raw.length < 2) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const j = rec(parsed);
    if (!j) return;
    const stamp = toMs(j.timestamp) ?? toMs(rec(j.attachment)?.timestamp);
    if (stamp !== undefined) this.lastAt = stamp;
    const ctx: Ctx = { j, at: stamp ?? this.lastAt ?? Date.now(), uuid: str(j.uuid) ?? `x${++this.seq}`, cwd: str(j.cwd) };
    switch (j.type) {
      case 'user':
        return this.user(ctx);
      case 'assistant':
        return this.assistant(ctx);
      case 'system':
        return this.system(ctx);
      case 'attachment':
        return this.attachment(ctx);
      case 'fork-context-ref':
        this.fork = 'expect-spawn';
        return;
      default:
        // summary, file-history-snapshot, queue-operation, custom-title, progress...
        return;
    }
  }

  // ---------------------------------------------------------------- entries

  private userEntry(ctx: Ctx, raw: string): void {
    const text = marked(prepare(raw, TEXT_MAX));
    if (text) this.emit({ kind: 'user', id: `${ctx.uuid}:u`, at: ctx.at, text });
  }

  /** `text` must come on a single line (oneLine) or be fixed; the masking here is the last guarantee. */
  private sys(ctx: Ctx, text: string, options: { level?: Level; detail?: string; suffix?: string } = {}): void {
    if (!text) return;
    const entry: SystemEntry = {
      kind: 'system',
      id: `${ctx.uuid}${options.suffix ?? ':s'}`,
      at: ctx.at,
      text: maskSecrets(text),
      level: options.level ?? 'info',
    };
    if (options.detail?.trim()) {
      const detail = marked(prepare(options.detail, DETAIL_MAX));
      if (detail) entry.detail = detail;
    }
    this.emit(entry);
  }

  /** Free content of a system line: the first line in the text (with an optional prefix), the rest in the detail. */
  private sysContent(ctx: Ctx, content: string, level: Level, label?: string, suffix?: string): void {
    if (!content.trim()) return;
    const { line, detail } = lineAndDetail(content, label ? 160 : SYSTEM_TEXT_MAX);
    this.sys(ctx, label ? `${label}: ${line}` : line, { level, detail, suffix });
  }

  // ---------------------------------------------------------------- user

  private user(ctx: Ctx): void {
    const j = ctx.j;
    if (j.isMeta === true) return;
    const content = rec(j.message)?.content;
    if (j.isCompactSummary === true) {
      const text = typeof content === 'string' ? content : resultText(content);
      this.sys(ctx, tr('Resumo da conversa compactada'), { detail: text });
      return;
    }
    if (typeof content === 'string') return this.userText(ctx, content);
    if (!Array.isArray(content)) return;
    const texts: string[] = [];
    let images = 0;
    let results = 0;
    let forkResult = false;
    for (const raw of content) {
      const block = rec(raw);
      if (!block) continue;
      if (block.type === 'tool_result') {
        results++;
        if (this.fork === 'expect-result' && str(block.tool_use_id) === this.inheritedSpawn) forkResult = true;
        else this.toolResult(ctx, block);
      } else if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text);
      else if (block.type === 'image') images++;
    }
    if (forkResult) {
      // Result of the inherited call ("Fork started…"): the fork's instruction comes in the text. It is its prompt.
      this.fork = undefined;
      const directive = forkDirective(texts.join('\n'));
      if (directive) this.userEntry(ctx, directive);
      return;
    }
    // An image next to a tool_result belongs to the result; alone (or with text), it belongs to the prompt.
    if (texts.length || (images && !results)) this.userText(ctx, texts.join('\n'), results ? 0 : images);
  }

  private userText(ctx: Ctx, raw: string, images = 0): void {
    const text = (raw.includes('<system-reminder>') ? raw.replace(REMINDER, '') : raw).trim();
    const pics = images ? Array.from({ length: Math.min(images, 10) }, () => tr('[imagem]')).join(' ') : '';
    if (!text) {
      if (pics) this.userEntry(ctx, pics);
      return;
    }
    if (text.startsWith('<task-notification>')) return this.notification(ctx, text);
    if (INTERRUPTED.test(text)) return this.sys(ctx, tr('Interrompido pelo usuário'), { level: 'warn' });
    if (text.startsWith('Caveat:')) return;
    const tag = /^<([a-z][\w-]*)/.exec(text)?.[1];
    switch (tag) {
      case 'command-name':
      case 'command-message':
      case 'command-args': {
        const msg = inner(text, 'command-message')?.trim();
        const name = inner(text, 'command-name')?.trim() || (msg ? `/${msg}` : undefined);
        if (!name) return;
        const cmd = name.startsWith('/') ? name : `/${name}`;
        this.userEntry(ctx, `${cmd} ${inner(text, 'command-args')?.trim() ?? ''}`.trim());
        return;
      }
      case 'local-command-stdout':
      case 'local-command-stderr':
      case 'command-stdout':
      case 'command-stderr': {
        const out = OUTPUT_TAGS.map((outputTag) => inner(text, outputTag)?.trim())
          .filter(Boolean)
          .join('\n');
        // Becomes a regular reply (it shows in every filter, without "details"): that is how Claude Code shows it.
        const reply = marked(prepare(shortLines(out), TEXT_MAX));
        if (reply) this.emit({ kind: 'assistant', id: `${ctx.uuid}:o`, at: ctx.at, text: reply });
        return;
      }
      case 'bash-input': {
        // The user's bash mode ("! command"): the output comes on the next line.
        const cmd = inner(text, 'bash-input')?.trim();
        if (cmd) this.userEntry(ctx, `! ${cmd}`);
        return;
      }
      case 'bash-stdout':
      case 'bash-stderr': {
        const out = [inner(text, 'bash-stdout'), inner(text, 'bash-stderr')]
          .map((x) => x?.trim())
          .filter(Boolean)
          .join('\n');
        this.sys(ctx, tr('Saída do comando'), { detail: out || tr('(sem saída)') });
        return;
      }
      case 'scheduled-task': {
        const body = text.replace(/^<scheduled-task\b[^>]*>/, '').replace(/<\/scheduled-task>\s*$/, '');
        if (body.trim()) this.userEntry(ctx, body);
        return;
      }
      case 'fork-boilerplate': {
        const directive = forkDirective(text);
        if (directive) this.userEntry(ctx, directive);
        return;
      }
      case 'user-memory-input': {
        const memory = inner(text, 'user-memory-input')?.trim();
        if (memory) this.userEntry(ctx, `# ${memory}`);
        return;
      }
      case 'local-command-caveat':
      case 'user-prompt-submit-hook':
        return;
      default:
        break;
    }
    // Pasted images already show up in the text as "[Image #1]"; without that marker, the marker goes at the end.
    this.userEntry(ctx, pics && !/\[Image\b/.test(text) ? `${text}\n${pics}` : text);
  }

  private notification(ctx: Ctx, text: string): void {
    const notice = parseTaskNotification(text);
    const status = notice.status?.toLowerCase();
    const result = inner(text, 'result')?.trim();
    const event = inner(text, 'event')?.trim();
    let label = tr('Notificação de tarefa em segundo plano');
    let level: Level = 'info';
    if (status === 'completed') label = tr('Tarefa em segundo plano concluída');
    else if (status === 'failed' || status === 'error') {
      label = tr('Tarefa em segundo plano falhou');
      level = 'warn';
    } else if (status === 'killed' || status === 'stopped' || status === 'cancelled') {
      label = tr('Tarefa em segundo plano interrompida');
      level = 'warn';
    } else if (event) label = tr('Evento de tarefa em segundo plano');
    const summary = notice.summary ? oneLine(notice.summary, 160) : '';
    const detail = [summary.endsWith('…') ? notice.summary : undefined, event, result].filter(Boolean).join('\n\n');
    this.sys(ctx, summary ? `${label}: ${summary}` : label, { level, detail });
  }

  private toolResult(ctx: Ctx, block: Rec): void {
    const id = str(block.tool_use_id);
    if (!id) return;
    const error = block.is_error === true;
    let raw = resultText(block.content);
    const wrapped = /^\s*<tool_use_error>/.test(raw) ? inner(raw, 'tool_use_error') : undefined;
    if (wrapped !== undefined) raw = wrapped;
    if (error && REJECTED.test(raw.slice(0, 300))) {
      const feedback = /the user said:\s*([\s\S]*)$/i.exec(raw)?.[1]?.trim();
      raw = feedback ? tr('Recusado pelo usuário: {0}', [feedback]) : tr('Recusado pelo usuário');
    }
    const result = prepare(raw, RESULT_MAX, RESULT_MAX_LINES);
    const entry: ResultEntry = { kind: 'result', id: `${id}:r`, at: ctx.at, toolUseId: id, text: result.text || tr('(sem saída)') };
    if (error) entry.error = true;
    if (result.truncated) entry.truncated = true;
    this.emit(entry);
  }

  // ---------------------------------------------------------------- assistant

  /** The message has already brought this block (repeated or cumulative lines of the same message). */
  private repeated(msgId: string, key: string): boolean {
    let set = this.msgBlocks.get(msgId);
    if (!set) {
      this.msgBlocks.set(msgId, (set = new Set()));
      if (this.msgBlocks.size > MSG_BLOCKS_MAX) this.msgBlocks.delete(this.msgBlocks.keys().next().value as string);
    }
    if (set.has(key)) return true;
    set.add(key);
    return false;
  }

  private assistant(ctx: Ctx): void {
    const message = rec(ctx.j.message);
    if (!message) return;
    const blocks: unknown[] = Array.isArray(message.content)
      ? message.content
      : typeof message.content === 'string'
        ? [{ type: 'text', text: message.content }]
        : [];
    if (this.fork === 'expect-spawn') {
      const spawn = blocks.map(rec).find((block) => block?.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task'));
      const id = str(spawn?.id);
      this.fork = id ? 'expect-result' : undefined;
      if (id) {
        this.inheritedSpawn = id;
        return;
      }
    }
    const synthetic = message.model === '<synthetic>';
    if (ctx.j.isApiErrorMessage === true || (synthetic && str(ctx.j.error))) {
      const text = blocks
        .map((block) => rec(block)?.text)
        .filter((part): part is string => typeof part === 'string')
        .join('\n');
      return this.sysContent(ctx, text || tr('Erro da API'), 'error');
    }
    const msgId = str(message.id) ?? ctx.uuid;
    blocks.forEach((raw, i) => {
      const block = rec(raw);
      if (!block) return;
      const id = `${ctx.uuid}:${i}`;
      switch (block.type) {
        case 'text': {
          const content = typeof block.text === 'string' ? block.text : '';
          if (!content.trim() || this.repeated(msgId, `t${content.length}:${content.slice(0, 64)}`)) return;
          if (synthetic) {
            if (!NO_RESPONSE.test(content.trim())) this.sysContent(ctx, content, 'info', undefined, `:${i}`);
            return;
          }
          const text = marked(prepare(content, TEXT_MAX));
          if (text) this.emit({ kind: 'assistant', id, at: ctx.at, text });
          return;
        }
        case 'thinking':
        case 'redacted_thinking': {
          const content = typeof block.thinking === 'string' ? block.thinking : '';
          const sig = typeof block.signature === 'string' ? block.signature : typeof block.data === 'string' ? block.data : '';
          if (this.repeated(msgId, `k${content.length}:${content.slice(0, 64)}:${sig.length}:${sig.slice(-24)}`)) return;
          const entry: ThinkingEntry = { kind: 'thinking', id, at: ctx.at };
          if (block.type === 'thinking' && content.trim()) {
            const text = marked(prepare(content, THINKING_MAX));
            if (text) entry.text = text;
          }
          this.emit(entry);
          return;
        }
        case 'tool_use':
        case 'server_tool_use': {
          const name = str(block.name) ?? 'ferramenta';
          const view = toolView(name, rec(block.input) ?? {}, ctx.cwd);
          const entry: ToolEntry = { kind: 'tool', id: str(block.id) ?? id, at: ctx.at, tool: name, title: maskSecrets(view.title) };
          if (view.input) {
            entry.input = view.input;
            entry.inputKind = view.inputKind;
          }
          this.emit(entry);
          return;
        }
        default:
          return;
      }
    });
  }

  // ---------------------------------------------------------------- system and attachment

  private system(ctx: Ctx): void {
    const j = ctx.j;
    const content = typeof j.content === 'string' ? j.content : '';
    switch (j.subtype) {
      case 'compact_boundary': {
        const trigger = rec(j.compactMetadata)?.trigger;
        return this.sys(
          ctx,
          trigger === 'manual'
            ? tr('Conversa compactada (/compact)')
            : trigger === 'auto'
              ? tr('Conversa compactada automaticamente')
              : tr('Conversa compactada'),
        );
      }
      case 'api_error': {
        // One line per attempt: only the first of each sequence becomes an entry.
        const attempt = typeof j.retryAttempt === 'number' ? j.retryAttempt : undefined;
        if (attempt !== undefined && attempt > 1) return;
        const err = rec(j.error);
        const why = str(err?.formatted) ?? str(err?.message) ?? str(j.error);
        const max = typeof j.maxRetries === 'number' ? j.maxRetries : undefined;
        const retry = attempt !== undefined ? tr(' — tentando de novo{0}', [max ? tr(' (até {0} vezes)', [max]) : '']) : '';
        return this.sys(ctx, tr('Erro da API{0}{1}', [why ? `: ${oneLine(why, 140)}` : '', retry]), { level: 'error' });
      }
      case 'local_command':
        return this.userText(ctx, content);
      case 'turn_duration':
        if (typeof j.durationMs === 'number' && j.durationMs >= 0)
          this.sys(ctx, tr('Turno concluído em {0}', [formatDuration(j.durationMs)]));
        return;
      case 'informational':
        return this.sysContent(ctx, content, j.level === 'warning' ? 'warn' : j.level === 'error' ? 'error' : 'info');
      case 'model_refusal_fallback':
        return this.sysContent(ctx, content, 'warn');
      case 'away_summary':
        return this.sysContent(ctx, content, 'info', tr('Recapitulação'));
      default:
        // stop_hook_summary, bridge_status (carries the link to the remote session)... only errors pass.
        if (j.level === 'error') this.sysContent(ctx, content, 'error');
        return;
    }
  }

  private attachment(ctx: Ctx): void {
    const payload = rec(ctx.j.attachment);
    // Only the queued commands matter; those from other agents (peer/coordinator) are meta.
    if (!payload || payload.type !== 'queued_command' || payload.isMeta === true || ctx.j.isMeta === true) return;
    let text = '';
    let images = 0;
    if (typeof payload.prompt === 'string') text = payload.prompt;
    else if (Array.isArray(payload.prompt)) {
      const texts: string[] = [];
      for (const raw of payload.prompt) {
        const block = rec(raw);
        if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text);
        else if (block?.type === 'image') images++;
      }
      text = texts.join('\n');
    }
    if (text.trimStart().startsWith('<task-notification>')) return this.notification(ctx, text.trim());
    if (payload.commandMode !== undefined && payload.commandMode !== 'prompt') return;
    this.userText(ctx, text, images);
  }
}

/** Stateful parser: one instance per file read, fed line by line, in file order. */
export function createTerminalParser(): TerminalParser {
  return new Parser();
}
