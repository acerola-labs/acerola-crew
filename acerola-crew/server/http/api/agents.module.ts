// The routes about agents: one agent's detail, its terminal stream, the terminal session history, the interactive terminal
// (and the stop/takeover actions) and the project character editor.
import { NAME_MAX, parseAppearanceParts, parseCharacterName, parseSeed } from '../../../shared/appearance/appearance.module';
import { tr } from '../../../shared/i18n.module';
import { handleSessionsRoute } from '../sessions.util';
import { decodeIdOrReply, HttpError, methodNotAllowed, readJson, runAsync, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** GET /api/agents/:id/terminal (ids never contain '/'). */
export const TERMINAL_ROUTE = /^\/api\/agents\/([^/]+)\/terminal$/;
/** POST /api/agents/:id/stop|takeover (interactive terminal). */
export const AGENT_ACTION_ROUTE = /^\/api\/agents\/[^/]+\/(stop|takeover)$/;
/** PUT|DELETE /api/agents/:id/character: the project's character (see Office.setCharacter). */
export const CHARACTER_ROUTE = /^\/api\/agents\/([^/]+)\/character$/;
const NOT_EDITABLE = tr('agente não encontrado: só o agente principal de uma sessão aberta tem personagem editável');

/** GET /api/agents/:id/terminal: attaches to the agent's terminal stream (local computer only). */
export function handleTerminal({ req, res, path, method, trusted, shared }: ApiContext): void {
  if (method !== 'GET') return methodNotAllowed(res, 'GET');
  if (!shared.terminals) {
    return sendJson(res, 403, { error: tr('terminal desligado: ele só funciona com o Crew acessível apenas pelo próprio computador') });
  }
  if (!trusted) {
    return sendJson(res, 403, { error: tr('o terminal só abre pelo próprio computador (http://localhost ou http://127.0.0.1)') });
  }
  const id = decodeIdOrReply(res, TERMINAL_ROUTE.exec(path)![1]);
  if (id !== undefined) shared.terminals.attach(req, res, id);
}

/** /api/sessions/*: the terminal session history of all tools. */
export function handleSessions({ req, res, path, shared }: ApiContext): void {
  handleSessionsRoute(req, res, path, {
    history: shared.deps.terminal ? shared.deps.sessions : undefined,
    terminals: shared.terminals,
  });
}

/** /api/pty/* and the stop/takeover actions: runs commands on the machine. */
export function handlePty({ req, res, path, shared }: ApiContext): void {
  if (!shared.deps.pty) sendJson(res, 403, { error: tr('terminal interativo desligado (veja o log do servidor)') });
  else shared.deps.pty(req, res, path);
}

/** GET /api/agents/:id: the agent's detail and long history. */
export function handleAgentDetail({ res, path, isRead, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const id = decodeIdOrReply(res, path.slice('/api/agents/'.length));
  if (id === undefined) return;
  const detail = shared.deps.office.detail(id);
  if (detail) sendJson(res, 200, detail);
  else sendJson(res, 404, { error: tr('agente não encontrado') });
}

/** DELETE of the character: back to the draw. */
function resetCharacter({ req, res, shared }: ApiContext, id: string): void {
  req.resume();
  if (shared.deps.office.resetCharacter(id) === 'not-found') return sendJson(res, 404, { error: NOT_EDITABLE });
  sendJson(res, 200, { ok: true });
}

/** PUT of the character: validates the body and saves it for the room. */
async function saveCharacter({ req, res, shared }: ApiContext, id: string): Promise<void> {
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
  const outcome = shared.deps.office.setCharacter(id, { name, seed, parts });
  if (outcome.result === 'not-found') return sendJson(res, 404, { error: NOT_EDITABLE });
  if (outcome.result === 'conflict') return sendJson(res, 409, { error: outcome.message });
  sendJson(res, 200, { ok: true });
}

/** PUT|DELETE /api/agents/:id/character: acts on the office, so the same lock as the terminal (local bind + local Host). */
export function handleCharacter(context: ApiContext): void {
  const { res, path, method, trusted, shared } = context;
  if (method !== 'PUT' && method !== 'DELETE') return methodNotAllowed(res, 'PUT, DELETE');
  if (!shared.deps.terminal) {
    return sendJson(res, 403, {
      error: tr('editar o personagem desligado: só funciona com o Crew acessível apenas pelo próprio computador'),
    });
  }
  if (!trusted) {
    return sendJson(res, 403, { error: tr('o personagem só é editado pelo próprio computador (http://localhost ou http://127.0.0.1)') });
  }
  const id = decodeIdOrReply(res, CHARACTER_ROUTE.exec(path)![1]);
  if (id === undefined) return;
  runAsync(res, async () => (method === 'DELETE' ? resetCharacter(context, id) : saveCharacter(context, id)));
}
