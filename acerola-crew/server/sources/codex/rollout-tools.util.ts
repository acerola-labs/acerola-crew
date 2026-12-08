// Descriptions of the Codex tools: what the character is doing in each call (command, patch, MCP, web search,
// plan, multi-agent...), by the name it has in the rollout, hook or app. Free text from the model goes through the
// mask (rollout-mask.ts) before any cut.
import { fileURLToPath } from 'node:url';
import { describePrompt, describeTool, truncate, type ActivityDescription } from '../../../shared/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { TaskItem, TaskStatus } from '../../../shared/types.type';
import { unwrapCommand } from './command.util';
import { ACTIVITY_TEXT_MAX, maskedCut, maskedInput, maskedQuestions, maskedText, plainText } from './rollout-mask.module';
import { contentText } from './rollout-state.module';
import { rec, str, type Rec } from './rollout-util.util';

// ------------------------------------------------------------------ commands

/**
 * Readable command of a CommandExecution/exec: `command` is a list (`["/bin/zsh", "-lc", "npm test"]`,
 * `["pwsh.exe", "-Command", "git status"]`, `["cmd.exe", "/c", "dir"]`) or a text. The shell wrapper is removed
 * (`command.ts`); without a wrapper, the words are joined with spaces (those with spaces go between quotes).
 */
export function commandText(cmd: unknown): string {
  return unwrapCommand(cmd).text;
}

const EXPLORE_CMD = new Set(['read', 'list_files', 'search']);

/**
 * Type of a completed command from the CommandExecution `parsed_cmd` (one entry per command segment): only
 * when all entries are read, list or search (`ls && npm test` remains a command); the first one counts.
 * undefined = the Bash heuristic over the unwrapped command applies.
 */
export function parsedCmdActivity(parsed: unknown): ActivityDescription | undefined {
  const list = Array.isArray(parsed) ? parsed.map(rec) : [];
  const first = list[0];
  if (!first || !list.every((entry) => entry && EXPLORE_CMD.has(String(entry.type)))) return undefined;
  const path = str(first.path) ?? str(first.name);
  if (first.type === 'read' && path) return describeTool('Read', { file_path: path });
  if (first.type === 'list_files') return describeTool('LS', { path: path ?? '' });
  // Mask first: Grep cuts the search at 26 before the mask, and the start of a token would leak into the text.
  if (first.type === 'search') return describeTool('Grep', { pattern: maskedCut(str(first.query) ?? '') });
  return undefined;
}

/** Files touched by an apply_patch patch ("*** Add File: x", "*** Update File: y", "*** Delete File: z"). */
export function patchFiles(patch: string): Array<{ path: string; kind: 'add' | 'update' | 'delete' }> {
  const out: Array<{ path: string; kind: 'add' | 'update' | 'delete' }> = [];
  for (const match of patch.slice(0, 200_000).matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) {
    out.push({ path: match[2].trim(), kind: match[1].toLowerCase() as 'add' | 'update' | 'delete' });
  }
  return out;
}

/** One file change from a FileChange: the map {path: {type, content | unified_diff}} or the list {path, kind, diff}. */
export interface FileChangeEntry {
  path: string;
  kind: 'add' | 'update' | 'delete';
  /** Unified diff (update) or the content (add/delete). */
  text: string;
  movePath?: string;
}

function changeKind(value: unknown): FileChangeEntry['kind'] {
  const kind = typeof value === 'string' ? value : str(rec(value)?.type);
  return kind === 'add' || kind === 'delete' ? kind : 'update';
}

/** Turns the raw FileChange payload (a map keyed by path, or a list) into a list of file changes. */
export function fileChanges(raw: unknown): FileChangeEntry[] {
  const out: FileChangeEntry[] = [];
  const push = (path: unknown, change: Rec) => {
    const filePath = str(path);
    if (!filePath) return;
    const kind = changeKind(change.type ?? change.kind);
    const text = str(change.unified_diff) ?? str(change.diff) ?? str(change.content) ?? '';
    const entry: FileChangeEntry = { path: filePath, kind, text };
    const move = str(change.move_path) ?? str(rec(change.kind)?.move_path);
    if (move) entry.movePath = move;
    out.push(entry);
  };
  if (Array.isArray(raw)) for (const item of raw) push(rec(item)?.path, rec(item) ?? {});
  else if (rec(raw)) for (const [path, change] of Object.entries(rec(raw)!)) push(path, rec(change) ?? {});
  return out;
}

/**
 * Path of a `file://` (cwd and Codex paths come as URLs). Drive (`file:///C:/x/y` → `C:\x\y`) or UNC host become a
 * Windows path on any platform: Docker also reads rollouts written on Windows.
 */
export function pathFromUri(value: unknown): string | undefined {
  const uri = str(value);
  if (!uri) return undefined;
  if (!uri.startsWith('file://')) return uri;
  try {
    const url = new URL(uri);
    const path = decodeURIComponent(url.pathname);
    // localhost: the file:// parser already empties it; a host left over is UNC. A drive letter is also Windows.
    const windows = (url.hostname !== '' && url.hostname !== 'localhost') || /^\/[A-Za-z]:/.test(path);
    return fileURLToPath(url, { windows });
  } catch {
    try {
      return decodeURIComponent(new URL(uri).pathname);
    } catch {
      return uri.slice('file://'.length);
    }
  }
}

/** Function call arguments: JSON string (the usual) or object. */
export function parseArguments(raw: unknown): Rec {
  if (rec(raw)) return rec(raw)!;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    return rec(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}

/** Tool name in the Claude Code MCP format: `mcp__<server>__<tool>`. */
export function mcpName(server: unknown, tool: unknown): string {
  return `mcp__${String(server ?? '?')}__${String(tool ?? '?')}`;
}

/**
 * Agent message for you in the app's code mode: the `user_messaging.send_message` tool (the app's own MCP, `{text}`)
 * plays the role of the reply. Returns the text, or undefined if it is not that tool.
 */
export function userMessagingText(server: unknown, tool: unknown, args: unknown): string | undefined {
  if (!/user_messag(?:e|ing)[_.]*send_message$/i.test(`${String(server ?? '')}__${String(tool ?? '')}`)) return undefined;
  const text = rec(args)?.text ?? parseArguments(args).text;
  return typeof text === 'string' && text.trim() ? text : undefined;
}

const DELIVERY_COMPLETE = 'codex:code-mode-delivery:v1:complete';
const DELIVERY_INCOMPLETE = 'codex:code-mode-delivery:v1:incomplete:';

/**
 * Reply delivered in code mode, recorded as `response_item` message/assistant with
 * `metadata.delivered_assistant_message` (the marker; in the "incomplete" case the cut text comes in it). Undefined = it is not one.
 */
export function deliveredMessage(line: Rec): { id?: string; text: string } | undefined {
  const marker = str(rec(line.metadata)?.delivered_assistant_message);
  const payload = rec(line.payload);
  if (!marker || !payload || payload.type !== 'message' || payload.role !== 'assistant') return undefined;
  let text = '';
  if (marker === DELIVERY_COMPLETE) text = contentText(payload.content).text;
  else if (marker.startsWith(DELIVERY_INCOMPLETE)) text = marker.slice(DELIVERY_INCOMPLETE.length);
  if (!text.trim()) return undefined;
  const id = str(payload.id);
  return id ? { id, text } : { text };
}

/** Activity of an instruction received by Codex: "Received “…”" (kind 'prompt', the basis of "Finished in X"). */
export function describeCodexPrompt(text: string): ActivityDescription {
  // The detail comes from describePrompt, which cuts before masking: it receives the already masked text.
  const masked = maskedCut(text);
  return { ...describePrompt(masked), text: truncate(tr('Recebeu “{0}”', [truncate(masked, 34)]), 46) };
}

const PLAN_STATUS = new Set<string>(['pending', 'in_progress', 'completed']);

/** `update_plan` steps ({plan: [{step, status}]}) as tasks. */
export function planTasks(args: Rec): TaskItem[] | undefined {
  if (!Array.isArray(args.plan)) return undefined;
  const out: TaskItem[] = [];
  args.plan.forEach((raw, i) => {
    const entry = rec(raw);
    const title = str(entry?.step);
    if (!entry || !title) return;
    const status = typeof entry.status === 'string' && PLAN_STATUS.has(entry.status) ? (entry.status as TaskStatus) : 'pending';
    out.push({ id: String(i + 1), title: maskedCut(title, 120), status });
  });
  return out;
}

const PLAN_CALL = 'tools.update_plan(';
/** Largest literal read in the argument of tools.update_plan (the rest of the script does not matter). */
const PLAN_LITERAL_MAX = 20_000;
const JS_WORD = /[A-Za-z_$][\w$]*/y;
const JS_COLON = /\s*:/y;

/**
 * Argument of the last `tools.update_plan({...})` in the code mode JavaScript (`exec`): tolerant parse of the literal
 * (single quotes, backticks, unquoted keys, trailing comma), WITHOUT executing anything. undefined = no call, an
 * argument that is not a literal (variable, function) or an unreadable literal.
 */
export function planFromScript(script: string): Rec | undefined {
  const callAt = script.lastIndexOf(PLAN_CALL);
  if (callAt < 0) return undefined;
  const from = callAt + PLAN_CALL.length;
  const open = script.indexOf('{', from);
  if (open < 0 || script.slice(from, open).trim()) return undefined;
  const literal = balancedLiteral(script, open);
  if (!literal) return undefined;
  try {
    return rec(JSON.parse(looseJson(literal)));
  } catch {
    return undefined;
  }
}

/** `{…}` snippet starting at `start`, respecting strings ('…', "…", `…`); undefined if it does not close within the limit. */
function balancedLiteral(text: string, start: number): string | undefined {
  let depth = 0;
  let quote = '';
  const end = Math.min(text.length, start + PLAN_LITERAL_MAX);
  for (let i = start; i < end; i++) {
    const character = text[i];
    if (quote) {
      if (character === '\\') i++;
      else if (character === quote) quote = '';
    } else if (character === '"' || character === "'" || character === '`') quote = character;
    else if (character === '{' || character === '[') depth++;
    else if (character === '}' || character === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return undefined;
}

/** JS object literal → JSON: single quotes and backticks become double, unquoted keys get quotes, trailing comma removed. */
function looseJson(literal: string): string {
  let out = '';
  for (let i = 0; i < literal.length; i++) {
    const character = literal[i];
    if (character === '"' || character === "'" || character === '`') {
      let content = '';
      for (i++; i < literal.length && literal[i] !== character; i++) {
        const current = literal[i];
        if (current === '\\' && i + 1 < literal.length) {
          const next = literal[++i];
          content += next === "'" || next === '`' ? next : `\\${next}`;
        } else if (current === '"') content += '\\"';
        else if (current === '\n') content += '\\n';
        else if (current === '\r') content += '\\r';
        else if (current === '\t') content += '\\t';
        else content += current;
      }
      out += `"${content}"`;
      continue;
    }
    JS_WORD.lastIndex = i;
    const word = JS_WORD.exec(literal)?.[0];
    if (word) {
      JS_COLON.lastIndex = i + word.length;
      out += JS_COLON.test(literal) ? `"${word}"` : word;
      i += word.length - 1;
      continue;
    }
    out += character;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/** Namespaces whose tools get a compound name (`web::run` → `web.run`, `clock::sleep` → `clock.sleep`). */
const DOTTED_NAMESPACES = new Set(['web', 'clock']);

/** Activity shown while the agent waits for a short pause (the `clock.sleep` tool). */
export function sleepDesc(): ActivityDescription {
  return { kind: 'wait', icon: '⏳', text: tr('Esperando um pouco') };
}

/** Web search (Extension web.search): an opened page becomes a read (WebFetch); otherwise it is a search (WebSearch). */
export function webDesc(action: unknown, query?: string): { desc: ActivityDescription; tool: string } {
  const fields = rec(action) ?? {};
  const url = str(fields.url);
  if ((fields.type === 'open_page' || fields.type === 'find_in_page') && url)
    return { desc: describeTool('WebFetch', { url }), tool: 'WebFetch' };
  const searchText = str(fields.query) ?? (Array.isArray(fields.queries) ? str(fields.queries[0]) : undefined) ?? query;
  return { desc: describeTool('WebSearch', { query: maskedText(searchText) }), tool: 'WebSearch' };
}

/** web::run: the 1st search of `search_query[]` ({q} or text) or the 1st page of `open[]` ({ref_id}/{url} or text). */
function webRunDesc(input: Rec): { desc: ActivityDescription; tool: string } {
  const first = (value: unknown, keys: string[]): string | undefined => {
    const entry: unknown = Array.isArray(value) ? value[0] : undefined;
    if (typeof entry === 'string') return str(entry);
    const fields = rec(entry);
    return fields ? keys.map((k) => str(fields[k])).find((x) => x !== undefined) : undefined;
  };
  const query = first(input.search_query, ['q', 'query']);
  if (query) return { desc: describeTool('WebSearch', { query: maskedText(query) }), tool: 'WebSearch' };
  const url = first(input.open, ['ref_id', 'url']);
  if (url) return { desc: describeTool('WebFetch', { url }), tool: 'WebFetch' };
  return { desc: describeTool('WebSearch', {}), tool: 'WebSearch' };
}

/**
 * Label of send_message by its target (`target`: absolute path "/root/…" or relative to the sender) and by the sender's
 * path, when known. Relative is always below the sender (Codex does not accept ".." or "root" in it); without enough
 * data, the label is neutral.
 */
function messageLabel(target: unknown, self: string | undefined): string {
  const targetText = typeof target === 'string' ? target.trim() : '';
  if (targetText === '/root') return tr('Mensagem para o agente principal');
  if (targetText && !targetText.startsWith('/')) return tr('Mensagem para um subagente');
  if (self && (targetText ? targetText.startsWith(`${self}/`) : self === '/root')) return tr('Mensagem para um subagente');
  if (self && targetText && targetText === self.slice(0, self.lastIndexOf('/'))) return tr('Mensagem para o agente pai');
  return tr('Mensagem entre agentes');
}

/**
 * Activity of a Codex tool by the name it has in the rollout, hook or app (exec_command, shell, Bash, apply_patch,
 * mcp__…, spawn_agent, code mode exec...). `name` comes back normalized (Bash, Edit, Write, mcp__…) for Activity.tool.
 * `from.agentPath` = the caller's path (codexAgentPath), for the send_message target.
 */
export function describeCodexTool(
  rawName: string,
  input: Rec,
  namespace?: string,
  from: { agentPath?: string } = {},
): { desc: ActivityDescription; tool: string } {
  const name =
    namespace && /^mcp__/.test(namespace)
      ? `${namespace.replace(/_+$/, '')}__${rawName}`
      : namespace && DOTTED_NAMESPACES.has(namespace)
        ? `${namespace}.${rawName}`
        : rawName;
  switch (name) {
    case 'Bash':
    case 'shell':
    case 'shell_command':
    case 'local_shell':
    case 'exec_command':
    case 'container.exec': {
      const command = commandText(input.cmd ?? input.command);
      return { desc: describeTool('Bash', { command: maskedCut(command), description: maskedText(input.description) }), tool: 'Bash' };
    }
    case 'write_stdin':
      return { desc: { kind: 'run', icon: '⌨️', text: tr('Interagindo com um comando') }, tool: name };
    case 'apply_patch': {
      const patch =
        typeof input.command === 'string'
          ? input.command
          : typeof input.input === 'string'
            ? input.input
            : typeof input.patch === 'string'
              ? input.patch
              : '';
      const files = patchFiles(patch);
      const first = files[0];
      if (!first) return { desc: describeTool('Edit', {}), tool: 'Edit' };
      const tool = first.kind === 'add' ? 'Write' : 'Edit';
      const desc = describeTool(tool, { file_path: first.path });
      if (files.length > 1) desc.detail = truncate(files.map((file) => file.path).join(', '), 300);
      return { desc, tool };
    }
    case 'exec':
      // App code mode: the argument is JavaScript; the readable command only appears in the CommandExecution when completed.
      return { desc: { kind: 'run', icon: '⚙️', text: tr('Executando código') }, tool: name };
    case 'update_plan':
      return { desc: { kind: 'plan', icon: '🗒️', text: tr('Atualizando o plano') }, tool: name };
    case 'view_image': {
      const path = str(input.path);
      return { desc: describeTool('Read', { file_path: path ?? 'imagem.png' }), tool: 'Read' };
    }
    case 'web_search':
    case 'web_search_preview':
      return { desc: describeTool('WebSearch', { query: maskedText(input.query) }), tool: 'WebSearch' };
    case 'spawn_agent':
    case 'Agent': {
      const prompt = plainText(input.message) ?? plainText(input.prompt) ?? plainText(input.task);
      if (prompt)
        return {
          desc: describeTool('Agent', { description: maskedCut(prompt, 60), subagent_type: maskedText(input.agent_type) }),
          tool: 'Agent',
        };
      // Encrypted message (0.160.1) or missing: neutral label with the task name, never the encrypted text.
      const base = describeTool('Agent', { subagent_type: maskedText(input.agent_type) });
      const task = plainText(input.task_name);
      return {
        desc: task ? { ...base, text: maskedCut(tr('Delegando ao subagente {0}', [task]), ACTIVITY_TEXT_MAX) } : base,
        tool: 'Agent',
      };
    }
    case 'wait':
    case 'wait_agent':
      return { desc: { kind: 'delegate', icon: '⏳', text: tr('Esperando os subagentes') }, tool: name };
    case 'send_message':
      return { desc: { kind: 'communicate', icon: '💬', text: messageLabel(input.target, from.agentPath) }, tool: name };
    case 'send_input':
    case 'followup_task':
      return { desc: { kind: 'communicate', icon: '💬', text: tr('Mensagem para um subagente') }, tool: name };
    case 'close_agent':
      return { desc: { kind: 'delegate', icon: '👥', text: tr('Encerrando um subagente') }, tool: name };
    case 'request_permissions':
      return { desc: { kind: 'wait', icon: '🔐', text: tr('Pedindo permissões') }, tool: name };
    case 'request_user_input':
      // Synchronous question: the turn stops until you answer (kind 'ask': the office does not overlay its own needs-you banner).
      return {
        desc: { ...describeTool('AskUserQuestion', { questions: maskedQuestions(input.questions) }), text: tr('Esperando você responder') },
        tool: name,
      };
    case 'web.run':
      return webRunDesc(input);
    case 'clock.sleep':
      return { desc: sleepDesc(), tool: name };
    default:
      return { desc: describeTool(name, maskedInput(input)), tool: name };
  }
}
