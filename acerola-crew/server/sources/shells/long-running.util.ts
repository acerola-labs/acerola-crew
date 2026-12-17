// Which background commands the agent does not wait for: dev servers, watchers and the like.

/** Only background Bash older than this (dev server, watch): the agent does not wait for them, it becomes idle. */
export const SHELL_LONG_RUNNING_MS = 10 * 60_000;

/** Dev servers, watchers and the like: they do not end on their own, so nobody waits for them. */
const LONG_RUNNING_COMMAND =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|watch|preview)\b|vite(?!\s+build)\b|next\s+(?:dev|start)\b|nuxt\s+(?:dev|preview)\b|nodemon\b|tsx\s+watch\b|webpack\s+serve\b|ng\s+serve\b|http-server\b|live-server\b|(?:python3?\s+-m\s+)?http\.server\b|(?:uvicorn|gunicorn|flask\s+run|rails\s+s(?:erver)?|php\s+artisan\s+serve|manage\.py\s+runserver)\b|docker(?:-|\s+)compose\s+up(?![^|;&]*\s-d\b)|tail\s+-f\b)|--watch\b/;

/** True if the command is a long-running one (dev server, watcher) that the agent does not wait for. */
export function isLongRunningCommand(command: string | undefined): boolean {
  return !!command && LONG_RUNNING_COMMAND.test(command);
}
