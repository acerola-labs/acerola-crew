// State of a usage card of the top bar and the texts that depend on it: where the numbers came from, the subtitle, the
// message that replaces the bars and the Codex explanation. Pure functions (no DOM), tested through ui/usage-source.test.ts.
import { engineName } from '../../../../shared/engines.module';
import { tr } from '../../../../shared/i18n.module';
import type { AccountInfo } from '../../../../shared/types.type';
import { relativeTime } from '../format.module';
import { isCodex } from '../provider.module';

/** Where the usage numbers came from. */
type UsageSource = NonNullable<AccountInfo['usage']>['source'];

/** Label of each usage source. */
export const SOURCE_LABEL: Record<UsageSource, string> = {
  cache: tr('cache do /usage do Claude Code'),
  statusline: tr('ao vivo (statusline do Claude Code)'),
  codex: tr('arquivos do Codex'),
};

/** Source to show: the live file may have been written by the Crew mod or by the tap. */
export function sourceLabel(usage: NonNullable<AccountInfo['usage']>): string {
  if (usage.source === 'statusline' && usage.via === 'mod') return tr('ao vivo (mod do Crew)');
  return SOURCE_LABEL[usage.source] ?? usage.source;
}

/** ok/stale: recent/old numbers; empty: no numbers; noquota: Codex without quota or credits (never 0%). */
export type CardState = 'ok' | 'stale' | 'empty' | 'noquota';

/** Does the account have numbers for any window? (`windows` counts: a window that already reset stays there and shows "—".) */
export function hasWindows(account: Pick<AccountInfo, 'usage'>): boolean {
  const usage = account.usage;
  return !!usage && (!!usage.windows?.length || !!(usage.fiveHour || usage.sevenDay));
}

/** Effective state of the card. */
export function cardState(account: Pick<AccountInfo, 'usage' | 'usageStatus'>): CardState {
  // "No quota" comes first: the reading has no windows, but it is not "no data".
  if (account.usage?.noQuota) return 'noquota';
  // A reading with none of the windows (e.g. a /usage cache without numbers) counts as "no data".
  if (!hasWindows(account)) return 'empty';
  return account.usageStatus === 'ok' ? 'ok' : 'stale';
}

/** Is the age of the numbers always shown? (Codex: they only renew while some session runs.) */
export function showsUsageAge(account: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>): boolean {
  if (!account.usage) return false;
  const state = cardState(account);
  return state === 'stale' || (isCodex(account) && state !== 'empty');
}

/** Line under the name: the e-mail; on Codex (no e-mail), the plan; on the others, the folder. */
export function usageSubtitle(account: Pick<AccountInfo, 'email' | 'plan' | 'configDir' | 'provider'>): string {
  if (account.email) return account.email;
  if (isCodex(account)) return account.plan ? tr('plano {0}', [account.plan]) : engineName('codex');
  return account.configDir;
}

/** Message in place of the bars (states without numbers): [long, short]. */
export function usageMessage(account: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>): [string, string] {
  if (cardState(account) === 'noquota') return [tr('sem cota'), tr('sem cota')];
  if (isCodex(account)) return [tr('sem dados ainda'), tr('sem dados')];
  return [tr('sem dados de uso'), tr('sem dados')];
}

/** Explanation of the card of a Codex account (tooltip); '' for the others. */
export function codexUsageNote(account: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>, now: number): string {
  if (!isCodex(account)) return '';
  const state = cardState(account);
  if (state === 'empty') return tr('Não precisa instalar nada: os números chegam com a próxima sessão do Codex.');
  const age = account.usage ? relativeTime(account.usage.fetchedAt, now) : '';
  if (state === 'noquota')
    return tr(
      'Na última leitura ({0}), a conta estava sem cota nem créditos para usar (ex.: os créditos do workspace acabaram). Não é 0%: o Codex não informou as janelas. Os números voltam com a próxima sessão.',
      [age],
    );
  return tr('O Codex só grava o uso enquanto alguma sessão roda: estes números são da última leitura ({0}).', [age]);
}

/** Accounts with a usage card. OpenCode is left out: the card is the plan windows of Claude Code and Codex. */
export function usageCardAccounts<T extends Pick<AccountInfo, 'provider'>>(accounts: readonly T[]): T[] {
  return accounts.filter((account) => account.provider !== 'opencode');
}
