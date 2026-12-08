// The parts of a Codex installer run that are not about one folder: choosing and announcing the Node, checking the
// Windows paths, writing the hook config, and the notices at the end.
import { basename, join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { readSettings, tildify } from './settings-file.util';
import { DEFAULT_PORT, DEFAULT_WAIT_S, EVENTS, MIN_NODE_MAJOR } from './codex-hook.config';
import { WINDOWS_EXPANDS } from './codex-command.util';
import { writeHookConfig, readHookConfig, configPath, type Health, type HookConfig } from './codex-hook-file.util';
import { installState } from './codex-hooks-plan.util';
import { chooseNode, nodeMajor, type NodeChoice } from './codex-node.util';
import { fetchHealth } from './cli-args.util';
import type { RunContext, RunScope, RunTotals } from './codex-run.type';
import type { RunOptions } from './codex-args.util';

/** The warning or note about the Node that the hooks will use, or undefined when there is nothing to say. */
function nodeChoiceMessage(pick: NodeChoice, win: boolean, home: string): string | undefined {
  const where = win
    ? tr('O `node` do PATH (o que o Codex roda nos hooks, pelo PowerShell ou pelo cmd)')
    : tr('O shell de login (onde o Codex roda os hooks)');
  const has = win
    ? pick.login
      ? tr('é o Node {0}', [pick.login])
      : tr('não existe ou não respondeu')
    : tr('tem {0}', [pick.login ? `Node ${pick.login}` : tr('nenhum Node')]);
  if (pick.bin && win) {
    return tr(
      '! {0} {1}; o hook precisa do {2}+. No Windows o comando continua node "<hook>" (o & "<node>" não roda no cmd). Ponha um Node {3}+ no PATH e rode de novo. Enquanto isso, o hook vai usar {4} ({5}).',
      [where, has, MIN_NODE_MAJOR, MIN_NODE_MAJOR, tildify(pick.bin, home), pick.chosen],
    );
  }
  if (pick.bin)
    return tr('i {0} {1}; o hook precisa do {2}+ e vai usar {3} ({4}).', [
      where,
      has,
      MIN_NODE_MAJOR,
      tildify(pick.bin, home),
      pick.chosen,
    ]);
  if ((nodeMajor(pick.login) ?? 0) < MIN_NODE_MAJOR) {
    return tr('! {0} {1} e não achei um Node {2}+: os hooks podem falhar. Use --node <caminho de um Node {3}+>.', [
      where,
      has,
      MIN_NODE_MAJOR,
      MIN_NODE_MAJOR,
    ]);
  }
  return undefined;
}

/** The Node for the hooks: the one from --node, or the one chosen by probing (announcing what it found); undefined = plain `node`. */
export function resolveHookNode(opts: RunOptions, ctx: RunContext, win: boolean): string | undefined {
  if (!opts.node && ctx.nodeProbe) {
    const pick = chooseNode(ctx.nodeProbe, ctx.nodeCandidates ?? []);
    const message = nodeChoiceMessage(pick, win, ctx.home);
    if (message) ctx.out(message);
    return pick.bin;
  }
  if (opts.node && win) {
    ctx.out(
      tr(
        'i --node no Windows: o comando fica "<node>" "<hook>", sem &. O PowerShell não roda um caminho entre aspas no começo; para node "<hook>", ponha um Node {0}+ no PATH.',
        [MIN_NODE_MAJOR],
      ),
    );
  }
  return opts.node;
}

/**
 * Windows: the paths inside the double quotes must not hold characters the shell expands. On install it refuses (the
 * written hook would fail silently); on status it only warns. Returns true when the install must be refused.
 */
export function refusesWindowsPaths(scope: RunScope, nodeBin: string | undefined): boolean {
  const { opts, ctx } = scope;
  const mark = opts.command === 'install' ? '✗' : '!';
  const expands = tr(
    ' tem $, crase ou %: no Windows, o PowerShell e o cmd trocam esses caracteres dentro das aspas e o hook falharia sem aviso.',
  );
  const bad = [
    WINDOWS_EXPANDS.test(ctx.hookPath) &&
      tr('{0} O caminho do hook ({1}){2} Ponha o Crew numa pasta sem eles e rode de novo.', [
        mark,
        tildify(ctx.hookPath, ctx.home),
        expands,
      ]),
    nodeBin &&
      WINDOWS_EXPANDS.test(nodeBin) &&
      tr('{0} O caminho do Node ({1}){2} Use um Node {3}+ numa pasta sem eles (--node <caminho>).', [
        mark,
        tildify(nodeBin, ctx.home),
        expands,
        MIN_NODE_MAJOR,
      ]),
  ].filter((line): line is string => typeof line === 'string');
  for (const line of bad) ctx.out(line);
  if (bad.length && opts.command === 'install') {
    ctx.out(tr('✗ Instalação recusada: nada foi gravado.'));
    return true;
  }
  return false;
}

/** Writes (or, with --dry-run, only announces) the config the hook reads: port and wait. */
export function installHookConfig(scope: RunScope, totals: RunTotals): void {
  const { opts, ctx } = scope;
  const configFile = tildify(configPath(ctx.home), ctx.home);
  const config: HookConfig = { port: opts.port, permissionTimeoutS: opts.waitS };
  if (opts.dryRun) {
    ctx.out(
      tr('~ configuração do hook ({0}): porta {1}, espera {2} s (simulação: nada gravado)', [
        configFile,
        config.port,
        config.permissionTimeoutS,
      ]),
    );
    return;
  }
  try {
    if (writeHookConfig(ctx.home, config))
      ctx.out(tr('✓ configuração do hook gravada em {0} (porta {1}, espera {2} s)', [configFile, config.port, config.permissionTimeoutS]));
    else ctx.out(tr('= configuração do hook ({0}): porta {1}, espera {2} s', [configFile, config.port, config.permissionTimeoutS]));
  } catch (err) {
    ctx.out(
      tr('✗ não consegui gravar {0} ({1}): o hook usa a porta {2} e espera {3} s', [
        configFile,
        (err as Error).message,
        DEFAULT_PORT,
        DEFAULT_WAIT_S,
      ]),
    );
    totals.failures++;
  }
}

/** The line about whether Crew is up and what it does with the Codex events and approvals. */
function crewHealthLine(port: number, health: Health | undefined): string {
  if (!health)
    return tr('Crew em http://127.0.0.1:{0}: fora do ar (com ele parado, os hooks saem na hora e o Codex segue normal).', [port]);
  const events = health.codexEvents
    ? tr('recebendo os eventos do Codex')
    : tr('no ar, mas sem a fonte do Codex (os eventos são ignorados)');
  const perms = health.permissions
    ? tr('aprovar pelo escritório ligado (com alguma página aberta)')
    : tr('aprovar pelo escritório desligado (porta exposta na rede ou CREW_TERMINAL=0)');
  return tr('Crew em http://127.0.0.1:{0}: {1}; {2}.', [port, events, perms]);
}

/** The tail of the status command: the hook config, whether Crew answers, and the note about trust. */
export async function reportCrewStatus(scope: RunScope): Promise<void> {
  const { opts, ctx } = scope;
  const config = readHookConfig(ctx.home);
  const configFile = tildify(configPath(ctx.home), ctx.home);
  ctx.out(
    config
      ? tr('Configuração do hook ({0}): porta {1}, espera {2} s.', [
          configFile,
          config.port ?? DEFAULT_PORT,
          config.permissionTimeoutS ?? DEFAULT_WAIT_S,
        ])
      : tr('Configuração do hook ({0}): não existe (o hook usa CREW_PORT ou a porta {1} e espera {2} s).', [
          configFile,
          DEFAULT_PORT,
          DEFAULT_WAIT_S,
        ]),
  );
  const port = config?.port ?? opts.port;
  const health = await (ctx.health ?? ((healthPort: number) => fetchHealth<Health>(healthPort)))(port);
  ctx.out(crewHealthLine(port, health));
  ctx.out(tr('Confiança: o Codex só roda um hook novo ou alterado depois que você o aprova; confira em /hooks dentro do Codex.'));
}

/**
 * With --conta, the wait lives in one file but the PermissionRequest timeout lives in each hooks.json: the other folders
 * with Crew and another wait would cut the hook short.
 */
export function warnFoldersBehind(scope: RunScope, allDirs: string[], chosenDirs: string[]): void {
  const behind = allDirs.filter((dir) => {
    if (chosenDirs.includes(dir)) return false;
    const read = readSettings(join(dir, 'hooks.json'));
    return !('error' in read) && installState(read.settings, scope.command, scope.opts.waitS).outdated.includes('PermissionRequest');
  });
  if (behind.length) {
    scope.ctx.out(
      tr('! {0}: o Crew está lá com outra espera; rode npm run codex:install sem --conta para alinhar.', [
        behind.map((dir) => basename(dir)).join(', '),
      ]),
    );
  }
}

/** The closing notice of an install: what to approve in /hooks and how to undo. */
export function printApprovalNotice(scope: RunScope, totals: RunTotals): void {
  const { out } = scope.ctx;
  out('');
  out(tr('Pronto. Falta um passo: abra o Codex e aprove os hooks do Crew em /hooks (o Codex só roda hook novo'));
  out(tr('ou alterado depois que você aprova). Com o Crew aberto no navegador, as sessões do Codex aparecem no'));
  out(tr('escritório e os pedidos de aprovação esperam sua resposta lá por até {0} s antes de irem para o terminal.', [scope.opts.waitS]));
  if (totals.replaced.size) {
    out(tr('O comando dos hooks mudou (antes: {0}; agora: {1}): o Codex trata hook com', [[...totals.replaced].join('; '), scope.command]));
    out(tr('comando novo como alterado e só volta a rodá-lo depois que você aprovar de novo em /hooks.'));
  } else if (totals.approve.size < EVENTS.length) {
    out(tr('(Hooks novos ou alterados, a aprovar em /hooks: {0}.)', [[...totals.approve].join(', ')]));
  }
  out(tr('Para desfazer: npm run codex:uninstall'));
}
