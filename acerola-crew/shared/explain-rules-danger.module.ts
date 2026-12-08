// Explanation rules for the commands that are dangerous by what they are: downloads run blind, power, disks, e-mail and deletion.
import { isDownloadAndRun } from './explain-shell.module';
import { DISK_PROGRAMS, EMAIL_PROGRAMS, POWER_PROGRAMS } from './explain-patterns.data';
import { describePlace, filesPhrase } from './explain-place.module';
import { hasFlag } from './explain-args.util';
import { cmdView } from './explain-text.util';
import type { ExplainRule } from './explain-rule.type';
import { tr } from './i18n.module';
import type { Zone } from './explain-types.type';

/** Places where deleting is the worst: outside the projects and the agents' own folders. */
const RISKY_DELETE_ZONES = new Set<Zone>(['secrets', 'system', 'home', 'unknown']);

const downloadAndRunRule: ExplainRule = ({ seg }) =>
  isDownloadAndRun(seg)
    ? cmdView(
        'alto',
        tr('baixar um programa da internet e executar na hora'),
        tr('Risco alto: roda código de fora sem ninguém conferir antes.'),
      )
    : undefined;

const powerRule: ExplainRule = ({ prog }) =>
  POWER_PROGRAMS.test(prog)
    ? cmdView('alto', tr('desligar ou reiniciar o computador'), tr('Risco alto: fecha tudo que está aberto.'))
    : undefined;

const diskRule: ExplainRule = ({ prog }) =>
  DISK_PROGRAMS.test(prog)
    ? cmdView('alto', tr('mexer direto no disco ({0})', [prog]), tr('Risco alto: pode apagar dados do disco inteiro.'))
    : undefined;

const emailRule: ExplainRule = ({ prog }) =>
  EMAIL_PROGRAMS.test(prog) ? cmdView('alto', tr('mandar um e-mail'), tr('Risco alto: sai uma mensagem em seu nome.')) : undefined;

const messageAppRule: ExplainRule = ({ prog, text }) =>
  prog === 'osascript' && /(send|mail|messages|imessage)/i.test(text)
    ? cmdView('alto', tr('mandar uma mensagem por um aplicativo do Mac'), tr('Risco alto: sai uma mensagem em seu nome.'))
    : undefined;

const deleteRule: ExplainRule = ({ prog, words, args, ctx }) => {
  if (prog !== 'rm') return undefined;
  const places = args.map((target) => describePlace(target, ctx));
  const outside = places.some((place) => RISKY_DELETE_ZONES.has(place.zone));
  const where = places[0]?.label ?? '';
  const what = hasFlag(words, '-r', '-R', '--recursive')
    ? tr('apagar {0} e tudo que há dentro, {1}', [filesPhrase(args, true), where])
    : tr('apagar {0} {1}', [filesPhrase(args), where]);
  const why = outside
    ? tr('Risco alto: apaga fora do projeto, e não dá para desfazer.')
    : tr('Risco alto: apagar não dá para desfazer (fora do git).');
  return cmdView('alto', what, why);
};

/** The danger rules, in the order they are tried. */
export const DANGER_RULES: readonly ExplainRule[] = [downloadAndRunRule, powerRule, diskRule, emailRule, messageAppRule, deleteRule];
