// The router of /api/*: the table of routes, tried in order, and the handler that serves the first one that takes the path.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tr } from '../../../shared/i18n.module';
import { createProofChecker } from '../../codex/key.module';
import { isLoopbackHost } from '../guard.util';
import {
  AGENT_ACTION_ROUTE,
  CHARACTER_ROUTE,
  handleAgentDetail,
  handleCharacter,
  handlePty,
  handleSessions,
  handleTerminal,
  TERMINAL_ROUTE,
} from './agents.module';
import {
  handleAccess,
  handleDemo,
  handleHealth,
  handleModSummary,
  handleSearch,
  handleSnapshot,
  handleStats,
  handleStream,
} from './basics.module';
import { handleDeliveries } from './deliveries.module';
import { handleDictation } from './dictation.module';
import { handleHostDictation, handleHostFiles, handleHostSpawn } from './host.module';
import { handleCodexEvents, handleMessages, handlePermissions, isMessagesPath } from './hooks.module';
import { handleBrand, handleEngineIcon } from './images.module';
import { sendJson } from './response.util';
import { handleAccountRename, handleEngineUpdate, handleRoomRename, handleStyles } from './settings.module';
import { handleSpawn } from './spawn.module';
import type { ApiContext, ApiDeps, ApiRoute, ApiShared } from './types.type';

/** Route of exactly this path. */
const exact = (path: string) => (candidate: string) => candidate === path;
/** Route of this path and everything below it. */
const within = (base: string) => (candidate: string) => candidate === base || candidate.startsWith(`${base}/`);
/** Route of a path that matches the expression. */
const like = (expression: RegExp) => (candidate: string) => expression.test(candidate);
/** Route of either of two exact paths. */
const either = (first: string, second: string) => (candidate: string) => candidate === first || candidate === second;

/** The routes of the API, in the order they are tried. */
const ROUTES: readonly ApiRoute[] = [
  { matches: exact('/api/stream'), handle: handleStream },
  { matches: exact('/api/snapshot'), handle: handleSnapshot },
  { matches: exact('/api/health'), handle: handleHealth },
  { matches: exact('/api/access'), handle: handleAccess },
  { matches: exact('/api/mod/summary'), handle: handleModSummary },
  { matches: like(TERMINAL_ROUTE), handle: handleTerminal },
  { matches: (path) => path.startsWith('/api/sessions/'), handle: handleSessions },
  { matches: within('/api/permissions'), handle: handlePermissions },
  { matches: (path) => within('/api/pty')(path) || AGENT_ACTION_ROUTE.test(path), handle: handlePty },
  { matches: like(CHARACTER_ROUTE), handle: handleCharacter },
  { matches: exact('/api/codex/events'), handle: handleCodexEvents },
  { matches: within('/api/spawn'), handle: handleSpawn },
  { matches: within('/api/dictation'), handle: handleDictation },
  { matches: within('/api/deliveries'), handle: handleDeliveries },
  { matches: either('/api/host/files/poll', '/api/host/files/ack'), handle: handleHostFiles },
  { matches: either('/api/host/dictation/poll', '/api/host/dictation/ack'), handle: handleHostDictation },
  { matches: either('/api/host/spawn/poll', '/api/host/spawn/ack'), handle: handleHostSpawn },
  { matches: isMessagesPath, handle: handleMessages },
  { matches: (path) => path.startsWith('/api/agents/'), handle: handleAgentDetail },
  { matches: exact('/api/rooms/rename'), handle: handleRoomRename },
  { matches: like(/^\/api\/brand\/([^/]+)$/), handle: handleBrand },
  { matches: like(/^\/api\/engines\/([^/]+)\/icon$/), handle: handleEngineIcon },
  { matches: exact('/api/search'), handle: handleSearch },
  { matches: within('/api/styles'), handle: handleStyles },
  { matches: exact('/api/accounts/rename'), handle: handleAccountRename },
  { matches: exact('/api/engines/update'), handle: handleEngineUpdate },
  { matches: within('/api/stats'), handle: handleStats },
  { matches: exact('/api/demo'), handle: handleDemo },
];

/** One request as the route handlers see it. */
function contextOf(shared: ApiShared, req: IncomingMessage, res: ServerResponse, url: URL): ApiContext {
  const method = req.method ?? 'GET';
  return {
    shared,
    req,
    res,
    url,
    path: url.pathname,
    method,
    isRead: method === 'GET' || method === 'HEAD',
    trusted: isLoopbackHost(req.headers.host),
  };
}

/** Returns a handler that serves /api/* and answers false for the rest. */
export function createApiHandler(deps: ApiDeps): (req: IncomingMessage, res: ServerResponse, url: URL) => boolean {
  const shared: ApiShared = {
    deps,
    terminals: deps.terminal ? deps.terminals : undefined,
    codexHook: { key: deps.codexHookKey, check: createProofChecker(deps.codexHookKey), inDocker: deps.inDocker },
  };
  return (req, res, url) => {
    const path = url.pathname;
    if (path !== '/api' && !path.startsWith('/api/')) return false;
    const route = ROUTES.find((candidate) => candidate.matches(path));
    if (route) route.handle(contextOf(shared, req, res, url));
    else if (!deps.timeline?.(req, res, url)) sendJson(res, 404, { error: tr('rota desconhecida') });
    return true;
  };
}
