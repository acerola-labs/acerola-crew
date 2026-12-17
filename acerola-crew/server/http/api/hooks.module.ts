// The routes the agents' tools call or that act on their sessions: answering permission requests, the Codex hook events and the
// messages through the office. Each one is locked to this computer (or to the hook's proof).
import { handleCodexEvent, verifyHookCall } from '../../codex/http.util';
import { tr } from '../../../shared/i18n.module';
import { methodNotAllowed, runAsync, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** Message routes from the office (server/messages/http.ts); /api/mod/summary is left out (no lock). */
export function isMessagesPath(path: string): boolean {
  return (
    path === '/api/messages' ||
    path.startsWith('/api/messages/') ||
    path === '/api/mod/inbox' ||
    path === '/api/mod/inbox/ack' ||
    path === '/api/codex/bridge/poll' ||
    path === '/api/codex/bridge/ack'
  );
}

/** /api/permissions/*: answering from the office acts on the sessions, so the same lock as the terminal (local bind + local Host). */
export function handlePermissions({ req, res, path, trusted, shared }: ApiContext): void {
  if (!shared.deps.permissions) {
    return sendJson(res, 403, {
      error: tr('responder pelo escritório desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
    });
  }
  if (!trusted) {
    return sendJson(res, 403, {
      error: tr('pedidos de permissão só são respondidos pelo próprio computador (http://localhost ou http://127.0.0.1)'),
    });
  }
  shared.deps.permissions(req, res, path, shared.codexHook);
}

/**
 * POST /api/codex/events: Codex hook events only observe, but they only count when they come from this computer itself. A
 * network client can fake the Host header alone: outside Docker the hook always connects through loopback; in Docker it arrives
 * through the published port, with the gateway address, and only counts with a nonce and proof from the local hook key.
 */
export function handleCodexEvents({ req, res, method, trusted, shared }: ApiContext): void {
  if (method !== 'POST') return methodNotAllowed(res, 'POST');
  if (!trusted || verifyHookCall(req, res, shared.codexHook) === 'denied') {
    return sendJson(res, 403, {
      error: tr(
        'eventos do Codex só são aceitos pelo próprio computador (http://localhost ou http://127.0.0.1; no Docker, com a prova da chave do hook)',
      ),
    });
  }
  const { deps } = shared;
  runAsync(res, () => handleCodexEvent(req, res, { live: deps.codexLive, entries: () => deps.accounts.entriesOf('codex') }));
}

/** Messages go into the session as if you had typed them: the same lock (feature on + local Host). */
export function handleMessages({ req, res, path, trusted, shared }: ApiContext): void {
  if (!shared.deps.messages) {
    return sendJson(res, 403, {
      error: tr(
        'mensagens pelo escritório desligadas: só funcionam com o Crew acessível apenas pelo próprio computador (e sem CREW_MENSAGENS=0)',
      ),
    });
  }
  if (!trusted) {
    return sendJson(res, 403, { error: tr('mensagens só são mandadas pelo próprio computador (http://localhost ou http://127.0.0.1)') });
  }
  shared.deps.messages(req, res, path);
}
