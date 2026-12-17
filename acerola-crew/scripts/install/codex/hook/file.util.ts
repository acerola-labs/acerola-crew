// The files and folders the Codex installer touches besides hooks.json: the config the hook reads (port and wait) and the
// Codex folders to install into.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isClaudeDir } from '../../../../server/accounts/detect.module';
import { discoverCodexDirs } from '../../../../server/sources/codex/accounts.util';
import { CONFIG_NAME } from './hook.config';
import { asRecord } from '../../json-record.util';

/** The configuration written for the hook, in ~/.crew. */
export interface HookConfig {
  port: number;
  permissionTimeoutS: number;
}

/** What the status uses from the /api/health of Crew. */
export interface Health {
  permissions?: boolean;
  messages?: boolean;
  codexEvents?: boolean;
}

/** Path of the hook configuration file. */
export function configPath(home: string): string {
  return join(home, '.crew', CONFIG_NAME);
}

/** The configuration written for the hook (undefined = it does not exist or is unreadable). */
export function readHookConfig(home: string): Partial<HookConfig> | undefined {
  try {
    const json = asRecord(JSON.parse(readFileSync(configPath(home), 'utf8')));
    if (!json) return undefined;
    const config: Partial<HookConfig> = {};
    if (typeof json.port === 'number') config.port = json.port;
    if (typeof json.permissionTimeoutS === 'number') config.permissionTimeoutS = json.permissionTimeoutS;
    return config;
  } catch {
    return undefined;
  }
}

/** Writes the hook configuration if it changed. Returns true if it wrote. */
export function writeHookConfig(home: string, config: HookConfig): boolean {
  const current = readHookConfig(home);
  if (current?.port === config.port && current.permissionTimeoutS === config.permissionTimeoutS) return false;
  mkdirSync(join(home, '.crew'), { recursive: true });
  writeFileSync(configPath(home), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o644 });
  return true;
}

/**
 * Codex folders: the SAME ones the server follows (discoverCodexDirs of the Codex source: CREW_CODEX_DIRS, which replaces
 * everything, or CODEX_HOME and the ~/.codex* folders that look like Codex; ~/.codex first). A Claude Code folder listed
 * by mistake is left out (`refused`).
 */
export function discoverCodexHomes(env: NodeJS.ProcessEnv, home: string): { dirs: string[]; refused: string[] } {
  const dirs: string[] = [];
  const refused: string[] = [];
  for (const dir of discoverCodexDirs(env, home)) (isClaudeDir(dir) ? refused : dirs).push(dir);
  return { dirs, refused };
}
