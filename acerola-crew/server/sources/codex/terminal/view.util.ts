// Title and input of the tool entries of the Codex terminal: each call (shell, plan, question, agent, message...) has its view.
import { tr } from '../../../../shared/i18n.module';
import { marked, oneLine, prepare, toolView, INPUT_MAX, TITLE_ARG_MAX } from '../../terminal.module';
import { unwrapCommand } from '../command.util';
import { contentText, isEncryptedText, pathFromUri } from '../rollout/rollout.util';
import { lookup, rec, str, type Rec } from './values.util';

/** Title and input of a tool entry, as built by toolView. */
export type View = ReturnType<typeof toolView>;
/** A view plus the name that goes in the entry (Bash, Agent, mcp__…, or the name itself). */
export type CallView = View & { tool: string };

const SHELL_TOOLS = /^(shell|shell_command|local_shell|exec_command|container\.exec)$/;
const PLAN_MARK: Record<string, string> = { completed: '☒', in_progress: '◐', pending: '☐' };

/** Text of an MCP result ({content: [{type: 'text', text}...]}) or of a function output. */
export function resultText(raw: unknown): string {
  if (typeof raw === 'string') return stringResultText(raw);
  const obj = rec(raw);
  const fromObject = obj ? objectResultText(obj) : undefined;
  if (fromObject !== undefined) return fromObject;
  return Array.isArray(raw) ? contentText(raw).text : '';
}

/** A string output: the `output` of a JSON envelope, or the text itself. */
function stringResultText(raw: string): string {
  try {
    const j = rec(JSON.parse(raw));
    if (j && typeof j.output === 'string') return j.output;
  } catch {
    // plain text
  }
  return raw;
}

/** The text an object output carries (MCP content, `output`, or the Ok/Err of a result); undefined when it has none. */
function objectResultText(obj: Rec): string | undefined {
  if (Array.isArray(obj.content))
    return contentText(obj.content).text || (obj.structuredContent ? JSON.stringify(obj.structuredContent) : '');
  if (typeof obj.output === 'string') return obj.output;
  if (typeof obj.Ok === 'object' || typeof obj.Err === 'string') return resultText(obj.Ok ?? obj.Err);
  return undefined;
}

/** "Name(argument)" with the argument on one line, masked and cut (like the Claude terminal's, which does not export it). */
export function titled(label: string, arg: string | undefined): string {
  const shown = arg ? oneLine(arg, TITLE_ARG_MAX, false) : '';
  return shown ? `${label}(${shown})` : label;
}

/** Multi-agent message: the encrypted one (0.160.1) becomes a notice; the encrypted text never shows. */
export function readable<T>(value: T): T | string {
  return typeof value === 'string' && isEncryptedText(value) ? tr('(mensagem cifrada)') : value;
}

/** Free text as the tool input, masked before the cut. */
export function textInput(raw: string | undefined): Pick<View, 'input' | 'inputKind'> {
  if (!raw?.trim()) return {};
  const input = marked(prepare(raw, INPUT_MAX, Infinity, false));
  return input ? { input, inputKind: 'text' } : {};
}

/** Name of the call in the item_completed format: `mcp__<server>__<tool>` from the name (also with `::`) or from the namespace. */
export function callName(name: string, namespace: string | undefined): string {
  if (name.startsWith('mcp__')) return name.replace('::', '__');
  if (namespace?.startsWith('mcp__')) return `${namespace.replace(/_+$/, '')}__${name}`;
  return name;
}

/** Shell command without the wrapper (`pwsh -Command`, `cmd /c`, `bash -lc`): Bash(git status). */
export function bashView(cmd: unknown, cwd: string | undefined): View {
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

/** One option of a question as a "  - label: description" line (empty when it has no label). */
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

/** What a call needs to build its view: the name it was called by, its arguments and the working directory. */
interface CallInput {
  name: string;
  args: Rec;
  cwd: string | undefined;
}

const questionsCall = ({ name, args }: CallInput): CallView => ({ tool: name, ...questionsView(name, args) });
const sendCall = ({ name, args }: CallInput): CallView => ({
  tool: name,
  title: titled(name, str(args.target)),
  ...textInput(readable(str(args.message))),
});

/** How each named call is shown (the calls that are not here show as `name(args)`). */
const CALL_VIEWS: Record<string, (input: CallInput) => CallView> = {
  update_plan: ({ name, args }) => ({ tool: name, ...planView(args) }),
  request_user_input: questionsCall,
  request_user_input_async: questionsCall,
  spawn_agent: ({ args, cwd }) => ({
    tool: 'Agent',
    ...toolView(
      'Agent',
      { subagent_type: args.agent_type, description: args.task_name, prompt: readable(args.message ?? args.prompt) },
      cwd,
    ),
  }),
  send_message: sendCall,
  send_input: sendCall,
  followup_task: sendCall,
  write_stdin: ({ name, args }) => ({ tool: name, ...stdinView(args) }),
  view_image: ({ name, args, cwd }) => ({ tool: name, ...toolView('Read', { file_path: pathFromUri(args.path) ?? '' }, cwd) }),
};

/** Title and input by the call's name; `tool` = the name that goes in the entry (Bash, Agent, mcp__…, or the name itself). */
export function callView(name: string, args: Rec, cwd: string | undefined): CallView {
  if (SHELL_TOOLS.test(name)) return { tool: 'Bash', ...bashView(args.cmd ?? args.command, cwd) };
  const build = lookup(CALL_VIEWS, name);
  return build ? build({ name, args, cwd }) : { tool: name, ...toolView(name, args, cwd) };
}
