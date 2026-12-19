// The basic routes of the API: the live stream, the snapshot, health, access, the mod summary, the demo switch, search and stats.
import type { AccessInfo } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { isLoopbackHost } from '../guard.util';
import { handleStatsRoute } from '../stats.util';
import { modSummary } from './mod-summary.util';
import { fail, HttpError, methodNotAllowed, readJson, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** GET /api/stream: attaches the page to the live stream. */
export function handleStream({ req, res, method, shared }: ApiContext): void {
  if (method !== 'GET') methodNotAllowed(res, 'GET');
  else shared.deps.hub.attach(req, res);
}

/** GET /api/snapshot: the current snapshot. */
export function handleSnapshot({ res, isRead, shared }: ApiContext): void {
  if (!isRead) methodNotAllowed(res, 'GET');
  else sendJson(res, 200, shared.deps.hub.current());
}

/** GET /api/health: what is on, the sources and the usage status of each account. */
export function handleHealth({ res, isRead, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const { deps, terminals } = shared;
  sendJson(res, 200, {
    ok: true,
    version: deps.version,
    demo: deps.office.isDemo(),
    docker: deps.inDocker,
    terminal: !!terminals,

    permissions: !!deps.permissions,
    pty: !!deps.pty,
    messages: !!deps.messages,
    codexEvents: !!deps.codexLive,
    sources: deps.sources(),
    accounts: deps.accounts
      .allEntries()
      .map((entry) =>
        entry.provider === 'claude'
          ? { id: entry.id, usageStatus: deps.accounts.usageView(entry.id).status }
          : { id: entry.id, provider: entry.provider, usageStatus: deps.accounts.usageView(entry.id).status },
      ),
  });
}

/** GET /api/access: which locked features this request may use. */
export function handleAccess({ req, res, isRead, trusted, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const { deps, terminals } = shared;
  const access: AccessInfo = {
    local: isLoopbackHost(req.headers.host),
    permissions: !!deps.permissions && trusted,
    messages: !!deps.messages && trusted,
    terminal: !!terminals && trusted,
    spawn: !!deps.spawn && trusted,
  };
  sendJson(res, 200, access);
}

/** GET /api/mod/summary: read every 5 s per session by the mod; only counts and who is waiting (nothing the snapshot does not show). */
export function handleModSummary({ res, url, isRead, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const { deps } = shared;
  const own = { account: url.searchParams.get('account') || undefined, session: url.searchParams.get('session') || undefined };
  sendJson(
    res,
    200,
    modSummary(deps.hub.current(), (id) => deps.office.has(id), deps.version, own),
  );
}

/** POST /api/demo: turns the demo mode on for everyone. */
export function handleDemo({ req, res, method, shared }: ApiContext): void {
  if (method !== 'POST') return methodNotAllowed(res, 'POST');
  readJson(req)
    .then((raw) => {
      const body = raw as { enabled?: unknown };
      if (typeof body?.enabled !== 'boolean') throw new HttpError(400, tr('esperado {enabled: boolean}'));
      shared.deps.office.setDemo(body.enabled);
      sendJson(res, 200, { ok: true, demo: shared.deps.office.isDemo() });
    })
    .catch((err) => fail(res, err));
}

/** GET /api/search: names and project folders the snapshot already shows, so no local lock. */
export function handleSearch({ res, url, isRead, shared }: ApiContext): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  if (!shared.deps.search) return sendJson(res, 404, { error: tr('busca desligada') });
  const text = (url.searchParams.get('q') ?? '').slice(0, 200);
  const limit = Number(url.searchParams.get('limit') ?? 20);
  shared.deps.search(text, Number.isFinite(limit) ? limit : 20).then(
    (hits) => sendJson(res, 200, { hits }),
    (err) => fail(res, err),
  );
}

/** /api/stats and /api/stats/*: the "My day" numbers. */
export function handleStats({ req, res, url, shared }: ApiContext): void {
  handleStatsRoute(req, res, url, shared.deps.stats, sendJson);
}
