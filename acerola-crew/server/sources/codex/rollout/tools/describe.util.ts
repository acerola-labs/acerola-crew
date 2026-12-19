// Descriptions of the Codex tools: what the character is doing in each call (command, patch, MCP, web search, plan,
// multi-agent...), by the name it has in the rollout, hook or app. Free text from the model goes through the mask before any cut.
import { describeTool, truncate, type ActivityDescription } from '../../../../../shared/activity/activity.module';
import { tr } from '../../../../../shared/i18n.module';
import { ACTIVITY_TEXT_MAX, maskedCut, maskedInput, maskedQuestions, maskedText, plainText } from '../mask.module';
import { rec, str, type Rec } from '../util.util';
import { patchFiles } from './changes.util';
import { commandText } from './command.util';

/** What a tool call becomes: the description to show and the (normalized) tool name for Activity.tool. */
type ToolDescription = { desc: ActivityDescription; tool: string };

/** What a builder knows about the call: the normalized name, its arguments and the caller's path. */
interface ToolCall {
  name: string;
  input: Rec;
  /** The caller's path (codexAgentPath), for the send_message target. */
  agentPath?: string;
}

type ToolBuilder = (call: ToolCall) => ToolDescription;

/** Namespaces whose tools get a compound name (`web::run` → `web.run`, `clock::sleep` → `clock.sleep`). */
const DOTTED_NAMESPACES = new Set(['web', 'clock']);

/** Activity shown while the agent waits for a short pause (the `clock.sleep` tool). */
export function sleepDesc(): ActivityDescription {
  return { kind: 'wait', icon: '⏳', text: tr('Esperando um pouco') };
}

/** Web search (Extension web.search): an opened page becomes a read (WebFetch); otherwise it is a search (WebSearch). */
export function webDesc(action: unknown, query?: string): ToolDescription {
  const fields = rec(action) ?? {};
  const url = str(fields.url);
  if ((fields.type === 'open_page' || fields.type === 'find_in_page') && url)
    return { desc: describeTool('WebFetch', { url }), tool: 'WebFetch' };
  const searchText = str(fields.query) ?? (Array.isArray(fields.queries) ? str(fields.queries[0]) : undefined) ?? query;
  return { desc: describeTool('WebSearch', { query: maskedText(searchText) }), tool: 'WebSearch' };
}

/** The first text of a list: the entry itself, or the first of `keys` that its object has. */
function firstText(value: unknown, keys: string[]): string | undefined {
  const entry: unknown = Array.isArray(value) ? value[0] : undefined;
  if (typeof entry === 'string') return str(entry);
  const fields = rec(entry);
  return fields ? keys.map((k) => str(fields[k])).find((x) => x !== undefined) : undefined;
}

/** web::run: the 1st search of `search_query[]` ({q} or text) or the 1st page of `open[]` ({ref_id}/{url} or text). */
const webRun: ToolBuilder = ({ input }) => {
  const query = firstText(input.search_query, ['q', 'query']);
  if (query) return { desc: describeTool('WebSearch', { query: maskedText(query) }), tool: 'WebSearch' };
  const url = firstText(input.open, ['ref_id', 'url']);
  if (url) return { desc: describeTool('WebFetch', { url }), tool: 'WebFetch' };
  return { desc: describeTool('WebSearch', {}), tool: 'WebSearch' };
};

/** The target is below the sender: relative to it, or absolute under its path (no target = the root's own children). */
function isBelowSender(targetText: string, self: string): boolean {
  return targetText ? targetText.startsWith(`${self}/`) : self === '/root';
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
  if (!self) return tr('Mensagem entre agentes');
  if (isBelowSender(targetText, self)) return tr('Mensagem para um subagente');
  if (targetText && targetText === self.slice(0, self.lastIndexOf('/'))) return tr('Mensagem para o agente pai');
  return tr('Mensagem entre agentes');
}

const bash: ToolBuilder = ({ input }) => {
  const command = commandText(input.cmd ?? input.command);
  return { desc: describeTool('Bash', { command: maskedCut(command), description: maskedText(input.description) }), tool: 'Bash' };
};

/** apply_patch: the first file decides the tool (Write for a new file, Edit otherwise); several files go in the detail. */
const applyPatch: ToolBuilder = ({ input }) => {
  const patch = [input.command, input.input, input.patch].find((value): value is string => typeof value === 'string') ?? '';
  const files = patchFiles(patch);
  const first = files[0];
  if (!first) return { desc: describeTool('Edit', {}), tool: 'Edit' };
  const tool = first.kind === 'add' ? 'Write' : 'Edit';
  const desc = describeTool(tool, { file_path: first.path });
  if (files.length > 1) desc.detail = truncate(files.map((file) => file.path).join(', '), 300);
  return { desc, tool };
};

const viewImage: ToolBuilder = ({ input }) => ({
  desc: describeTool('Read', { file_path: str(input.path) ?? 'imagem.png' }),
  tool: 'Read',
});

const webSearch: ToolBuilder = ({ input }) => ({ desc: describeTool('WebSearch', { query: maskedText(input.query) }), tool: 'WebSearch' });

/** spawn_agent: the delegated task; an encrypted or missing message gets a neutral label with the task name. */
const spawnAgent: ToolBuilder = ({ input }) => {
  const prompt = plainText(input.message) ?? plainText(input.prompt) ?? plainText(input.task);
  if (prompt) {
    return {
      desc: describeTool('Agent', { description: maskedCut(prompt, 60), subagent_type: maskedText(input.agent_type) }),
      tool: 'Agent',
    };
  }
  // Encrypted message (0.160.1) or missing: neutral label with the task name, never the encrypted text.
  const base = describeTool('Agent', { subagent_type: maskedText(input.agent_type) });
  const task = plainText(input.task_name);
  return { desc: task ? { ...base, text: maskedCut(tr('Delegando ao subagente {0}', [task]), ACTIVITY_TEXT_MAX) } : base, tool: 'Agent' };
};

/** A tool whose activity is fixed (the tool keeps the normalized name). */
function fixed(describe: () => ActivityDescription): ToolBuilder {
  return ({ name }) => ({ desc: describe(), tool: name });
}

const requestUserInput: ToolBuilder = ({ name, input }) => ({
  // Synchronous question: the turn stops until you answer (kind 'ask': the office does not overlay its own needs-you banner).
  desc: { ...describeTool('AskUserQuestion', { questions: maskedQuestions(input.questions) }), text: tr('Esperando você responder') },
  tool: name,
});

const sendMessage: ToolBuilder = ({ name, input, agentPath }) => ({
  desc: { kind: 'communicate', icon: '💬', text: messageLabel(input.target, agentPath) },
  tool: name,
});

const toSubagent = fixed(() => ({ kind: 'communicate', icon: '💬', text: tr('Mensagem para um subagente') }));
const waitForSubagents = fixed(() => ({ kind: 'delegate', icon: '⏳', text: tr('Esperando os subagentes') }));

const BUILDERS: Record<string, ToolBuilder> = {
  Bash: bash,
  shell: bash,
  shell_command: bash,
  local_shell: bash,
  exec_command: bash,
  'container.exec': bash,
  write_stdin: fixed(() => ({ kind: 'run', icon: '⌨️', text: tr('Interagindo com um comando') })),
  apply_patch: applyPatch,
  // App code mode: the argument is JavaScript; the readable command only appears in the CommandExecution when completed.
  exec: fixed(() => ({ kind: 'run', icon: '⚙️', text: tr('Executando código') })),
  update_plan: fixed(() => ({ kind: 'plan', icon: '🗒️', text: tr('Atualizando o plano') })),
  view_image: viewImage,
  web_search: webSearch,
  web_search_preview: webSearch,
  spawn_agent: spawnAgent,
  Agent: spawnAgent,
  wait: waitForSubagents,
  wait_agent: waitForSubagents,
  send_message: sendMessage,
  send_input: toSubagent,
  followup_task: toSubagent,
  close_agent: fixed(() => ({ kind: 'delegate', icon: '👥', text: tr('Encerrando um subagente') })),
  request_permissions: fixed(() => ({ kind: 'wait', icon: '🔐', text: tr('Pedindo permissões') })),
  request_user_input: requestUserInput,
  'web.run': webRun,
  'clock.sleep': fixed(sleepDesc),
};

/** The name of the tool qualified by its namespace (MCP `mcp__server__tool`, or `web.run`). */
function qualifiedName(rawName: string, namespace: string | undefined): string {
  if (namespace && /^mcp__/.test(namespace)) return `${namespace.replace(/_+$/, '')}__${rawName}`;
  return namespace && DOTTED_NAMESPACES.has(namespace) ? `${namespace}.${rawName}` : rawName;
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
  const name = qualifiedName(rawName, namespace);
  if (Object.hasOwn(BUILDERS, name)) return BUILDERS[name]({ name, input, agentPath: from.agentPath });
  return { desc: describeTool(name, maskedInput(input)), tool: name };
}
