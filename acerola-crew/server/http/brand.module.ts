// Marca customizada: PNGs guardados no armazenamento de arquivos (bucket S3) ou, na falta deles, em <pasta de dados>/brand/
// substituem os do Crew sem recompilar.
//
//   logo.png     -> ícone da barra superior e da abertura, favicons e ícones do app
//   signage.png  -> placa da recepção (opcional; sem ele, a placa usa logo.png)
//
// Só os nomes do mapa abaixo são atendidos; qualquer outro pedido segue para o cliente padrão. O do bucket vem da memória
// (carregado no boot e trocado pelo PUT /api/brand/:nome) com ETag pelo hash; o da pasta é lido a cada pedido, então trocar o
// PNG vale no próximo recarregar da página.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { isBrandName, type BrandName, type BrandStore } from '../storage/brand.module';
import { fileStat, REVALIDATE, sendFile } from './static.module';

const LOGO = ['logo.png'];
const SIGNAGE = ['signage.png', 'logo.png'];

/** Arquivo pedido em /assets/brand/ -> arquivos da pasta de marca, em ordem de preferência. */
export const BRAND_FILES: Readonly<Record<string, readonly string[]>> = {
  'logo-mark.png': LOGO,
  'logo-mark@4x.png': LOGO,
  'logo-detailed.png': LOGO,
  'favicon-16.png': LOGO,
  'favicon-32.png': LOGO,
  'apple-touch-icon.png': LOGO,
  'icon-192.png': LOGO,
  'icon-512.png': LOGO,
  'signage.png': SIGNAGE,
  'signage@4x.png': SIGNAGE,
};

const PREFIX = '/assets/brand/';

/** Envia um PNG que está na memória, com ETag pelo hash do conteúdo e os mesmos cabeçalhos de segurança de sendFile. */
function sendImage(req: IncomingMessage, res: ServerResponse, image: { body: Buffer; sha256: string }): void {
  const etag = `"${image.sha256}"`;
  const headers: Record<string, string | number> = {
    'Cache-Control': REVALIDATE,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
  const inm = req.headers['if-none-match'];
  if (typeof inm === 'string' && inm.split(',').some((t) => t.trim() === '*' || t.trim().replace(/^W\//, '') === etag)) {
    res.writeHead(304, headers);
    return void res.end();
  }
  res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': image.body.length });
  res.end(req.method === 'HEAD' ? undefined : image.body);
}

/**
 * Atende o pedido com a marca customizada, se houver (primeiro a do bucket, depois a da pasta de dados); devolve false para
 * seguir ao cliente padrão.
 */
export function createBrandHandler(dataDir: string, brand?: BrandStore): (req: IncomingMessage, res: ServerResponse, pathname: string) => boolean {
  const dir = join(dataDir, 'brand');
  return (req, res, pathname) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (!pathname.startsWith(PREFIX)) return false;
    const candidates = BRAND_FILES[pathname.slice(PREFIX.length)];
    if (!candidates) return false;
    for (const name of candidates) {
      const stored = brand && isBrandName(name.replace(/\.png$/, '')) ? brand.get(name.replace(/\.png$/, '') as BrandName) : undefined;
      if (stored) {
        sendImage(req, res, stored);
        return true;
      }
      const file = join(dir, name);
      const st = fileStat(file);
      if (st) {
        sendFile(req, res, file, st, REVALIDATE);
        return true;
      }
    }
    return false;
  };
}
