// Routes of /api/permissions (answering from the office). The lock (local bind + local Host) was already checked in
// http/app.ts; the guard (http/guard.ts) already required JSON and a local Origin on POST (against CSRF).
//
//   POST /api/permissions                 (hook)    registers the request: 201 {id, expiresAt} or 200 {skip}
//                                                   (the Codex hook also sends provider: "codex", account and codexHome;
//                                                   in a thread of the parallel channel: 200 {skip: "parallel"})
//   GET  /api/permissions/:id/wait        (hook)    long-poll: {status: pending | decided | released}
//   GET  /api/permissions/:id             (page)    detail with the arguments (command, diff...)
//   POST /api/permissions/:id/decision    (page)    {behavior: allow | deny | terminal | answer, message?, answers?, forSession?, ...}
//                                                   (request 'parallel': the decision goes to the Codex app-server; 503 = channel down)
//
// The calls from the Codex hook (the registration with provider "codex" and the waiting for the requests it registered) go
// through the hook guard (verifyHookCall, codex/http.ts): from outside the loopback only with a nonce and proof of the local
// key (otherwise 403, with no effect at all), and with the proof the response carries the server's proof, without which the
// hook does not decide. The Claude hook's calls never do: in Docker they also arrive through the gateway and without proof.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type CodexHookAuth, verifyHookCall } from '../codex/http.util';
import { HttpError, readJson, sendJson } from '../http/app.module';
import { log } from '../log.module';
import { InvalidRequest, parseDecision, WAIT_MAX_MS, type DecideResult, type PermissionRegistry } from './registry.module';
import { tr } from '../../shared/i18n.module';

const ITEM = /^\/api\/permissions\/([^/]+)(?:\/(wait|decision))?$/;
/** Without the process guard: only the loopback (no key, no proof is valid). */
const LOOPBACK_ONLY: CodexHookAuth = { key: undefined, check: () => false, inDocker: false };
/** Codex hook ids remembered, well above MAX_PENDING: the oldest one that leaves no longer waits for anything. */
const CODEX_IDS_MAX = 1_024;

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

/** Wait time requested in `?timeout=` (seconds), capped at WAIT_MAX_MS. */
export function waitMs(url: URL): number {
  const raw = Number(url.searchParams.get('timeout'));
  if (!Number.isFinite(raw) || raw <= 0) return WAIT_MAX_MS;
  return Math.min(WAIT_MAX_MS, Math.max(50, raw * 1_000));
}

/** Status and body of the answer to a decision, by what the registry said. */
type DecideResponse = () => { status: number; body: unknown };

const DECIDE_RESPONSES: Record<DecideResult, DecideResponse> = {
  ok: () => ({ status: 200, body: { ok: true } }),
  'not-found': () => ({
    status: 404,
    body: { error: tr('pedido desconhecido: já foi respondido, expirou ou foi respondido no terminal') },
  }),
  conflict: () => ({ status: 409, body: { error: tr('este pedido já foi respondido') } }),
  invalid: () => ({ status: 400, body: { error: tr('sugestão de regra desconhecida (ou "nesta sessão") para este pedido') } }),
  'invalid-answer': () => ({
    status: 400,
    body: {
      error: tr(
        'resposta que não serve para este pedido: pergunta se responde com "answer" (cada pergunta uma vez, com as opções dela); os outros pedidos, com "allow" ou "deny"',
      ),
    },
  }),
  unsupported: () => ({
    status: 400,
    body: {
      error: tr(
        'o Codex não aceita esta resposta pelo Crew (interromper, "sempre permitir" ou uma decisão que o pedido não oferece): aprove, recuse ou responda no terminal',
      ),
    },
  }),
  unavailable: () => ({ status: 503, body: { error: tr('o canal com o Codex não está disponível agora: responda no terminal') } }),
};

/** Answers the page's decision. */
function sendDecideResult(res: ServerResponse, outcome: DecideResult): void {
  const response = DECIDE_RESPONSES[outcome];
  if (response) {
    const { status, body } = response();
    return sendJson(res, status, body);
  }
  // A new DecideResult with no handling here: tsc flags the table, and the page never gets left without an answer.
  log.warnOnce(
    `permissions-decide-result:${String(outcome)}`,
    tr('Pedidos de permissão: resultado de decisão sem tratamento na rota ({0}).', [String(outcome)]),
  );
  sendJson(res, 500, { error: tr('erro interno') });
}

/** The id of a route (percent-decoded), or undefined when it is not valid. */
function decodeId(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

/** Whether the body is a registration from the Codex hook. */
function isCodexBody(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { provider?: unknown }).provider === 'codex';
}

/** What a route of one request needs. */
interface ItemCall {
  req: IncomingMessage;
  res: ServerResponse;
  id: string;
  codexHook: CodexHookAuth | undefined;
}

/** A route of /api/permissions/:id: the methods it accepts, the `Allow` header and what it does. */
interface ItemRoute {
  methods: readonly string[];
  allow: string;
  run: (call: ItemCall) => void;
}

/** The routes of /api/permissions, answering the requests through the registry. */
class PermissionRoutes {
  /**
   * Requests that the Codex hook registered: waiting for them goes through the same guard. The registration is not enough to
   * tell: the detail disappears as soon as there is a decision, which is exactly the answer that needs the proof.
   */
  private readonly codexIds = new Set<string>();
  private readonly itemRoutes: Record<string, ItemRoute> = {
    wait: { methods: ['GET'], allow: 'GET', run: (call) => this.wait(call) },
    decision: { methods: ['POST'], allow: 'POST', run: (call) => void this.decide(call).catch((err) => fail(call.res, err)) },
    detail: { methods: ['GET', 'HEAD'], allow: 'GET', run: (call) => this.detail(call) },
  };

  constructor(private readonly registry: PermissionRegistry) {}

  /** Codex hook call: false = refused (already answered 403). With the proof, the response already carries the server's. */
  private codexAllowed(req: IncomingMessage, res: ServerResponse, codexHook: CodexHookAuth | undefined): boolean {
    if (verifyHookCall(req, res, codexHook ?? LOOPBACK_ONLY) !== 'denied') return true;
    sendJson(res, 403, {
      error: tr('pedidos do hook do Codex só são aceitos pelo próprio computador (no Docker, com a prova da chave do hook)'),
    });
    return false;
  }

  private async register(req: IncomingMessage, res: ServerResponse, codexHook: CodexHookAuth | undefined): Promise<void> {
    const body = await readJson(req);
    const codex = isCodexBody(body);
    if (codex && !this.codexAllowed(req, res, codexHook)) return;
    const registered = this.registry.register(body);
    if ('skip' in registered) return sendJson(res, 200, { skip: registered.skip });
    if (codex) {
      this.codexIds.add(registered.id);
      if (this.codexIds.size > CODEX_IDS_MAX) this.codexIds.delete(this.codexIds.values().next().value!);
    }
    sendJson(res, 201, registered);
  }

  private wait({ req, res, id, codexHook }: ItemCall): void {
    if (this.codexIds.has(id) && !this.codexAllowed(req, res, codexHook)) return;
    const w = this.registry.wait(id, waitMs(new URL(req.url ?? '/', 'http://localhost')));
    if (!w) {
      this.codexIds.delete(id);
      return sendJson(res, 404, { error: tr('pedido desconhecido') });
    }
    req.socket.setTimeout(0);
    // Connection closed before the response (the hook died or gave up): drop the wait.
    res.on('close', () => {
      if (!res.writableEnded) w.cancel();
    });
    w.result.then(
      (result) => {
        if (result.status !== 'pending') this.codexIds.delete(id);
        if (!res.destroyed && !res.writableEnded) sendJson(res, 200, result);
      },
      (err) => fail(res, err),
    );
  }

  private async decide({ req, res, id }: ItemCall): Promise<void> {
    const decision = parseDecision(await readJson(req));
    if (!decision) {
      throw new HttpError(
        400,
        'esperado {behavior: "allow" | "deny" | "terminal", message?, interrupt?, suggestion?, forSession?} ou {behavior: "answer", answers: [{question, options?, other?}]}',
      );
    }
    sendDecideResult(res, await this.registry.decide(id, decision));
  }

  private detail({ res, id }: ItemCall): void {
    const detail = this.registry.detail(id);
    if (detail) sendJson(res, 200, detail);
    else sendJson(res, 404, { error: tr('pedido desconhecido') });
  }

  /** Routes one request to its handler. */
  handle(req: IncomingMessage, res: ServerResponse, path: string, codexHook?: CodexHookAuth): void {
    const method = req.method ?? 'GET';
    if (path === '/api/permissions') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST');
      this.register(req, res, codexHook).catch((err) => fail(res, err));
      return;
    }
    const match = ITEM.exec(path);
    if (!match) return sendJson(res, 404, { error: tr('rota desconhecida') });
    const id = decodeId(match[1]);
    if (id === undefined) return sendJson(res, 400, { error: tr('id inválido') });
    const route = this.itemRoutes[match[2] ?? 'detail'];
    if (!route.methods.includes(method)) return methodNotAllowed(res, route.allow);
    route.run({ req, res, id, codexHook });
  }
}

/** Builds the request handler for /api/permissions, answering the requests through the registry. */
export function createPermissionRoutes(
  registry: PermissionRegistry,
): (req: IncomingMessage, res: ServerResponse, path: string, codexHook?: CodexHookAuth) => void {
  const routes = new PermissionRoutes(registry);
  return (req, res, path, codexHook) => routes.handle(req, res, path, codexHook);
}
