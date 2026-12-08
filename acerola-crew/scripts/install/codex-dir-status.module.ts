// The status report of one Codex folder: which Crew hooks are in its hooks.json and what is wrong with them.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { tr } from '../../shared/i18n.module';
import type { Settings } from './settings-file.util';
import { EVENTS } from './codex-hook.config';
import { readHookConfig } from './codex-hook-file.util';
import { installState, planInstall, stuckDuplicates, type InstallState } from './codex-hooks-plan.util';
import type { RunScope } from './codex-run.type';

/** Prints the warning of repeated Crew copies that stay where they are: the first line after the label, the rest as they are. */
export function warnStuckDuplicates(out: (line: string) => void, label: string, events: string[]): void {
  const [first, ...rest] = stuckDuplicates(events);
  out(`! ${label}: ${first}`);
  for (const line of rest) out(line);
}

/** Warns about hooks that point to another copy of the script (or to one that no longer exists). */
function warnWrongPaths(scope: RunScope, label: string, state: InstallState): void {
  for (const path of state.paths) {
    if (resolve(path) === resolve(scope.ctx.hookPath)) continue;
    const gone = !existsSync(path) ? tr(' (esse arquivo não existe mais: os hooks falham e nada chega ao escritório)') : '';
    scope.ctx.out(tr('! {0}: os hooks apontam para {1}{2}; rode npm run codex:install para atualizar', [label, path, gone]));
  }
}

/** Warns about repeated copies: the ones install can remove, and the ones it would leave in place. */
function warnDuplicates(scope: RunScope, label: string, settings: Settings, wait: number): void {
  const { out } = scope.ctx;
  const duplicates = installState(settings, scope.command, wait).duplicates ?? [];
  // The same ones install would leave (removing them would change the position of another app's hook): running install does not fix them.
  const plan = planInstall(settings, scope.command, wait);
  const stuck = (plan.action === 'install' ? installState(plan.file, scope.command, wait).duplicates : duplicates) ?? [];
  const fixable = duplicates.filter((event) => !stuck.includes(event));
  if (fixable.length)
    out(
      tr('! {0}: mais de uma cópia do hook do Crew em {1}; rode npm run codex:install para tirar as repetidas', [
        label,
        fixable.join(', '),
      ]),
    );
  if (stuck.length) warnStuckDuplicates(out, label, stuck);
}

/** Prints the status of the Crew hooks in one folder's hooks.json. */
export function reportDirStatus(scope: RunScope, label: string, settings: Settings): void {
  const { out, home } = scope.ctx;
  const configuredWait = readHookConfig(home)?.permissionTimeoutS;
  const wait = typeof configuredWait === 'number' ? configuredWait : scope.opts.waitS;
  const state = installState(settings, scope.command, wait);
  if (!state.ok.length && !state.outdated.length) {
    out(tr('• {0}: não instalado', [label]));
    return;
  }
  warnWrongPaths(scope, label, state);
  if (state.outdated.length)
    out(tr('! {0}: diferente do esperado em {1}; rode npm run codex:install para atualizar', [label, state.outdated.join(', ')]));
  if (state.duplicates) warnDuplicates(scope, label, settings, wait);
  if (state.missing.length) out(tr('! {0}: faltando em {1}; rode npm run codex:install', [label, state.missing.join(', ')]));
  out(tr('• {0}: instalado em {1} de {2} eventos', [label, state.ok.length + state.outdated.length, EVENTS.length]));
}
