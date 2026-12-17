// Task list of a transcript: operations that change it and the parsing of the todo/plan inputs.
import type { TaskItem, TaskStatus } from '../../../shared/types.type';
import { maskedCut } from '../../../shared/activity/activity.module';
import { str } from './values.util';

/** Operation that changes a transcript's task list. */
export type TaskOp =
  | { op: 'replace'; tasks: TaskItem[] }
  | { op: 'create'; id: string; title: string; activeForm?: string }
  | { op: 'update'; id: string; status?: TaskStatus | 'deleted'; title?: string; activeForm?: string }
  | { op: 'rename'; from: string; to: string }
  /** Completes the step in progress and starts the next pending one (the Claude Code app's `advance`). */
  | { op: 'advance' }
  /** Completes and starts steps by POSITION, from 1 (the Claude Code app's `done`/`start`). */
  | { op: 'mark'; done?: number[]; start?: number }
  /** Closes the step in progress (the turn is over and the app closes the list together with the end-of-turn box). */
  | { op: 'finish' };

/** Valid statuses of a task as the transcripts write them. */
export const TASK_STATUSES = new Set<string>(['pending', 'in_progress', 'completed']);

const MAX_TASKS = 64;

type TaskOpHandlers = { [K in TaskOp['op']]: (tasks: TaskItem[], operation: Extract<TaskOp, { op: K }>) => TaskItem[] };

function copyTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.map((task) => ({ ...task }));
}

function createTask(tasks: TaskItem[], operation: Extract<TaskOp, { op: 'create' }>): TaskItem[] {
  const task: TaskItem = { id: operation.id, title: operation.title, status: 'pending' };
  if (operation.activeForm) task.activeForm = operation.activeForm;
  return [...tasks.filter((x) => x.id !== operation.id), task];
}

function updateTask(tasks: TaskItem[], operation: Extract<TaskOp, { op: 'update' }>): TaskItem[] {
  const status = operation.status;
  if (status === 'deleted') return tasks.filter((task) => task.id !== operation.id);
  if (!tasks.some((task) => task.id === operation.id)) return tasks;
  return tasks.map((task) => {
    if (task.id !== operation.id) return task;
    const next: TaskItem = { ...task };
    if (status) next.status = status;
    if (operation.title) next.title = operation.title;
    if (operation.activeForm) next.activeForm = operation.activeForm;
    return next;
  });
}

function advanceTasks(tasks: TaskItem[]): TaskItem[] {
  const next = copyTasks(tasks);
  for (const task of next) if (task.status === 'in_progress') task.status = 'completed';
  const pending = next.find((task) => task.status === 'pending');
  if (pending) pending.status = 'in_progress';
  return next;
}

// Applies only what the call asked for: the one that starts came from `done` in the same call (the app keeps one in progress).
function markTasks(tasks: TaskItem[], operation: Extract<TaskOp, { op: 'mark' }>): TaskItem[] {
  const next = copyTasks(tasks);
  for (const i of operation.done ?? []) {
    const task = next[i - 1];
    if (task) task.status = 'completed';
  }
  if (operation.start !== undefined) {
    const task = next[operation.start - 1];
    if (task) task.status = 'in_progress';
  }
  return next;
}

// Only what was in progress: a step that has not started yet stays pending.
function finishTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.map((task) => (task.status === 'in_progress' ? { ...task, status: 'completed' as TaskStatus } : task));
}

const TASK_OP_HANDLERS: TaskOpHandlers = {
  replace: (_tasks, operation) => copyTasks(operation.tasks),
  create: createTask,
  update: updateTask,
  rename: (tasks, operation) => tasks.map((task) => (task.id === operation.from ? { ...task, id: operation.to } : task)),
  advance: advanceTasks,
  mark: markTasks,
  finish: finishTasks,
};

/** Applies a task operation to a task list and returns the new list. */
export function applyTaskOp(tasks: TaskItem[], operation: TaskOp): TaskItem[] {
  const handler = TASK_OP_HANDLERS[operation.op] as (list: TaskItem[], op: TaskOp) => TaskItem[];
  return handler(tasks, operation);
}

/** Converts the todo list of a tool input (TodoWrite or the app's plan) into tasks; invalid entries are skipped. */
export function todosToTasks(raw: unknown): TaskItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TaskItem[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const entry = item as Record<string, unknown>;
    const title = str(entry.content) ?? str(entry.subject) ?? str(entry.title);
    if (!title) return;
    const status = typeof entry.status === 'string' && TASK_STATUSES.has(entry.status) ? (entry.status as TaskStatus) : 'pending';
    const task: TaskItem = { id: str(entry.id) ?? String(i + 1), title: maskedCut(title, 120), status };
    const activeForm = str(entry.activeForm);
    if (activeForm) task.activeForm = maskedCut(activeForm, 120);
    out.push(task);
  });
  return out;
}

/** Position of a step in the app's calls (from 1); anything else is ignored. */
export function position(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_TASKS ? value : undefined;
}

/** Distinct valid positions of a list of steps, in order of appearance. */
export function positions(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const value of raw.slice(0, MAX_TASKS)) {
    const parsed = position(value);
    if (parsed !== undefined) out.add(parsed);
  }
  return [...out];
}
