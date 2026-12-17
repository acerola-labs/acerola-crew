// Routes of the timelapse (timeline recorded by history/timeline.ts):
//   GET /api/timeline/days    -> {recording, days: [{day, bytes, from, to}]} (newest to oldest)
//   GET /api/timeline/:day    -> the day's records in JSONL (format in shared/timeline.ts), with gzip if accepted
// Same exposure as /api/snapshot (activity summaries): valid with any bind, without the terminal's local gate. The day is
// only accepted in the AAAA-MM-DD format of a valid date (nothing from the URL reaches the database without that).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline, Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { isDayKey } from '../../shared/timeline/timeline.module';
import type { TimelineStorage } from '../history/timeline.module';
import { errMsg, log } from '../log.module';
import { sendJson } from './app.module';
import { tr } from '../../shared/i18n.module';

const DAYS_PATH = '/api/timeline/days';
const DAY_ROUTE = /^\/api\/timeline\/([^/]+)$/;

/** Options of the timeline routes. */
export interface TimelineRoutesOptions {
  storage: TimelineStorage;
  /** The server is recording (CREW_TIMELINE did not turn it off). */
  recording: boolean;
}

/** Returns a handler that handles /api/timeline/* and answers false for the rest. */
export function createTimelineHandler(opts: TimelineRoutesOptions): (req: IncomingMessage, res: ServerResponse, url: URL) => boolean {
  const failed = (res: ServerResponse, err: unknown) => {
    log.warn(`timeline request failed: ${errMsg(err)}`);
    if (!res.headersSent) sendJson(res, 500, { error: tr('não foi possível ler a linha do tempo') });
    else res.destroy();
  };
  return (req, res, url) => {
    const path = url.pathname;
    if (path !== '/api/timeline' && !path.startsWith('/api/timeline/')) return false;
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.setHeader('Allow', 'GET');
      sendJson(res, 405, { error: tr('método não permitido') });
      return true;
    }
    if (path === DAYS_PATH) {
      opts.storage.days().then(
        (days) => sendJson(res, 200, { recording: opts.recording, days }),
        (err) => failed(res, err),
      );
      return true;
    }
    const match = DAY_ROUTE.exec(path);
    let day = '';
    try {
      day = match ? decodeURIComponent(match[1]) : '';
    } catch {
      day = '';
    }
    if (!isDayKey(day)) {
      sendJson(res, 400, { error: tr('dia inválido: use AAAA-MM-DD') });
      return true;
    }
    opts.storage.dayBytes(day).then(
      (bytes) => {
        if (bytes <= 0) sendJson(res, 404, { error: tr('nada gravado neste dia') });
        else sendDay(req, res, opts.storage, day, method === 'HEAD');
      },
      (err) => failed(res, err),
    );
    return true;
  };
}

/** Streams the day's records, in order, up to where the storage was when it started (the rest is left for the next request). */
function sendDay(req: IncomingMessage, res: ServerResponse, storage: TimelineStorage, day: string, head: boolean): void {
  const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    Vary: 'Accept-Encoding',
  };
  if (gzip) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  if (head) {
    if (gzip) createGzip().end().pipe(res);
    else res.end();
    return;
  }
  const src = Readable.from(storage.lines(day), { objectMode: false });
  const done = (err: NodeJS.ErrnoException | null) => {
    if (err) {
      log.warn(`timeline stream failed: ${errMsg(err)}`);
      if (!res.writableEnded) res.destroy();
    }
  };
  if (gzip) pipeline(src, createGzip(), res, done);
  else pipeline(src, res, done);
}
