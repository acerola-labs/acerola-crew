// Routes for the messages through the office. The gate (feature on + local Host) was already checked in http/app.ts; the
// guard (http/guard.ts) already required JSON and a local Origin on the POSTs (against CSRF).
//
//   POST /api/messages          (page)    {agentId, text, attachments?}: 201 OutboxMessage (queued) | 400 | 404 | 409 | 429
//                                         (`attachments` = ids from POST /api/messages/attachments; with them the text
//                                         can come empty)
//   GET  /api/messages/:id      (page)    status of the message: 200 OutboxMessage | 404
//   GET  /api/messages/commands/:agentId
//                               (page)    slash commands of the agent's session: 200 {commands: SessionCommand[]}
//   GET  /api/messages/files/:agentId?q=text
//                               (page)    files of the agent's project that match the text, to cite with `@`:
//                                         200 {files: string[], truncated} | 404 | 503 (no host helper)
//   POST /api/messages/attachments
//                               (page)    {name, type?, data (base64)}: an attachment for the next message (an image or a
//                                         file pasted or dragged into the box): 201 {id, name, size} | 400 | 403 | 429
//   POST /api/mod/inbox         (plugin)  {session, account?, commands?}: 200 {messages: InboxMessage[], needCommands?}
//                                         (marks presence; `commands` = the list of the session's slash commands, which the
//                                         plugin sends when it changes or when the response carries `needCommands`)
//   POST /api/mod/inbox/ack     (plugin)  {session, results: [{id, ok, error?}]}: 200 {ok: true}
//   POST /api/codex/bridge/poll (Codex helper on the host, npm run codex:bridge)
//                                         {}: 200 {messages: [{id, account, codexHome, thread, text}]} (marks presence)
//   POST /api/codex/bridge/ack  (helper)  {results: [{id, ok, error?}]}: 200 {ok: true}
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, readJson, sendJson } from '../http/app.module';
import { rankFiles } from '../../shared/messages.module';
import type { ListResult } from '../deliveries/fetcher.module';
import { ATTACHMENT_BODY_MAX, parseAttachment, type AttachmentStore } from '../spawn/attachments.module';
import { InvalidRequest, MAX_OPEN, type MessageRegistry } from './registry.module';
import { tr } from '../../shared/i18n.module';

const ITEM = /^\/api\/messages\/([^/]+)$/;
const COMMANDS = /^\/api\/messages\/commands\/([^/]+)$/;
const FILES = /^\/api\/messages\/files\/([^/]+)$/;
/** Maximum size of the text searched after the `@`. */
const QUERY_MAX = 200;

/** Who lists the files of a project folder (deliveries/fetcher.ts); without it, the `@` lists nothing. */
export type ProjectLister = (root: string) => Promise<ListResult>;

function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('Allow', allow);
  sendJson(res, 405, { error: tr('método não permitido') });
}

function fail(res: ServerResponse, err: unknown): void {
  if (res.headersSent) return void res.destroy();
  if (err instanceof HttpError) sendJson(res, err.status, { error: err.message });
  else if (err instanceof InvalidRequest) sendJson(res, 400, { error: err.message });
  else sendJson(res, 500, { error: tr('erro interno') });
}

/** Creates the router for the message, inbox and Codex bridge routes; the returned handler answers each path. */
export function createMessageRoutes(
  registry: MessageRegistry,
  listFiles?: ProjectLister,
  /** The store for the message attachments (the same as the registry's); without it, the box does not accept attachments. */
  attachments?: AttachmentStore,
): (req: IncomingMessage, res: ServerResponse, path: string) => void {
  const attach = async (req: IncomingMessage, res: ServerResponse) => {
    if (!attachments) return sendJson(res, 403, { error: tr('anexos desligados') });
    const parsed = parseAttachment(await readJson(req, ATTACHMENT_BODY_MAX));
    if ('error' in parsed) return sendJson(res, 400, { error: parsed.error });
    const stored = attachments.put(parsed);
    if ('error' in stored) return sendJson(res, 429, { error: stored.error });
    sendJson(res, 201, { id: stored.id, name: parsed.name, size: parsed.data.length });
  };

  const files = async (req: IncomingMessage, res: ServerResponse, agentId: string) => {
    const root = registry.projectOf(agentId);
    if (!root) return sendJson(res, 404, { error: tr('agente desconhecido: ele já saiu do escritório?') });
    if (!listFiles) return sendJson(res, 503, { error: tr('arquivos desligados') });
    const listed = await listFiles(root);
    if ('error' in listed) return sendJson(res, listed.status, { error: listed.error });
    const query = (new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '').slice(0, QUERY_MAX);
    sendJson(res, 200, { files: rankFiles(listed.files, query), truncated: listed.truncated });
  };

  const send = async (req: IncomingMessage, res: ServerResponse) => {
    const result = registry.send(await readJson(req));
    if ('message' in result) return sendJson(res, 201, result.message);
    switch (result.error) {
      case 'not-found':
        return sendJson(res, 404, { error: tr('agente desconhecido: ele já saiu do escritório?') });
      case 'unavailable':
        return sendJson(res, 409, { error: result.reason });
      case 'too-many':
        return sendJson(res, 429, {
          error: tr('já há {0} mensagens esperando a entrega para este agente: espere a sessão buscar', [MAX_OPEN]),
        });
    }
  };

  const inbox = async (req: IncomingMessage, res: ServerResponse) => {
    const body = await readJson(req);
    const messages = registry.inbox(body);
    sendJson(res, 200, registry.lacksCommands(body) ? { messages, needCommands: true } : { messages });
  };

  const ack = async (req: IncomingMessage, res: ServerResponse) => {
    registry.ack(await readJson(req));
    sendJson(res, 200, { ok: true });
  };

  const codexPoll = async (req: IncomingMessage, res: ServerResponse) => {
    sendJson(res, 200, { messages: registry.codexPoll(await readJson(req)) });
  };

  const codexAck = async (req: IncomingMessage, res: ServerResponse) => {
    registry.codexAck(await readJson(req));
    sendJson(res, 200, { ok: true });
  };

  const post = (req: IncomingMessage, res: ServerResponse, handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>) => {
    if ((req.method ?? 'GET') !== 'POST') return methodNotAllowed(res, 'POST');
    handler(req, res).catch((err) => fail(res, err));
  };

  return (req, res, path) => {
    if (path === '/api/messages') return post(req, res, send);
    if (path === '/api/messages/attachments') return post(req, res, attach);
    if (path === '/api/mod/inbox') return post(req, res, inbox);
    if (path === '/api/mod/inbox/ack') return post(req, res, ack);
    if (path === '/api/codex/bridge/poll') return post(req, res, codexPoll);
    if (path === '/api/codex/bridge/ack') return post(req, res, codexAck);
    const commands = COMMANDS.exec(path);
    const listing = FILES.exec(path);
    const match = commands ?? listing ?? ITEM.exec(path);
    if (!match) return sendJson(res, 404, { error: tr('rota desconhecida') });
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed(res, 'GET');
    let id: string;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      return sendJson(res, 400, { error: tr('id inválido') });
    }
    if (commands) return sendJson(res, 200, { commands: registry.commandsOf(id) });
    if (listing) return void files(req, res, id).catch((err) => fail(res, err));
    const msg = registry.get(id);
    if (msg) sendJson(res, 200, msg);
    else sendJson(res, 404, { error: tr('mensagem desconhecida: ela já foi resolvida há mais de 10 min ou o Crew reiniciou') });
  };
}
