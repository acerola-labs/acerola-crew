// Environment of a terminal that runs Claude Code.
import type { PtyAccount } from './types.type';

/**
 * Variables that Claude Code puts in the environment of its own tools. If Crew was started from inside a session,
 * the Claude opened here would think it is a child session (and turn the transcript off).
 */
const INHERITED_SESSION_VARS = [
  'CLAUDECODE',
  'AI_AGENT',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SSE_PORT',
];

/** The environment for Claude Code in a terminal: the base without the session variables, pointing at the account's folder. */
export function terminalEnv(base: NodeJS.ProcessEnv, account: PtyAccount): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  for (const name of INHERITED_SESSION_VARS) delete env[name];
  if (account.isDefault) delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = account.dir;
  return env;
}
