// Boot of the HTTP server: the guard, the API, the custom brand and whatever is not /api (Vite in dev, dist/client in production).
import http from 'node:http';
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import type { ServerConfig } from '../config.util';
import { createApiHandler, sendJson } from '../http/app.module';
import { createBrandHandler } from '../http/brand.module';
import { createRequestGuard } from '../http/guard.util';
import { createStaticHandler } from '../http/static.module';
import { errMsg, log } from '../log.module';
import type { BrandStore } from '../storage/brand.module';

/** Answers what the API and the brand did not (a page of the client). */
type Fallback = (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => void;

/** The HTTP server, and how to close the Vite server that may be running inside it (dev only). */
export interface HttpBoot {
  server: http.Server;
  closeVite: (() => Promise<void>) | undefined;
}

/** What the HTTP server needs to answer. */
export interface HttpBootInput {
  config: ServerConfig;
  api: ReturnType<typeof createApiHandler>;
  brandStore: BrandStore | undefined;
}

/** The URL of the request, or the root when it cannot be read. */
function parseUrl(req: http.IncomingMessage): URL {
  try {
    return new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return new URL('/', 'http://localhost');
  }
}

/** Serves whatever is not /api: Vite (dev) or the files in dist/client (production). */
async function createFallback(config: ServerConfig, server: http.Server): Promise<{ fallback: Fallback; closeVite?: () => Promise<void> }> {
  if (!config.dev) {
    const serveStatic = createStaticHandler(join(config.rootDir, 'dist', 'client'));
    return { fallback: (req, res, url) => serveStatic(req, res, url.pathname) };
  }
  // Dynamic import: the production bundle never loads Vite.
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(config.rootDir, 'vite.config.ts'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
  return { fallback: (req, res) => vite.middlewares(req, res), closeVite: () => vite.close() };
}

/** Creates the HTTP server with its request handler and its error handler (it does not listen yet). */
export async function createHttpServer({ config, api, brandStore }: HttpBootInput): Promise<HttpBoot> {
  const server = http.createServer();
  const { fallback, closeVite } = await createFallback(config, server);

  // Custom brand (<data folder>/brand/) comes before the default client, in dev, in production and on the remote port.
  const brand = createBrandHandler(config.dataDir, brandStore);

  // Host/Origin/Content-Type: blocks DNS rebinding and CSRF before any route (including Vite).
  const guard = createRequestGuard({ allowedHosts: config.allowedHosts, looseLoopbackOrigin: config.dev });

  server.on('request', (req, res) => {
    const url = parseUrl(req);
    try {
      if (guard(req, res)) return;
      if (!api(req, res, url) && !brand(req, res, url.pathname)) fallback(req, res, url);
    } catch (err) {
      log.warn(tr('Erro ao responder {0} {1}: {2}', [req.method, url.pathname, errMsg(err)]));
      if (!res.headersSent) sendJson(res, 500, { error: tr('erro interno') });
      else res.destroy();
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') log.error(tr('A porta {0} já está em uso (defina CREW_PORT para usar outra).', [config.port]));
    else log.error(tr('Erro no servidor HTTP: {0}', [errMsg(err)]));
    process.exit(1);
  });
  return { server, closeVite };
}
