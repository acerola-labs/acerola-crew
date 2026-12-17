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

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** What the route handlers need: the registry, the project lister and the attachment store (the last two are optional). */
interface RouteDeps {
  registry: MessageRegistry;
  listFiles?: ProjectLister;
  attachments?: AttachmentStore;
}

/** POST /api/messages/attachments: stores an attachment for the next message. */
const attachHandler =
  ({ attachments }: RouteDeps): Handler =>
  async (req, res) => {
    if (!attachments) return sendJson(res, 403, { error: tr('anexos desligados') });
    const parsed = parseAttachment(await readJson(req, ATTACHMENT_BODY_MAX));
    if ('error' in parsed) return sendJson(res, 400, { error: parsed.error });
    const stored = attachments.put(parsed);
    if ('error' in stored) return sendJson(res, 429, { error: stored.error });
    sendJson(res, 201, { id: stored.id, name: parsed.name, size: parsed.data.length });
  };

/** GET /api/messages/files/:agentId?q=text: the project's files that match the text typed after `@`. */
async function sendProjectFiles(deps: RouteDeps, req: IncomingMessage, res: ServerResponse, agentId: string): Promise<void> {
  const root = deps.registry.projectOf(agentId);
  if (!root) return sendJson(res, 404, { error: tr('agente desconhecido: ele já saiu do escritório?') });
  if (!deps.listFiles) return sendJson(res, 503, { error: tr('arquivos desligados') });
  const listed = await deps.listFiles(root);
  if ('error' in listed) return sendJson(res, listed.status, { error: listed.error });
  const query = (new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '').slice(0, QUERY_MAX);
  sendJson(res, 200, { files: rankFiles(listed.files, query), truncated: listed.truncated });
}

/** How POST /api/messages answers each way the registry can refuse a message. */
const SEND_REFUSALS: Record<'not-found' | 'unavailable' | 'too-many', (reason: string) => [number, string]> = {
  'not-found': () => [404, tr('agente desconhecido: ele já saiu do escritório?')],
  unavailable: (reason) => [409, reason],
  'too-many': () => [429, tr('já há {0} mensagens esperando a entrega para este agente: espere a sessão buscar', [MAX_OPEN])],
};

/** POST /api/messages: queues a message for an agent. */
const sendHandler =
  ({ registry }: RouteDeps): Handler =>
  async (req, res) => {
    const result = registry.send(await readJson(req));
    if ('message' in result) return sendJson(res, 201, result.message);
    const reason = result.error === 'unavailable' ? result.reason : '';
    const [status, error] = SEND_REFUSALS[result.error](reason);
    sendJson(res, status, { error });
  };

/** POST /api/mod/inbox: hands the session's messages over and marks presence. */
const inboxHandler =
  ({ registry }: RouteDeps): Handler =>
  async (req, res) => {
    const body = await readJson(req);
    const messages = registry.inbox(body);
    sendJson(res, 200, registry.lacksCommands(body) ? { messages, needCommands: true } : { messages });
  };

/** POST /api/mod/inbox/ack: records the delivery results of the plugin. */
const ackHandler =
  ({ registry }: RouteDeps): Handler =>
  async (req, res) => {
    registry.ack(await readJson(req));
    sendJson(res, 200, { ok: true });
  };

/** POST /api/codex/bridge/poll: hands the Codex helper its messages. */
const codexPollHandler =
  ({ registry }: RouteDeps): Handler =>
  async (req, res) => {
    sendJson(res, 200, { messages: registry.codexPoll(await readJson(req)) });
  };

/** POST /api/codex/bridge/ack: records the delivery results of the Codex helper. */
const codexAckHandler =
  ({ registry }: RouteDeps): Handler =>
  async (req, res) => {
    registry.codexAck(await readJson(req));
    sendJson(res, 200, { ok: true });
  };

/** Runs a POST handler, answering 405 to any other method and turning a failure into the JSON error. */
function post(req: IncomingMessage, res: ServerResponse, handler: Handler): void {
  if ((req.method ?? 'GET') !== 'POST') return methodNotAllowed(res, 'POST');
  handler(req, res).catch((err) => fail(res, err));
}

/** Handles the three GET routes with an id (commands, files, message status). */
function getById(deps: RouteDeps, req: IncomingMessage, res: ServerResponse, path: string): void {
  const commands = COMMANDS.exec(path);
  const listing = FILES.exec(path);
  const match = commands ?? listing ?? ITEM.exec(path);
  if (!match) return sendJson(res, 404, { error: tr('rota desconhecida') });
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed(res, 'GET');
  const id = decodeSegment(match[1]);
  if (id === undefined) return sendJson(res, 400, { error: tr('id inválido') });
  if (commands) return sendJson(res, 200, { commands: deps.registry.commandsOf(id) });
  if (listing) return void sendProjectFiles(deps, req, res, id).catch((err) => fail(res, err));
  sendMessageStatus(deps.registry, res, id);
}

/** Decodes a URL path segment; undefined when it is not valid percent-encoding. */
function decodeSegment(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** GET /api/messages/:id: the status of one message, or 404. */
function sendMessageStatus(registry: MessageRegistry, res: ServerResponse, id: string): void {
  const msg = registry.get(id);
  if (msg) sendJson(res, 200, msg);
  else sendJson(res, 404, { error: tr('mensagem desconhecida: ela já foi resolvida há mais de 10 min ou o Crew reiniciou') });
}

/** Creates the router for the message, inbox and Codex bridge routes; the returned handler answers each path. */
export function createMessageRoutes(
  registry: MessageRegistry,
  listFiles?: ProjectLister,
  /** The store for the message attachments (the same as the registry's); without it, the box does not accept attachments. */
  attachments?: AttachmentStore,
): (req: IncomingMessage, res: ServerResponse, path: string) => void {
  const deps: RouteDeps = { registry, listFiles, attachments };
  const postRoutes: Record<string, Handler> = {
    '/api/messages': sendHandler(deps),
    '/api/messages/attachments': attachHandler(deps),
    '/api/mod/inbox': inboxHandler(deps),
    '/api/mod/inbox/ack': ackHandler(deps),
    '/api/codex/bridge/poll': codexPollHandler(deps),
    '/api/codex/bridge/ack': codexAckHandler(deps),
  };
  return (req, res, path) => {
    const handler = Object.hasOwn(postRoutes, path) ? postRoutes[path] : undefined;
    if (handler) return post(req, res, handler);
    getById(deps, req, res, path);
  };
}
