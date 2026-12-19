// What the user is told when a call to the Crew server fails. Shared by the styles and engine-icon clients.
import { tr } from '../../../shared/i18n.module';

/** Message shown when the request never reached the server (offline, server down). */
export function noConnectionMessage(): string {
  return tr('Sem conexão com o Crew.');
}

/** The server's own error text for a failed response, or a generic "error <status>" when the body is unreadable. */
export async function failureMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === 'string') return data.error;
  } catch {
    // no readable body: fall back to the generic message
  }
  return tr('erro {0}', [response.status]);
}

/** Headers of a write call: the server only accepts writes with a JSON Content-Type (CSRF barrier: server/http/guard.ts). */
export const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;
