// Pure plans for installing and removing the Crew hooks in an already-read Codex hooks.json, and the install state shown
// by the status command. Nothing here writes to disk.
import { tr } from '../../shared/i18n.module';
import type { Settings } from './settings-file.util';
import { EVENTS } from './codex-hook.config';
import { scriptPathOf } from './codex-command.util';
import { asRecord, type JsonRecord } from './json-record.util';
import { canonical, dropDuplicates, handlerFor, hooksOf, otherPositions, ourPositions, removeAt } from './codex-hook-groups.util';

/** What a plan decided to do with a hooks.json. */
export type PlanAction =
  | {
      action: 'install';
      file: Settings;
      message: string;
      /** Events with a new or changed hook (approve in /hooks). */
      approve: string[];
      /** Crew commands replaced by the new one: Codex only runs the hook again after it is approved again in /hooks. */
      replaced: string[];
      /** Events where repeated copies of Crew went away (without changing the position of any hook of another app). */
      deduped: string[];
    }
  | { action: 'uninstall'; file: Settings; message: string; /** Events where groups of other apps changed position. */ shifted: string[] }
  | { action: 'none'; message: string }
  | { action: 'skip'; message: string };

/** What installing Crew in the hook list of one event did. */
interface EventInstall {
  list: unknown[];
  added: boolean;
  updated: boolean;
  deduped: boolean;
  /** The Crew command that was replaced, when the handler changed its command. */
  replacedCommand?: string;
}

/** Puts the Crew handler in the group list of one event: appended at the end, or swapped IN PLACE if it changed. */
function installIntoEvent(existing: unknown[], handler: JsonRecord, command: string): EventInstall {
  const list = [...existing];
  const found = ourPositions(list);
  if (!found.length) {
    list.push({ hooks: [handler] });
    return { list, added: true, updated: false, deduped: false };
  }
  const outcome: EventInstall = { list, added: false, updated: false, deduped: false };
  const first = found[0];
  const group = asRecord(list[first.groupIndex])!;
  const handlers = [...(group.hooks as unknown[])];
  const old = asRecord(handlers[first.handlerIndex])!;
  if (canonical(old) !== canonical(handler)) {
    if (old.command !== command) outcome.replacedCommand = String(old.command);
    handlers[first.handlerIndex] = handler;
    list[first.groupIndex] = { ...group, hooks: handlers };
    outcome.updated = true;
  }
  // Repeated copies (edited by hand): the hook would run once per copy. Removing a copy from behind changes neither the
  // key nor the hash of the one that stays: it does not go into `approve`.
  const dedup = found.length > 1 ? dropDuplicates(list) : undefined;
  if (dedup?.removed) {
    outcome.list = dedup.list;
    outcome.deduped = true;
  }
  return outcome;
}

/** The sentence that tells what an install plan changes. */
function installMessage(changes: { added: string[]; updated: string[]; deduped: string[] }): string {
  const { added, updated, deduped } = changes;
  const addedPart =
    updated.length || deduped.length ? tr('instalado em {0}', [added.join(', ')]) : tr('instalado ({0} eventos)', [added.length]);
  const parts = [
    added.length ? addedPart : '',
    updated.length ? tr('atualizado em {0}', [updated.join(', ')]) : '',
    deduped.length ? tr('cópias repetidas tiradas em {0}', [deduped.join(', ')]) : '',
  ].filter(Boolean);
  return parts.join('; ');
}

/**
 * Install plan for an already-read hooks.json (writes nothing). Event without Crew: a new group at the END of the list.
 * With it: the handler is swapped IN PLACE if it changed (command, repository path, wait); repeated copies go away when
 * that does not shift the hook of another app (dropDuplicates).
 */
export function planInstall(file: Settings, command: string, waitS: number): PlanAction {
  const parsed = hooksOf(file);
  if (typeof parsed === 'string') return { action: 'skip', message: parsed };
  const hooks: JsonRecord = { ...parsed };
  const results = EVENTS.map((event) => ({
    event,
    result: installIntoEvent((hooks[event] as unknown[] | undefined) ?? [], handlerFor(event, command, waitS), command),
  }));
  for (const { event, result } of results) hooks[event] = result.list;
  const eventsWhere = (change: 'added' | 'updated' | 'deduped'): string[] =>
    results.filter((entry) => entry.result[change]).map((entry) => entry.event);
  const changes = { added: eventsWhere('added'), updated: eventsWhere('updated'), deduped: eventsWhere('deduped') };
  if (!changes.added.length && !changes.updated.length && !changes.deduped.length) return { action: 'none', message: tr('já instalado') };
  const replaced = new Set(results.flatMap((entry) => (entry.result.replacedCommand === undefined ? [] : [entry.result.replacedCommand])));
  const approve = [...changes.added, ...changes.updated];
  return {
    action: 'install',
    file: { ...file, hooks },
    message: installMessage(changes),
    approve,
    replaced: [...replaced],
    deduped: changes.deduped,
  };
}

/**
 * Removal plan: takes out only the Crew handlers (and the groups left empty by that; the list of an event that empties
 * goes away, and so does `hooks` if it ends up empty). Groups of other apps that CAME AFTER a Crew group move up one
 * position: Codex asks to approve them again in /hooks (`shifted`).
 */
export function planUninstall(file: Settings): PlanAction {
  const parsed = hooksOf(file);
  if (typeof parsed === 'string') return { action: 'skip', message: parsed };
  const hooks: JsonRecord = { ...parsed };
  let removed = 0;
  const shifted: string[] = [];
  for (const [event, raw] of Object.entries(hooks)) {
    const list = raw as unknown[];
    const found = ourPositions(list);
    if (!found.length) continue;
    const next = removeAt(list, found);
    removed += found.length;
    // Did some handler of another app change position (it came after a Crew one)?
    if (otherPositions(list) !== otherPositions(next)) shifted.push(event);
    if (next.length) hooks[event] = next;
    else delete hooks[event];
  }
  if (!removed) return { action: 'none', message: tr('não estava instalado') };
  const next: Settings = { ...file };
  if (Object.keys(hooks).length) next.hooks = hooks;
  else delete next.hooks;
  return { action: 'uninstall', file: next, message: tr('hooks do Crew removidos'), shifted };
}

/** What is installed in a hooks.json (for the status). */
export interface InstallState {
  /** Events whose Crew handler (the first one, if there are copies) equals the expected one. */
  ok: string[];
  /** Events with a different Crew handler (another command, another path or another wait). */
  outdated: string[];
  missing: string[];
  /** Events with more than one copy of the Crew hook (it runs once per copy); absent = none. */
  duplicates?: string[];
  /** Script paths in the installed handlers. */
  paths: string[];
}

/** What one event contributes to the install state. */
interface EventState {
  kind: 'ok' | 'outdated' | 'missing';
  duplicated: boolean;
  path?: string;
}

/** Inspects the Crew handler of one event against the one install would write. */
function inspectEvent(list: unknown[], expected: JsonRecord): EventState {
  const found = ourPositions(list);
  if (!found.length) return { kind: 'missing', duplicated: false };
  const group = asRecord(list[found[0].groupIndex])!;
  const handler = asRecord((group.hooks as unknown[])[found[0].handlerIndex])!;
  const path = typeof handler.command === 'string' ? scriptPathOf(handler.command) : undefined;
  return { kind: canonical(handler) === canonical(expected) ? 'ok' : 'outdated', duplicated: found.length > 1, path };
}

/** What is installed in a hooks.json (for the status). */
export function installState(file: Settings, command: string, waitS: number): InstallState {
  const parsed = hooksOf(file);
  const hooks = typeof parsed === 'string' ? {} : parsed;
  const state: InstallState = { ok: [], outdated: [], missing: [], paths: [] };
  const duplicates: string[] = [];
  for (const event of EVENTS) {
    const inspected = inspectEvent((hooks[event] as unknown[] | undefined) ?? [], handlerFor(event, command, waitS));
    state[inspected.kind].push(event);
    if (inspected.duplicated) duplicates.push(event);
    if (inspected.path && !state.paths.includes(inspected.path)) state.paths.push(inspected.path);
  }
  return duplicates.length ? { ...state, duplicates } : state;
}

/** Warning about the repeated copies that the install leaves in place (output lines, the first after the folder label). */
export function stuckDuplicates(events: string[]): string[] {
  return [
    tr('mais de uma cópia do hook do Crew em {0} (ele roda uma vez por cópia).', [events.join(', ')]),
    tr('    Tirar a repetida mudaria a posição do hook de outro app nesse evento (e o Codex pediria para aprová-lo de novo'),
    tr('    em /hooks), por isso ela fica; se quiser, tire-a à mão no hooks.json.'),
  ];
}
