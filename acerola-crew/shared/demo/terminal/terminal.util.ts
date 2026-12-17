// Terminal of the demo agents: a fake, deterministic conversation built from the title and the activities of the simulated
// agent (no real data). Pure code.
//
// Each activity becomes one or more entries with ids derived from the activity id: when the server recomputes the list with
// new activities, the old ones keep the same ids (and only the new ones are sent). The made-up content (thoughts, command
// outputs, code snippets) comes from a hash of the id and only depends on the activity itself and on fixed agent data: the
// history slides (it keeps only the last activities) without changing what was already shown.
//
// Codex agents get the conversation in Codex's way: shell commands (also to read and search: sed, rg), edits through
// apply_patch (the whole patch, with the "Success. Updated the following files" answer), update_plan, web_search and
// spawn_agent.
import type { Activity, AgentInfo, TerminalEntry } from '../../types.type';
import { SHELL_DONE_TOOL, SHELL_WAIT_TOOL } from '../../activity/activity.module';
import { hash32 } from '../../hash.util';
import { MESSAGE_TOOL } from '../../messages.module';
import { tr } from '../../i18n.module';
import { TOOL_BY_KIND } from './content.data';
import type { EntryBuilder, EntryInput, TerminalContext } from './context.type';
import { pushToolCall } from './calls.util';
import { KIND_BUILDERS } from './kinds.util';
import { afterColon, poolFor } from './seed.util';

/** A finished background task: a system line with the exit code. */
const buildShellDone: EntryBuilder = ({ activity, out, detail }) => {
  // The activity label comes cut (<= 46 characters): the command (detail) says more.
  const took = /\(([^)]+)\)$/.exec(activity.text)?.[1];
  const label = detail ? `${detail.split('\n')[0]}${took ? ` (${took})` : ''}` : afterColon(activity.text);
  const failed = activity.error === true;
  out.push({
    kind: 'system',
    id: `${activity.id}:s`,
    at: activity.at,
    text: failed ? tr('Tarefa em segundo plano falhou: {0}', [label]) : tr('Tarefa em segundo plano concluída: {0}', [label]),
    level: failed ? 'warn' : 'info',
    detail: failed ? 'exit code 1' : 'exit code 0',
  });
  return true;
};

/** The "waiting for the shell" balloon: the agent says it left something running. */
const buildShellWait: EntryBuilder = ({ activity, out, detail }) => {
  const what = detail ? `\`${detail.split('\n')[0]}\`` : `**${afterColon(activity.text)}**`;
  out.push({
    kind: 'assistant',
    id: `${activity.id}:a`,
    at: activity.at,
    text: tr('Deixei rodando em segundo plano: {0}. Volto assim que terminar.', [what]),
  });
  return true;
};

/** A message sent through the office: it enters the conversation as a prompt of yours. */
const buildMessage: EntryBuilder = ({ activity, out, detail }) => {
  out.push({ kind: 'user', id: `${activity.id}:u`, at: activity.at, text: detail ?? activity.text });
  return true;
};

/** Activities that are not agent tools (synthetic ones), recognized by their tool marker. */
const SYNTHETIC_TOOL_BUILDERS: Record<string, EntryBuilder> = {
  [SHELL_DONE_TOOL]: buildShellDone,
  [SHELL_WAIT_TOOL]: buildShellWait,
  [MESSAGE_TOOL]: buildMessage,
};

/** The builder of an activity: by its synthetic tool marker first, then by its kind. */
function builderFor(activity: Activity): EntryBuilder | undefined {
  const tool = activity.tool;
  if (tool !== undefined && Object.hasOwn(SYNTHETIC_TOOL_BUILDERS, tool)) return SYNTHETIC_TOOL_BUILDERS[tool];
  return KIND_BUILDERS[activity.kind];
}

/** Any other activity: a generic tool with the detail as its argument. */
function pushGenericTool({ activity, out, detail }: EntryInput): void {
  const tool = activity.tool ?? TOOL_BY_KIND[activity.kind] ?? tr('Ferramenta');
  pushToolCall({ out, activity, tool, title: detail ? `${tool}(${detail.split('\n')[0]})` : tool, result: tr('✓ Concluído') });
}

/** Turns one activity into terminal entries. */
function entriesFor(activity: Activity, index: number, ctx: TerminalContext, out: TerminalEntry[]): void {
  const input: EntryInput = { activity, index, ctx, out, seed: hash32(activity.id), detail: activity.detail?.trim() };
  if (!builderFor(activity)?.(input)) pushGenericTool(input);
}

/** Fake conversation of the demo agent (oldest to newest). */
export function demoTerminalEntries(agent: AgentInfo, history: Activity[]): TerminalEntry[] {
  const slash = agent.roomId.indexOf('/');
  const root = slash >= 0 ? agent.roomId.slice(slash).replace(/\/+$/, '') : '';
  const project = root.replace(/^.*\//, '') || 'projeto';
  const ctx: TerminalContext = { agent, history, root, project, pool: poolFor(project), codex: agent.provider === 'codex' };
  const out: TerminalEntry[] = [];
  // With no activity yet, the title (the task) opens the conversation. After that, the prompts come from the activities
  // themselves: an id tied to the history would change when it slides and reappear at the end.
  if (!history.length && agent.title)
    out.push({ kind: 'user', id: `${agent.id}:titulo:${hash32(agent.title).toString(36)}`, at: agent.startedAt, text: agent.title });
  history.forEach((activity, index) => entriesFor(activity, index, ctx, out));
  return out;
}
