// Messages sent through the office (POST /api/messages): what the server, the demo and the page have in common.
// Pure code: no Node or DOM APIs.
import { maskedCut, type ActivityDescription } from './activity/activity.module';
import { tr } from './i18n.module';
import type { SessionCommand } from './types.type';

/** Maximum size of a message (characters). */
export const MESSAGE_MAX = 20_000;
/** `Activity.tool` of the "Message through Crew" activity (not an agent tool: it is its text arriving). */
export const MESSAGE_TOOL = 'CrewMessage';
/** Activity detail: the start of the text, masked and cut (the whole text goes only to the session). */
const DETAIL_MAX = 300;

/**
 * The "Message through Crew" activity of a message delivered to the session (it entered the session or its queue: it
 * does not mean the agent has read it yet).
 */
export function describeMessage(text: string): ActivityDescription & { tool: string } {
  const detail = maskedCut(text, DETAIL_MAX);
  return { kind: 'communicate', icon: '✉️', text: tr('Mensagem pelo Crew'), tool: MESSAGE_TOOL, ...(detail ? { detail } : {}) };
}

/** A slash command: the name without the slash and what came after it. */
export interface SlashCommand {
  command: string;
  args: string;
}

/**
 * A message that is a slash command (`/compact`, `/model opus`), read the way the crew-mensagens plugin reads it
 * (mod/crew-mensagens/hooks/register.ts, parseCommand): the slash is the first character, the name goes up to the first
 * space and the rest are the arguments.
 */
export function slashCommandOf(text: string): SlashCommand | undefined {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return undefined;
  return { command: match[1] ?? '', args: (match[2] ?? '').trim() };
}

// Claude Code commands that answer with a panel drawn in the session terminal (a menu, a picker, a dialog). The plugin
// only receives the text output of a command: sent through the office, the panel would stay open in a terminal nobody is
// looking at, until someone closes it there. The list is what Claude Code ships with; a panel command it does not know
// goes through (and opens in the terminal).
/**
 * Always open a panel (a menu, a picker, a setup or login wizard). Reviewed against the list of native Claude Code 2.1.296
 * commands, by what each description says: the API gives the name, the description and the origin of each command, but
 * not whether it draws a panel. The old names (settings, allowed-tools, checkpoint) stay.
 */
const PANEL_ALWAYS = new Set([
  'artifacts',
  'bug',
  'checkpoint',
  'chrome',
  'config',
  'settings',
  'extra-usage',
  'feedback',
  'help',
  'hooks',
  'ide',
  'install-github-app',
  'install-slack-app',
  'login',
  'logout',
  'memory',
  'mobile',
  'passes',
  'permissions',
  'allowed-tools',
  'powerup',
  'privacy-settings',
  'pro-trial-expired',
  'rate-limit-options',
  'remote-control',
  'remote-env',
  'rewind',
  'sandbox',
  'setup-bedrock',
  'setup-vertex',
  'skills',
  'status',
  'tasks',
  'theme',
  'upgrade',
  'usage',
  'usage-credits',
  'web-setup',
]);
/** Open a panel only without arguments (`/model` opens the picker; `/model opus` switches directly). */
const PANEL_WITHOUT_ARGS = new Set(['add-dir', 'effort', 'export', 'mcp', 'model', 'output-style', 'plugin', 'resume', 'continue']);

/**
 * Why this slash command does not go through the office (undefined = it goes): it would open a panel in the session
 * terminal. Plain text and commands that answer with text (or that the list does not know) go through. `source` is the
 * origin of the command in the session, when known (the list the plugin sends): only Claude Code built-ins open these
 * panels, and a plugin, user or MCP server command with the same name goes through.
 */
export function panelCommandReason(text: string, source?: SessionCommand['source']): string | undefined {
  const slash = slashCommandOf(text);
  if (!slash || (source !== undefined && source !== 'builtin')) return undefined;
  const name = slash.command.toLowerCase();
  if (PANEL_ALWAYS.has(name))
    return tr('/{0} abre um painel no terminal da sessão, que o escritório não mostra: rode esse comando no Claude Code', [name]);
  if (PANEL_WITHOUT_ARGS.has(name) && !slash.args) {
    return tr(
      '/{0} sem argumento abre um painel no terminal da sessão, que o escritório não mostra: mande com o argumento (ex.: /model opus) ou rode no Claude Code',
      [name],
    );
  }
  return undefined;
}

// ---------------------------------------------------------------- files cited with `@`

/** How many files the `@` menu receives per search. */
export const FILE_MATCHES_MAX = 50;

const foldPath = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The letters of `query` appear in `text`, in that order (fuzzy search: "cmpts" matches "composer.ts"). */
function subsequence(text: string, query: string): boolean {
  let matched = 0;
  for (let k = 0; k < text.length && matched < query.length; k++) if (text[k] === query[matched]) matched++;
  return matched === query.length;
}

/** Rank of a folded path for a folded query (lower is better; -1 = no match). With no query, shallower paths rank first. */
function rankOf(path: string, query: string): number {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!query) return path.split('/').length;
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  if (path.includes(query)) return 2;
  return subsequence(path, query) ? 3 : -1;
}

/**
 * The files that match what was typed after the `@`, ignoring case and accents, from best to worst: the file name starts
 * with it; the name contains it; the path contains it; its letters appear in the path in that order. On a tie, the
 * shorter path and then alphabetical order. With nothing typed, the shallowest ones.
 */
export function rankFiles(files: readonly string[], query: string, limit = FILE_MATCHES_MAX): string[] {
  const folded = foldPath(query);
  const scored: Array<{ path: string; rank: number }> = [];
  for (const path of files) {
    const rank = rankOf(foldPath(path), folded);
    if (rank >= 0) scored.push({ path, rank });
  }
  scored.sort(
    (first, second) =>
      first.rank - second.rank ||
      first.path.length - second.path.length ||
      (first.path < second.path ? -1 : first.path > second.path ? 1 : 0),
  );
  return scored.slice(0, limit).map((entry) => entry.path);
}
