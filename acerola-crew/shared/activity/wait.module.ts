// Why an agent is waiting for you, in words: the Codex approval kinds and the Claude Code session registry's `waitingFor`.
import { tr } from '../i18n.module';
import { truncate } from '../text-mask.util';

/** Codex tools that run a command in the shell (hook, parallel channel and demo). */
const CODEX_COMMAND_TOOLS = new Set(['Bash', 'exec_command', 'shell', 'shell_command', 'local_shell', 'container.exec']);

/** Longest raw `waitingFor` shown when it is not recognized. */
const MAX_RAW_WAITING_CHARS = 40;

/**
 * What an approval request of Codex waits for, by kind: a command, a file edit (apply_patch) or, for network access and the
 * rest (MCP, request_permissions...), the "approve a permission" that Claude Code already uses.
 */
export function codexApprovalReason(tool: string, network = false): string {
  if (tool === 'apply_patch') return tr('aprovar uma edição');
  if (CODEX_COMMAND_TOOLS.has(tool) && !network) return tr('aprovar um comando');
  return tr('aprovar uma permissão');
}

/** The `waitingFor` values the Claude Code session registry writes, in the words of the office. */
const WAITING_FOR_TEXT: Record<string, () => string> = {
  'input needed': () => tr('responder uma pergunta'),
  'worker request': () => tr('aprovar o pedido de um worker'),
  'sandbox request': () => tr('aprovar acesso do sandbox'),
  'dialog open': () => tr('fechar um diálogo aberto'),
};

/** Patterns for the `waitingFor` values that are not exact, tried in order. */
const WAITING_FOR_PATTERNS: ReadonlyArray<[RegExp, () => string]> = [
  [/permission|approve|allow/, () => tr('aprovar uma permissão')],
  [/trust/, () => tr('confiar nesta pasta')],
];

/** Translates the `waitingFor` of the Claude Code session registry. */
export function describeWaitingFor(raw: string | undefined): string {
  if (!raw) return tr('responder no terminal');
  const lower = raw.toLowerCase();
  if (Object.hasOwn(WAITING_FOR_TEXT, lower)) return WAITING_FOR_TEXT[lower]();
  const pattern = WAITING_FOR_PATTERNS.find(([regex]) => regex.test(lower));
  return pattern ? pattern[1]() : truncate(raw, MAX_RAW_WAITING_CHARS);
}
