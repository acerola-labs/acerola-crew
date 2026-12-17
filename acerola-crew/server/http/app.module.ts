// API routes (/api/*). JSON responses; unknown routes -> 404 JSON.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NAME_MAX, parseAppearanceParts, parseCharacterName, parseSeed } from '../../shared/appearance/appearance.module';
import type { SearchHit } from '../db/repositories/search.module';
import { BRAND_MAX_BYTES, isBrandName, type BrandName } from '../storage/brand.module';
import { ENGINE_ICON_MAX_BYTES, type EngineIconImage } from '../storage/engine-icons.module';
import { parsePngUpload, uploadBodyLimit } from '../storage/images.module';
import { StyleLimitError, type CharacterStyle } from '../model/styles.module';
import type { AccessInfo, AgentInfo, EngineInfo, ModSummary, OfficeSnapshot, SourceInfo } from '../../shared/types.type';
import type { AccountsService } from '../accounts/service.module';
import { type CodexHookAuth, handleCodexEvent, verifyHookCall } from '../codex/http.util';
import { createProofChecker } from '../codex/key.module';
import type { DayStatsService } from '../history/daystats.module';
import type { Office } from '../model/office.module';
import type { CodexLive } from '../sources/codex/live.type';
import type { SessionLookup } from '../sources/source.module';
import { isJsonContentType, isLoopbackHost } from './guard.util';
import { handleSessionsRoute } from './sessions.util';
import type { Hub } from './sse.module';
import { handleStatsRoute } from './stats.util';
import type { TerminalStreams } from './terminal.module';
import { tr } from '../../shared/i18n.module';
import type { SpawnService } from '../spawn/spawn.module';
import { ATTACHMENT_BODY_MAX, parseAttachment, type AttachmentStore } from '../spawn/attachments.module';
import type { SpawnFolder } from '../spawn/folders.module';
import { AUDIO_BODY_MAX, type DictationService } from '../dictation/dictation.module';
import type { DeliveryIndex } from '../deliveries/deliveries.module';
import type { FileFetcher } from '../deliveries/fetcher.module';
import { HOST_WAIT_MS } from '../host-wait.component';

/** Everything the `/api/*` router needs: the office, the hub, the accounts and the optional features (each one is off when absent). */
export interface ApiDeps {
  office: Office;
  hub: Hub;
  accounts: AccountsService;
  sources: () => SourceInfo[];
  version: string;
  inDocker: boolean;
  /** Terminal on (ServerConfig.terminal: only with a local bind). */
  terminal?: boolean;
  /** Terminal streams; without them the feature stays off even with `terminal`. */
  terminals?: TerminalStreams;
  /**
   * Terminal session history (GET /api/sessions/*, http/sessions.ts): the HistorySet of all tools
   * (or one provider alone); same lock as the terminal.
   */
  sessions?: SessionLookup;
  /** Timelapse routes (/api/timeline/*, see http/timeline.ts); returns false for the rest. */
  timeline?: (req: IncomingMessage, res: ServerResponse, url: URL) => boolean;
  /**
   * Routes of /api/permissions (answering from the office, server/permissions/http.ts). They only exist with a local bind
   * (ServerConfig.terminal); the local Host lock is checked here before they are called. `codexHook` is the guard for the
   * Codex hook calls, the same one as POST /api/codex/events (a single set of nonces): only the Codex hook calls (provider
   * 'codex') are checked with verifyHookCall (codex/http.ts) and refuse 'denied' with 403. The Claude hook calls never are:
   * in Docker they also arrive through the gateway without proof, and keep only the usual lock.
   */
  permissions?: (req: IncomingMessage, res: ServerResponse, path: string, codexHook: CodexHookAuth) => void;
  /**
   * Message routes from the office (/api/messages, the plugin's inbox at /api/mod/inbox and the Codex helper's at
   * /api/codex/bridge/*, server/messages/http.ts). They only exist with ServerConfig.messages (the terminal lock and
   * CREW_MENSAGENS); the local Host lock is checked here before they are called.
   */
  messages?: (req: IncomingMessage, res: ServerResponse, path: string) => void;
  /**
   * Interactive terminal and agent actions (/api/pty/*, POST /api/agents/:id/stop|takeover; http/pty.ts).
   * Absent = off (without CREW_PTY=1, in Docker, without node-pty or without a local bind).
   */
  pty?: (req: IncomingMessage, res: ServerResponse, path: string) => void;
  /**
   * Live Codex source: receives the Codex hook events (POST /api/codex/events, server/codex/http.ts). Without it the
   * route answers {ok: false}. Only with a local Host and the hook guard (verifyHookCall: via loopback or, in Docker,
   * with a nonce and proof from the local hook key); the events only observe: they do not depend on the terminal lock.
   */
  codexLive?: CodexLive;
  /**
   * Local key of the Codex hook (server/codex/key.ts): outside Docker, ~/.crew/codex-hook.key; in Docker, the file
   * that docker:up mounts. Without it, no hook call from outside the loopback is accepted.
   */
  codexHookKey?: Buffer;
  /** New agent from the office (/api/spawn and, for the host helper, /api/host/spawn/*; server/spawn/spawn.ts). */
  spawn?: SpawnService;
  /** Folders suggested in "New agent" (GET /api/spawn/folders; spawn/folders.ts): recent projects. */
  spawnFolders?: () => Promise<SpawnFolder[]>;
  /** Attachments of "New agent" (POST /api/spawn/attachments; spawn/attachments.ts). */
  attachments?: AttachmentStore;
  /** Dictation (/api/dictation and, for the host helper, /api/host/dictation/*; dictation/dictation.ts). */
  dictation?: DictationService;
  /** Deliveries (GET /api/deliveries and the attachments at /api/deliveries/file/:id; deliveries/deliveries.ts). */
  deliveries?: DeliveryIndex;
  /** Who reads the delivery files (and, for the host helper, /api/host/files/*; deliveries/fetcher.ts). */
  files?: FileFetcher;
  /** Renames the room (POST /api/rooms/rename {id, name}; empty goes back to the default). Returns the name in use, or undefined if the room does not exist. */
  renameRoom?: (id: string, name: string) => string | undefined;
  /** Renames an account (POST /api/accounts/rename {id, name}; empty goes back to the detected name). Returns the name now shown, or undefined if there is no such account. */
  renameAccount?: (id: string, name: string) => string | undefined;
  /** Changes the name and/or color of an engine (POST /api/engines/update {id, name?, color?}). Returns the engine, or undefined if it does not exist; throws RangeError on a bad value. */
  updateEngine?: (id: string, patch: { name?: unknown; color?: unknown }) => EngineInfo | undefined;
  /**
   * Saved character styles (GET/POST /api/styles, DELETE /api/styles/:id). `add` throws RangeError for a bad body and
   * StyleLimitError at the limit; `remove` returns false for an unknown id.
   */
  /** Custom brand PNGs in the file store (PUT/DELETE /api/brand/logo|signage). Absent: the file store is off. */
  brand?: { set: (name: BrandName, png: Buffer) => Promise<void>; remove: (name: BrandName) => Promise<boolean> };
  /** Engine icons in the file store (PUT/DELETE/GET /api/engines/:id/icon). Absent: the file store is off. */
  engineIcons?: {
    set: (id: string, png: Buffer) => Promise<EngineInfo | undefined>;
    remove: (id: string) => Promise<EngineInfo | undefined>;
    read: (id: string) => Promise<EngineIconImage | null>;
  };
  /** Full-text search over what the user named (GET /api/search?q=&limit=; db/repositories/search.ts). */
  search?: (text: string, limit: number) => Promise<SearchHit[]>;
  styles?: { list: () => CharacterStyle[]; add: (body: unknown) => CharacterStyle; remove: (id: string) => boolean };
  /** Stats for "My day" (GET /api/stats, http/stats.ts). */
  stats?: DayStatsService;
}

/** GET /api/agents/:id/terminal (ids never contain '/'). */
const TERMINAL_ROUTE = /^\/api\/agents\/([^/]+)\/terminal$/;
/** POST /api/agents/:id/stop|takeover (interactive terminal). */
const AGENT_ACTION_ROUTE = /^\/api\/agents\/[^/]+\/(stop|takeover)$/;

/** PUT|DELETE /api/agents/:id/character: the project's character (see Office.setCharacter). */
const CHARACTER_ROUTE = /^\/api\/agents\/([^/]+)\/character$/;
const NOT_EDITABLE = tr('agente não encontrado: só o agente principal de uma sessão aberta tem personagem editável');

/** Connection coming from this computer itself (127.x, ::1 or ::ffff:127.x). */
function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const address = addr.replace(/^::ffff:/i, '');
  return address === '::1' || /^127\./.test(address);
}

/** Message routes from the office (server/messages/http.ts); /api/mod/summary is left out (no lock). */
function isMessagesPath(path: string): boolean {
  return (
    path === '/api/messages' ||
    path.startsWith('/api/messages/') ||
    path === '/api/mod/inbox' ||
    path === '/api/mod/inbox/ack' ||
    path === '/api/codex/bridge/poll' ||
    path === '/api/codex/bridge/ack'
  );
}

const MAX_BODY = 256 * 1024;

/** HTTP error with a status code; the router turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Sends `body` as JSON with the given status and the security headers. */
export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // The API is only read by the page itself: no "no-cors" reads from other origins.
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(data);
}

/**
 * Delivery attachment. Pages and SVG come in a sandbox without scripts (CSP), so they do not run with the office login;
 * PDF and images can open inside the modal (same origin).
 */
function sendFile(res: ServerResponse, data: Buffer, type: string, name: string): void {
  const active = /^text\/html|^image\/svg/.test(type);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    ...(active
      ? {
          'Content-Security-Policy': "sandbox; default-src 'none'; img-src data: blob: 'self'; style-src 'unsafe-inline'; media-src 'self'",
        }
      : {}),
  });
  res.end(data);
}

/** Reads the JSON body. Requires `Content-Type: application/json` (a barrier against CSRF; see http/guard.ts). */
export function readJson(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  if (!isJsonContentType(req.headers['content-type'])) {
    req.resume();
    return Promise.reject(new HttpError(415, tr('envie o corpo como JSON (Content-Type: application/json)')));
  }
  return new Promise((resolve, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      // Too large: keeps draining (without storing) so it can answer 413.
      if (size > max) return void fail(new HttpError(413, tr('corpo grande demais')));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > max) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        fail(new HttpError(400, tr('JSON inválido')));
      }
    });
    req.on('error', fail);
  });
}

/** Nested subagents deeper than this do not exist in practice; the limit only prevents a loop on a broken parentId. */
const MAX_PARENT_HOPS = 16;

/**
 * Summary for the Claude Code mod (GET /api/mod/summary, see ModSummary). `isReal` tells which agents are real: the demo
 * ones live only in the snapshot (not in the Office), so `office.has(id)` separates them without relying on the "demo:"
 * prefix. The session's own agents leave the count when `session` comes (and, if it comes, `account` must match too): the
 * main one has the session's current sessionId (it changes on /clear) and the subagents keep the one of the session that
 * spawned them; to be safe, a subagent also leaves when some ancestor (parentId) belongs to it.
 */
export function modSummary(
  snap: OfficeSnapshot,
  isReal: (id: string) => boolean,
  version: string,
  own: { account?: string; session?: string } = {},
): ModSummary {
  const byId = new Map(snap.agents.map((agent) => [agent.id, agent]));
  const rooms = new Map(snap.rooms.map((room) => [room.id, room.name]));
  const isOwn = (agent: AgentInfo): boolean => {
    if (!own.session || (own.account && agent.account !== own.account)) return false;
    let cur: AgentInfo | undefined = agent;
    for (let hops = 0; cur && hops <= MAX_PARENT_HOPS; hops++) {
      if (cur.sessionId === own.session) return true;
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return false;
  };
  const present = snap.agents.filter((agent) => isReal(agent.id) && agent.status !== 'offline' && agent.status !== 'done' && !isOwn(agent));
  const waiting = present
    .filter((agent) => agent.status === 'waiting')
    .sort((first, second) => first.statusSince - second.statusSince || first.id.localeCompare(second.id))
    .map((agent) => ({
      id: agent.id,
      name: agent.name,
      room: rooms.get(agent.roomId) ?? agent.roomId,
      account: agent.account,
      waitingFor: agent.waitingFor ?? tr('responder no terminal'),
      since: agent.statusSince,
      answerable: !!agent.permission,
    }));
  return { version, agents: present.length, working: present.filter((agent) => agent.status === 'working').length, waiting };
}

/** Returns a handler that serves /api/* and answers false for the rest. */
export function createApiHandler(deps: ApiDeps): (req: IncomingMessage, res: ServerResponse, url: URL) => boolean {
  const { office, hub, accounts } = deps;
  const terminals = deps.terminal ? deps.terminals : undefined;
  const codexHook: CodexHookAuth = { key: deps.codexHookKey, check: createProofChecker(deps.codexHookKey), inDocker: deps.inDocker };

  /** The "this computer only" lock: the request's Host must be loopback. */
  const trusted = (req: IncomingMessage): boolean => isLoopbackHost(req.headers.host);

  const methodNotAllowed = (res: ServerResponse, allow: string) => {
    res.setHeader('Allow', allow);
    sendJson(res, 405, { error: tr('método não permitido') });
  };

  const handleDemo = async (req: IncomingMessage, res: ServerResponse) => {
    const body = (await readJson(req)) as { enabled?: unknown };
    if (typeof body?.enabled !== 'boolean') throw new HttpError(400, tr('esperado {enabled: boolean}'));
    office.setDemo(body.enabled);
    sendJson(res, 200, { ok: true, demo: office.isDemo() });
  };

  const handleCharacter = async (req: IncomingMessage, res: ServerResponse, id: string, method: string) => {
    if (method === 'DELETE') {
      req.resume();
      if (office.resetCharacter(id) === 'not-found') return sendJson(res, 404, { error: NOT_EDITABLE });
      return sendJson(res, 200, { ok: true });
    }
    const body = (await readJson(req)) as { name?: unknown; seed?: unknown; parts?: unknown } | null;
    const name = parseCharacterName(body?.name);
    const seed = parseSeed(body?.seed);
    const parts = parseAppearanceParts(body?.parts);
    if (!name || seed === null || !parts) {
      throw new HttpError(
        400,
        tr('esperado {name: texto de 1 a {0} caracteres, seed: inteiro de 0 a 4294967295, parts: peças da aparência}', [NAME_MAX]),
      );
    }
    const outcome = office.setCharacter(id, { name, seed, parts });
    if (outcome.result === 'not-found') return sendJson(res, 404, { error: NOT_EDITABLE });
    if (outcome.result === 'conflict') return sendJson(res, 409, { error: outcome.message });
    sendJson(res, 200, { ok: true });
  };

  /**
   * Host helper round: with `?wait=1`, the response waits for work (up to HOST_WAIT_MS). Returns undefined if the
   * connection dropped while waiting (nothing leaves the queue).
   */
  const hostWait = async <T>(
    res: ServerResponse,
    url: URL,
    poll: (waitMs: number, signal: AbortSignal) => Promise<T[]>,
  ): Promise<T[] | undefined> => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      const list = await poll(url.searchParams.get('wait') === '1' ? HOST_WAIT_MS : 0, controller.signal);
      return controller.signal.aborted ? undefined : list;
    } finally {
      res.off('close', abort);
    }
  };

  const fail = (res: ServerResponse, err: unknown) => {
    if (res.headersSent) return void res.destroy();
    if (err instanceof HttpError) sendJson(res, err.status, { error: err.message });
    else sendJson(res, 500, { error: tr('erro interno') });
  };

  return (req, res, url) => {
    const path = url.pathname;
    if (path !== '/api' && !path.startsWith('/api/')) return false;
    const method = req.method ?? 'GET';
    const isRead = method === 'GET' || method === 'HEAD';

    if (path === '/api/stream') {
      if (method !== 'GET') methodNotAllowed(res, 'GET');
      else hub.attach(req, res);
      return true;
    }
    if (path === '/api/snapshot') {
      if (!isRead) methodNotAllowed(res, 'GET');
      else sendJson(res, 200, hub.current());
      return true;
    }
    if (path === '/api/health') {
      if (!isRead) methodNotAllowed(res, 'GET');
      else {
        sendJson(res, 200, {
          ok: true,
          version: deps.version,
          demo: office.isDemo(),
          docker: deps.inDocker,
          terminal: !!terminals,

          permissions: !!deps.permissions,
          pty: !!deps.pty,
          messages: !!deps.messages,
          codexEvents: !!deps.codexLive,
          sources: deps.sources(),
          accounts: accounts
            .allEntries()
            .map((entry) =>
              entry.provider === 'claude'
                ? { id: entry.id, usageStatus: accounts.usageView(entry.id).status }
                : { id: entry.id, provider: entry.provider, usageStatus: accounts.usageView(entry.id).status },
            ),
        });
      }
      return true;
    }
    if (path === '/api/access') {
      if (!isRead) methodNotAllowed(res, 'GET');
      else {
        const access: AccessInfo = {
          local: isLoopbackHost(req.headers.host),
          permissions: !!deps.permissions && trusted(req),
          messages: !!deps.messages && trusted(req),
          terminal: !!terminals && trusted(req),
          spawn: !!deps.spawn && trusted(req),
        };
        sendJson(res, 200, access);
      }
      return true;
    }
    if (path === '/api/mod/summary') {
      // Read every 5 s per session by the mod: only counts and who is waiting (nothing the snapshot does not already show).
      if (!isRead) methodNotAllowed(res, 'GET');
      else {
        const own = { account: url.searchParams.get('account') || undefined, session: url.searchParams.get('session') || undefined };
        sendJson(
          res,
          200,
          modSummary(hub.current(), (id) => office.has(id), deps.version, own),
        );
      }
      return true;
    }
    const terminalMatch = TERMINAL_ROUTE.exec(path);
    if (terminalMatch) {
      if (method !== 'GET') methodNotAllowed(res, 'GET');
      else if (!terminals) {
        sendJson(res, 403, { error: tr('terminal desligado: ele só funciona com o Crew acessível apenas pelo próprio computador') });
      } else if (!trusted(req)) {
        sendJson(res, 403, { error: tr('o terminal só abre pelo próprio computador (http://localhost ou http://127.0.0.1)') });
      } else {
        let id: string;
        try {
          id = decodeURIComponent(terminalMatch[1]);
        } catch {
          sendJson(res, 400, { error: tr('id inválido') });
          return true;
        }
        terminals.attach(req, res, id);
      }
      return true;
    }
    if (path.startsWith('/api/sessions/')) {
      handleSessionsRoute(req, res, path, {
        history: deps.terminal ? deps.sessions : undefined,
        terminals,
      });
      return true;
    }
    if (path === '/api/permissions' || path.startsWith('/api/permissions/')) {
      // Answering from the office acts on the sessions: the same lock as the terminal (local bind + local Host).
      if (!deps.permissions) {
        sendJson(res, 403, {
          error: tr('responder pelo escritório desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
        });
      } else if (!trusted(req)) {
        sendJson(res, 403, {
          error: tr('pedidos de permissão só são respondidos pelo próprio computador (http://localhost ou http://127.0.0.1)'),
        });
      } else {
        deps.permissions(req, res, path, codexHook);
      }
      return true;
    }
    if (path === '/api/pty' || path.startsWith('/api/pty/') || AGENT_ACTION_ROUTE.test(path)) {
      // Runs commands on the machine.
      if (!deps.pty) sendJson(res, 403, { error: tr('terminal interativo desligado (veja o log do servidor)') });
      else deps.pty(req, res, path);
      return true;
    }
    const characterMatch = CHARACTER_ROUTE.exec(path);
    if (characterMatch) {
      // Changing the character acts on the office: the same lock as the terminal (local bind + local Host).
      if (method !== 'PUT' && method !== 'DELETE') methodNotAllowed(res, 'PUT, DELETE');
      else if (!deps.terminal) {
        sendJson(res, 403, { error: tr('editar o personagem desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      } else if (!trusted(req)) {
        sendJson(res, 403, { error: tr('o personagem só é editado pelo próprio computador (http://localhost ou http://127.0.0.1)') });
      } else {
        let id: string;
        try {
          id = decodeURIComponent(characterMatch[1]);
        } catch {
          sendJson(res, 400, { error: tr('id inválido') });
          return true;
        }
        handleCharacter(req, res, id, method).catch((err) => fail(res, err));
      }
      return true;
    }
    if (path === '/api/codex/events') {
      // Codex hook events: they only observe, but they only count when they come from this computer itself. A network client
      // can fake the Host header alone: outside Docker the hook always connects through loopback; in Docker it arrives through
      // the published port, with the gateway address, and only counts with a nonce and proof from the local hook key (verifyHookCall).
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!trusted(req) || verifyHookCall(req, res, codexHook) === 'denied') {
        sendJson(res, 403, {
          error: tr(
            'eventos do Codex só são aceitos pelo próprio computador (http://localhost ou http://127.0.0.1; no Docker, com a prova da chave do hook)',
          ),
        });
      } else
        handleCodexEvent(req, res, { live: deps.codexLive, entries: () => accounts.entriesOf('codex') }).catch((err) => fail(res, err));
      return true;
    }
    if (path === '/api/spawn' || path.startsWith('/api/spawn/')) {
      // Opens a new session in the Claude app: it runs code on the computer, so the same lock as the messages.
      const spawn = deps.spawn;
      if (!spawn) sendJson(res, 403, { error: tr('novo agente pelo escritório desligado') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('agentes novos só são abertos pelo próprio computador (http://localhost)') });
      else if (path === '/api/spawn' && isRead) sendJson(res, 200, { available: spawn.available(), mode: spawn.mode() });
      else if (path === '/api/spawn/folders') {
        if (!isRead) methodNotAllowed(res, 'GET');
        else
          (deps.spawnFolders ?? (async () => []))().then(
            (folders) => sendJson(res, 200, { folders }),
            (err) => fail(res, err),
          );
      } else if (path === '/api/spawn/attachments') {
        const store = deps.attachments;
        if (method !== 'POST') methodNotAllowed(res, 'POST');
        else if (!store) sendJson(res, 403, { error: tr('anexos desligados') });
        else
          readJson(req, ATTACHMENT_BODY_MAX)
            .then((body) => {
              const attachment = parseAttachment(body);
              if ('error' in attachment) return sendJson(res, 400, { error: attachment.error });
              const stored = store.put(attachment);
              if ('error' in stored) return sendJson(res, 429, { error: stored.error });
              sendJson(res, 201, { id: stored.id, name: attachment.name, size: attachment.data.length });
            })
            .catch((err) => fail(res, err));
      } else if (path === '/api/spawn' && method === 'POST') {
        readJson(req)
          .then((body) => {
            const outcome = spawn.submit(body);
            if ('spawn' in outcome) return sendJson(res, 201, outcome.spawn);
            sendJson(res, outcome.error === 'invalid' ? 400 : outcome.error === 'too-many' ? 429 : 409, { error: outcome.reason });
          })
          .catch((err) => fail(res, err));
      } else if (path !== '/api/spawn' && isRead) {
        const info = spawn.get(decodeURIComponent(path.slice('/api/spawn/'.length)));
        if (info) sendJson(res, 200, info);
        else sendJson(res, 404, { error: tr('pedido desconhecido') });
      } else methodNotAllowed(res, path === '/api/spawn' ? 'GET, POST' : 'GET');
      return true;
    }
    if (path === '/api/dictation' || path.startsWith('/api/dictation/')) {
      // Dictation for "New agent" and the message box: it counts with either of the two locks (the text becomes a request or a
      // message, which keep their own lock when sent).
      const dictation = deps.dictation;
      if (!dictation) sendJson(res, 403, { error: tr('ditado desligado') });
      else if (!trusted(req) && !trusted(req)) {
        sendJson(res, 403, { error: tr('o ditado só funciona pelo próprio computador (http://localhost)') });
      } else if (path === '/api/dictation' && isRead) sendJson(res, 200, { available: dictation.available() });
      else if (path === '/api/dictation' && method === 'POST') {
        readJson(req, AUDIO_BODY_MAX)
          .then((body) => {
            const outcome = dictation.submit(body);
            if ('dictation' in outcome) return sendJson(res, 201, outcome.dictation);
            sendJson(res, outcome.error === 'invalid' ? 400 : outcome.error === 'too-many' ? 429 : 409, { error: outcome.reason });
          })
          .catch((err) => fail(res, err));
      } else if (path !== '/api/dictation' && isRead) {
        const info = dictation.get(decodeURIComponent(path.slice('/api/dictation/'.length)));
        if (info) sendJson(res, 200, info);
        else sendJson(res, 404, { error: tr('ditado desconhecido') });
      } else methodNotAllowed(res, path === '/api/dictation' ? 'GET, POST' : 'GET');
      return true;
    }
    if (path === '/api/deliveries' || path.startsWith('/api/deliveries/')) {
      // Deliveries show the whole answer and the agent's files: the same lock as the terminal.
      const deliveries = deps.deliveries;
      if (!deliveries) sendJson(res, 403, { error: tr('entregas desligadas (precisam do terminal: acesso local)') });
      else if (!isRead) methodNotAllowed(res, 'GET');
      else if (!trusted(req)) sendJson(res, 403, { error: tr('as entregas só abrem pelo próprio computador (http://localhost)') });
      else if (path === '/api/deliveries')
        deliveries.list().then(
          (list) => sendJson(res, 200, { deliveries: list }),
          (err) => fail(res, err),
        );
      else if (path.startsWith('/api/deliveries/file/')) {
        const att = deliveries.attachment(decodeURIComponent(path.slice('/api/deliveries/file/'.length)));
        if (!att) sendJson(res, 404, { error: tr('anexo desconhecido: atualize a lista de entregas') });
        else if (att.kind === 'capture') sendFile(res, att.data, att.type, att.name);
        else if (!deps.files) sendJson(res, 404, { error: tr('arquivos desligados') });
        else
          deps.files.get(att.path).then(
            (result) =>
              'data' in result ? sendFile(res, result.data, att.type, att.name) : sendJson(res, result.status, { error: result.error }),
            (err) => fail(res, err),
          );
      } else sendJson(res, 404, { error: tr('rota desconhecida') });
      return true;
    }
    if (path === '/api/host/files/poll' || path === '/api/host/files/ack') {
      // Only the host helper, through the local port (never the remote one); outside Docker, only through loopback.
      const files = deps.files;
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!files) sendJson(res, 403, { error: tr('arquivos desligados') });
      else if (!trusted(req) || (!deps.inDocker && !isLoopbackAddress(req.socket.remoteAddress))) {
        sendJson(res, 403, { error: tr('só o auxiliar do próprio computador') });
      } else if (path === '/api/host/files/poll') {
        req.resume();
        hostWait(res, url, (waitMs, signal) => files.pollWait(waitMs, signal)).then(
          (list) => list && sendJson(res, 200, { files: list }),
          (err) => fail(res, err),
        );
      } else {
        readJson(req, 36 * 1024 * 1024)
          .then((body) => {
            files.ack(body);
            sendJson(res, 200, { ok: true });
          })
          .catch((err) => fail(res, err));
      }
      return true;
    }
    if (path === '/api/host/dictation/poll' || path === '/api/host/dictation/ack') {
      // Only the host helper, through the local port (never the remote one); outside Docker, only through loopback.
      const dictation = deps.dictation;
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!dictation) sendJson(res, 403, { error: tr('ditado desligado') });
      else if (!trusted(req) || (!deps.inDocker && !isLoopbackAddress(req.socket.remoteAddress))) {
        sendJson(res, 403, { error: tr('só o auxiliar do próprio computador') });
      } else if (path === '/api/host/dictation/poll') {
        req.resume();
        hostWait(res, url, (waitMs, signal) => dictation.pollWait(waitMs, signal)).then(
          (list) => list && sendJson(res, 200, { dictations: list }),
          (err) => fail(res, err),
        );
      } else {
        readJson(req, 512 * 1024)
          .then((body) => {
            dictation.ack(body);
            sendJson(res, 200, { ok: true });
          })
          .catch((err) => fail(res, err));
      }
      return true;
    }
    if (path === '/api/host/spawn/poll' || path === '/api/host/spawn/ack') {
      // Only the host helper, through the local port (never the remote one); outside Docker, only through loopback.
      const spawn = deps.spawn;
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!spawn) sendJson(res, 403, { error: tr('novo agente pelo escritório desligado') });
      else if (!trusted(req) || (!deps.inDocker && !isLoopbackAddress(req.socket.remoteAddress))) {
        sendJson(res, 403, { error: tr('só o auxiliar do próprio computador') });
      } else if (path === '/api/host/spawn/poll') {
        req.resume();
        sendJson(res, 200, { spawns: spawn.poll() });
      } else {
        readJson(req)
          .then((body) => {
            spawn.ack(body);
            sendJson(res, 200, { ok: true });
          })
          .catch((err) => fail(res, err));
      }
      return true;
    }
    if (isMessagesPath(path)) {
      // Messages go into the session as if you had typed them: the same lock (feature on + local Host).
      if (!deps.messages) {
        sendJson(res, 403, {
          error: tr(
            'mensagens pelo escritório desligadas: só funcionam com o Crew acessível apenas pelo próprio computador (e sem CREW_MENSAGENS=0)',
          ),
        });
      } else if (!trusted(req)) {
        sendJson(res, 403, { error: tr('mensagens só são mandadas pelo próprio computador (http://localhost ou http://127.0.0.1)') });
      } else {
        deps.messages(req, res, path);
      }
      return true;
    }
    if (path.startsWith('/api/agents/')) {
      if (!isRead) {
        methodNotAllowed(res, 'GET');
        return true;
      }
      let id: string;
      try {
        id = decodeURIComponent(path.slice('/api/agents/'.length));
      } catch {
        sendJson(res, 400, { error: tr('id inválido') });
        return true;
      }
      const detail = office.detail(id);
      if (detail) sendJson(res, 200, detail);
      else sendJson(res, 404, { error: tr('agente não encontrado') });
      return true;
    }
    if (path === '/api/rooms/rename') {
      // Like the character: the same lock as the terminal (local bind + local Host).
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('renomear salas desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('renomear salas só pelo próprio computador (http://localhost)') });
      else
        readJson(req)
          .then((body) => {
            const payload = body as { id?: unknown; name?: unknown };
            if (typeof payload?.id !== 'string' || typeof payload.name !== 'string') throw new HttpError(400, tr('esperado {id, name}'));
            const name = deps.renameRoom?.(payload.id, payload.name);
            if (name === undefined) throw new HttpError(404, tr('sala não encontrada'));
            sendJson(res, 200, { name });
          })
          .catch((err) => fail(res, err));
      return true;
    }
    const brandMatch = /^\/api\/brand\/([^/]+)$/.exec(path);
    if (brandMatch) {
      // The brand shows to everyone, so changing it takes the same local lock as the other settings.
      const name = decodeURIComponent(brandMatch[1]);
      if (method !== 'PUT' && method !== 'DELETE') methodNotAllowed(res, 'PUT, DELETE');
      else if (!deps.brand) sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('trocar a marca desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('a marca só é trocada pelo próprio computador (http://localhost)') });
      else if (!isBrandName(name)) sendJson(res, 404, { error: tr('marca desconhecida: use logo ou signage') });
      else if (method === 'DELETE')
        deps.brand.remove(name).then(
          (removed) => sendJson(res, 200, { removed }),
          (err) => fail(res, err),
        );
      else
        readJson(req, uploadBodyLimit(BRAND_MAX_BYTES))
          .then(async (body) => {
            const upload = parsePngUpload(body, BRAND_MAX_BYTES);
            if ('error' in upload) throw new HttpError(400, upload.error);
            await deps.brand!.set(name, upload.png);
            sendJson(res, 200, { name, bytes: upload.png.length, width: upload.width, height: upload.height });
          })
          .catch((err) => fail(res, err));
      return true;
    }
    const iconMatch = /^\/api\/engines\/([^/]+)\/icon$/.exec(path);
    if (iconMatch) {
      const id = decodeURIComponent(iconMatch[1]);
      const icons = deps.engineIcons;
      if (method === 'GET' || method === 'HEAD') {
        // The icon is a picture the page shows: no lock, like the rest of what the snapshot exposes.
        if (!icons) sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
        else
          icons.read(id).then(
            (image) => {
              if (!image) return sendJson(res, 404, { error: tr('esta engine não tem ícone') });
              const etag = `"${image.sha256}"`;
              const headers = {
                'Cache-Control': 'no-cache',
                ETag: etag,
                'X-Content-Type-Options': 'nosniff',
                'Content-Type': 'image/png',
                'Content-Length': image.body.length,
              };
              const inm = req.headers['if-none-match'];
              if (typeof inm === 'string' && inm.split(',').some((tag) => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag)) {
                res.writeHead(304, headers);
                return void res.end();
              }
              res.writeHead(200, headers);
              res.end(method === 'HEAD' ? undefined : image.body);
            },
            (err) => fail(res, err),
          );
      } else if (method !== 'PUT' && method !== 'DELETE') methodNotAllowed(res, 'GET, PUT, DELETE');
      else if (!icons) sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('editar engines desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('editar engines só pelo próprio computador (http://localhost)') });
      else if (method === 'DELETE')
        icons.remove(id).then(
          (engine) => (engine ? sendJson(res, 200, engine) : sendJson(res, 404, { error: tr('engine não encontrada') })),
          (err) => fail(res, err),
        );
      else
        readJson(req, uploadBodyLimit(ENGINE_ICON_MAX_BYTES))
          .then(async (body) => {
            const upload = parsePngUpload(body, ENGINE_ICON_MAX_BYTES);
            if ('error' in upload) throw new HttpError(400, upload.error);
            const engine = await icons.set(id, upload.png);
            if (!engine) throw new HttpError(404, tr('engine não encontrada'));
            sendJson(res, 200, engine);
          })
          .catch((err) => fail(res, err));
      return true;
    }
    if (path === '/api/search') {
      // Reads names and project folders the snapshot already shows: no local lock, like the snapshot.
      if (!isRead) methodNotAllowed(res, 'GET');
      else if (!deps.search) sendJson(res, 404, { error: tr('busca desligada') });
      else {
        const text = (url.searchParams.get('q') ?? '').slice(0, 200);
        const limit = Number(url.searchParams.get('limit') ?? 20);
        deps.search(text, Number.isFinite(limit) ? limit : 20).then(
          (hits) => sendJson(res, 200, { hits }),
          (err) => fail(res, err),
        );
      }
      return true;
    }
    if (path === '/api/styles' || path.startsWith('/api/styles/')) {
      const styles = deps.styles;
      if (!styles) sendJson(res, 404, { error: tr('estilos desligados') });
      else if (path === '/api/styles' && isRead) sendJson(res, 200, { styles: styles.list() });
      else if (path !== '/api/styles' && method === 'GET') methodNotAllowed(res, 'DELETE');
      else if (path === '/api/styles' && method !== 'POST') methodNotAllowed(res, 'GET, POST');
      else if (path !== '/api/styles' && method !== 'DELETE') methodNotAllowed(res, 'DELETE');
      // Saving and deleting change what the editor offers: the same lock as editing a character.
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('estilos desligados: só funcionam com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('os estilos só são editados pelo próprio computador (http://localhost)') });
      else if (method === 'DELETE') {
        let id: string;
        try {
          id = decodeURIComponent(path.slice('/api/styles/'.length));
        } catch {
          sendJson(res, 400, { error: tr('id inválido') });
          return true;
        }
        if (styles.remove(id)) sendJson(res, 200, { ok: true });
        else sendJson(res, 404, { error: tr('estilo não encontrado') });
      } else
        readJson(req)
          .then((body) => {
            try {
              sendJson(res, 200, styles.add(body));
            } catch (err) {
              if (err instanceof StyleLimitError) throw new HttpError(409, tr('limite de estilos salvos atingido: apague algum'));
              if (err instanceof RangeError)
                throw new HttpError(400, tr('estilo inválido: nome de 1 a 24 caracteres, corpo, seed e peças do editor'));
              throw err;
            }
          })
          .catch((err) => fail(res, err));
      return true;
    }
    if (path === '/api/accounts/rename') {
      // Same lock as renaming a room: local bind and local Host only.
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('renomear contas desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('renomear contas só pelo próprio computador (http://localhost)') });
      else
        readJson(req)
          .then((body) => {
            const payload = body as { id?: unknown; name?: unknown };
            if (typeof payload?.id !== 'string' || typeof payload.name !== 'string') throw new HttpError(400, tr('esperado {id, name}'));
            const name = deps.renameAccount?.(payload.id, payload.name);
            if (name === undefined) throw new HttpError(404, tr('conta não encontrada'));
            sendJson(res, 200, { name });
          })
          .catch((err) => fail(res, err));
      return true;
    }
    if (path === '/api/engines/update') {
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else if (!deps.terminal)
        sendJson(res, 403, { error: tr('editar engines desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
      else if (!trusted(req)) sendJson(res, 403, { error: tr('editar engines só pelo próprio computador (http://localhost)') });
      else
        readJson(req)
          .then((body) => {
            const payload = body as { id?: unknown; name?: unknown; color?: unknown };
            if (typeof payload?.id !== 'string' || (payload.name === undefined && payload.color === undefined))
              throw new HttpError(400, tr('esperado {id, name?, color?}'));
            let engine: EngineInfo | undefined;
            try {
              engine = deps.updateEngine?.(payload.id, { name: payload.name, color: payload.color });
            } catch (err) {
              if (err instanceof RangeError) throw new HttpError(400, tr('valor inválido: nome de 1 a 24 caracteres e cor #rrggbb'));
              throw err;
            }
            if (!engine) throw new HttpError(404, tr('engine não encontrada'));
            sendJson(res, 200, engine);
          })
          .catch((err) => fail(res, err));
      return true;
    }
    if (path === '/api/stats' || path.startsWith('/api/stats/')) {
      handleStatsRoute(req, res, url, deps.stats, sendJson);
      return true;
    }
    if (path === '/api/demo') {
      // Turns demo mode on for everyone.
      if (method !== 'POST') methodNotAllowed(res, 'POST');
      else handleDemo(req, res).catch((err) => fail(res, err));
      return true;
    }
    if (deps.timeline?.(req, res, url)) return true;
    sendJson(res, 404, { error: tr('rota desconhecida') });
    return true;
  };
}
