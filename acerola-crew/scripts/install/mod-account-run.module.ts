// What the mod installer does for ONE account: reports its status, or carries out the install or removal plan through the
// Claude Code CLI and checks afterwards what was left installed.
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { readSettings } from './settings-file.util';
import { type PlanItem, type InstallPlan, planInstall, planUninstall, verifyInstall, type CliStep } from './mod-plan.util';
import { readAccountState, type AccountState } from './mod-state.util';
import { cliMessage } from './claude-output.util';
import { describeStatus, lastCapture } from './mod-status.util';
import type { AccountRun, RunScope, RunTotals } from './mod-run.type';

/** What happened while the steps of one account's plan ran. */
interface StepOutcome {
  /** A step failed (it counts as one failure for the account). */
  stepFailed: boolean;
  /** An install step failed: the following steps of this account do not run. */
  broken: boolean;
}

/** Prints the status of one account. */
function reportStatus(scope: RunScope, account: AccountRun, state: AccountState | { error: string }, totals: RunTotals): void {
  const { ctx } = scope;
  const { out } = ctx;
  out(`• ${account.label}`);
  const read = readSettings(join(account.dir, 'settings.json'));
  const settings = 'error' in read ? {} : read.settings;
  if ('error' in read) out(tr('    ✗ settings.json: {0}', [read.error]));
  if ('error' in state) {
    out(`    ✗ ${state.error}`);
    totals.failures++;
  } else for (const line of describeStatus(state, settings, { root: ctx.root, version: ctx.version, home: ctx.home })) out(`    ${line}`);
  out(`    ${lastCapture(account.dir, ctx.env, ctx.home, ctx.now)}`);
}

/** Runs one CLI step and prints its outcome. */
function runCliStep(scope: RunScope, account: AccountRun, step: CliStep, outcome: StepOutcome): number {
  const { ctx } = scope;
  const result = ctx.claude(step.args, account.env);
  if (!result.error && result.code === 0) {
    ctx.out(`  ✓ ${step.message}`);
    return 1;
  }
  ctx.out(tr('  ✗ {0}: falhou ({1})', [step.message.split(':')[0], cliMessage(result)]));
  outcome.stepFailed = true;
  if (!step.keepGoing) outcome.broken = true;
  return 0;
}

/** Handles one item of the plan; returns how many changes it made. */
function runPlanItem(scope: RunScope, account: AccountRun, item: PlanItem, outcome: StepOutcome): number {
  const { opts, ctx } = scope;
  if (!('args' in item)) {
    ctx.out(`  = ${item.unchanged}`);
    return 0;
  }
  if (opts.dryRun) {
    ctx.out(tr('  ~ {0} (simulação: claude {1})', [item.message, item.args.join(' ')]));
    return 0;
  }
  // On install, after a failure the following steps of this account do not run (without a marketplace there is no plugin).
  // On removal, it goes on: whatever can be removed, goes.
  if (outcome.broken && opts.command === 'install') return 0;
  return runCliStep(scope, account, item, outcome);
}

/** Checks with Claude Code itself what was left installed (an update with no effect also exits with 0) and warns about the differences. */
function verifyAfterInstall(scope: RunScope, account: AccountRun, plan: InstallPlan): void {
  const { opts, ctx } = scope;
  if (!opts.dryRun) {
    const after = readAccountState(ctx.claude, account.env);
    if (!('error' in after)) for (const warning of verifyInstall(after, plan.plugins, ctx.version)) ctx.out(`  ! ${warning}`);
  }
  const read = readSettings(join(account.dir, 'settings.json'));
  if (!('error' in read) && read.settings.disableAllHooks === true)
    ctx.out(tr('  ! disableAllHooks está ligado no settings.json desta conta: o mod não roda até você desligar'));
}

/** Installs or removes for one account: prints and runs the plan, then (on install) verifies it. */
function applyPlan(scope: RunScope, account: AccountRun, state: AccountState | { error: string }, totals: RunTotals): void {
  const { opts, ctx } = scope;
  ctx.out(`${account.label}:`);
  if ('error' in state) {
    ctx.out(`  ✗ ${state.error}`);
    totals.failures++;
    return;
  }
  const plan =
    opts.command === 'install'
      ? planInstall(state, { root: ctx.root, version: ctx.version, permissions: opts.permissions, messages: opts.messages })
      : planUninstall(state);
  const outcome: StepOutcome = { stepFailed: false, broken: false };
  for (const item of plan.items) totals.changed += runPlanItem(scope, account, item, outcome);
  if (outcome.stepFailed) totals.failures++;
  for (const note of plan.notes) ctx.out(`  ! ${note}`);
  if (opts.command === 'install') verifyAfterInstall(scope, account, plan);
}

/** Works on one account for the command of the run. */
export function runAccount(scope: RunScope, account: AccountRun, totals: RunTotals): void {
  const state = readAccountState(scope.ctx.claude, account.env);
  if (scope.opts.command === 'status') reportStatus(scope, account, state, totals);
  else applyPlan(scope, account, state, totals);
}
