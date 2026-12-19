// Loads the recent sessions of every account from the server (GET /api/sessions/recent).
import type { RecentSession } from '../../../../shared/types.type';
import { parseRecentSessions } from '../recent-sessions.util';
import { TERMINAL_UNAVAILABLE_HINT } from '../terminal/terminal.component';
import { tr } from '../../../../shared/i18n.module';

/** Where the list of recent sessions comes from. */
export const HISTORY_URL = '/api/sessions/recent';

/** The server answered, but not with the list: the message says why. */
export class HistoryLoadError extends Error {}

/** Fetches and validates the recent sessions; rejects with a `HistoryLoadError` when the server refuses. */
export async function fetchRecentSessions(): Promise<RecentSession[]> {
  const response = await fetch(HISTORY_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new HistoryLoadError(response.status === 403 ? `${TERMINAL_UNAVAILABLE_HINT}.` : tr('Não foi possível carregar o histórico.'));
  }
  return parseRecentSessions(await response.json());
}

/** The text to show for a failed load: the server's answer, or "could not talk to the server". */
export function loadErrorMessage(error: unknown): string {
  return error instanceof HistoryLoadError ? error.message : tr('Não foi possível falar com o servidor.');
}
