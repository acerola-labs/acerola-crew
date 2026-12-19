// The routes that change what the office shows: renaming a room or an account, editing an engine and the saved character
// styles. Changing them acts on the office, so each takes the same lock as the terminal (local bind + local Host).
import type { EngineInfo } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { StyleLimitError } from '../../model/styles.module';
import { decodeIdOrReply, HttpError, methodNotAllowed, readJson, runAsync, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** The refusal messages and the rename of a "rename by id" route. */
interface RenameRoute {
  disabled: string;
  notLocal: string;
  notFound: string;
  rename: (context: ApiContext, id: string, name: string) => string | undefined;
}

/** Method and lock checks of a POST route that needs the terminal lock; answers the refusal and returns false. */
function allowedPost({ res, method, trusted, shared }: ApiContext, messages: { disabled: string; notLocal: string }): boolean {
  if (method !== 'POST') methodNotAllowed(res, 'POST');
  else if (!shared.deps.terminal) sendJson(res, 403, { error: messages.disabled });
  else if (!trusted) sendJson(res, 403, { error: messages.notLocal });
  else return true;
  return false;
}

/** POST of a {id, name} rename: validates the body, renames and answers with the name now in use. */
function handleRename(context: ApiContext, route: RenameRoute): void {
  if (!allowedPost(context, route)) return;
  const { req, res } = context;
  runAsync(res, async () => {
    const payload = (await readJson(req)) as { id?: unknown; name?: unknown };
    if (typeof payload?.id !== 'string' || typeof payload.name !== 'string') throw new HttpError(400, tr('esperado {id, name}'));
    const name = route.rename(context, payload.id, payload.name);
    if (name === undefined) throw new HttpError(404, route.notFound);
    sendJson(res, 200, { name });
  });
}

/** POST /api/rooms/rename: like the character, the same lock as the terminal. */
export function handleRoomRename(context: ApiContext): void {
  handleRename(context, {
    disabled: tr('renomear salas desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
    notLocal: tr('renomear salas só pelo próprio computador (http://localhost)'),
    notFound: tr('sala não encontrada'),
    rename: ({ shared }, id, name) => shared.deps.renameRoom?.(id, name),
  });
}

/** POST /api/accounts/rename: same lock as renaming a room. */
export function handleAccountRename(context: ApiContext): void {
  handleRename(context, {
    disabled: tr('renomear contas desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
    notLocal: tr('renomear contas só pelo próprio computador (http://localhost)'),
    notFound: tr('conta não encontrada'),
    rename: ({ shared }, id, name) => shared.deps.renameAccount?.(id, name),
  });
}

/** Applies the engine patch; a bad value (RangeError) becomes a 400. */
function updateEngine(context: ApiContext, payload: { id: string; name?: unknown; color?: unknown }): EngineInfo | undefined {
  try {
    return context.shared.deps.updateEngine?.(payload.id, { name: payload.name, color: payload.color });
  } catch (err) {
    if (err instanceof RangeError) throw new HttpError(400, tr('valor inválido: nome de 1 a 24 caracteres e cor #rrggbb'));
    throw err;
  }
}

/** POST /api/engines/update {id, name?, color?}: changes the name and/or color of an engine. */
export function handleEngineUpdate(context: ApiContext): void {
  const messages = {
    disabled: tr('editar engines desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
    notLocal: tr('editar engines só pelo próprio computador (http://localhost)'),
  };
  if (!allowedPost(context, messages)) return;
  const { req, res } = context;
  runAsync(res, async () => {
    const payload = (await readJson(req)) as { id?: unknown; name?: unknown; color?: unknown };
    if (typeof payload?.id !== 'string' || (payload.name === undefined && payload.color === undefined))
      throw new HttpError(400, tr('esperado {id, name?, color?}'));
    const engine = updateEngine(context, { id: payload.id, name: payload.name, color: payload.color });
    if (!engine) throw new HttpError(404, tr('engine não encontrada'));
    sendJson(res, 200, engine);
  });
}

/** Method check of /api/styles and /api/styles/:id; answers the 405 and returns false. */
function styleMethodAllowed({ res, path, method }: ApiContext): boolean {
  const root = path === '/api/styles';
  if (!root && method === 'GET') methodNotAllowed(res, 'DELETE');
  else if (root && method !== 'POST') methodNotAllowed(res, 'GET, POST');
  else if (!root && method !== 'DELETE') methodNotAllowed(res, 'DELETE');
  else return true;
  return false;
}

/** POST /api/styles: saves a style; a bad body is a 400 and the limit a 409. */
function saveStyle({ req, res }: ApiContext, add: (body: unknown) => unknown): void {
  runAsync(res, async () => {
    const body = await readJson(req);
    try {
      sendJson(res, 200, add(body));
    } catch (err) {
      if (err instanceof StyleLimitError) throw new HttpError(409, tr('limite de estilos salvos atingido: apague algum'));
      if (err instanceof RangeError)
        throw new HttpError(400, tr('estilo inválido: nome de 1 a 24 caracteres, corpo, seed e peças do editor'));
      throw err;
    }
  });
}

/** GET|POST /api/styles and DELETE /api/styles/:id: the saved character styles. */
export function handleStyles(context: ApiContext): void {
  const { res, path, method, isRead, trusted, shared } = context;
  const styles = shared.deps.styles;
  if (!styles) return sendJson(res, 404, { error: tr('estilos desligados') });
  if (path === '/api/styles' && isRead) return sendJson(res, 200, { styles: styles.list() });
  if (!styleMethodAllowed(context)) return;
  // Saving and deleting change what the editor offers: the same lock as editing a character.
  if (!shared.deps.terminal) {
    return sendJson(res, 403, { error: tr('estilos desligados: só funcionam com o Crew acessível apenas pelo próprio computador') });
  }
  if (!trusted) return sendJson(res, 403, { error: tr('os estilos só são editados pelo próprio computador (http://localhost)') });
  if (method !== 'DELETE') return saveStyle(context, (body) => styles.add(body));
  const id = decodeIdOrReply(res, path.slice('/api/styles/'.length));
  if (id === undefined) return;
  if (styles.remove(id)) sendJson(res, 200, { ok: true });
  else sendJson(res, 404, { error: tr('estilo não encontrado') });
}
