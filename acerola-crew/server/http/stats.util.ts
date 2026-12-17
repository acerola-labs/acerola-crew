// Routes of "My day": GET /api/stats?day=AAAA-MM-DD&tz=<IANA>&source=real|demo and GET /api/stats/days?tz=<IANA>.
// Only aggregated numbers and the names of project, account and agent — the same exposure as /api/snapshot, so they are
// valid with the port exposed (without the local-bind gate of the terminal). The parameters are validated strictly (400).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { addDays, canonicalTimeZone, parseDayKey, RETENTION_DAYS, type StatsSource } from '../../shared/daystats.module';
import type { DayStatsService } from '../history/daystats.module';
import { tr } from '../../shared/i18n.module';

type Send = (res: ServerResponse, status: number, body: unknown) => void;

/** Result of validating the query of /api/stats: the day, the timezone and the source, or the error to send. */
export type StatsQuery = { ok: true; day: string; tz: string; source?: StatsSource } | { ok: false; status: number; error: string };

/** A parameter appears at most once (the value is validated by the caller). */
function single(url: URL, name: string): { value?: string; error?: string } {
  const all = url.searchParams.getAll(name);
  if (all.length > 1) return { error: tr('parâmetro "{0}" repetido', [name]) };
  if (!all.length) return {};
  return { value: all[0] };
}

/** Reads and validates `tz` (default: the server's timezone). */
function parseTz(url: URL, fallback: string): { tz?: string; error?: string } {
  const parsed = single(url, 'tz');
  if (parsed.error) return { error: parsed.error };
  if (parsed.value === undefined) return { tz: fallback };
  const zone = canonicalTimeZone(parsed.value);
  if (!zone) return { error: tr('fuso inválido: use um nome IANA, ex.: America/Sao_Paulo') };
  return { tz: zone };
}

/** The `source` parameter: undefined when absent, 'real' or 'demo', or the error of the response. */
function parseSource(url: URL): { source?: StatsSource; error?: string } {
  const sourceParam = single(url, 'source');
  if (sourceParam.error) return { error: sourceParam.error };
  if (sourceParam.value === undefined) return {};
  if (sourceParam.value !== 'real' && sourceParam.value !== 'demo') return { error: tr('fonte inválida: use real ou demo') };
  return { source: sourceParam.value };
}

/** The error response for a day that is not valid against `now`, or undefined when the day is acceptable. */
function dayError(day: string, now: string): StatsQuery | undefined {
  if (!parseDayKey(day)) return { ok: false, status: 400, error: tr('dia inválido: use AAAA-MM-DD (ex.: 2026-10-08)') };
  if (day > now) return { ok: false, status: 400, error: tr('dia no futuro') };
  if (day < addDays(now, -RETENTION_DAYS))
    return { ok: false, status: 404, error: tr('o Crew guarda só os últimos {0} dias', [RETENTION_DAYS]) };
  return undefined;
}

/**
 * Validates the query of GET /api/stats. `today(tz)` gives today's day in the requested timezone. Errors: 400 (format,
 * a date that does not exist, a day in the future, a repeated parameter, an invalid timezone or source) and 404 (outside retention).
 */
export function parseStatsQuery(url: URL, defaultTz: string, today: (tz: string) => string): StatsQuery {
  const tzResult = parseTz(url, defaultTz);
  if (!tzResult.tz) return { ok: false, status: 400, error: tzResult.error ?? tr('fuso inválido') };
  const dayParam = single(url, 'day');
  if (dayParam.error) return { ok: false, status: 400, error: dayParam.error };
  const now = today(tzResult.tz);
  const day = dayParam.value ?? now;
  const invalidDay = dayError(day, now);
  if (invalidDay) return invalidDay;
  const sourceResult = parseSource(url);
  if (sourceResult.error) return { ok: false, status: 400, error: sourceResult.error };
  const out: StatsQuery = { ok: true, day, tz: tzResult.tz };
  if (sourceResult.source) out.source = sourceResult.source;
  return out;
}

/** What a stats route needs from the request: the response, the URL, the service (when there is one) and how to send JSON. */
export interface StatsRouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  stats: DayStatsService | undefined;
  send: Send;
}

/** Serves GET /api/stats/days: the days that have data, in the requested timezone. */
function serveDays({ res, url, send }: StatsRouteContext, stats: DayStatsService): void {
  const tzResult = parseTz(url, stats.tz);
  if (!tzResult.tz) send(res, 400, { error: tzResult.error ?? tr('fuso inválido') });
  else send(res, 200, stats.days(tzResult.tz));
}

/** Serves GET /api/stats: the numbers of one day. */
function serveDay({ res, url, send }: StatsRouteContext, stats: DayStatsService): void {
  const query = parseStatsQuery(url, stats.tz, (zone) => stats.today(zone));
  if (!query.ok) return send(res, query.status, { error: query.error });
  if (query.source === 'demo' && !stats.isDemo()) return send(res, 404, { error: tr('o modo demonstração está desligado') });
  const body = stats.day(query.day, query.tz, query.source);
  if (body) send(res, 200, body);
  else send(res, 404, { error: tr('sem estatísticas para este dia') });
}

/** Serves /api/stats and /api/stats/*. */
// quality-allow: positional signature kept for the callers of the HTTP app; the context object is used inside
export function handleStatsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  stats: DayStatsService | undefined,
  send: Send,
): void {
  const context: StatsRouteContext = { req, res, url, stats, send };
  const path = url.pathname;
  if (path !== '/api/stats' && path !== '/api/stats/days') return send(res, 404, { error: tr('rota desconhecida') });
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET');
    return send(res, 405, { error: tr('método não permitido') });
  }
  if (!stats) return send(res, 404, { error: tr('estatísticas indisponíveis') });
  if (path === '/api/stats/days') return serveDays(context, stats);
  serveDay(context, stats);
}
