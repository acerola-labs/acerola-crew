// Codex terminal: converts the rollout lines into TerminalEntry (prompts, replies, the raw reasoning summary, commands with
// their output, file changes, MCP calls), with secrets masked and texts truncated by the same rules as the Claude Code
// terminal (sources/terminal.ts).
//
// In the paginated format the conversation comes out of the `item_completed` lines; of the `response_item` lines only the
// tool calls and their outputs come in (the messages and the reasoning are the context sent to the model, with injected
// messages, and have a twin in item_completed). The call becomes the entry right away (command in progress; shell_command of
// migrated rollouts, which have no CommandExecution); the output and the item_completed with the same id (call_id) complete
// the SAME entry: the tool has the call's id, the result is `<id>:r`, and the first one to arrive wins (the rest falls into
// `seen`). In legacy (old threads), only the basics: user_message, agent_message, agent_reasoning and the function_call /
// function_call_output pairs. Only the 1st session_meta counts, and the inherited history of a subagent with fork
// (ordinal < historyStart) is left out.
import type { TerminalEntry, TerminalInputKind } from '../../../shared/types.type';
import { formatDuration, maskSecrets } from '../../../shared/activity/activity.module';
import {
  marked,
  oneLine,
  prepare,
  RESULT_MAX,
  RESULT_MAX_LINES,
  TEXT_MAX,
  THINKING_MAX,
  TITLE_ARG_MAX,
  toolView,
  INPUT_MAX,
  type TerminalParser,
} from '../terminal.module';
import { unwrapCommand } from './command.util';
import {
  contentText,
  deliveredMessage,
  fileChanges,
  isEncryptedText,
  mcpName,
  parseArguments,
  parseSessionMeta,
  patchFiles,
  pathFromUri,
  promptText,
  userMessagingText,
  type HistoryMode,
  type RolloutMeta,
} from './rollout/rollout.util';
import { tr } from '../../../shared/i18n.module';

type Rec = Record<string, unknown>;
type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;
type SystemEntry = Extract<TerminalEntry, { kind: 'system' }>;
type View = ReturnType<typeof toolView>;

const SEEN_MAX = 20_000;
const SHELL_TOOLS = /^(shell|shell_command|local_shell|exec_command|container\.exec)$/;
/** Output of an exec_command that has not finished yet: the real result comes in the CommandExecution with the same id. */
const RUNNING = /^Process running with session ID\b/m;
/** Exit code in the output text (shell_command: "Exit code: N"; exec_command: "Process exited with code N"). */
const EXIT_CODE = /^(?:Exit code:|Process exited with code)\s*(-?\d+)/m;
/** Failure without an exit code: the command never started, or the patch does not match. */
const FAILED = /^(?:exec_command failed|apply_patch verification failed)/;
const PLAN_MARK: Record<string, string> = { completed: '☒', in_progress: '◐', pending: '☐' };

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** Text of an MCP result ({content: [{type: 'text', text}...]}) or of a function output. */
function resultText(raw: unknown): string {
  if (typeof raw === 'string') {
    try {
      const j = rec(JSON.parse(raw));
      if (j && typeof j.output === 'string') return j.output;
    } catch {
      // plain text
    }
    return raw;
  }
  const obj = rec(raw);
  if (obj) {
    if (Array.isArray(obj.content))
      return contentText(obj.content).text || (obj.structuredContent ? JSON.stringify(obj.structuredContent) : '');
    if (typeof obj.output === 'string') return obj.output;
    if (typeof obj.Ok === 'object' || typeof obj.Err === 'string') return resultText(obj.Ok ?? obj.Err);
  }
  if (Array.isArray(raw)) return contentText(raw).text;
  return '';
}

/** "Name(argument)" with the argument on one line, masked and cut (like the Claude terminal's, which does not export it). */
function titled(label: string, arg: string | undefined): string {
  const shown = arg ? oneLine(arg, TITLE_ARG_MAX, false) : '';
  return shown ? `${label}(${shown})` : label;
}

/** Multi-agent message: the encrypted one (0.160.1) becomes a notice; the encrypted text never shows. */
function readable<T>(value: T): T | string {
  return typeof value === 'string' && isEncryptedText(value) ? tr('(mensagem cifrada)') : value;
}

/** Free text as the tool input, masked before the cut. */
function textInput(raw: string | undefined): Pick<View, 'input' | 'inputKind'> {
  if (!raw?.trim()) return {};
  const input = marked(prepare(raw, INPUT_MAX, Infinity, false));
  return input ? { input, inputKind: 'text' } : {};
}

/** Name of the call in the item_completed format: `mcp__<server>__<tool>` from the name (also with `::`) or from the namespace. */
function callName(name: string, namespace: string | undefined): string {
  if (name.startsWith('mcp__')) return name.replace('::', '__');
  if (namespace?.startsWith('mcp__')) return `${namespace.replace(/_+$/, '')}__${name}`;
  return name;
}

/** Shell command without the wrapper (`pwsh -Command`, `cmd /c`, `bash -lc`): Bash(git status). */
function bashView(cmd: unknown, cwd: string | undefined): View {
  return toolView('Bash', { command: unwrapCommand(cmd).text }, cwd);
}

/** update_plan ({explanation?, plan: [{step, status}]}): "update_plan(1/3 done)" and the ☒/◐/☐ list. */
function planView(args: Rec): View {
  const steps = Array.isArray(args.plan) ? args.plan.map(rec).filter((step): step is Rec => !!step) : [];
  const list = steps.map((step) => `${PLAN_MARK[String(step.status)] ?? '☐'} ${str(step.step) ?? tr('(sem título)')}`).join('\n');
  const done = steps.filter((step) => step.status === 'completed').length;
  const body = [str(args.explanation), list].filter(Boolean).join('\n\n');
  return { title: steps.length ? tr('{0}({1}/{2} concluídas)', ['update_plan', done, steps.length]) : 'update_plan', ...textInput(body) };
}

function optionLine(option: unknown): string {
  if (typeof option === 'string') return option.trim() ? `  - ${option}` : '';
  const record = rec(option);
  const label = record ? str(record.label) : undefined;
  if (!record || !label) return '';
  const desc = str(record.description);
  return `  - ${label}${desc ? `: ${desc}` : ''}`;
}

/** request_user_input ({questions: [{question, options: [{label, description}]}]}) and the _async one ({title, options: [text]}). */
function questionsView(name: string, args: Rec): View {
  const questions = Array.isArray(args.questions) ? args.questions.map(rec).filter((item): item is Rec => !!item) : [];
  const question = (item: Rec) => str(item.question) ?? str(item.title) ?? str(item.header);
  const text = questions
    .map((item) => [question(item) ?? '', ...(Array.isArray(item.options) ? item.options.map(optionLine).filter(Boolean) : [])].join('\n'))
    .join('\n\n');
  return { title: titled(name, questions.length ? question(questions[0]) : undefined), ...textInput(text) };
}

/** write_stdin: the session and how many characters were sent, never the text (it may be a password typed at a prompt). */
function stdinView(args: Rec): View {
  const session = typeof args.session_id === 'number' || typeof args.session_id === 'string' ? String(args.session_id) : '';
  const count = typeof args.chars === 'string' ? args.chars.length : 0;
  const parts = [
    session && tr('sessão {0}', [session]),
    count ? (count === 1 ? tr('1 caractere') : tr('{0} caracteres', [count])) : '',
  ].filter(Boolean);
  return { title: titled('write_stdin', parts.join(', ')) };
}

class CodexTerminalParser implements TerminalParser {
  private out: TerminalEntry[] = [];
  private readonly seen = new Set<string>();
  /** The 1st session_meta (or the one read separately): the following ones belong to the parent (fork) or are repeats (resume). */
  private meta?: RolloutMeta;
  private mode?: HistoryMode;
  private cwd?: string;
  private lastAt?: number;
  private seq = 0;
  /** Turn open (task_started) or closed (task_complete / turn_aborted); undefined = not known yet. */
  private turnOpen?: boolean;
  /** Calls seen (call_id -> name): only the output of a known call becomes a result. */
  private readonly calls = new Map<string, string>();

  constructor(opts: { meta?: RolloutMeta }) {
    if (opts.meta) this.useMeta(opts.meta);
  }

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

  private useMeta(meta: RolloutMeta): void {
    this.meta = meta;
    this.mode = meta.historyMode;
    this.cwd = meta.cwd;
  }

  /** A line that does not belong to this thread: a session_meta after the 1st, or history inherited from the parent (ordinal < historyStart). */
  private notOwn(j: Rec): boolean {
    if (!this.meta) return false;
    if (j.type === 'session_meta') return true;
    const start = this.meta.historyStart;
    return start !== undefined && typeof j.ordinal === 'number' && j.ordinal < start;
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
    const payload = rec(j?.payload);
    if (!j || !payload || this.notOwn(j)) return;
    const stamp = toMs(j.timestamp);
    if (stamp !== undefined) this.lastAt = stamp;
    const timestamp = stamp ?? this.lastAt ?? Date.now();
    const key = typeof j.ordinal === 'number' ? `o${j.ordinal}` : `l${++this.seq}`;
    switch (j.type) {
      case 'session_meta':
        return this.useMeta(parseSessionMeta(payload));
      case 'turn_context':
        this.cwd ??= str(payload.cwd);
        return;
      case 'event_msg':
        return this.event(payload, timestamp, key);
      case 'response_item': {
        // Reply delivered in the app's code mode: it counts in any format (the id is the one of the call that sent it).
        const delivered = deliveredMessage(j);
        if (delivered) return this.assistant(delivered.id ?? key, timestamp, delivered.text);
        return this.responseItem(payload, timestamp, key);
      }
      case 'compacted':
        if (this.mode === 'legacy') this.sys(key, timestamp, tr('Conversa compactada'));
        return;
      default:
        return;
    }
  }

  // ---------------------------------------------------------------- entries

  private user(id: string, timestamp: number, raw: string, images = 0): void {
    const clean = promptText(raw);
    const pics = images ? Array.from({ length: Math.min(images, 10) }, () => tr('[imagem]')).join(' ') : '';
    const text = marked(prepare([clean, pics].filter(Boolean).join('\n'), TEXT_MAX));
    if (text) this.emit({ kind: 'user', id: `${id}:u`, at: timestamp, text });
  }

  private assistant(id: string, timestamp: number, raw: string): void {
    const text = marked(prepare(raw, TEXT_MAX));
    if (text) this.emit({ kind: 'assistant', id, at: timestamp, text });
  }

  private thinking(id: string, timestamp: number, raw: string): void {
    const text = raw.trim() ? marked(prepare(raw, THINKING_MAX)) : '';
    this.emit(text ? { kind: 'thinking', id, at: timestamp, text } : { kind: 'thinking', id, at: timestamp });
  }

  private sys(id: string, timestamp: number, text: string, options: { level?: SystemEntry['level']; detail?: string } = {}): void {
    const entry: SystemEntry = { kind: 'system', id: `${id}:s`, at: timestamp, text: maskSecrets(text), level: options.level ?? 'info' };
    if (options.detail?.trim()) {
      const detail = marked(prepare(options.detail, 4_000));
      if (detail) entry.detail = detail;
    }
    this.emit(entry);
  }

  private tool(id: string, timestamp: number, tool: string, view: { title: string; input?: string; inputKind?: TerminalInputKind }): void {
    const entry: ToolEntry = { kind: 'tool', id, at: timestamp, tool, title: maskSecrets(view.title) };
    if (view.input) {
      entry.input = view.input;
      entry.inputKind = view.inputKind;
    }
    this.emit(entry);
  }

  private result(toolId: string, timestamp: number, raw: string, error: boolean): void {
    const prepared = prepare(raw, RESULT_MAX, RESULT_MAX_LINES);
    const entry: ResultEntry = {
      kind: 'result',
      id: `${toolId}:r`,
      at: timestamp,
      toolUseId: toolId,
      text: prepared.text || tr('(sem saída)'),
    };
    if (error) entry.error = true;
    if (prepared.truncated) entry.truncated = true;
    this.emit(entry);
  }

  // ---------------------------------------------------------------- event_msg

  private event(payload: Rec, timestamp: number, key: string): void {
    switch (payload.type) {
      case 'item_completed':
        return this.item(rec(payload.item), timestamp, key);
      case 'task_started':
      case 'turn_started':
        this.turnOpen = true;
        return;
      case 'task_complete':
      case 'turn_complete': {
        this.turnOpen = false;
        const millis = num(payload.duration_ms);
        const err = rec(payload.error);
        if (err)
          this.sys(
            `${str(payload.turn_id) ?? key}:err`,
            timestamp,
            tr('Erro: {0}', [oneLine(str(err.message) ?? tr('desconhecido'), 160)]),
            { level: 'error' },
          );
        if (millis !== undefined && millis >= 0)
          this.sys(`${str(payload.turn_id) ?? key}:done`, timestamp, tr('Turno concluído em {0}', [formatDuration(millis)]));
        return;
      }
      case 'turn_aborted':
        this.turnOpen = false;
        if (payload.reason === 'interrupted' || payload.reason === undefined)
          this.sys(`${str(payload.turn_id) ?? key}:int`, timestamp, tr('Interrompido pelo usuário'), { level: 'warn' });
        return;
      // ---- legacy
      case 'user_message':
        if (this.mode === 'paginated') return;
        this.mode ??= 'legacy';
        return this.user(key, timestamp, str(payload.message) ?? '', Array.isArray(payload.images) ? payload.images.length : 0);
      case 'agent_message':
        if (this.mode === 'paginated') return;
        this.mode ??= 'legacy';
        return this.assistant(key, timestamp, str(payload.message) ?? '');
      case 'agent_reasoning':
        if (this.mode === 'paginated') return;
        return this.thinking(key, timestamp, str(payload.text) ?? '');
      case 'exec_command_end':
        if (this.mode === 'paginated') return;
        return this.command(
          str(payload.call_id) ?? key,
          timestamp,
          payload.command,
          str(payload.aggregated_output) ?? str(payload.formatted_output) ?? str(payload.stdout) ?? '',
          num(payload.exit_code),
          str(payload.status),
        );
      case 'context_compacted':
        if (this.mode === 'paginated') return;
        return this.sys(key, timestamp, tr('Conversa compactada'));
      default:
        return;
    }
  }

  /** item_completed. With the id of an already seen call, the tool falls into `seen` and the item only completes the result. */
  private item(item: Rec | undefined, timestamp: number, key: string): void {
    if (!item) return;
    const id = str(item.id) ?? key;
    switch (item.type) {
      case 'UserMessage': {
        this.mode ??= 'paginated';
        const { text, images } = contentText(item.content);
        return this.user(id, timestamp, text, images);
      }
      case 'AgentMessage':
        this.mode ??= 'paginated';
        return this.assistant(id, timestamp, contentText(item.content).text);
      case 'Reasoning': {
        this.mode ??= 'paginated';
        const summary = Array.isArray(item.summary_text)
          ? item.summary_text.filter((part): part is string => typeof part === 'string').join('\n\n')
          : '';
        return this.thinking(id, timestamp, summary);
      }
      case 'CommandExecution':
        this.mode ??= 'paginated';
        return this.command(id, timestamp, item.command, str(item.aggregated_output) ?? '', num(item.exit_code), str(item.status));
      case 'FileChange':
        this.mode ??= 'paginated';
        return this.fileChange(id, timestamp, item.changes, str(item.status));
      case 'McpToolCall': {
        this.mode ??= 'paginated';
        // Code mode: the message for you is the reply (same id as the delivery recorded as response_item).
        const said = userMessagingText(item.server, item.tool, item.arguments);
        if (said) return this.assistant(id, timestamp, said);
        const name = mcpName(item.server, item.tool);
        this.tool(id, timestamp, name, toolView(name, rec(item.arguments) ?? parseArguments(item.arguments), this.cwd));
        const error = str(rec(item.error)?.message);
        if (error || item.result !== undefined)
          this.result(id, timestamp, error ?? resultText(item.result), !!error || item.status === 'failed');
        return;
      }
      case 'WebSearch':
        return this.tool(id, timestamp, 'WebSearch', toolView('WebSearch', { query: str(item.query) ?? '' }, this.cwd));
      case 'ImageView':
        return this.tool(id, timestamp, 'view_image', toolView('Read', { file_path: pathFromUri(item.path) ?? '' }, this.cwd));
      case 'ContextCompaction':
        return this.sys(id, timestamp, tr('Conversa compactada'));
      case 'CollabAgentToolCall': {
        const tool = str(item.tool) ?? 'spawn_agent';
        // Encrypted prompt (0.160.1): the title carries the notice, without the doubled parentheses of toolView; the encrypted text never shows.
        if (isEncryptedText(str(item.prompt) ?? '')) return this.tool(id, timestamp, tool, { title: titled(tool, tr('mensagem cifrada')) });
        return this.tool(id, timestamp, tool, toolView(tool, str(item.prompt) ? { prompt: item.prompt } : {}, this.cwd));
      }
      case 'Plan':
        return this.assistant(id, timestamp, str(item.text) ?? '');
      default:
        return;
    }
  }

  private command(
    id: string,
    timestamp: number,
    cmd: unknown,
    output: string,
    exitCode: number | undefined,
    status: string | undefined,
  ): void {
    // Ended by Codex itself at the end of the turn (0.160.1: exit code -1 after task_complete, with or without output), as in
    // rollout.ts: it is not a command of the agent, nor an error; it is left out.
    if (this.turnOpen === false && exitCode === -1) return;
    this.tool(id, timestamp, 'Bash', bashView(cmd, this.cwd));
    if (status === 'declined') return this.result(id, timestamp, tr('Recusado pelo usuário'), true);
    const failed = status === 'failed' || (exitCode !== undefined && exitCode !== 0);
    const text = failed && exitCode !== undefined && exitCode !== 0 ? tr('Código de saída {0}\n{1}', [exitCode, output]) : output;
    this.result(id, timestamp, text, failed);
  }

  /** Path relative to the cwd (as the Claude terminal's Read shows it). */
  private rel(path: string): string {
    return toolView('Read', { file_path: path }, this.cwd).title.replace(/^Read\(|\)$/g, '');
  }

  /** "Edit(a.ts)", "Edit(a.ts, b.ts)" or "Edit(a.ts and 2 more)": the same rule in apply_patch and FileChange (twins by id). */
  private filesTitle(tool: string, paths: string[]): string {
    const names = paths.map((path) => this.rel(path));
    const arg = names.length > 2 ? tr('{0} e mais {1}', [names[0], names.length - 1]) : names.join(', ');
    return arg ? `${tool}(${arg})` : tool;
  }

  private fileChange(id: string, timestamp: number, raw: unknown, status: string | undefined): void {
    const changes = fileChanges(raw);
    const tool = changes.length && changes.every((change) => change.kind === 'add') ? 'Write' : 'Edit';
    const diff = changes
      .slice(0, 12)
      .map((change) => {
        const head = `*** ${change.kind === 'add' ? tr('Novo') : change.kind === 'delete' ? tr('Apagado') : tr('Alterado')}: ${this.rel(change.path)}${change.movePath ? ` → ${this.rel(change.movePath)}` : ''}`;
        const body =
          change.kind === 'update'
            ? change.text
            : change.text
                .replace(/\n$/, '')
                .split('\n')
                .map((line) => `${change.kind === 'add' ? '+' : '-'} ${line}`)
                .join('\n');
        return `${head}\n${body}`;
      })
      .join('\n');
    const input = diff.trim() ? marked(prepare(diff, INPUT_MAX, Infinity, false)) : '';
    const title = this.filesTitle(
      tool,
      changes.map((change) => change.movePath ?? change.path),
    );
    this.tool(id, timestamp, tool, input ? { title, input, inputKind: 'diff' } : { title });
    if (status === 'declined') this.result(id, timestamp, tr('Recusado pelo usuário'), true);
    else if (status === 'failed') this.result(id, timestamp, tr('A mudança não foi aplicada'), true);
  }

  // ---------------------------------------------------------------- response_item (calls and outputs)

  private responseItem(payload: Rec, timestamp: number, key: string): void {
    switch (payload.type) {
      case 'function_call':
      case 'custom_tool_call':
        return this.call(payload, timestamp, key);
      case 'local_shell_call': {
        const id = str(payload.call_id) ?? key;
        this.remember(id, 'local_shell');
        return this.tool(id, timestamp, 'Bash', bashView(rec(payload.action)?.command, this.cwd));
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        const id = str(payload.call_id);
        const name = id ? this.calls.get(id) : undefined;
        if (!id || !name) return;
        const text = resultText(payload.output);
        const head = text.slice(0, 500);
        if (name === 'exec_command' && this.mode !== 'legacy' && RUNNING.test(head)) return;
        const exit = EXIT_CODE.exec(head)?.[1];
        return this.result(id, timestamp, text, exit !== undefined ? exit !== '0' : FAILED.test(head));
      }
      default:
        return;
    }
  }

  private remember(id: string, name: string): void {
    this.calls.set(id, name);
    if (this.calls.size > 512) this.calls.delete(this.calls.keys().next().value as string);
  }

  /** function_call / custom_tool_call: the entry is born right away; the output and the item_completed with the same id complete it. */
  private call(payload: Rec, timestamp: number, key: string): void {
    const id = str(payload.call_id) ?? key;
    const name = callName(str(payload.name) ?? 'ferramenta', str(payload.namespace));
    const custom = payload.type === 'custom_tool_call';
    // Code mode: `exec` is a JavaScript script; what it does shows up in the items inside it (ids exec-…).
    if (custom && name === 'exec' && this.mode !== 'legacy') return;
    const args = custom ? { input: payload.input } : parseArguments(payload.arguments);
    // The message for you (user_messaging) is the reply, with the same id as the delivery: never a tool.
    const said = userMessagingText('', name, args);
    if (said) return this.assistant(id, timestamp, said);
    this.remember(id, name);
    if (name === 'apply_patch') return this.patch(id, timestamp, str(args.input) ?? str(args.patch) ?? '');
    const view = this.callView(name, args);
    this.tool(id, timestamp, view.tool, view);
  }

  private patch(id: string, timestamp: number, patch: string): void {
    const files = patchFiles(patch);
    const tool = files.length && files.every((file) => file.kind === 'add') ? 'Write' : 'Edit';
    const title = this.filesTitle(
      tool,
      files.map((file) => file.path),
    );
    const input = patch.trim() ? marked(prepare(patch, INPUT_MAX, Infinity, false)) : '';
    this.tool(id, timestamp, tool, input ? { title, input, inputKind: 'diff' } : { title });
  }

  /** Title and input by the call's name; `tool` = the name that goes in the entry (Bash, Agent, mcp__…, or the name itself). */
  private callView(name: string, args: Rec): View & { tool: string } {
    if (SHELL_TOOLS.test(name)) return { tool: 'Bash', ...bashView(args.cmd ?? args.command, this.cwd) };
    switch (name) {
      case 'update_plan':
        return { tool: name, ...planView(args) };
      case 'request_user_input':
      case 'request_user_input_async':
        return { tool: name, ...questionsView(name, args) };
      case 'spawn_agent':
        return {
          tool: 'Agent',
          ...toolView(
            'Agent',
            { subagent_type: args.agent_type, description: args.task_name, prompt: readable(args.message ?? args.prompt) },
            this.cwd,
          ),
        };
      case 'send_message':
      case 'send_input':
      case 'followup_task':
        return { tool: name, title: titled(name, str(args.target)), ...textInput(readable(str(args.message))) };
      case 'write_stdin':
        return { tool: name, ...stdinView(args) };
      case 'view_image':
        return { tool: name, ...toolView('Read', { file_path: pathFromUri(args.path) ?? '' }, this.cwd) };
      default:
        return { tool: name, ...toolView(name, args, this.cwd) };
    }
  }
}

/**
 * Stateful parser of the Codex terminal: one instance per file read, fed in file order.
 * `meta` = the session_meta read separately, for when the end window has no header (format, cwd and where the own history of a
 * subagent with fork starts).
 */
export function createCodexTerminalParser(opts: { meta?: RolloutMeta } = {}): TerminalParser {
  return new CodexTerminalParser(opts);
}
