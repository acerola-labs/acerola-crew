// Test server for "answer through the office": Office + Hub + the real routes (guard, app and
// /api/permissions) on a free port of 127.0.0.1, with a main agent in session "sess-1".
// Used by the route and hook tests (mod/crew-permissoes/hooks/permission-hook.mjs run as a process).
// With `codex`, also a main Codex agent (account ".codex", thread CODEX_THREAD) and the Codex live source
// (`codexLive`, a fake) for the Codex hook (mod/crew-codex/hook.mjs); `codexHookKey` is the hook's local key
// (server/codex/key.ts) and `inDocker` turns on the container rule. The `x-test-remote` header replaces the address of
// whoever connects (the server listens on 127.0.0.1), to simulate the Docker gateway.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { AccountsService } from '../accounts/service.module';
import { createApiHandler } from '../http/app.module';
import { createRequestGuard } from '../http/guard.util';
import { Hub } from '../http/sse.module';
import { NameStore } from '../model/names.module';
import { Office } from '../model/office.module';
import { createPermissionRoutes } from '../permissions/http.util';
import { PermissionRegistry, type RegistryOptions } from '../permissions/registry.module';
import type { CodexLive } from '../sources/codex/live.type';
import { tempDir } from './fixtures.module';

/** Id of the main Claude Code agent of the test server. */
export const MAIN = 'acc:1';
/** Session id of the main Claude Code agent of the test server. */
export const SESSION = 'sess-1';
/** Thread (synthetic) of the Codex agent of the test server. */
export const CODEX_THREAD = '0199b0c0-1234-7abc-8def-0123456789ab';
/** Id of the main Codex agent of the test server (account ".codex", thread CODEX_THREAD). */
export const CODEX_MAIN = `.codex:${CODEX_THREAD}`;

/** A running test server: its address, the office, the registry and the controls the tests use. */
export interface PermissionServer {
  base: string;
  port: number;
  office: Office;
  registry?: PermissionRegistry;
  /** Local pages "open" (what Hub.localSize would report). */
  setViewers(n: number): void;
  close(): Promise<void>;
}

/** Options of servePermissions. */
export interface ServeOptions {
  enabled?: boolean;
  viewers?: number;
  demo?: boolean;
  registry?: Partial<RegistryOptions>;
  codex?: boolean;
  codexLive?: CodexLive;
  codexHookKey?: Buffer;
  inDocker?: boolean;
}

/** Office of the test server, wired to the registry that is created later (`late.registry`). */
function createTestOffice(enabled: boolean, late: { registry?: PermissionRegistry }): Office {
  return new Office({
    names: new NameStore(null),
    version: 't',
    startedAt: Date.now(),
    accounts: () => [],
    sources: () => [],
    accountName: () => undefined,
    terminal: enabled,
    permissions: () => late.registry?.snapshot() ?? new Map(),
  });
}

/** HTTP server of the test: the guard, the API handler and the remote address taken from the `x-test-remote` header. */
function createTestHttpServer(api: ReturnType<typeof createApiHandler>): http.Server {
  const guard = createRequestGuard({ allowedHosts: new Set(['crew.lan']) });
  return http.createServer((req, res) => {
    // On every request (keep-alive reuses the socket): the address from the test header, otherwise the loopback.
    const remote = req.headers['x-test-remote'];
    Object.defineProperty(req.socket, 'remoteAddress', { value: typeof remote === 'string' ? remote : '127.0.0.1', configurable: true });
    if (guard(req, res)) return;
    if (!api(req, res, new URL(req.url ?? '/', 'http://x'))) res.writeHead(404).end();
  });
}

/** Permission registry of the test server, with the demo hooks wired to the office and a fast tick. */
function createTestRegistry(office: Office, viewers: () => number, overrides: Partial<RegistryOptions> | undefined): PermissionRegistry {
  return new PermissionRegistry({
    office,
    viewers,
    demoDecide: (id, decision) => office.decideDemoPermission(id, decision),
    demoDetail: (id) => office.demoPermission(id),
    tickMs: 50,
    ...overrides,
  });
}

/** Stops the registry, the hub and the server, then removes the temporary folder. */
function closeTestServer(parts: { registry?: PermissionRegistry; hub: Hub; server: http.Server; cleanup: () => void }): Promise<void> {
  return new Promise((resolve) => {
    parts.registry?.stop();
    parts.hub.stop();
    parts.server.closeAllConnections();
    parts.server.close(() => {
      parts.cleanup();
      resolve();
    });
  });
}

/** Adds the main Claude Code agent (and the Codex one, when asked) and turns the demo on when asked. */
function seedAgents(office: Office, opts: ServeOptions): void {
  office.addMain({
    id: MAIN,
    account: 'acc',
    sessionId: SESSION,
    cwd: '/p/loja',
    role: 'Agente principal',
    startedAt: Date.now(),
    status: 'working',
  });
  if (opts.codex) {
    office.addMain({
      id: CODEX_MAIN,
      provider: 'codex',
      account: '.codex',
      sessionId: CODEX_THREAD,
      cwd: '/p/loja',
      role: 'Agente principal',
      startedAt: Date.now(),
      status: 'working',
    });
  }
  if (opts.demo) office.setDemo(true);
}

/** Starts the test server with the given options and returns its address, its parts and a close function. */
export async function servePermissions(opts: ServeOptions = {}): Promise<PermissionServer> {
  const tmp = tempDir();
  const enabled = opts.enabled ?? true;
  let viewers = opts.viewers ?? 1;
  const late: { registry?: PermissionRegistry } = {};
  const office = createTestOffice(enabled, late);
  const hub = new Hub(office, { throttleMs: 10 });
  const registry = enabled ? createTestRegistry(office, () => viewers, opts.registry) : undefined;
  late.registry = registry;
  registry?.start();
  const accounts = new AccountsService({ dirs: [], home: tmp.dir, env: {}, onChange: () => {} });
  const api = createApiHandler({
    office,
    hub,
    accounts,
    sources: () => [],
    version: 't',
    inDocker: opts.inDocker ?? false,
    terminal: enabled,
    permissions: registry ? createPermissionRoutes(registry) : undefined,
    codexLive: opts.codexLive,
    codexHookKey: opts.codexHookKey,
  });
  const server = createTestHttpServer(api);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  seedAgents(office, opts);
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    office,
    registry,
    setViewers: (count) => (viewers = count),
    close: () => closeTestServer({ registry, hub, server, cleanup: tmp.cleanup }),
  };
}

/** Raw request (lets you change Host, Origin and Content-Type). */
export function request(
  base: string,
  path: string,
  opts: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; json: unknown; text: string }> {
  const url = new URL(base);
  const data = opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
  const headers: Record<string, string> = { ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...opts.headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path, method: opts.method ?? 'GET', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (text += chunk));
      res.on('end', () => {
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        resolve({ status: res.statusCode ?? 0, json, text });
      });
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

/** JSON of the PermissionRequest hook (synthetic) for the test session. */
export function hookJson(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    session_id: SESSION,
    transcript_path: '/tmp/x/projects/-p-loja/sess-1.jsonl',
    cwd: '/p/loja',
    permission_mode: 'default',
    hook_event_name: 'PermissionRequest',
    tool_name: 'Bash',
    tool_input: { command: 'npm test', description: 'Rodar os testes' },
    permission_suggestions: [
      { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }], behavior: 'allow', destination: 'localSettings' },
    ],
    ...over,
  };
}
