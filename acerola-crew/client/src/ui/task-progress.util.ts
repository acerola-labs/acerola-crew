// Progress of the task lists of agents: how many are done, running and in total. Pure functions (no DOM), tested in
// ui/model.module.test.ts.
import type { AgentInfo, TaskItem } from '../../../shared/types.type';

/** Counts of a task list. */
export interface TaskProgress {
  completed: number;
  inProgress: number;
  total: number;
}

/** Counts the tasks of one list by status. */
export function taskProgress(tasks: readonly Pick<TaskItem, 'status'>[]): TaskProgress {
  const progress: TaskProgress = { completed: 0, inProgress: 0, total: tasks.length };
  for (const task of tasks) {
    if (task.status === 'completed') progress.completed++;
    else if (task.status === 'in_progress') progress.inProgress++;
  }
  return progress;
}

/** Sums the tasks of several agents (aggregate progress of a room). */
export function aggregateTasks(agents: readonly Pick<AgentInfo, 'tasks'>[]): TaskProgress {
  return taskProgress(agents.flatMap((agent) => agent.tasks));
}
