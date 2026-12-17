// Patterns that tell what a user line of a transcript really is.

/** An interruption written by Claude Code when the user stops a turn. */
export const INTERRUPTED = /^\[Request interrupted by user/;

/** Text of a tool_result error that means the user rejected the tool call. */
export const REJECTED = /doesn't want to proceed|tool use was rejected|user rejected/i;

/** "System" messages recorded as user (local commands, reminders, bash output...). */
export const SYSTEM_TAG =
  /^<(local-command-[\w-]+|command-stdout|command-stderr|system-reminder|bash-[\w-]+|user-memory-input|user-prompt-submit-hook|persisted-output)\b/;

/** Slash commands that are not work instructions. */
export const LOCAL_COMMANDS = new Set([
  '/clear',
  '/compact',
  '/model',
  '/cost',
  '/usage',
  '/status',
  '/config',
  '/login',
  '/logout',
  '/exit',
  '/quit',
  '/resume',
  '/context',
  '/mcp',
  '/help',
  '/permissions',
  '/memory',
  '/doctor',
  '/theme',
  '/vim',
  '/terminal-setup',
  '/rename',
  '/agents',
  '/hooks',
  '/ide',
  '/statusline',
  '/output-style',
  '/add-dir',
  '/plugin',
  '/rewind',
  '/export',
  '/release-notes',
  '/upgrade',
]);
