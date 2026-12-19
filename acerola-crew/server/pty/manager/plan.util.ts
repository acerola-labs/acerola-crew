// Validation of a request for a new terminal: the folder, the account and the size.
import { statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import { PtyError } from './error.util';
import type { PtyAccount } from './types.type';

/** Maximum number of terminals open at the same time. */
export const MAX_PTYS = 12;

/** Rounds to an integer inside [min, max]; a value that is not a finite number becomes `fallback`. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const rounded = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, rounded));
}

/** The absolute path of an existing folder; throws 400 when the request has no absolute path or the folder does not exist. */
export function requireDirectory(requested: unknown): string {
  if (typeof requested !== 'string' || !isAbsolute(requested)) throw new PtyError(400, tr('informe a pasta do projeto (caminho absoluto)'));
  const cwd = resolve(requested);
  let isDir = false;
  try {
    isDir = statSync(cwd).isDirectory();
  } catch {
    // handled below
  }
  if (!isDir) throw new PtyError(400, tr('pasta não encontrada: {0}', [cwd]));
  return cwd;
}

/** The requested account, or the default one (or the first) when none was asked for; throws 400 when it is unknown. */
export function pickAccount(accounts: PtyAccount[], requested: unknown): PtyAccount {
  const account =
    typeof requested === 'string'
      ? accounts.find((candidate) => candidate.id === requested)
      : (accounts.find((candidate) => candidate.isDefault) ?? accounts[0]);
  if (!account) throw new PtyError(400, tr('conta desconhecida'));
  return account;
}

/** Terminal size from a request, kept within what the screen supports. */
export function requestedSize(request: { cols?: unknown; rows?: unknown }): { cols: number; rows: number } {
  return { cols: clampInt(request.cols, 20, 400, 100), rows: clampInt(request.rows, 5, 200, 30) };
}
