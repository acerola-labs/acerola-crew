// Which tool each thing belongs to (Claude Code or Codex) and the texts that change with it. Pure (no DOM): tested in
// ui/provider.module.test.ts. In the protocol, a missing `provider` means Claude Code (shared/types.ts); here everything falls to that.
//
// Visual identity of Codex (no one's logo): the account chip is "hollow" (dark background, border and letter in the account
// color, stepped corners) and, where there is room, a "Codex" text tag next to the name.
import { engineName } from '../../../shared/engines.module';
import type { AccountInfo, OfficeSnapshot, Provider } from '../../../shared/types.type';
import { shortcutHint } from './model.module';
import { tr } from '../../../shared/i18n.module';

/** Anything that may carry the tool it belongs to. */
type MaybeProvided = { provider?: Provider } | null | undefined;

/** Folder name of a Codex account: ".codex", ".codex-work", ".codex~2", "demo:.codex". */
const CODEX_ID = /(?:^|[:/\\])\.?codex(?:[-_.~]|$)/i;
/** The prefix of a Claude or Codex config folder, up to the first letter of the account name. */
const CONFIG_FOLDER_PREFIX = /^\.?(?:claude|codex)(?=[-_.]|$)[-_.]?/i;
const FIRST_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The chip letter of an account whose folder gives no letter, per tool. */
const DEFAULT_CHIP_LETTER: Record<Provider, string> = { claude: '?', codex: 'X', opencode: '?' };

/** Tool of an agent, account, session or request (missing = Claude Code). */
export function providerOf(item: MaybeProvided): Provider {
  return item?.provider ?? 'claude';
}

/** Does the item belong to Codex? */
export function isCodex(item: MaybeProvided): boolean {
  return item?.provider === 'codex';
}

/**
 * Does the account id look like a Codex folder (".codex", ".codex-work", ".codex~2", "demo:.codex")? Only for when the
 * account is no longer in the snapshot (e.g. history, "Meu dia"): with the account at hand, its `provider` rules.
 */
export function looksLikeCodexId(id: string): boolean {
  return CODEX_ID.test(id);
}

/** Tool of the account: the snapshot's; without it, the caller's hint or the look of the id. */
export function accountProvider(account: Pick<AccountInfo, 'provider'> | undefined, fallbackId = '', hint?: Provider): Provider {
  if (account) return providerOf(account);
  return hint ?? (looksLikeCodexId(fallbackId) ? 'codex' : 'claude');
}

/**
 * Chip letter of an account that is not in the snapshot: the first letter after the folder prefix
 * (".claude-account2" gives "A", ".codex-work" gives "W"). The default Codex folder (".codex") becomes "X"; the Claude Code
 * one, "?" (as before). Never returns "." or an empty string.
 */
export function fallbackShort(id: string, provider: Provider = accountProvider(undefined, id)): string {
  const rest = id.replace(/^.*:/, '').replace(/~\d+$/, '').replace(CONFIG_FOLDER_PREFIX, '');
  const letter = FIRST_LETTER_OR_DIGIT.exec(rest)?.[0];
  return letter ? letter.toUpperCase() : DEFAULT_CHIP_LETTER[provider];
}

/** The "Codex" tag next to the account name (not repeated when the name already says "Codex"). */
export function showsProviderTag(provider: Provider, accountName = ''): boolean {
  return provider === 'codex' && !accountName.toLowerCase().includes(engineName('codex').toLowerCase());
}

/** Label of the account chip (tooltip and screen readers): the name and e-mail, or for Codex the name, tag and plan. */
export function accountChipLabel(
  account: Pick<AccountInfo, 'name' | 'email' | 'plan' | 'provider'> | undefined,
  fallbackId: string,
  provider: Provider,
): string {
  if (!account) return fallbackId ? `${fallbackId}${provider === 'codex' ? ` · ${engineName('codex')}` : ''}` : tr('Conta desconhecida');
  if (provider !== 'codex') return `${account.name}${account.email ? ` (${account.email})` : ''}`;
  const tag = showsProviderTag(provider, account.name) ? ` · ${engineName('codex')}` : '';
  return `${account.name}${tag}${account.plan ? tr(' · plano {0}', [account.plan]) : ''}`;
}

/**
 * Text of the empty office. The shortcuts ("atalhos c ou d") belong only to Claude Code accounts, which come from shell
 * aliases (the letter of a Codex account is not a shortcut); Codex only comes in when there is an account of it. The
 * OpenCode account has no shortcut and is left out.
 */
export function emptyOfficeHint(accounts: readonly Pick<AccountInfo, 'short' | 'provider'>[]): string {
  const keys = shortcutHint(accounts.filter((account) => !isCodex(account) && account.provider !== 'opencode'));
  const shortcuts = keys ? ` (${keys})` : '';
  if (!accounts.some(isCodex)) return tr('Abra o Claude Code em qualquer projeto{0} e veja seu agente chegar.', [shortcuts]);
  return tr('Abra o Claude Code{0} ou o Codex em qualquer projeto e veja seu agente chegar.', [shortcuts]);
}

/**
 * Is some Codex hook request waiting? The deadline is short and the card counts the seconds (1 s clock). The request of
 * the parallel channel (`mode: 'parallel'`) does not count: it has no deadline or counter.
 */
export function hasCodexPermission(snap: Pick<OfficeSnapshot, 'agents'> | null): boolean {
  return !!snap?.agents.some(
    (agent) =>
      agent.permission &&
      isCodex(agent.permission) &&
      agent.permission.mode !== 'parallel' &&
      agent.status !== 'offline' &&
      agent.status !== 'done',
  );
}

/** How to see Codex live and approve through the office (drawer of a Codex agent and help). */
export const CODEX_LIVE_HINT = tr(
  'Para ver o Codex ao vivo: `npm run codex:install` e aprove os hooks em `/hooks` no Codex. Eles também trazem para cá as aprovações do app, do VS Code e da CLI fora do daemon; o `codex` do terminal ligado ao daemon aprova por aqui sem eles, com o Crew no modo Node e o terminal do Crew ligado (no Docker, vale o hook).',
);

/** Codex approval policies (`approval_policy`), when the server sends them in place of the permission mode. */
const CODEX_APPROVALS: Record<string, string> = {
  untrusted: tr('Pergunta antes de quase tudo'),
  'on-request': tr('Pergunta quando precisa'),
  'on-failure': tr('Pergunta quando um comando falha'),
  never: tr('Nunca pergunta'),
};

/** Approval of a Codex agent in Portuguese (an unknown value passes through as it came). */
export function codexApprovalLabel(policy: string | undefined): string {
  if (!policy) return '—';
  return CODEX_APPROVALS[policy] ?? policy;
}
