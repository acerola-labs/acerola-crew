// Custom brand: PNGs kept in the file storage (S3 bucket) or, when there is none, in <data folder>/brand/ replace the Crew's
// own without recompiling.
//
//   logo.png     -> icon of the top bar and of the opening, favicons and app icons
//   signage.png  -> reception sign (optional; without it, the sign uses logo.png)
//
// Only the names in the map below are served; any other request goes on to the default client. The bucket's one comes from
// memory (loaded at boot and replaced by PUT /api/brand/:name) with an ETag by hash; the folder's one is read on every
// request, so changing the PNG takes effect on the next page reload.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { isBrandName, type BrandName, type BrandStore } from '../storage/brand.module';
import { fileStat, REVALIDATE, sendFile } from './static.module';

const LOGO = ['logo.png'];
const SIGNAGE = ['signage.png', 'logo.png'];

/** File requested under /assets/brand/ -> files of the brand folder, in order of preference. */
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

/** Sends a PNG held in memory, with an ETag from the content hash and the same security headers as sendFile. */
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
  if (typeof inm === 'string' && inm.split(',').some((tag) => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag)) {
    res.writeHead(304, headers);
    return void res.end();
  }
  res.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': image.body.length });
  res.end(req.method === 'HEAD' ? undefined : image.body);
}

/**
 * Serves the request with the custom brand, if there is one (first the bucket's, then the data folder's); returns false to
 * go on to the default client.
 */
export function createBrandHandler(
  dataDir: string,
  brand?: BrandStore,
): (req: IncomingMessage, res: ServerResponse, pathname: string) => boolean {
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
      const stats = fileStat(file);
      if (stats) {
        sendFile(req, res, file, stats, REVALIDATE);
        return true;
      }
    }
    return false;
  };
}
