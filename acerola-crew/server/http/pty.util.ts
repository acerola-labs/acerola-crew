// Routes of the interactive terminal (PtyManager, server/pty/manager.ts):
//   GET  /api/pty                      resource status and open terminals
//   POST /api/pty                      {cwd, account?, cols?, rows?}: new Claude Code session
//   GET  /api/pty/:id/stream           SSE: reset (saved screen) | data | exit
//   POST /api/pty/:id/input|resize|close
//   POST /api/agents/:id/stop          ends the agent (here or in another terminal)
//   POST /api/agents/:id/takeover      takes over the session: ends it there and resumes it here
// Whoever controls one of these terminals runs commands on the machine: only connections from the computer itself, with a
// local Host and (when the browser sends it) an Origin of the same origin. The edge (http/guard.ts) already requires JSON on POST.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PtyError, type PtyManager } from '../pty/manager.module';
import { HttpError, readJson, sendJson } from './app.module';
import { isLoopbackHost } from './guard.util';
import { tr } from '../../shared/i18n.module';

/** /api/agents/:id/(stop|takeover) (ids never contain '/'). */
const AGENT_ACTION_ROUTE = /^\/api\/agents\/([^/]+)\/(stop|takeover)$/;

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const address = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  return address === '::1' || address.startsWith('127.');
}

/** Reason for refusing the request, or null. */
export function ptyRequestProblem(req: IncomingMessage): string | null {
  if (!isLoopbackAddress(req.socket.remoteAddress)) return tr('o terminal interativo só pode ser usado no próprio computador');
  const host = req.headers.host;
  if (!isLoopbackHost(host)) return tr('abra o Crew por http://localhost para usar o terminal interativo');
  const origin = req.headers.origin;
  if (typeof origin === 'string') {
    let same = false;
    try {
      same = new URL(origin).host.toLowerCase() === String(host).trim().toLowerCase();
    } catch {
      same = false;
    }
    if (!same) return tr('origem não permitida para o terminal interativo');
  }
  // Browsers mark requests from another site (or from another localhost port = "same-site").
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return tr('origem não permitida para o terminal interativo');
  return null;
}

function fail(res: ServerResponse, err: unknown): void {
  if (res.headersSent) return void res.destroy();
  if (err instanceof HttpError || err instanceof PtyError) sendJson(res, err.status, { error: err.message });
  else sendJson(res, 500, { error: tr('erro interno') });
}

function notAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('Allow', allow);
  sendJson(res, 405, { error: tr('método não permitido') });
}

function noContent(res: ServerResponse): void {
  res.writeHead(204, { 'Cache-Control': 'no-store' });
  res.end();
}

function decode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, tr('id inválido'));
  }
}

/** The request being served and the terminal manager it talks to. */
interface PtyCall {
  ptys: PtyManager;
  req: IncomingMessage;
  res: ServerResponse;
  method: string;
}

/** What a POST on a terminal does (`/api/pty/:id/<action>`). */
const TERMINAL_ACTIONS = new Map<string, (ptys: PtyManager, id: string, body: Record<string, unknown>) => void>([
  ['input', (ptys, id, body) => ptys.input(id, body?.data)],
  ['resize', (ptys, id, body) => ptys.resize(id, body?.cols, body?.rows)],
  ['close', (ptys, id) => ptys.close(id)],
]);

/** POST /api/agents/:id/stop|takeover. */
async function handleAgentAction({ ptys, req, res, method }: PtyCall, action: RegExpExecArray): Promise<void> {
  if (method !== 'POST') return notAllowed(res, 'POST');
  const body = (await readJson(req)) as Record<string, unknown>;
  const id = decode(action[1]);
  if (action[2] === 'stop') {
    await ptys.stop(id);
    return noContent(res);
  }
  return sendJson(res, 201, await ptys.takeover(id, { cols: body?.cols, rows: body?.rows }));
}

/** GET/POST /api/pty: the status and list, or a new terminal. */
async function handleCollection({ ptys, req, res, method }: PtyCall): Promise<void> {
  if (method === 'GET') return sendJson(res, 200, { status: ptys.status(), ptys: ptys.list() });
  if (method !== 'POST') return notAllowed(res, 'GET, POST');
  const body = (await readJson(req)) as Record<string, unknown>;
  return sendJson(res, 201, ptys.create({ cwd: body?.cwd, account: body?.account, cols: body?.cols, rows: body?.rows }));
}

/** /api/pty/:id/(stream|input|resize|close). */
async function handleTerminal(call: PtyCall, rawId: string, act: string | undefined): Promise<void> {
  const { ptys, req, res, method } = call;
  const id = decode(rawId);
  if (act === 'stream') {
    if (method !== 'GET') return notAllowed(res, 'GET');
    return ptys.attach(id, req, res);
  }
  if (method !== 'POST') return notAllowed(res, 'POST');
  const body = (await readJson(req)) as Record<string, unknown>;
  const action = act === undefined ? undefined : TERMINAL_ACTIONS.get(act);
  if (!action) throw new HttpError(404, tr('rota desconhecida'));
  action(ptys, id, body);
  noContent(res);
}

async function handle(call: PtyCall, path: string): Promise<void> {
  const problem = ptyRequestProblem(call.req);
  if (problem) throw new HttpError(403, problem);
  const action = AGENT_ACTION_ROUTE.exec(path);
  if (action) return handleAgentAction(call, action);
  const [rawId, act] = path.slice('/api/pty'.length).split('/').filter(Boolean);
  if (!rawId) return handleCollection(call);
  return handleTerminal(call, rawId, act);
}

/** Builds the request handler for the /api/pty and /api/agents/:id/* routes. */
export function createPtyRoutes(ptys: PtyManager): (req: IncomingMessage, res: ServerResponse, path: string) => void {
  return (req, res, path) => {
    handle({ ptys, req, res, method: req.method ?? 'GET' }, path).catch((err) => fail(res, err));
  };
}
