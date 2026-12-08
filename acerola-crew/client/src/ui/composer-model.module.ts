// Message composer (ui/composer.component.ts), pure part tested in ui/composer-model.module.test.ts: when the box shows
// up (and why not), what the Enter key does, the slash command menu and the `@` file mention menu (when they open,
// what they list and what each key does in them). The send status line and the delivery polling pace live in
// ui/composer-send.module.ts and are reexported from here.
// On Codex the message enters the session queue (`codex queue`) and becomes a prompt when the session goes idle:
// "Delivered" says so; with nobody to deliver (on Docker, the host helper), the hint is the `npm run codex:bridge` one.
import { MESSAGE_MAX, panelCommandReason } from '../../../shared/messages.module';
import type { AgentInfo, Provider, SessionCommand } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';

export * from './composer-send.module';

/** Hint for whoever has the feature on, but whose agent session has no plugin connected. */
export const PLUGIN_HINT = tr('Para mandar mensagens daqui: npm run mod:install (plugin crew-mensagens)');
/** The same hint for a Codex agent without a deliverer (in Node mode the server itself delivers). */
export const CODEX_BRIDGE_HINT = tr(
  'Para mandar mensagens ao Codex: com o Crew no Docker, deixe npm run codex:bridge rodando; no modo Node funciona sozinho',
);

/**
 * - ready: it can send (main agent with the plugin connected, feature on, local page);
 * - hint: feature on and main agent present, but the session has no plugin (`text` says how to install it);
 * - off: it cannot (`text` says why). The drawer hides the box; the terminal shows the reason in its place.
 */
export type ComposerMode = { kind: 'ready' } | { kind: 'hint'; text: string } | { kind: 'off'; text: string };

/** What the page knows about the environment the composer runs in. */
export interface ComposerEnv {
  /** Feature on at the server (OfficeSnapshot.meta.messages; with ?mock=1, always). */
  enabled: boolean;
  /** Page opened by the computer itself (the server only accepts messages that way). */
  local: boolean;
  /** Timelapse: the office shown is the one of the replayed moment. */
  replaying: boolean;
}

/** One rule that may turn the composer off: it returns the reason, or undefined when it does not apply. */
type OffRule = (agent: AgentInfo | undefined, env: ComposerEnv) => string | undefined;

const isCodex = (agent: AgentInfo | undefined): boolean => agent?.provider === 'codex';

/** Rules in priority order: the first one that gives a reason turns the composer off. */
const OFF_RULES: readonly OffRule[] = [
  (_agent, env) => (env.replaying ? tr('Sem mensagens no timelapse: o escritório mostrado é o de outro momento') : undefined),
  (agent) => (agent?.kind === 'sub' ? tr('Subagentes não recebem mensagens: escreva para o agente principal') : undefined),
  (agent) => (!agent || agent.status === 'offline' || agent.status === 'done' ? tr('Sessão encerrada') : undefined),
  (agent, env) =>
    env.enabled ? undefined : isCodex(agent) ? tr('Para responder, use o Codex') : tr('Para responder, use o terminal do Claude Code'),
  (_agent, env) => (env.local ? undefined : tr('Para mandar mensagens por aqui, abra o Crew por http://localhost (ou 127.0.0.1)')),
];

/** Whether the composer is ready, only shows a hint, or is off for the given agent and environment. */
export function composerMode(agent: AgentInfo | undefined, env: ComposerEnv): ComposerMode {
  for (const rule of OFF_RULES) {
    const reason = rule(agent, env);
    if (reason !== undefined) return { kind: 'off', text: reason };
  }
  if (agent && !agent.canMessage) return { kind: 'hint', text: isCodex(agent) ? CODEX_BRIDGE_HINT : PLUGIN_HINT };
  return { kind: 'ready' };
}

/** Tip under the box (drawer): how the message enters the session. */
export function composerTip(provider: Provider = 'claude'): string {
  return provider === 'codex'
    ? tr(
        'Entra na fila da sessão e vira o próximo prompt quando o Codex terminar o que está fazendo. Enter manda; Shift+Enter quebra a linha.',
      )
    : tr('Entra na sessão como se você tivesse digitado. Enter manda; Shift+Enter quebra a linha.');
}

/** Attachments tip (saved on the session computer; the message carries the paths). */
export const ATTACH_TIP = tr('Cole ou arraste imagens e arquivos para anexar.');

/** What leaves the box: the text as typed, without the trailing spaces and blank lines. */
export function messageText(raw: string): string {
  return raw.replace(/\s+$/, '');
}

/** It can be sent: there is text (or, without text, at least one attachment) and it fits the limit. */
export function canSend(raw: string, attachments = 0): boolean {
  const text = messageText(raw);
  return (text.trim().length > 0 || attachments > 0) && text.length <= MESSAGE_MAX;
}

/** Attachments per message (the same limit as the server: spawn/attachments.ts). */
export const MESSAGE_FILES_MAX = 5;
/** Size limit of each attachment in bytes (the same limit as the server: spawn/attachments.ts). */
export const MESSAGE_FILE_MAX_BYTES = 15 * 1024 * 1024;

/** Outcome of choosing which pasted or dropped files become attachments. */
interface AcceptedFiles<T> {
  accepted: T[];
  problem?: string;
}

/**
 * Which of the pasted or dropped files enter as attachments, with `have` already in the box: empty and oversized ones
 * are left out, and the list stops at the per-message limit. `problem` gives the first reason some were left out.
 */
export function acceptFiles<T extends { name: string; size: number }>(files: readonly T[], have: number): AcceptedFiles<T> {
  const accepted: T[] = [];
  let problem: string | undefined;
  for (const file of files) {
    if (!file.size) continue;
    if (file.size > MESSAGE_FILE_MAX_BYTES) problem ??= tr('{0} passa de {1} MB.', [file.name, MESSAGE_FILE_MAX_BYTES / 1024 / 1024]);
    else if (have + accepted.length >= MESSAGE_FILES_MAX) problem ??= tr('No máximo {0} anexos por mensagem.', [MESSAGE_FILES_MAX]);
    else accepted.push(file);
  }
  return problem ? { accepted, problem } : { accepted };
}

/** Label of a non-image attachment, in place of the thumbnail: the extension (up to 4 letters) or "ARQ". */
export function fileBadge(name: string): string {
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(dot + 1) : '').slice(0, 4).toUpperCase() || tr('ARQ');
}

/** Enter sends; Shift+Enter (and Alt+Enter) break the line; Enter composing an accent (IME) does not count. */
export function enterSends(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'isComposing'>): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing;
}

// ---------------------------------------------------------------- slash command menu

/**
 * What filters the command menu (undefined = closed): the box starts with `/` and the caret is still in the command
 * name (no space before it). Only the slash = '' (all commands).
 */
export function commandQuery(value: string, caret: number): string | undefined {
  return /^\/(\S*)$/.exec(value.slice(0, caret))?.[1];
}

/** One row of the box menu: a slash command or a project file. */
export interface CommandOption {
  /** The command name (without the slash) or the file path: it is what goes into the box. */
  name: string;
  /** The command description; empty for a file. */
  description: string;
  /** Always opens a panel in the session terminal: the office does not send it (shared/messages.ts). */
  panel: boolean;
  /** Project file (mentioned with `@`), not a command. */
  file?: true;
}

/** Letters needed before a query also matches command descriptions (with fewer, it matches almost everything). */
export const DESCRIPTION_QUERY_MIN = 3;

/** Lowercases and strips accents so matching ignores case and diacritics. */
const fold = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Match groups in display order: names that start with the query, names containing it, descriptions containing it. */
const RANK_PREFIX = 0;
const RANK_NAME = 1;
const RANK_DESCRIPTION = 2;
const RANK_NONE = -1;

/** Where a command ranks for the (already folded) query, or RANK_NONE when it does not match. */
function commandRank(command: SessionCommand, query: string): number {
  const name = fold(command.name);
  const afterColon = name.slice(name.lastIndexOf(':') + 1);
  if (!query || name.startsWith(query) || afterColon.startsWith(query)) return RANK_PREFIX;
  if (name.includes(query)) return RANK_NAME;
  const describedBy = query.length >= DESCRIPTION_QUERY_MIN && fold(command.description).includes(query);
  return describedBy ? RANK_DESCRIPTION : RANK_NONE;
}

/**
 * The commands matching what was typed, ignoring case and accents. First the ones that start that way (in the name or
 * in the part after `:`, as in `plugin:command`), then the ones with the fragment in the name and, last, only in the
 * description (from DESCRIPTION_QUERY_MIN letters on); inside each group, in the order the session lists them.
 */
export function commandOptions(list: readonly SessionCommand[], query: string): CommandOption[] {
  const folded = fold(query);
  const groups: CommandOption[][] = [[], [], []];
  for (const command of list) {
    const rank = commandRank(command, folded);
    if (rank === RANK_NONE) continue;
    groups[rank].push({
      name: command.name,
      description: command.description,
      panel: panelCommandReason(`/${command.name} x`, command.source) !== undefined,
    });
  }
  return groups.flat();
}

/** The chosen command in place of what was typed: `/name ` (what came after the name stays) with the caret after it. */
export function applyCommand(value: string, name: string): { value: string; caret: number } {
  const head = `/${name} `;
  return { value: head + value.replace(/^\/\S*\s*/, ''), caret: head.length };
}

/**
 * The file being mentioned (undefined = none): the `@` at the start of the box or after a space, with the caret still
 * in the path. `start` is where the `@` is. Only the `@` = '' (the shallowest project files).
 */
export function mentionQuery(value: string, caret: number): { query: string; start: number } | undefined {
  const match = /(?:^|\s)@(\S*)$/.exec(value.slice(0, caret));
  return match ? { query: match[1], start: caret - match[1].length - 1 } : undefined;
}

/** The files found, as menu rows. */
export function fileOptions(paths: readonly string[]): CommandOption[] {
  return paths.map((name) => ({ name, description: '', panel: false, file: true }));
}

/** A path as it shows in the menu: the file name and, apart, its folder ('' at the project root). */
export function splitPath(path: string): { name: string; dir: string } {
  const slash = path.lastIndexOf('/');
  return { name: path.slice(slash + 1), dir: slash < 0 ? '' : path.slice(0, slash) };
}

/**
 * The chosen file in place of what was typed after the `@` (from `start` to the caret): `@path `, quoted if the path
 * has a space, as in Claude Code. The space is not repeated if there already was one after the caret.
 */
export function applyMention(value: string, start: number, caret: number, path: string): { value: string; caret: number } {
  const mention = /\s/.test(path) ? `@"${path}"` : `@${path}`;
  const rest = value.slice(caret);
  const spaceFollows = /^\s/.test(rest);
  const head = `${value.slice(0, start)}${mention}${spaceFollows ? '' : ' '}`;
  return { value: head + rest, caret: head.length + (spaceFollows ? 1 : 0) };
}

/** How long to wait for typing to stop before searching files. */
export const FILE_SEARCH_DELAY_MS = 90;
/** How many file searches are kept. */
export const FILE_SEARCH_CACHE = 40;

/** What a key does to the open menu. */
export type MenuAction = 'next' | 'prev' | 'pick' | 'close';

/** Keyboard event fields the menu looks at. */
type MenuKey = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey' | 'isComposing'>;

/** Arrow keys and what they do to the menu once it has an active row. */
const MENU_ARROW_ACTIONS: ReadonlyMap<string, MenuAction> = new Map<string, MenuAction>([
  ['ArrowDown', 'next'],
  ['ArrowUp', 'prev'],
]);

/** What a key does once the menu has an active row (Tab completes, Enter completes unless the name is complete). */
function activeRowAction(event: MenuKey, query: string, active: CommandOption): MenuAction | undefined {
  const arrow = MENU_ARROW_ACTIONS.get(event.key);
  if (arrow) return arrow;
  if (event.key === 'Tab' && !event.shiftKey && !event.altKey) return 'pick';
  return enterSends(event) && active.name !== query ? 'pick' : undefined;
}

/**
 * What a key does to the open menu (undefined = takes the box normal path). Arrows walk, Tab completes, Esc closes.
 * Enter completes the highlighted command; with the name already fully typed, it sends the message.
 */
export function menuAction(event: MenuKey, query: string, active: CommandOption | undefined): MenuAction | undefined {
  if (event.isComposing || event.ctrlKey || event.metaKey) return undefined;
  if (event.key === 'Escape') return 'close';
  return active ? activeRowAction(event, query, active) : undefined;
}

/** The highlighted index after moving `delta` in a list of `count` items (wraps around at the ends). */
export function moveActive(index: number, count: number, delta: number): number {
  return count > 0 ? (index + delta + count) % count : 0;
}

/** A session command list is valid this long on the page; empty (the session has not sent it yet), much less. */
export const COMMANDS_FRESH_MS = 30_000;
/** How long an empty session command list stays valid on the page. */
export const COMMANDS_EMPTY_FRESH_MS = 4_000;
