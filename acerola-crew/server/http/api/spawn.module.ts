// The routes of "New agent": opening a session in the Claude app, the folders suggested, the attachments and the status of a
// request. They run code on the computer, so the same lock as the messages.
import { tr } from '../../../shared/i18n.module';
import { ATTACHMENT_BODY_MAX, parseAttachment } from '../../spawn/attachments.module';
import type { SpawnService } from '../../spawn/spawn.module';
import { fail, methodNotAllowed, readJson, runAsync, sendJson, submitErrorStatus } from './response.util';
import type { ApiContext } from './types.type';

/** GET /api/spawn/folders: the recent projects suggested in "New agent". */
function handleFolders({ res, isRead, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  (shared.deps.spawnFolders ?? (async () => []))().then(
    (folders) => sendJson(res, 200, { folders }),
    (err) => fail(res, err),
  );
}

/** POST /api/spawn/attachments: stores an attachment for the next request. */
function handleAttachments({ req, res, method, shared }: ApiContext): void {
  const store = shared.deps.attachments;
  if (method !== 'POST') return methodNotAllowed(res, 'POST');
  if (!store) return sendJson(res, 403, { error: tr('anexos desligados') });
  runAsync(res, async () => {
    const attachment = parseAttachment(await readJson(req, ATTACHMENT_BODY_MAX));
    if ('error' in attachment) return sendJson(res, 400, { error: attachment.error });
    const stored = store.put(attachment);
    if ('error' in stored) return sendJson(res, 429, { error: stored.error });
    sendJson(res, 201, { id: stored.id, name: attachment.name, size: attachment.data.length });
  });
}

/** POST /api/spawn: submits a new agent request. */
function handleSubmit({ req, res, shared }: ApiContext): void {
  const spawn = shared.deps.spawn!;
  runAsync(res, async () => {
    const outcome = spawn.submit(await readJson(req));
    if ('spawn' in outcome) return sendJson(res, 201, outcome.spawn);
    sendJson(res, submitErrorStatus(outcome.error), { error: outcome.reason });
  });
}

/** Handlers of the fixed sub-routes of /api/spawn. */
const SPAWN_SUBROUTES: Record<string, (context: ApiContext) => void> = {
  '/api/spawn/folders': handleFolders,
  '/api/spawn/attachments': handleAttachments,
};

/** /api/spawn: the availability (GET) and a new request (POST). */
function handleRoot(context: ApiContext, spawn: SpawnService): void {
  const { res, method, isRead } = context;
  if (isRead) return sendJson(res, 200, { available: spawn.available(), mode: spawn.mode() });
  if (method === 'POST') return handleSubmit(context);
  methodNotAllowed(res, 'GET, POST');
}

/** /api/spawn/:id: the status of a request. */
function handleStatus({ res, path, isRead }: ApiContext, spawn: SpawnService): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const info = spawn.get(decodeURIComponent(path.slice('/api/spawn/'.length)));
  if (info) sendJson(res, 200, info);
  else sendJson(res, 404, { error: tr('pedido desconhecido') });
}

/** /api/spawn and /api/spawn/*: opens a new session in the Claude app; it runs code on the computer. */
export function handleSpawn(context: ApiContext): void {
  const { res, path, trusted, shared } = context;
  const spawn = shared.deps.spawn;
  if (!spawn) return sendJson(res, 403, { error: tr('novo agente pelo escritório desligado') });
  if (!trusted) return sendJson(res, 403, { error: tr('agentes novos só são abertos pelo próprio computador (http://localhost)') });
  const subroute = Object.hasOwn(SPAWN_SUBROUTES, path) ? SPAWN_SUBROUTES[path] : undefined;
  if (subroute) return subroute(context);
  if (path === '/api/spawn') return handleRoot(context, spawn);
  handleStatus(context, spawn);
}
