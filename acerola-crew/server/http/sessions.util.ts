// Terminal history (routes /api/sessions/*):
//   GET /api/sessions/recent                       -> RecentSessionsResponse (sessions from the last 7 days)
//   GET /api/sessions/:account/:sessionId/terminal -> SSE with the same protocol as the agent's terminal
// Same lock as the terminal (ServerConfig.terminal + local Host), because they expose titles and conversations. The account
// must be one of the known ones, the id must have UUID format and the transcript must stay inside the account's folder (each
// tool validates its own: sources/history.ts for Claude Code): no path traversal.
// Listing and resolving is done by the HistorySet (sources/source.ts), which gathers the history of all tools.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import type { RecentSession, RecentSessionsResponse } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { HISTORY_DAYS, HISTORY_LIMIT } from '../sources/history.module';
import type { SessionLookup } from '../sources/source.module';
import { sendJson } from './app.module';
import { isLoopbackHost } from './guard.util';
import type { TerminalStreams } from './terminal.module';
import { tr } from '../../shared/i18n.module';

/** Dependencies of the session routes: the history and the terminals (either can be absent). */
export interface SessionRoutesDeps {
  /** Absent = resource turned off (no local bind). */
  history?: SessionLookup;
  /** Absent = terminal turned off. */
  terminals?: TerminalStreams;
}

const RECENT_ROUTE = '/api/sessions/recent';
/** GET /api/sessions/:account/:sessionId/terminal (segments without '/'; a %2F only appears after decoding). */
const TERMINAL_ROUTE = /^\/api\/sessions\/([^/]+)\/([^/]+)\/terminal$/;

/** Why the lock refuses the request (undefined = allowed): the same texts as the agent's terminal. */
export function sessionsLockError(enabled: boolean, host: string | undefined): string | undefined {
  if (!enabled) return tr('terminal desligado: ele só funciona com o Crew acessível apenas pelo próprio computador');
  if (!isLoopbackHost(host)) return tr('o terminal só abre pelo próprio computador (http://localhost ou http://127.0.0.1)');
  return undefined;
}

function decode(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** GET /api/sessions/recent: lists the history without the test sessions. */
function sendRecentSessions(res: ServerResponse, history: SessionLookup): void {
  history
    .list()
    .then((sessions) => {
      const body: RecentSessionsResponse = {
        sessions: sessions.filter((session) => !isTestSession(session)),
        days: HISTORY_DAYS,
        limit: HISTORY_LIMIT,
      };
      sendJson(res, 200, body);
    })
    .catch((err) => {
      log.warnOnce(`history-list:${errMsg(err)}`, tr('Histórico de sessões: falha ao listar ({0}).', [errMsg(err)]));
      if (!res.headersSent) sendJson(res, 500, { error: tr('não foi possível listar as sessões') });
    });
}

/** GET /api/sessions/:account/:sessionId/terminal: opens the SSE stream of one stored session. */
function attachStoredSession(
  { req, res }: { req: IncomingMessage; res: ServerResponse },
  terminalMatch: RegExpExecArray,
  { history, terminals }: { history: SessionLookup; terminals: TerminalStreams },
): void {
  const account = decode(terminalMatch[1]);
  const sessionId = decode(terminalMatch[2]);
  if (account === undefined || sessionId === undefined) return sendJson(res, 400, { error: tr('endereço inválido') });
  const found = history.resolve(account, sessionId);
  if ('error' in found) return sendJson(res, found.status, { error: found.error });
  terminals.attachSession({
    req,
    res,
    id: `session:${account}:${sessionId}`,
    path: found.path,
    createParser: found.createParser,
  });
}

/** Answers 405 when the method is not allowed for the route (true = answered). */
function rejectMethod(req: IncomingMessage, res: ServerResponse, recent: boolean): boolean {
  const method = req.method ?? 'GET';
  if (method === 'GET' || (recent && method === 'HEAD')) return false;
  res.setHeader('Allow', recent ? 'GET, HEAD' : 'GET');
  sendJson(res, 405, { error: tr('método não permitido') });
  return true;
}

/** Handles /api/sessions/* (the route was already recognized by the prefix in http/app.ts). */
export function handleSessionsRoute(req: IncomingMessage, res: ServerResponse, path: string, deps: SessionRoutesDeps): void {
  const terminalMatch = TERMINAL_ROUTE.exec(path);
  const recent = path === RECENT_ROUTE;
  if (!recent && !terminalMatch) return sendJson(res, 404, { error: tr('rota desconhecida') });
  if (rejectMethod(req, res, recent)) return;
  const { history, terminals } = deps;
  const locked = sessionsLockError(!!history && !!terminals, req.headers.host);
  if (locked || !history || !terminals) return sendJson(res, 403, { error: locked });
  if (recent) return sendRecentSessions(res, history);
  attachStoredSession({ req, res }, terminalMatch!, { history, terminals });
}

/**
 * Test session, left out of the History: closed and run in a temporary folder, or with no instruction from you (neither a
 * title nor a first request to use in its place). An open session always shows.
 */
export function isTestSession(session: RecentSession): boolean {
  if (session.open) return false;
  if (!session.title) return true;
  if (!session.project) return false;
  const projectPath = session.project.replace(/\\/g, '/');
  const tmp = tmpdir().replace(/\\/g, '/').replace(/\/+$/, '');
  return [tmp, '/tmp'].some((root) => projectPath === root || projectPath.startsWith(`${root}/`));
}
