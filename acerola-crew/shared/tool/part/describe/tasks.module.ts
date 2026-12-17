// How the task-list, planning and question tools read in the office.
import type { ActivityDescription } from '../../../activity/part-description.type';
import { APP_PLAN_TOOL, APP_WRAP_UP_TOOL } from '../../../app-tools.data';
import { askQuestions, askRealCount } from '../../../ask-questions.util';
import { make } from '../../../description-make.util';
import { tr } from '../../../i18n.module';
import { cleanText, stringOf } from '../../../text-mask.util';
import type { ToolDescriber } from '../../call.type';
import { describeAs } from '../../table.util';

const MAX_ASK_CHARS = 160;
const MAX_RECAP_CHARS = 300;

/** The task-list text, with a "done/total" detail when the call carries the whole list. */
function describeTaskList(raw: unknown): ActivityDescription {
  const items = Array.isArray(raw) ? raw.filter((task): task is Record<string, unknown> => !!task && typeof task === 'object') : [];
  const done = items.filter((task) => task.status === 'completed').length;
  return make(
    'plan',
    '🗒️',
    tr('Atualizando a lista de tarefas'),
    items.length ? tr('{0}/{1} concluídas', [done, items.length]) : undefined,
  );
}

const describeTodoWrite: ToolDescriber = ({ input }) => describeTaskList(input.todos);

// Only what changed (no `items`): it stays without the detail, because the call does not say how long the list is.
const describeAppPlan: ToolDescriber = ({ input }) => describeTaskList(input.items);

const describeWrapUp: ToolDescriber = ({ input }) => {
  const ask = cleanText(input.ask, MAX_ASK_CHARS);
  if (ask) return make('ask', '❓', tr('Fazendo uma pergunta a você'), ask);
  return make('communicate', '🧾', tr('Resumindo o que fez'), cleanText(input.recap, MAX_RECAP_CHARS) || undefined);
};

const describeTaskCreate: ToolDescriber = ({ input }) =>
  make('plan', '🗒️', tr('Nova tarefa: {0}', [stringOf(input.subject) || tr('sem título')]), stringOf(input.description));

/** Icon and text of a task update, by the status it sets. */
const TASK_UPDATES: Record<string, (taskId: string) => [string, string]> = {
  completed: (taskId) => ['✅', tr('Concluiu a tarefa #{0}', [taskId])],
  in_progress: (taskId) => ['🗒️', tr('Começou a tarefa #{0}', [taskId])],
};

const describeTaskUpdate: ToolDescriber = ({ input }) => {
  const status = stringOf(input.status);
  const taskId = stringOf(input.taskId);
  const [icon, text] = Object.hasOwn(TASK_UPDATES, status)
    ? TASK_UPDATES[status](taskId)
    : ['🗒️', tr('Atualizando a tarefa #{0}', [taskId])];
  return make('plan', icon, text);
};

const describeTaskReview: ToolDescriber = () => make('plan', '🗒️', tr('Revisando as tarefas'));

const describeEnterPlanMode: ToolDescriber = () => make('plan', '🧭', tr('Entrando no modo de planejamento'));

const describeExitPlanMode: ToolDescriber = () => make('plan', '🧭', tr('Apresentando o plano'));

const describeAskUserQuestion: ToolDescriber = ({ input }) => {
  const raw = Array.isArray(input.questions) ? (input.questions as Array<Record<string, unknown>>) : [];
  const questions = askQuestions(raw);
  // What was left out counts: without this, a question with five parts did not show in full and the office refused to
  // answer without saying why.
  const hidden = Math.max(0, askRealCount(raw) - questions.length);
  return {
    ...make('ask', '❓', tr('Fazendo uma pergunta a você'), raw[0] ? stringOf(raw[0].question) : undefined),
    ...(questions.length ? { questions } : {}),
    ...(hidden ? { questionsHidden: hidden } : {}),
  };
};

/** Describers of the task, planning and question tools, by tool name. */
export const TASK_TOOLS: Record<string, ToolDescriber> = {
  TodoWrite: describeTodoWrite,
  [APP_PLAN_TOOL]: describeAppPlan,
  [APP_WRAP_UP_TOOL]: describeWrapUp,
  TaskCreate: describeTaskCreate,
  TaskUpdate: describeTaskUpdate,
  ...describeAs(['TaskList', 'TaskGet'], describeTaskReview),
  EnterPlanMode: describeEnterPlanMode,
  ExitPlanMode: describeExitPlanMode,
  AskUserQuestion: describeAskUserQuestion,
};
