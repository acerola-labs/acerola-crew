// Boot report: what the server writes to the log once it is listening (address, accounts, and each feature on or off).
import { tr } from '../../shared/i18n.module';
import { codexDirsRefused } from '../accounts/detect.module';
import type { AccountsService } from '../accounts/service.module';
import { codexAppServerOffReason, messagesOffReason, terminalOffReason, type ServerConfig } from '../config.util';
import { log } from '../log.module';
import type { Office } from '../model/office.module';
import type { PtyManager } from '../pty/manager.module';
import type { SpawnService } from '../spawn/spawn.module';
import type { TimelineRecorder } from '../history/timeline.module';
import type { CodexAppServerService } from '../sources/codex/appserver/service.module';
import type { CodexSource } from '../sources/codex/source/source.module';
import type { SourceSet } from '../sources/source.module';

/** What the report describes: the settings and the parts that ended up on or off. */
export interface StartupReport {
  config: ServerConfig;
  accounts: AccountsService;
  agents: SourceSet;
  office: Office;
  codex: CodexSource | undefined;
  codexAppServer: CodexAppServerService | undefined;
  codexAppServerBin: string | undefined;
  codexBin: string | undefined;
  ptys: PtyManager | undefined;
  ptyOff: string | undefined;
  claudeBin: string | undefined;
  ptyOptIn: boolean;
  spawn: SpawnService | undefined;
  spawnBin: string | undefined;
  timeline: TimelineRecorder | undefined;
}

/** The address line and the Claude Code accounts with their open sessions and usage. */
function reportAccounts({ config, accounts, agents }: StartupReport): void {
  const host = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  log.info(
    tr('🏢 Crew {0}{1}{2} em http://{3}:{4}', [
      config.version,
      config.dev ? ' (dev)' : '',
      config.inDocker ? ' (docker)' : '',
      host,
      config.port,
    ]),
  );
  const list = accounts.entries();
  if (!list.length) log.warn(tr('Nenhuma pasta do Claude Code encontrada (defina CREW_CLAUDE_DIRS).'));
  for (const dir of codexDirsRefused(process.env, config.home)) {
    log.warn(tr('{0} é uma pasta do Codex, não do Claude Code: fica fora das contas do Claude Code.', [dir]));
  }
  for (const account of list) {
    const source = agents.sources().find((item) => item.label === account.id);
    const usage = accounts.usageView(account.id).status;
    log.info(
      tr('   Conta {0} ({1}): {2} sessão(ões) aberta(s) · uso: {3} · {4}', [
        account.detected.short,
        account.id,
        source?.sessions ?? 0,
        usage,
        account.dir,
      ]),
    );
  }
}

/** The line about the approval of Codex in the terminal: off (with the reason), or through the app-server daemon. */
function reportCodexApproval({ config, codexAppServer, codexAppServerBin }: StartupReport): void {
  // Without the binary, the service itself already warned in start().
  if (!codexAppServer)
    log.info(
      tr('   Aprovação do codex no terminal pelo escritório: desligada ({0}).', [
        codexAppServerOffReason(process.env, config.host, config.inDocker),
      ]),
    );
  else if (codexAppServerBin)
    log.info(
      tr('   Aprovação do codex no terminal pelo escritório: pelo daemon do app-server, quando o codex o deixar no ar ({0}).', [
        codexAppServerBin,
      ]),
    );
}

/** The Codex accounts and sessions, or why Codex is not in the office. */
function reportCodex(report: StartupReport): void {
  const { config, accounts, codex } = report;
  if (!codex) {
    log.info(
      tr('   Codex: {0}.', [
        config.codex ? tr('nenhuma pasta do Codex encontrada (defina CREW_CODEX_DIRS)') : tr('desligado (CREW_CODEX=0)'),
      ]),
    );
    return;
  }
  const codexAccounts = codex.accountEntries();
  const open = codex.sources().reduce((total, source) => total + source.sessions, 0);
  log.info(tr('   Codex: {0} conta(s), {1} sessão(ões) aberta(s).', [codexAccounts.length, open]));
  for (const account of codexAccounts) {
    log.info(
      tr('   Conta {0} do Codex ({1}): uso: {2} · {3}', [
        account.detected.short,
        account.id,
        accounts.usageView(account.id).status,
        account.detected.configDir,
      ]),
    );
  }
  reportCodexApproval(report);
}

/** The OpenCode line, or the warning about its wrong configuration. */
function reportOpenCode({ config }: StartupReport): void {
  const openCode = config.opencode;
  if (openCode) log.info(tr('   OpenCode: ligado em {0} ({1}).', [openCode.url, openCode.password ? tr('com senha') : tr('sem senha')]));
  else if (config.opencodeWarning) log.warn(`   ${config.opencodeWarning}`);
}

/** The line about the New agent button: off (with the reason), or on through the host helper, the CLI or the Claude app. */
function newAgentLine({ spawn, ptyOptIn, config, spawnBin }: StartupReport): string {
  if (!spawn) return tr('   Novo agente: desligado ({0}).', [!ptyOptIn ? tr('ligue com CREW_PTY=1') : tr('mesma trava das mensagens')]);
  if (config.inDocker) return tr('   Novo agente: ligado, pelo auxiliar do host (deixe npm run codex:bridge rodando no computador).');
  return spawnBin
    ? tr('   Novo agente: ligado ({0} --bg; pasta ainda não confiável abre no app do Claude).', [spawnBin])
    : tr('   Novo agente: ligado, só pelo app do Claude (claude não encontrado no PATH).');
}

/** The line about the messages to Codex: through `codex queue`, through the host helper, or without a binary. */
function codexMessagesLine({ codexBin, config }: StartupReport): string {
  if (codexBin) return tr('   Mensagens ao Codex: pelo codex queue ({0}).', [codexBin]);
  if (config.inDocker) return tr('   Mensagens ao Codex: pelo auxiliar do host (deixe npm run codex:bridge rodando no Mac).');
  return tr(
    '   Mensagens ao Codex: sem o binário do Codex (codex no PATH ou CREW_CODEX_BIN); o auxiliar npm run codex:bridge também serve.',
  );
}

/** The lines about the terminals, the new agent, the timeline, the answers and the messages. */
function reportFeatures(report: StartupReport): void {
  const { config, office, ptys, ptyOff, claudeBin, timeline } = report;
  if (office.isDemo()) log.info(tr('   Modo demonstração ligado (agentes simulados misturados aos reais).'));
  if (config.terminal) log.info(tr('   Terminal: ligado (acesso só local).'));
  else log.info(tr('   Terminal: desligado ({0}).', [terminalOffReason(process.env, config.host, config.inDocker)]));
  log.info(
    ptys ? tr('   Terminal interativo: ligado ({0}).', [claudeBin]) : tr('   Terminal interativo: {0}.', [ptyOff ?? tr('desligado')]),
  );
  log.info(newAgentLine(report));
  log.info(
    timeline
      ? tr('   Linha do tempo (timelapse): gravando no banco.')
      : tr('   Linha do tempo (timelapse): gravação desligada (CREW_TIMELINE).'),
  );
  log.info(
    tr('   Responder pelo escritório: {0}.', [
      config.terminal ? tr('ligado (precisa do mod: npm run mod:install)') : tr('desligado (mesma trava do terminal)'),
    ]),
  );
  log.info(
    config.messages
      ? tr('   Mensagens pelo escritório: ligadas (precisa do plugin crew-mensagens: npm run mod:install).')
      : tr('   Mensagens pelo escritório: desligadas ({0}).', [messagesOffReason(process.env, config.host, config.inDocker)]),
  );
  if (config.messages) log.info(codexMessagesLine(report));
}

/** Writes the whole boot report to the log. */
export function logStartupReport(report: StartupReport): void {
  reportAccounts(report);
  reportCodex(report);
  reportOpenCode(report);
  reportFeatures(report);
}
