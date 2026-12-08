// The engines (Claude Code, Codex, OpenCode) and the names the user gave them. The server keeps the list in Postgres and
// sends it in every snapshot; the page calls `setEngines` with it and everything that shows an engine's name reads it
// through `engineName`. Before the first snapshot (and with an older server) the built-in names are used.
import type { EngineInfo, Provider } from './types.type';

/** The engines the app knows, in display order. Mirrors the rows the first migration inserts. */
export const DEFAULT_ENGINES: readonly EngineInfo[] = [
  { id: 'claude', name: 'Claude Code', color: '#e07a5f' },
  { id: 'codex', name: 'Codex', color: '#4f8fe0' },
  { id: 'opencode', name: 'OpenCode', color: '#8a7fd8' },
];

let current: ReadonlyMap<Provider, EngineInfo> = new Map(DEFAULT_ENGINES.map((e) => [e.id, e]));

/** Uses the engines of a snapshot; an engine the list does not carry keeps its built-in values. No list = built-in. */
export function setEngines(list: readonly EngineInfo[] | undefined): void {
  const next = new Map(DEFAULT_ENGINES.map((e) => [e.id, e] as const));
  for (const e of list ?? []) if (next.has(e.id)) next.set(e.id, e);
  current = next;
}

export function engine(provider: Provider): EngineInfo {
  return current.get(provider)!;
}

/** The name to show for an engine: the one the user chose, or the built-in one. */
export function engineName(provider: Provider): string {
  return engine(provider).name;
}
