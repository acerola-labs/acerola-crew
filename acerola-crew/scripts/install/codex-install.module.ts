// Installs (or removes) the Crew hooks in OpenAI Codex (the `codex` CLI and the desktop app). Runs on the HOST, with tsx:
//
//   npm run codex:install     # adds the Crew groups to <CODEX_HOME>/hooks.json (backup first)
//   npm run codex:uninstall   # removes only the Crew groups (the other hooks stay)
//   npm run codex:status      # shows, per folder, whether the groups are there and whether Crew is answering
//   (options: --dry-run, --conta <id>, --port <n>, --espera <s>)
//
// The hook (.claude/plugins/crew-codex/hook.mjs) sends the office what Codex sessions do (SessionStart,
// UserPromptSubmit, PreToolUse, PostToolUse, Stop, SubagentStart, SubagentStop, SessionEnd) and lets approval requests
// (PermissionRequest) be approved or refused through the office: Codex waits for the hook for up to the configured wait
// (25 s by default) and, with no decision, goes on with the normal approval in the terminal.
//
// Folders: the same Codex accounts the server follows: CREW_CODEX_DIRS (a comma-separated list; it replaces
// everything) or CODEX_HOME and the Codex ~/.codex* folders (isCodexHome). A Claude Code folder is never touched.
//
// In <folder>/hooks.json ({description?, hooks: {<Event>: [{matcher?, hooks: [handler]}]}}) only the lists of the events
// above change: a group without a matcher with the handler
// {type: "command", command: 'node "<Crew>/.claude/plugins/crew-codex/hook.mjs"', ...} goes at the END of each list. The
// rest of the file stays as it is. Before writing, a copy goes to hooks.json.crew-backup-<date>.
//
// Windows: Codex runs each hook as `pwsh.exe -NoProfile -Command "<command>"` (with no shell configured, `cmd /C`).
// The written command is `node "<path with />"`, which runs in PowerShell, in cmd and in sh. With a chosen Node
// (`--node` or a 22+ found outside the PATH), it is `"<node>" "<hook>"`, without `&`: PowerShell's `& "<node>"` does not
// run in cmd, and the installer warns to put a Node 22+ on the PATH and stay with `node "<hook>"`.
//
// Trust: Codex only runs a new or changed hook after you approve it in /hooks, and keeps that approval
// (config.toml, [hooks.state."<hooks.json>:<event>:<group>:<handler>"].trusted_hash) by the POSITION of the group and by a
// hash of the event, the matcher and the handler (command, timeout, async, statusMessage). That is why the installer:
// - never writes the trust nor touches config.toml (you approve, in /hooks);
// - always APPENDS at the end and, when updating, swaps the Crew handler IN THE SAME place: groups of other apps
//   (e.g. Orca) never change position nor content; a repeated Crew copy only goes away if that does not change the
//   position of any handler of another app (otherwise it stays, with a warning);
// - uses a command with no options and fixed values (port and wait stay in ~/.crew/codex-hook.json, which the hook reads):
//   changing the port does not ask for a new approval; changing the wait changes the PermissionRequest timeout and does.
// Running it again does not duplicate (the Crew group is recognized by the command).
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tr } from '../../shared/i18n.module';
import { readSettings, tildify } from './settings-file.util';
import { FatalError } from './cli-args.util';
import { parseArgs, USAGE, type RunOptions } from './codex-args.util';
import { applyToDir } from './codex-dir-apply.module';
import { reportDirStatus } from './codex-dir-status.module';
import { hookCommand, windowsHookCommand } from './codex-command.util';
import { HOOK_SCRIPT } from './codex-hook.config';
import { discoverCodexHomes } from './codex-hook-file.util';
import { createNodeProbe } from './codex-node.util';
import {
  installHookConfig,
  printApprovalNotice,
  refusesWindowsPaths,
  reportCrewStatus,
  resolveHookNode,
  warnFoldersBehind,
} from './codex-run-report.module';
import type { RunContext, RunScope, RunTotals } from './codex-run.type';

export {
  CONFIG_NAME,
  DEFAULT_PORT,
  DEFAULT_WAIT_S,
  EVENTS,
  HOOK_SCRIPT,
  MAX_WAIT_S,
  MIN_NODE_MAJOR,
  MIN_WAIT_S,
  OBSERVE_EVENTS,
  OBSERVE_TIMEOUT_S,
  PERMISSION_SLACK_S,
  SESSION_END_TIMEOUT_S,
  STATUS_MESSAGE,
} from './codex-hook.config';
export { hookCommand, quoteHookPath, scriptPathOf, windowsHookCommand } from './codex-command.util';
export { chooseNode, createNodeProbe, findOnPath, nodeMajor, type ExecFn } from './codex-node.util';
export { handlerFor, isOurHandler, permissionTimeout } from './codex-hook-groups.util';
export { installState, planInstall, planUninstall, type InstallState, type PlanAction } from './codex-hooks-plan.util';
export { configPath, discoverCodexHomes, readHookConfig, type Health, type HookConfig } from './codex-hook-file.util';
export { parseArgs, type RunOptions } from './codex-args.util';
export type { RunContext } from './codex-run.type';

/** The Codex folders the command is about: all of them, or only the one named by --conta. */
function selectDirs(opts: RunOptions, found: { dirs: string[] }): string[] {
  return opts.account ? found.dirs.filter((dir) => basename(dir) === opts.account) : found.dirs;
}

/** The message for when there is no Codex folder to work on. */
function noDirsMessage(opts: RunOptions, found: { dirs: string[] }): string {
  if (!opts.account)
    return tr('Nenhuma pasta do Codex encontrada (~/.codex ou CODEX_HOME). Use CREW_CODEX_DIRS se ela estiver em outro lugar.');
  return tr('Nenhuma pasta do Codex com o nome {0} (pastas encontradas: {1}).', [
    opts.account,
    found.dirs.map((dir) => basename(dir)).join(', ') || tr('nenhuma'),
  ]);
}

/** Handles one Codex folder: reads its hooks.json and reports its status, or installs or removes the hooks. */
function processDir(scope: RunScope, dir: string, totals: RunTotals): void {
  const { opts, ctx } = scope;
  const file = join(dir, 'hooks.json');
  const label = `${basename(dir)} (${tildify(file, ctx.home)})`;
  const read = readSettings(file);
  if ('error' in read) {
    ctx.out(`✗ ${label}: ${read.error}`);
    totals.failures++;
    return;
  }
  if (opts.command === 'status') reportDirStatus(scope, label, read.settings);
  else applyToDir(scope, { file, label, settings: read.settings, raw: read.raw }, totals);
}

/** What the end of a run needs: the scope, the folders that were chosen and the folders that exist, and the totals. */
interface RunFinish {
  scope: RunScope;
  allDirs: string[];
  chosenDirs: string[];
  totals: RunTotals;
}

/** What each command does after the folders were handled. */
const FINISHERS: Record<RunOptions['command'], (finish: RunFinish) => void | Promise<void>> = {
  install: ({ scope, allDirs, chosenDirs, totals }) => {
    installHookConfig(scope, totals);
    if (scope.opts.account && !scope.opts.dryRun) warnFoldersBehind(scope, allDirs, chosenDirs);
    if (totals.approve.size && !scope.opts.dryRun) printApprovalNotice(scope, totals);
  },
  uninstall: ({ scope, totals }) => {
    if (totals.changed) scope.ctx.out(tr('A configuração em ~/.crew/codex-hook.json fica (só o hook a lê).'));
  },
  status: ({ scope }) => reportCrewStatus(scope),
};

/** Runs the command for every Codex folder. Returns the exit code. */
export async function run(opts: RunOptions, ctx: RunContext): Promise<number> {
  const { env, home, out } = ctx;
  const found = discoverCodexHomes(env, home);
  for (const dir of found.refused) out(tr('! {0}: é uma pasta do Claude Code, não do Codex; fica de fora.', [tildify(dir, home)]));
  const dirs = selectDirs(opts, found);
  if (!dirs.length) {
    out(noDirsMessage(opts, found));
    return 1;
  }
  const win = (ctx.platform ?? process.platform) === 'win32';
  const nodeBin = resolveHookNode(opts, ctx, win);
  const command = win ? windowsHookCommand(ctx.hookPath, nodeBin) : hookCommand(ctx.hookPath, nodeBin);
  const scope: RunScope = { opts, ctx, command };
  if (win && opts.command !== 'uninstall' && refusesWindowsPaths(scope, nodeBin)) return 1;
  const totals: RunTotals = { failures: 0, changed: 0, approve: new Set<string>(), replaced: new Set<string>() };
  for (const dir of dirs) processDir(scope, dir, totals);
  await FINISHERS[opts.command]({ scope, allDirs: found.dirs, chosenDirs: dirs, totals });
  return totals.failures ? 1 : 0;
}

/** The entry point of `npm run codex:<command>`. */
async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(USAGE);
    return;
  }
  const home = process.env.HOME || homedir();
  const platform = process.platform;
  process.exitCode = await run(parsed, {
    env: process.env,
    home,
    now: new Date(),
    hookPath: HOOK_SCRIPT,
    out: (line) => console.log(line),
    platform,
    nodeProbe: createNodeProbe({ platform, env: process.env }),
    // On Windows there is no /opt/homebrew nor /usr/local: the Node of this command is what is left.
    nodeCandidates: platform === 'win32' ? [process.execPath] : ['/opt/homebrew/bin/node', '/usr/local/bin/node', process.execPath],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof FatalError ? tr('[codex] Erro: {0}', [err.message]) : tr('[codex] Erro inesperado: {0}', [String(err)]));
    process.exitCode = 1;
  });
}
