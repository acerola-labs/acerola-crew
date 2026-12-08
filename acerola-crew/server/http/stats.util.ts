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
  if (!parseDayKey(day)) return { ok: false, status: 400, error: tr('dia inválido: use AAAA-MM-DD (ex.: 2026-10-08)') };
  if (day > now) return { ok: false, status: 400, error: tr('dia no futuro') };
  if (day < addDays(now, -RETENTION_DAYS))
    return { ok: false, status: 404, error: tr('o Crew guarda só os últimos {0} dias', [RETENTION_DAYS]) };
  const sourceParam = single(url, 'source');
  if (sourceParam.error) return { ok: false, status: 400, error: sourceParam.error };
  if (sourceParam.value !== undefined && sourceParam.value !== 'real' && sourceParam.value !== 'demo')
    return { ok: false, status: 400, error: tr('fonte inválida: use real ou demo') };
  const out: StatsQuery = { ok: true, day, tz: tzResult.tz };
  if (sourceParam.value) out.source = sourceParam.value;
  return out;
}

/** Serves /api/stats and /api/stats/*. */
export function handleStatsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  stats: DayStatsService | undefined,
  send: Send,
): void {
  const method = req.method ?? 'GET';
  const path = url.pathname;
  if (path !== '/api/stats' && path !== '/api/stats/days') {
    send(res, 404, { error: tr('rota desconhecida') });
    return;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET');
    send(res, 405, { error: tr('método não permitido') });
    return;
  }
  if (!stats) {
    send(res, 404, { error: tr('estatísticas indisponíveis') });
    return;
  }
  if (path === '/api/stats/days') {
    const tzResult = parseTz(url, stats.tz);
    if (!tzResult.tz) send(res, 400, { error: tzResult.error ?? tr('fuso inválido') });
    else send(res, 200, stats.days(tzResult.tz));
    return;
  }
  const query = parseStatsQuery(url, stats.tz, (zone) => stats.today(zone));
  if (!query.ok) {
    send(res, query.status, { error: query.error });
    return;
  }
  if (query.source === 'demo' && !stats.isDemo()) {
    send(res, 404, { error: tr('o modo demonstração está desligado') });
    return;
  }
  const body = stats.day(query.day, query.tz, query.source);
  if (body) send(res, 200, body);
  else send(res, 404, { error: tr('sem estatísticas para este dia') });
}
