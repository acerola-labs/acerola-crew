// The image routes: the custom brand PNGs (logo and signage) and the icon of each engine, kept in the file store.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tr } from '../../../shared/i18n.module';
import { BRAND_MAX_BYTES, isBrandName } from '../../storage/brand.module';
import { ENGINE_ICON_MAX_BYTES, type EngineIconImage } from '../../storage/engine-icons.module';
import { parsePngUpload, uploadBodyLimit } from '../../storage/images.module';
import { fail, HttpError, methodNotAllowed, readJson, runAsync, sendJson } from './response.util';
import type { ApiContext, ApiDeps } from './types.type';

/** PUT|DELETE /api/brand/:name: the brand shows to everyone, so changing it takes the same local lock as the other settings. */
export function handleBrand(context: ApiContext): void {
  const { req, res, path, method, trusted, shared } = context;
  const name = decodeURIComponent(/^\/api\/brand\/([^/]+)$/.exec(path)![1]);
  const brand = shared.deps.brand;
  if (method !== 'PUT' && method !== 'DELETE') return methodNotAllowed(res, 'PUT, DELETE');
  if (!brand) return sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
  if (!shared.deps.terminal) {
    return sendJson(res, 403, { error: tr('trocar a marca desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
  }
  if (!trusted) return sendJson(res, 403, { error: tr('a marca só é trocada pelo próprio computador (http://localhost)') });
  if (!isBrandName(name)) return sendJson(res, 404, { error: tr('marca desconhecida: use logo ou signage') });
  if (method === 'DELETE') {
    return void brand.remove(name).then(
      (removed) => sendJson(res, 200, { removed }),
      (err) => fail(res, err),
    );
  }
  runAsync(res, async () => {
    const upload = parsePngUpload(await readJson(req, uploadBodyLimit(BRAND_MAX_BYTES)), BRAND_MAX_BYTES);
    if ('error' in upload) throw new HttpError(400, upload.error);
    await brand.set(name, upload.png);
    sendJson(res, 200, { name, bytes: upload.png.length, width: upload.width, height: upload.height });
  });
}

/** Whether an If-None-Match header lists the tag (or `*`), so the icon has not changed. */
function etagMatches(header: string | string[] | undefined, etag: string): boolean {
  return typeof header === 'string' && header.split(',').some((tag) => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag);
}

/** Sends the icon, or 304 when the client already has it. */
function sendIcon(req: IncomingMessage, res: ServerResponse, image: EngineIconImage): void {
  const etag = `"${image.sha256}"`;
  const headers = {
    'Cache-Control': 'no-cache',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'image/png',
    'Content-Length': image.body.length,
  };
  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, headers);
    return void res.end();
  }
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : image.body);
}

/** GET|HEAD of an engine icon: a picture the page shows, so no lock, like the rest of what the snapshot exposes. */
function readIcon({ req, res, shared }: ApiContext, id: string): void {
  const icons = shared.deps.engineIcons;
  if (!icons) return sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
  icons.read(id).then(
    (image) => (image ? sendIcon(req, res, image) : sendJson(res, 404, { error: tr('esta engine não tem ícone') })),
    (err) => fail(res, err),
  );
}

/** The icon store, once the method and lock checks of a change passed; undefined after answering the refusal. */
function iconStoreForChange({ res, method, trusted, shared }: ApiContext): NonNullable<ApiDeps['engineIcons']> | undefined {
  const icons = shared.deps.engineIcons;
  if (method !== 'PUT' && method !== 'DELETE') methodNotAllowed(res, 'GET, PUT, DELETE');
  else if (!icons) sendJson(res, 404, { error: tr('armazenamento de arquivos desligado') });
  else if (!shared.deps.terminal) {
    sendJson(res, 403, { error: tr('editar engines desligado: só funciona com o Crew acessível apenas pelo próprio computador') });
  } else if (!trusted) sendJson(res, 403, { error: tr('editar engines só pelo próprio computador (http://localhost)') });
  else return icons;
  return undefined;
}

/** GET|HEAD|PUT|DELETE /api/engines/:id/icon. */
export function handleEngineIcon(context: ApiContext): void {
  const { req, res, path, method } = context;
  const id = decodeURIComponent(/^\/api\/engines\/([^/]+)\/icon$/.exec(path)![1]);
  if (method === 'GET' || method === 'HEAD') return readIcon(context, id);
  const icons = iconStoreForChange(context);
  if (!icons) return;
  if (method === 'DELETE') {
    return void icons.remove(id).then(
      (engine) => (engine ? sendJson(res, 200, engine) : sendJson(res, 404, { error: tr('engine não encontrada') })),
      (err) => fail(res, err),
    );
  }
  runAsync(res, async () => {
    const upload = parsePngUpload(await readJson(req, uploadBodyLimit(ENGINE_ICON_MAX_BYTES)), ENGINE_ICON_MAX_BYTES);
    if ('error' in upload) throw new HttpError(400, upload.error);
    const engine = await icons.set(id, upload.png);
    if (!engine) throw new HttpError(404, tr('engine não encontrada'));
    sendJson(res, 200, engine);
  });
}
