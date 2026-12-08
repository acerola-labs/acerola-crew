// Installs (or removes) the Crew mod in the Claude Code of each account. Runs on the HOST, with tsx:
//
//   npm run mod:install      # marketplace "crew" (this folder) + plugins crew, crew-permissoes and
//                            # crew-mensagens
//   npm run mod:uninstall    # removes the three plugins and the marketplace of each account
//   npm run mod:status       # per account: marketplace, plugins (and versions)
//   (options: --sem-permissoes, --sem-mensagens, --conta <folder>, --dry-run, --claude <command>)
//
// Everything goes through the CLI of Claude Code itself (`claude plugin ...`), run once per account with the
// CLAUDE_CONFIG_DIR of that account, as the shell shortcut does (`alias d='CLAUDE_CONFIG_DIR=... claude'`). That way
// whoever writes the records (enabledPlugins and extraKnownMarketplaces in settings.json, <account>/plugins/*.json) is
// Claude Code, in the format it knows: this script does not edit those fields.
//
// The marketplace is the .claude/ folder of the repository (.claude/.claude-plugin/marketplace.json), added as a local
// directory: Claude Code loads the plugins straight from the folders in mod/, without copying. After a `git pull`, new
// sessions (or /reload-plugins) already run the new code; `claude plugin update` fixes the registered version (running
// `npm run mod:install` again does that).
//
// Messages through the office (crew-mensagens, the plugin that types into the session on your behalf): it goes along by
// default; with --sem-mensagens it is left out, and one already installed stays (like the permissions one with --sem-permissoes).
//
// Status (and each account's plan): comes from `claude plugin list --json` and `claude plugin marketplace list --json`,
// documented outputs that already resolve scope, on/off and CLAUDE_CODE_PLUGIN_CACHE_DIR. The files
// <account>/plugins/installed_plugins.json and known_marketplaces.json are internal to Claude Code and may change
// format (the first one is already at version 2).
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverClaudeDirs, expandHome } from '../../server/accounts/detect.module';
import { tr } from '../../shared/i18n.module';
import { tildify, usageDirOf } from './settings-file.util';
import { FatalError, fetchHealth, portFromEnv } from './cli-args.util';
import { accountEnv, makeClaudeRunner } from './claude-cli.service';
import { cliMessage, parseVersion, versionAtLeast, type ClaudeResult } from './claude-output.util';
import { USAGE, parseArgs, type RunOptions } from './mod-args.util';
import { runAccount } from './mod-account-run.module';
import { DEFAULT_PORT, MESSAGES_PLUGIN, MIN_CLAUDE_VERSION, shortName } from './mod-plugins.config';
import type { AccountRun, HealthInfo, RunContext, RunScope, RunTotals } from './mod-run.type';

export { MARKETPLACE, MESSAGES_PLUGIN, MIN_CLAUDE_VERSION, MOD_PLUGIN, PERMISSIONS_PLUGIN, PLUGINS } from './mod-plugins.config';
export { accountEnv, makeClaudeRunner, type ClaudeRunner } from './claude-cli.service';
export { cliMessage, parseJsonOutput, parseVersion, versionAtLeast, type ClaudeResult } from './claude-output.util';
export {
  parseMarketplaceList,
  parsePluginList,
  readAccountState,
  userInstall,
  type AccountState,
  type MarketplaceInfo,
  type PluginInfo,
} from './mod-state.util';
export {
  cliSteps,
  planInstall,
  planUninstall,
  sameDir,
  verifyInstall,
  type CliStep,
  type InstallPlan,
  type PlanItem,
  type PlanOptions,
} from './mod-plan.util';
export { describeStatus } from './mod-status.util';
export { parseArgs, type RunOptions } from './mod-args.util';
export type { HealthInfo, RunContext } from './mod-run.type';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The root of the marketplace: the .claude/ of the repository (.claude-plugin/marketplace.json and plugins/). */
const MARKET_DIR = resolve(APP_ROOT, '..', '.claude');

/** Version of the root package.json. */
export function readPackageVersion(root: string): string {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown };
  if (typeof pkg.version !== 'string' || !pkg.version) throw new FatalError(tr('package.json sem "version" em {0}', [root]));
  return pkg.version;
}

/** Whether the path is an existing folder. */
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Account folders: the ones from --conta (which must exist) or the detected ones. */
function accountDirs(opts: RunOptions, env: NodeJS.ProcessEnv, home: string): string[] {
  if (!opts.accounts.length) return discoverClaudeDirs(env, home);
  return [...new Set(opts.accounts.map((account) => expandHome(account, home)))].map((dir) => {
    if (!isDirectory(dir)) throw new FatalError(tr('--conta {0}: pasta não encontrada.', [dir]));
    return dir;
  });
}

/** Whether the install may go on with this Claude Code version; prints why not. */
function acceptsInstallVersion(ctx: RunContext, cliVersion: string | undefined, versionResult: ClaudeResult): boolean {
  if (!cliVersion) {
    ctx.out(tr('! Não entendi a versão do Claude Code ("{0}"); sigo assim mesmo.', [cliMessage(versionResult)]));
    return true;
  }
  if (versionAtLeast(cliVersion, MIN_CLAUDE_VERSION)) return true;
  ctx.out(tr('O mod precisa do Claude Code {0} ou mais novo, e este é o {1}.', [MIN_CLAUDE_VERSION, cliVersion]));
  ctx.out(tr('Atualize o Claude Code (claude update) e rode de novo.'));
  return false;
}

/** Prints the header line of the status: the Claude Code version and where Crew is. */
function printStatusHeader(ctx: RunContext, cliVersion: string | undefined): void {
  const version = cliVersion ?? tr('(versão desconhecida)');
  const tooOld = cliVersion && !versionAtLeast(cliVersion, MIN_CLAUDE_VERSION) ? tr(' — o mod precisa do {0}+', [MIN_CLAUDE_VERSION]) : '';
  ctx.out(tr('Claude Code {0}{1} · Crew {2} em {3}', [version, tooOld, ctx.version, tildify(ctx.root, ctx.home)]));
}

/** What each command checks or announces about the Claude Code version; false = stop with exit code 1. */
const VERSION_STEPS: Record<
  RunOptions['command'],
  (ctx: RunContext, cliVersion: string | undefined, versionResult: ClaudeResult) => boolean
> = {
  install: (ctx, cliVersion, versionResult) => acceptsInstallVersion(ctx, cliVersion, versionResult),
  uninstall: () => true,
  status: (ctx, cliVersion) => {
    printStatusHeader(ctx, cliVersion);
    return true;
  },
};

/** Checks the manifest and the Claude Code CLI before anything runs; returns the exit code to stop with, or undefined to go on. */
function preflight(scope: RunScope): number | undefined {
  const { opts, ctx } = scope;
  const manifest = join(ctx.root, '.claude-plugin', 'marketplace.json');
  if (opts.command === 'install' && !existsSync(manifest)) {
    ctx.out(tr('Não achei {0}: esta pasta não tem o mod (versão antiga do Crew? rode git pull).', [tildify(manifest, ctx.home)]));
    return 1;
  }
  // One version only: all the accounts use the same executable, only the CLAUDE_CONFIG_DIR changes.
  const versionResult = ctx.claude(['--version'], ctx.env);
  if (versionResult.error) {
    ctx.out(tr('Não consegui rodar o Claude Code: {0}.', [versionResult.error]));
    ctx.out(tr('Instale o Claude Code (https://code.claude.com) ou diga onde ele está: npm run mod:<comando> -- --claude <caminho>'));
    return 1;
  }
  const cliVersion = parseVersion(versionResult.stdout)?.join('.');
  return VERSION_STEPS[opts.command](ctx, cliVersion, versionResult) ? undefined : 1;
}

/** The mod writes the usage in ~/.crew/usage but does not create the folder (the container mounts it, if that is the case). */
function ensureUsageDir(scope: RunScope): void {
  const { ctx } = scope;
  const usageDir = usageDirOf(ctx.env, ctx.home);
  try {
    if (!existsSync(usageDir)) {
      mkdirSync(usageDir, { recursive: true, mode: 0o700 });
      ctx.out(tr('✓ pasta do uso criada: {0}', [tildify(usageDir, ctx.home)]));
    }
  } catch (err) {
    ctx.out(tr('! não consegui criar {0} ({1}); o uso ao vivo não vai ser gravado', [tildify(usageDir, ctx.home), (err as Error).message]));
  }
}

/** The closing notice of the status: whether Crew answers, and what it does with permissions and messages. */
async function reportCrewStatus(scope: RunScope): Promise<void> {
  const { ctx } = scope;
  // The mod and the plugins only talk to the local Crew: it says whether it is there to answer.
  const port = portFromEnv(ctx.env, DEFAULT_PORT);
  const health = await (ctx.health ?? ((healthPort: number) => fetchHealth<HealthInfo>(healthPort)))(port);
  const crewUrl = tr('Crew em http://127.0.0.1:{0}', [port]);
  if (!health) ctx.out(tr('{0}: fora do ar (o mod segue gravando o uso; os pedidos de permissão ficam só no terminal).', [crewUrl]));
  else if (health.permissions) ctx.out(tr('{0}: no ar e respondendo pedidos de permissão (com alguma página aberta).', [crewUrl]));
  else ctx.out(tr('{0}: no ar, mas responder pelo escritório está desligado (porta exposta na rede ou CREW_TERMINAL=0).', [crewUrl]));
  // A Crew from before the messages says nothing about them.
  if (health && typeof health.messages === 'boolean') {
    ctx.out(
      health.messages
        ? tr('Mensagens pelo escritório: ligadas (chegam às sessões abertas com o plugin {0}).', [shortName(MESSAGES_PLUGIN)])
        : tr('Mensagens pelo escritório: desligadas no Crew (porta exposta na rede, CREW_TERMINAL=0 ou CREW_MENSAGENS=0).'),
    );
  }
}

/** What each command says after the accounts were handled. */
const FINISHERS: Record<RunOptions['command'], (scope: RunScope, totals: RunTotals) => void | Promise<void>> = {
  install: (scope, totals) => {
    if (scope.opts.dryRun || totals.failures) return;
    scope.ctx.out('');
    scope.ctx.out(tr('Pronto. Sessões novas do Claude Code já carregam o mod; nas que já estão abertas, rode /reload-plugins (ou'));
    scope.ctx.out(tr('reabra a sessão). O uso de 5h/semanal chega ao Crew depois da próxima resposta de cada sessão.'));
    scope.ctx.out(tr('Para conferir: npm run mod:status · Para desfazer: npm run mod:uninstall'));
  },
  uninstall: (scope, totals) => {
    if (scope.opts.dryRun || !totals.changed) return;
    scope.ctx.out('');
    scope.ctx.out(tr('Pronto. Sessões já abertas continuam com o mod até /reload-plugins (ou até reabrir a sessão).'));
  },
  status: (scope) => reportCrewStatus(scope),
};

/** One account as the run sees it: its folder, its label in the output and the environment of its CLI calls. */
function accountOf(dir: string, scope: RunScope): AccountRun {
  const { ctx } = scope;
  return { dir, label: `${basename(dir)} (${tildify(dir, ctx.home)})`, env: accountEnv(ctx.env, dir, ctx.home) };
}

/** Runs the command for all the accounts. Returns the exit code. */
export async function run(opts: RunOptions, ctx: RunContext): Promise<number> {
  const dirs = accountDirs(opts, ctx.env, ctx.home);
  if (!dirs.length) {
    ctx.out(
      tr('Nenhuma conta do Claude Code encontrada (~/.claude* com projects/ ou sessions/). Use --conta <pasta> ou CREW_CLAUDE_DIRS.'),
    );
    return 1;
  }
  const scope: RunScope = { opts, ctx };
  const stop = preflight(scope);
  if (stop !== undefined) return stop;
  if (opts.command === 'install' && !opts.dryRun) ensureUsageDir(scope);
  const totals: RunTotals = { failures: 0, changed: 0 };
  for (const dir of dirs) runAccount(scope, accountOf(dir, scope), totals);
  await FINISHERS[opts.command](scope, totals);
  return totals.failures ? 1 : 0;
}

/** The entry point of `npm run mod:<command>`. */
async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(USAGE);
    return;
  }
  const home = process.env.HOME || homedir();
  process.exitCode = await run(parsed, {
    env: process.env,
    home,
    now: new Date(),
    root: MARKET_DIR,
    version: readPackageVersion(APP_ROOT),
    claude: makeClaudeRunner(parsed.claudeCmd),
    out: (line) => console.log(line),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof FatalError ? tr('[mod] Erro: {0}', [err.message]) : tr('[mod] Erro inesperado: {0}', [String(err)]));
    process.exitCode = 1;
  });
}
