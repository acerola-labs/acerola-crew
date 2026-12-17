// Shell aliases that launch Claude Code or Codex: the shortcut of each account comes from them.
// Privacy: ONLY the `alias X='... claude ...'` lines are read from the shell files.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expandHome } from './dirs.util';

const RC_FILES = ['.zshrc', '.bashrc', '.zprofile', '.bash_profile'];

/** A shell alias that launches the tool, with the account folder it points to (if any). */
export interface ClaudeAlias {
  /** Alias name, as typed in the shell (e.g. "d"). */
  name: string;
  /**
   * Absolute folder from the alias variable (CLAUDE_CONFIG_DIR; in Codex, CODEX_HOME); absent = default account
   * ($HOME/.claude; in Codex, its default folder).
   */
  configDir?: string;
}

const ALIAS_RE = /^\s*alias\s+([A-Za-z0-9_][A-Za-z0-9_.-]*)=(?:'([^']*)'|"((?:[^"\\]|\\.)*)")\s*(?:#.*)?$/;
/** What identifies the alias of each tool: the command invoked and the variable with the account folder. */
const ALIAS_TOOLS: Record<'claude' | 'codex', { invokes: RegExp; dir: RegExp }> = {
  claude: {
    invokes: /(?:^|[\s;&|(])(?:[\w.~/-]*\/)?claude(?=$|[\s;&|)])/,
    dir: /\bCLAUDE_CONFIG_DIR=(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/,
  },
  codex: {
    invokes: /(?:^|[\s;&|(])(?:[\w.~/-]*\/)?codex(?=$|[\s;&|)])/,
    dir: /\bCODEX_HOME=(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/,
  },
};

/**
 * Extracts the shell aliases that invoke the tool (`claude` or `codex`), with the account folder
 * (CLAUDE_CONFIG_DIR or CODEX_HOME). Considers ONLY `alias NAME='...'` lines (or with double quotes);
 * any other line is ignored.
 */
export function parseToolAliases(text: string, home: string, tool: 'claude' | 'codex'): ClaudeAlias[] {
  const { invokes, dir: dirRe } = ALIAS_TOOLS[tool];
  const out: ClaudeAlias[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = ALIAS_RE.exec(line);
    if (!match) continue;
    const body = match[2] ?? match[3]?.replace(/\\(.)/g, '$1') ?? '';
    if (!invokes.test(body)) continue;
    const dir = dirRe.exec(body);
    const raw = dir ? (dir[1] ?? dir[2] ?? dir[3]) : undefined;
    out.push(raw ? { name: match[1], configDir: expandHome(raw, home) } : { name: match[1] });
  }
  return out;
}

/** Aliases of the shell that invoke `claude` (see parseToolAliases). */
export function parseClaudeAliases(text: string, home: string): ClaudeAlias[] {
  return parseToolAliases(text, home, 'claude');
}

/** Reads the aliases of the tool (default: `claude`) from the user's shell startup files. */
export function readShellAliases(home: string, tool: 'claude' | 'codex' = 'claude'): ClaudeAlias[] {
  const out: ClaudeAlias[] = [];
  for (const rcFile of RC_FILES) {
    try {
      out.push(...parseToolAliases(readFileSync(join(home, rcFile), 'utf8'), home, tool));
    } catch {
      // missing or unreadable file
    }
  }
  return out;
}

/**
 * Picks the shortcut of each account: the shortest alias (up to 3 characters); tie = the first one declared. An alias without
 * a folder belongs to the default account (`defaultDir`; default $HOME/.claude).
 */
export function shortcutsByDir(aliases: ClaudeAlias[], home: string, defaultDir: string = resolve(home, '.claude')): Map<string, string> {
  const best = new Map<string, string>();
  for (const shellAlias of aliases) {
    if (shellAlias.name.length > 3) continue;
    const dir = shellAlias.configDir ?? defaultDir;
    const cur = best.get(dir);
    if (cur === undefined || shellAlias.name.length < cur.length) best.set(dir, shellAlias.name);
  }
  return new Map([...best].map(([dir, name]) => [dir, name.toUpperCase()]));
}
