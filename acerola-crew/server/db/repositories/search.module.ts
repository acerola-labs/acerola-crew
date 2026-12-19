// Full-text search over what the user names: rooms (name and folder), room characters, agent names, saved styles and
// accounts. Postgres does the work: every table has a generated `search` tsvector (Portuguese, accents ignored) with a GIN
// index, and the question becomes a prefix query, so "proj" already finds "projetos" while typing.
import { sql } from 'drizzle-orm';
import type { Db } from '../client.util';

/** The kinds of thing a search hit can be: room, character, agent, style or account. */
export type SearchKind = 'room' | 'character' | 'agent' | 'style' | 'account';

/** One search result: what was found, where it lives and how well it matches. */
export interface SearchHit {
  kind: SearchKind;
  /** Id in its own table (room uuid, session key, style uuid, account key...). */
  id: string;
  /** What to show: the name. */
  label: string;
  /** Where it lives: the project folder of a room or character, the engine of an account. */
  detail: string | null;
  /** Relevance; higher is better. Only comparable inside one answer. */
  rank: number;
}

/** Largest number of hits a single search returns. */
export const SEARCH_LIMIT_MAX = 50;
const MAX_TOKENS = 8;
const MAX_TOKEN_LENGTH = 40;

/**
 * The tsquery text for what the user typed: every word becomes a prefix ("proj" matches "projetos"), all of them required.
 * Only letters and digits survive, so nothing the user types can reach the tsquery syntax. Null when no word is left.
 */
export function toPrefixQuery(text: string): string | null {
  const words = text.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return null;
  return words
    .slice(0, MAX_TOKENS)
    .map((word) => `${word.slice(0, MAX_TOKEN_LENGTH)}:*`)
    .join(' & ');
}

/** Postgres implementation of the full-text search over names. */
export class PgSearch {
  constructor(private readonly database: Db) {}

  async search(text: string, limit = 20): Promise<SearchHit[]> {
    const query = toPrefixQuery(text);
    if (!query) return [];
    const max = Math.max(1, Math.min(SEARCH_LIMIT_MAX, Math.floor(limit)));
    const { rows } = await this.database.execute<{ kind: SearchKind; id: string; label: string; detail: string | null; rank: number }>(sql`
      with q as (select to_tsquery('crew_pt', ${query}) as query)
      select * from (
        select 'room' as kind, r.id::text as id, coalesce(r.name, regexp_replace(r.path, '^.*[/\\\\]', '')) as label, r.path as detail, ts_rank(r.search, q.query)::float8 as rank
          from app.rooms r, q where r.search @@ q.query
        union all
        select 'character', c.room_id::text, c.name, r.path, ts_rank(c.search, q.query)::float8
          from app.characters c join app.rooms r on r.id = c.room_id, q where c.search @@ q.query
        union all
        select 'agent', a.session_key, a.name, null, ts_rank(a.search, q.query)::float8
          from app.agent_names a, q where a.search @@ q.query
        union all
        select 'style', s.id::text, s.name, null, ts_rank(s.search, q.query)::float8
          from app.character_styles s, q where s.search @@ q.query
        union all
        select 'account', ac.external_key, ac.name, ac.engine_id, ts_rank(ac.search, q.query)::float8
          from app.accounts ac, q where ac.search @@ q.query
      ) hits
      order by rank desc, label
      limit ${max}`);
    return rows.map((row) => ({ kind: row.kind, id: row.id, label: row.label, detail: row.detail, rank: row.rank }));
  }
}
