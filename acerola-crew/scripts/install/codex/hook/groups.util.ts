// Reading and editing the hook groups of one event in a Codex hooks.json, without ever moving a handler of another app:
// Codex keeps its trust by the POSITION (group:handler) of each handler.
import { tr } from '../../../../shared/i18n.module';
import type { Settings } from '../../settings-file.util';
import { OBSERVE_TIMEOUT_S, PERMISSION_SLACK_S, SESSION_END_TIMEOUT_S, STATUS_MESSAGE, HOOK_MARK } from './hook.config';
import { asRecord, type JsonRecord } from '../../json-record.util';

/** Where a handler sits in the list of groups of an event. */
export interface HandlerPosition {
  groupIndex: number;
  handlerIndex: number;
}

/** PermissionRequest timeout for a wait (seconds). */
export function permissionTimeout(waitS: number): number {
  return waitS + PERMISSION_SLACK_S;
}

/** The handler timings and options per event; events that are not here are observe-only. */
const HANDLER_BUILDERS: Record<string, (command: string, waitS: number) => JsonRecord> = {
  PermissionRequest: (command, waitS) => ({ type: 'command', command, timeout: permissionTimeout(waitS), statusMessage: STATUS_MESSAGE }),
  SessionEnd: (command) => ({ type: 'command', command, timeout: SESSION_END_TIMEOUT_S }),
};

/** The observe-only handler: in the background, with a short timeout. */
const observeHandler = (command: string): JsonRecord => ({ type: 'command', command, async: true, timeout: OBSERVE_TIMEOUT_S });

/** The Crew handler for an event, as Codex reads it in hooks.<Event>[].hooks[]. */
export function handlerFor(event: string, command: string, waitS: number): JsonRecord {
  const build = Object.hasOwn(HANDLER_BUILDERS, event) ? HANDLER_BUILDERS[event] : undefined;
  return build ? build(command, waitS) : observeHandler(command);
}

/** Whether a handler is the Crew one (recognized by the script path in its command). */
export function isOurHandler(handler: unknown): boolean {
  const record = asRecord(handler);
  return !!record && typeof record.command === 'string' && HOOK_MARK.test(record.command);
}

/** JSON with the keys in order (to compare handlers without depending on the order they were written in). */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = asRecord(value);
  if (!record) return JSON.stringify(value) ?? 'null';
  const entries = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`);
  return `{${entries.join(',')}}`;
}

/** `hooks` in a shape that can be edited (or the reason not to touch it). */
export function hooksOf(file: Settings): JsonRecord | string {
  if (file.hooks !== undefined && !asRecord(file.hooks)) return tr('"hooks" em formato desconhecido; nada foi alterado');
  const hooks = asRecord(file.hooks) ?? {};
  for (const [event, list] of Object.entries(hooks)) {
    if (!Array.isArray(list)) return tr('"hooks.{0}" em formato desconhecido; nada foi alterado', [event]);
  }
  return hooks;
}

/** The positions (group, handler) of the handlers of a list of groups that satisfy the test, in order. */
function positionsWhere(list: unknown[], test: (handler: unknown) => boolean): HandlerPosition[] {
  const positions: HandlerPosition[] = [];
  list.forEach((group, groupIndex) => {
    const handlers = asRecord(group)?.hooks;
    if (!Array.isArray(handlers)) return;
    handlers.forEach((handler, handlerIndex) => {
      if (test(handler)) positions.push({ groupIndex, handlerIndex });
    });
  });
  return positions;
}

/** Positions (group, handler) of the Crew handlers in a list of groups, in order. */
export function ourPositions(list: unknown[]): HandlerPosition[] {
  return positionsWhere(list, isOurHandler);
}

/** Positions (group:handler) of the handlers of OTHER apps, in order: the key of their trust in Codex. */
export function otherPositions(list: unknown[]): string {
  return positionsWhere(list, (handler) => !isOurHandler(handler))
    .map((position) => `${position.groupIndex}:${position.handlerIndex}`)
    .join(',');
}

/** Removes the handlers at the given positions (from the end to the start, without messing up the indexes); a group left empty goes away. */
export function removeAt(list: unknown[], positions: HandlerPosition[]): unknown[] {
  const result = [...list];
  const byGroup = new Map<number, number[]>();
  for (const position of positions) byGroup.set(position.groupIndex, [...(byGroup.get(position.groupIndex) ?? []), position.handlerIndex]);
  for (const groupIndex of [...byGroup.keys()].sort((first, second) => second - first)) {
    const group = asRecord(result[groupIndex])!;
    const dropped = new Set(byGroup.get(groupIndex));
    const kept = (group.hooks as unknown[]).filter((_, index) => !dropped.has(index));
    if (kept.length) result[groupIndex] = { ...group, hooks: kept };
    else result.splice(groupIndex, 1);
  }
  return result;
}

/**
 * Removes the repeated copies of Crew (the first stays) without changing the position of any handler of another app. Codex's
 * trust goes by position (group:handler), so the copy that comes before the handler of another app in the same group or in a
 * whole group before its group stays. From the end to the start: removing a copy from behind never touches the ones in
 * front, and the one in front may become free to go after that.
 */
export function dropDuplicates(list: unknown[]): { list: unknown[]; removed: number } {
  const others = otherPositions(list);
  let result = list;
  let removed = 0;
  for (const position of ourPositions(list).slice(1).reverse()) {
    const next = removeAt(result, [position]);
    if (otherPositions(next) !== others) continue;
    result = next;
    removed++;
  }
  return { list: result, removed };
}
