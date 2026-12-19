// Table dispatch helpers of the rollout parser: a Record lookup that only sees the table's own keys, and the map
// writer that keeps the pending call lists bounded.
import type { Rec } from '../util.util';
import { MAX_PENDING } from '../state.module';
import type { LineEmitter } from './emitter.module';

/** A handler of one rollout payload: it writes its activities, signals and state changes through the emitter. */
export type PayloadHandler = (emitter: LineEmitter, payload: Rec) => void;

/** The table entry of a key, or undefined when the key is not a string or is not an own key (so `constructor` finds nothing). */
export function handlerOf<T>(table: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}

/** Sets a map entry and, when the map passes MAX_PENDING, drops its oldest entry. */
export function setCapped<V>(map: Map<string, V>, key: string, value: V): void {
  map.set(key, value);
  if (map.size > MAX_PENDING) map.delete(map.keys().next().value as string);
}
