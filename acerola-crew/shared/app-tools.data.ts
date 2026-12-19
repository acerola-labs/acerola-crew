// Names of the tools of the Claude Code app (the Code tab) that the office treats in a special way.

/**
 * Task list of the Claude Code app (Code tab): the same role as TodoWrite, through an MCP tool of the app itself. It sends
 * the whole list (`items`) or only what changed (`advance`, `done`/`start`, positions starting at 1).
 */
export const APP_PLAN_TOOL = 'mcp__ccd_turn__update_plan';

/**
 * Tool of the Claude Code app (Code tab) that builds the end-of-turn box: the summary of what it did and, when the next
 * decision is yours, a question with answer buttons. It does not go through the permission hook (the app approves its own
 * tools), so the question reaches the office through the transcript (see wrapUpReply).
 */
export const APP_WRAP_UP_TOOL = 'mcp__ccd_turn__wrap_up';
