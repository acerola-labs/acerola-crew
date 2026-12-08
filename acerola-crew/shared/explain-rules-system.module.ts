// Explanation rules for the network, databases, processes, services, system settings and permissions.
import { hasFlag } from './explain-args.util';
import { DATABASE_PROGRAMS, DESTROY_SQL, WRITE_SQL } from './explain-patterns.data';
import { describePlace, filesPhrase } from './explain-place.module';
import type { ExplainRule } from './explain-rule.type';
import { cmdView, hostOfUrl } from './explain-text.util';
import { tr } from './i18n.module';

const DOWNLOADERS = /^(curl|wget|http|https|xh|fetch)$/;
const URL_LIKE = /^(https?:\/\/|localhost|\d+\.\d+\.\d+\.\d+|[\w-]+(\.[\w-]+)+)/i;
const SENDS_DATA = /(^|\s)(-X\s*(POST|PUT|PATCH|DELETE)|--request\s+\S+|-d\b|--data\b|--json\b|-F\b|--form\b|-T\b|--upload-file\b)/i;
const DELETE_REQUEST = /-X\s*DELETE|--request\s+DELETE/i;
const REMOTE_PROGRAMS = /^(ssh|scp|sftp|rsync|telnet|nc|ncat)$/;
const SERVICE_PROGRAMS = /^(launchctl|systemctl|service|brew\s+services)$/;
const SYSTEM_SETTING_PROGRAMS = new Set(['defaults', 'security', 'scutil', 'networksetup', 'csrutil', 'spctl']);
const PERMISSION_PROGRAMS = /^(chmod|chown|chgrp)$/;

/** Whether a host is this computer. */
function isLocalHost(host: string): boolean {
  return !host || host === 'localhost' || host === '::1' || /^127\./.test(host) || host === '0.0.0.0';
}

const networkRule: ExplainRule = ({ seg, prog, words, args, text }) => {
  if (!DOWNLOADERS.test(prog)) return undefined;
  const url = args.find((arg) => URL_LIKE.test(arg)) ?? '';
  const host = hostOfUrl(/^https?:\/\//i.test(url) ? url : `http://${url}`);
  if (isLocalHost(host))
    return cmdView('baixo', tr('testar o servidor que roda neste computador'), tr('Risco baixo: não sai do computador.'));
  if (DELETE_REQUEST.test(text))
    return cmdView('alto', tr('apagar algo no site {0} pela internet', [host]), tr('Risco alto: apaga em outro serviço.'));
  if (SENDS_DATA.test(text))
    return cmdView('medio', tr('mandar dados para o site {0}', [host]), tr('Risco médio: informações saem do computador pela internet.'));
  if (seg.redirect || hasFlag(words, '-o', '-O', '--output'))
    return cmdView('medio', tr('baixar um arquivo do site {0}', [host]), tr('Risco médio: traz um arquivo da internet.'));
  return cmdView('medio', tr('acessar o site {0} pela internet', [host]), tr('Risco médio: acessa a internet (só leitura).'));
};

const remoteRule: ExplainRule = ({ prog, args }) =>
  REMOTE_PROGRAMS.test(prog) && (prog !== 'rsync' || /@|:/.test(args.join(' ')))
    ? cmdView('medio', tr('conectar em outro computador pela rede ({0})', [prog]), tr('Risco médio: acessa outra máquina em seu nome.'))
    : undefined;

const databaseRule: ExplainRule = ({ prog, whole }) => {
  if (!DATABASE_PROGRAMS.test(prog)) return undefined;
  if (DESTROY_SQL.test(whole))
    return cmdView('alto', tr('apagar dados ou tabelas do banco de dados'), tr('Risco alto: dados apagados não voltam.'));
  if (WRITE_SQL.test(whole))
    return cmdView('medio', tr('gravar ou alterar dados no banco de dados'), tr('Risco médio: muda dados guardados.'));
  return cmdView('baixo', tr('consultar o banco de dados'), tr('Risco baixo: só consulta.'));
};

const killRule: ExplainRule = ({ prog }) =>
  /^(kill|pkill|killall)$/.test(prog)
    ? cmdView('medio', tr('encerrar um programa que está rodando'), tr('Risco médio: o programa fecha sem salvar.'))
    : undefined;

const serviceRule: ExplainRule = ({ prog }) =>
  SERVICE_PROGRAMS.test(prog)
    ? cmdView(
        'medio',
        tr('ligar, parar ou mudar um serviço do sistema ({0})', [prog]),
        tr('Risco médio: mexe em programas que rodam sozinhos no computador.'),
      )
    : undefined;

const systemSettingsRule: ExplainRule = ({ prog }) =>
  SYSTEM_SETTING_PROGRAMS.has(prog)
    ? cmdView(
        'alto',
        tr('mudar configurações do computador ({0})', [prog]),
        tr('Risco alto: mexe nas configurações ou nas chaves do sistema.'),
      )
    : undefined;

const crontabRule: ExplainRule = ({ prog, words }) =>
  prog === 'crontab' && !hasFlag(words, '-l')
    ? cmdView('medio', tr('agendar tarefas que rodam sozinhas (crontab)'), tr('Risco médio: algo passa a rodar sem você pedir.'))
    : undefined;

const permissionRule: ExplainRule = ({ prog, words, args, ctx }) => {
  if (!PERMISSION_PROGRAMS.test(prog)) return undefined;
  const targets = args.slice(1);
  const touchesSystem = targets.some((target) => target === '/' || describePlace(target, ctx).zone === 'system');
  const recursiveOutsideProject = hasFlag(words, '-R') && targets.some((target) => describePlace(target, ctx).zone !== 'project');
  return touchesSystem || recursiveOutsideProject
    ? cmdView('alto', tr('mudar as permissões de pastas importantes do sistema'), tr('Risco alto: pode travar programas do computador.'))
    : cmdView(
        'medio',
        tr('mudar as permissões de {0}', [filesPhrase(targets)]),
        tr('Risco médio: muda quem pode abrir ou rodar o arquivo.'),
      );
};

/** The network, process, service and permission rules, in the order they are tried. */
export const SYSTEM_RULES: readonly ExplainRule[] = [
  networkRule,
  remoteRule,
  databaseRule,
  killRule,
  serviceRule,
  systemSettingsRule,
  crontabRule,
  permissionRule,
];
