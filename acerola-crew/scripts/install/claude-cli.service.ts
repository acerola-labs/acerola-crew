// Running the Claude Code CLI (injectable: the tests never call the real one).
import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from 'node:child_process';
import { tr } from '../../shared/i18n.module';
import { isDefaultDir } from '../../server/accounts/detect.module';
import { claudeBinFrom, claudeLaunch } from '../../server/claude-bin.util';
import type { ClaudeResult } from './claude-output.util';
import { CLI_TIMEOUT_MS } from './mod-plugins.config';

/** Runs `claude <args>` with the given environment (the CLAUDE_CONFIG_DIR of the account comes in it). */
export type ClaudeRunner = (args: string[], env: NodeJS.ProcessEnv) => ClaudeResult;

/** The explanation of a failure to start the CLI, by the error code. */
const SPAWN_ERROR_MESSAGES: Record<string, (cmd: string, args: string[]) => string> = {
  ENOENT: (cmd) => tr('o comando "{0}" não foi encontrado no PATH', [cmd]),
  ETIMEDOUT: (cmd, args) => tr('"{0} {1}" não terminou em {2} s', [cmd, args.join(' '), CLI_TIMEOUT_MS / 1000]),
};

/** What to tell the user about a failure to start the CLI. */
function spawnErrorMessage(error: NodeJS.ErrnoException, cmd: string, args: string[]): string {
  const code = error.code;
  return code !== undefined && Object.hasOwn(SPAWN_ERROR_MESSAGES, code) ? SPAWN_ERROR_MESSAGES[code](cmd, args) : error.message;
}

/** The real runner. stdin closed: nothing is left waiting for an answer in the terminal. */
export function makeClaudeRunner(cmd = 'claude'): ClaudeRunner {
  return (args, env) => {
    // On Windows, the npm/bun launchers become the real program; an unknown .cmd runs through cmd.exe.
    const launch = claudeLaunch(claudeBinFrom({ ...env, CREW_CLAUDE_BIN: cmd }) ?? cmd, args, env);
    const options: SpawnSyncOptionsWithStringEncoding = {
      env,
      encoding: 'utf8',
      timeout: CLI_TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsVerbatimArguments: launch.verbatim,
    };
    const result = spawnSync(launch.file, launch.args, options);
    if (result.error) {
      const error = spawnErrorMessage(result.error as NodeJS.ErrnoException, cmd, args);
      return { code: null, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error };
    }
    return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
}

/**
 * CLI environment for an account. The default account (~/.claude) runs WITHOUT CLAUDE_CONFIG_DIR, like a bare `claude`:
 * with the variable pointing to ~/.claude, Claude Code would start using ~/.claude/.claude.json instead of
 * ~/.claude.json. And an inherited variable (e.g. running from inside a session of the other account) never leaks.
 */
export function accountEnv(env: NodeJS.ProcessEnv, dir: string, home: string): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...env };
  if (isDefaultDir(dir, home)) delete result.CLAUDE_CONFIG_DIR;
  else result.CLAUDE_CONFIG_DIR = dir;
  return result;
}
