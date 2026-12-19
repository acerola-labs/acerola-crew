// Title and arguments of a tool call in the Claude Code style ("Bash(npm test)"): one small builder per tool, in a table by name.
import { APP_PLAN_TOOL, APP_WRAP_UP_TOOL } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import {
  diffInput,
  firstQuestion,
  fitsTitle,
  jsonInput,
  multiEditInput,
  questionsText,
  relPath,
  TASK_STATUS,
  textInput,
  titled,
  todoList,
  wrapUpText,
  type ToolView,
} from './tool-input.util';
import { recList, str, strOrEmpty, pick, type Rec } from './value.util';

/** A tool call being described: its name, arguments and working directory, with the shortcuts every builder needs. */
interface ToolCall {
  name: string;
  input: Rec;
  cwd?: string;
  /** A non-blank string argument. */
  field(key: string): string | undefined;
  /** The file/notebook/path argument, relative to the working directory. */
  rel: string | undefined;
}

type ToolBuilder = (call: ToolCall) => ToolView;

function describeCall(name: string, input: Rec, cwd: string | undefined): ToolCall {
  const field = (key: string) => str(input[key]);
  const path = field('file_path') ?? field('notebook_path') ?? field('path');
  return { name, input, cwd, field, rel: path ? relPath(path, cwd) : undefined };
}

const bash: ToolBuilder = (call) => ({ title: titled('Bash', call.field('command')), ...textInput(call.field('command'), 'command') });

const monitor: ToolBuilder = (call) => ({
  title: titled('Monitor', call.field('description') ?? call.field('command')),
  ...textInput(call.field('command'), 'command'),
});

const readOrList: ToolBuilder = (call) => ({
  title: titled(call.name, call.rel),
  ...jsonInput(call.input, ['file_path', 'path'], call.cwd),
});

const edit: ToolBuilder = (call) => ({
  title: titled('Edit', call.rel),
  ...diffInput(strOrEmpty(call.input.old_string), strOrEmpty(call.input.new_string)),
});

const multiEdit: ToolBuilder = (call) => ({ title: titled('MultiEdit', call.rel), ...multiEditInput(recList(call.input.edits)) });

const write: ToolBuilder = (call) => ({ title: titled('Write', call.rel), ...diffInput('', strOrEmpty(call.input.content)) });

const notebookEdit: ToolBuilder = (call) => ({
  title: titled('NotebookEdit', call.rel),
  ...diffInput('', strOrEmpty(call.input.new_source)),
});

const search: ToolBuilder = (call) => ({
  title: titled(call.name, call.field('pattern')),
  ...jsonInput(call.input, ['pattern'], call.cwd),
});

const webFetch: ToolBuilder = (call) => ({ title: titled('WebFetch', call.field('url')), ...textInput(call.field('prompt')) });

const webSearch: ToolBuilder = (call) => ({
  title: titled('WebSearch', call.field('query')),
  ...jsonInput(call.input, ['query'], call.cwd),
});

const subagent: ToolBuilder = (call) => {
  const type = call.field('subagent_type');
  const desc = call.field('description');
  const arg = type && desc ? `${type}: ${desc}` : (desc ?? type);
  return { title: titled(call.name, arg), ...textInput(call.field('prompt')) };
};

const todoWrite: ToolBuilder = (call) => {
  const todo = todoList(call.input.todos);
  return { title: todo.total ? tr('TodoWrite({0}/{1} concluídas)', [todo.done, todo.total]) : 'TodoWrite', ...textInput(todo.list) };
};

const appPlan: ToolBuilder = (call) => {
  // The whole list becomes the marked lines; only what changed (`advance`, `done`/`start`) stays in the JSON.
  const todo = todoList(call.input.items);
  if (!todo.total) return { title: 'update_plan', ...jsonInput(call.input, [], call.cwd) };
  return { title: tr('{0}({1}/{2} concluídas)', ['update_plan', todo.done, todo.total]), ...textInput(todo.list) };
};

const taskCreate: ToolBuilder = (call) => ({ title: titled('TaskCreate', call.field('subject')), ...textInput(call.field('description')) });

const taskUpdate: ToolBuilder = (call) => {
  const id = call.field('taskId') ?? (typeof call.input.taskId === 'number' ? String(call.input.taskId) : undefined);
  const status = call.field('status');
  const arg = id ? `#${id}${status ? ` → ${TASK_STATUS[status] ?? status}` : ''}` : status;
  return { title: titled('TaskUpdate', arg), ...jsonInput(call.input, ['taskId', 'status'], call.cwd) };
};

const skill: ToolBuilder = (call) => ({
  title: titled('Skill', call.field('skill') ?? call.field('command')),
  ...textInput(call.field('args')),
});

const sendMessage: ToolBuilder = (call) => ({
  title: titled('SendMessage', call.field('to')),
  ...textInput(call.field('message') ?? call.field('content')),
});

const askUserQuestion: ToolBuilder = (call) => ({
  title: titled('AskUserQuestion', firstQuestion(call.input.questions)),
  ...textInput(questionsText(call.input.questions)),
});

const exitPlanMode: ToolBuilder = (call) => ({ title: 'ExitPlanMode', ...textInput(call.field('plan')) });

const wrapUp: ToolBuilder = (call) => ({ title: titled('wrap_up', call.field('ask')), ...textInput(wrapUpText(call.input)) });

const handback: ToolBuilder = (call) => ({
  title: call.name,
  ...(call.field('message') ? textInput(call.field('message')) : jsonInput(call.input, [], call.cwd)),
});

/** `mcp__server__tool`: the server and the tool name, with the arguments as JSON. */
const mcpTool: ToolBuilder = (call) => {
  const [, server = '', ...rest] = call.name.split('__');
  const shownServer = server.replace(/^claude_ai_/, '').replace(/_/g, ' ');
  return { title: `${shownServer} - ${rest.join('__') || '?'} (MCP)`, ...jsonInput(call.input, [], call.cwd) };
};

/** Default: Name(first text argument) + the other arguments as JSON. */
const genericTool: ToolBuilder = (call) => {
  const first = Object.entries(call.input).find(([, value]) => typeof value === 'string' && value.trim()) as [string, string] | undefined;
  return { title: titled(call.name, first?.[1]), ...jsonInput(call.input, first && fitsTitle(first[1]) ? [first[0]] : [], call.cwd) };
};

const BUILDERS: Record<string, ToolBuilder> = {
  Bash: bash,
  Monitor: monitor,
  Read: readOrList,
  LS: readOrList,
  Edit: edit,
  MultiEdit: multiEdit,
  Write: write,
  NotebookEdit: notebookEdit,
  Grep: search,
  Glob: search,
  WebFetch: webFetch,
  WebSearch: webSearch,
  Agent: subagent,
  Task: subagent,
  TodoWrite: todoWrite,
  [APP_PLAN_TOOL]: appPlan,
  TaskCreate: taskCreate,
  TaskUpdate: taskUpdate,
  Skill: skill,
  SendMessage: sendMessage,
  AskUserQuestion: askUserQuestion,
  ExitPlanMode: exitPlanMode,
  [APP_WRAP_UP_TOOL]: wrapUp,
  SubagentHandback: handback,
  StructuredOutput: handback,
};

/**
 * Title and arguments of a tool call, in the Claude Code style: "Bash(npm test)". Also used by the permission requests
 * (server/permissions/).
 */
export function toolView(name: string, input: Rec, cwd?: string): ToolView {
  const call = describeCall(name, input, cwd);
  const builder = pick(BUILDERS, name) ?? (name.startsWith('mcp__') ? mcpTool : genericTool);
  return builder(call);
}
