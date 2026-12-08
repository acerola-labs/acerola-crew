// Installing or removing the Crew hooks in one Codex folder's hooks.json: plans it, prints what it would do or does it
// (with a backup), and adds what the run has to tell the user at the end to the totals.
import { tr } from '../../shared/i18n.module';
import { tildify, writeSettings, type Settings } from './settings-file.util';
import { installState, planInstall, planUninstall, type PlanAction } from './codex-hooks-plan.util';
import { warnStuckDuplicates } from './codex-dir-status.module';
import type { RunScope, RunTotals } from './codex-run.type';

/** One hooks.json to change: where it is, how it is called in the output and what was read from it. */
export interface DirTarget {
  file: string;
  label: string;
  settings: Settings;
  /** The raw text that was read (undefined when the file did not exist). */
  raw: string | undefined;
}

/** A plan together with everything needed to carry it out. */
interface PlanStep {
  scope: RunScope;
  target: DirTarget;
  plan: Exclude<PlanAction, { action: 'none' } | { action: 'skip' }>;
  totals: RunTotals;
}

/** The events whose repeated copies stay after the install (they would shift another app's hook). */
function stuckEvents(scope: RunScope, plan: PlanAction, settings: Settings): string[] | undefined {
  if (scope.opts.command !== 'install' || plan.action === 'skip') return undefined;
  return installState(plan.action === 'install' ? plan.file : settings, scope.command, scope.opts.waitS).duplicates;
}

/** Adds what a written plan means for the final notice: events to approve, replaced commands, hooks that moved. */
function recordWritten(step: PlanStep): void {
  const { plan, totals } = step;
  totals.changed++;
  if (plan.action === 'install') {
    for (const event of plan.approve) totals.approve.add(event);
    for (const command of plan.replaced) totals.replaced.add(command);
  }
  if (plan.action === 'uninstall' && plan.shifted.length) {
    step.scope.ctx.out(tr('    Hooks de outros apps que vinham depois dos do Crew ({0}) mudaram de posição:', [plan.shifted.join(', ')]));
    step.scope.ctx.out(tr('    o Codex vai pedir para aprová-los de novo em /hooks.'));
  }
}

/** Writes the planned hooks.json (with a backup) and reports it; a failure to write is a failure of the run. */
function writePlan(step: PlanStep, warnStuck: () => void): void {
  const { scope, target, plan, totals } = step;
  const { out, home, now } = scope.ctx;
  try {
    const backup = writeSettings(target.file, plan.file, target.raw, now);
    out(`✓ ${target.label}: ${plan.message}${backup ? tr(' · backup em {0}', [tildify(backup, home)]) : ''}`);
    warnStuck();
    recordWritten(step);
  } catch (err) {
    out(tr('✗ {0}: não consegui gravar ({1})', [target.label, (err as Error).message]));
    totals.failures++;
  }
}

/** Plans the install or removal for one folder and carries it out (or only prints it with --dry-run). */
export function applyToDir(scope: RunScope, target: DirTarget, totals: RunTotals): void {
  const { opts, ctx } = scope;
  const plan = opts.command === 'install' ? planInstall(target.settings, scope.command, opts.waitS) : planUninstall(target.settings);
  const stuck = stuckEvents(scope, plan, target.settings);
  // Repeated copies that install leaves in place: warned after the folder line.
  const warnStuck = (): void => {
    if (stuck) warnStuckDuplicates(ctx.out, target.label, stuck);
  };
  if (plan.action === 'none') {
    ctx.out(`= ${target.label}: ${plan.message}`);
    warnStuck();
    return;
  }
  if (plan.action === 'skip') {
    ctx.out(`✗ ${target.label}: ${plan.message}`);
    totals.failures++;
    return;
  }
  if (opts.dryRun) {
    ctx.out(tr('~ {0}: {1} (simulação: nada gravado)', [target.label, plan.message]));
    ctx.out(`    hooks → ${JSON.stringify(plan.file.hooks ?? null)}`);
    warnStuck();
    return;
  }
  writePlan({ scope, target, plan, totals }, warnStuck);
}
