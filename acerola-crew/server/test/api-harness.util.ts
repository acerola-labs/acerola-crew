// Test helper: the API handler on a real HTTP server (loopback, random port) over an Office with no agents. Each test file
// passes what it needs (`api` for the handler dependencies, `office` and `accounts` for the rest) and gets a `send` to call
// it; `closeAll` (call it from afterEach) stops every server and deletes the temp folders.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { OfficeSnapshot } from '../../shared/types.type';
import { AccountsService, type AccountsServiceOptions } from '../accounts/service.module';
import { createApiHandler, type ApiDeps } from '../http/app.module';
import { Hub } from '../http/sse.module';
import { NameStore } from '../model/names.module';
import { Office, type OfficeDeps } from '../model/office.module';
import { tempDir } from './fixtures.module';

const cleanups: Array<() => Promise<void> | void> = [];

/** Options of startApi: the handler dependencies and the office and account settings. */
export interface ApiOptions {
  /** Handler dependencies; a function gets the office and the accounts the harness built (routes that act on them). */
  api?: Partial<ApiDeps> | ((built: { office: Office; accounts: AccountsService }) => Partial<ApiDeps>);
  office?: Partial<OfficeDeps>;
  accounts?: Partial<AccountsServiceOptions>;
}

/** The accounts service of the harness, in a temp folder; a change marks the office dirty once the office exists. */
function buildAccounts(dir: string, late: { office?: Office }, opts: ApiOptions): AccountsService {
  return new AccountsService({
    dirs: [`${dir}/.claude-conta`],
    home: dir,
    env: {},
    onChange: () => late.office?.markDirty(),
    ...opts.accounts,
  });
}

/** An office with no agents and no sources. */
function buildOffice(accounts: AccountsService, opts: ApiOptions): Office {
  return new Office({
    names: new NameStore(null),
    version: 't',
    startedAt: Date.now(),
    accounts: (scope) => accounts.list(scope),
    sources: () => [],
    accountName: (id) => accounts.displayName(id),
    ...opts.office,
  });
}

/** Serves the API handler on a loopback server (random port): its base URL and how to stop it. */
async function listen(api: ReturnType<typeof createApiHandler>): Promise<{ base: string; stop: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    if (!api(req, res, new URL(req.url ?? '/', 'http://x'))) res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const stop = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return { base, stop };
}

/** Starts the API on a real loopback server, with the office and accounts built by the harness; returns the address and helpers. */
export async function startApi(opts: ApiOptions = {}) {
  const tmp = tempDir();
  const late: { office?: Office } = {};
  const accounts = buildAccounts(tmp.dir, late, opts);
  const office = buildOffice(accounts, opts);
  late.office = office;
  const hub = new Hub(office, { throttleMs: 10 });
  hub.start();
  const api = createApiHandler({
    office,
    hub,
    accounts,
    sources: () => [],
    version: 't',
    inDocker: false,
    terminal: true,
    ...(typeof opts.api === 'function' ? opts.api({ office, accounts }) : opts.api),
  });
  const { base, stop } = await listen(api);
  cleanups.push(() => {
    hub.stop();
    return stop();
  }, tmp.cleanup);
  return {
    base,
    office,
    accounts,
    /** A JSON request; the Content-Type is always sent, as the real page does (the server guard needs it for writes). */
    send: (method: string, path: string, body?: unknown) =>
      fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    snapshot: async () => (await (await fetch(`${base}/api/snapshot`)).json()) as OfficeSnapshot,
    accountId: '.claude-conta',
  };
}

/** Stops every server the test started and deletes its temp folders. */
export async function closeAll(): Promise<void> {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
}
