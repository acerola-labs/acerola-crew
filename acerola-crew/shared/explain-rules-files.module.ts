// Explanation rules for commands that create, copy, move, edit and write files.
import { describePlace, fileName, filesPhrase, unknownPlace, writeRisk, writeWhy } from './explain-place.module';
import { worstRisk } from './explain-risk.util';
import type { ExplainRule } from './explain-rule.type';
import { cmdView } from './explain-text.util';
import type { Place } from './explain-types.type';
import { tr } from './i18n.module';
import type { PlainRisk } from './types.type';

const COPY_LIKE = new Set(['cp', 'mv', 'ln', 'rsync']);
const ARCHIVE_PROGRAMS = /^(tar|zip|unzip|gzip|gunzip|xz|7z)$/;
const IN_PLACE_FLAG = /^-i|^--in-place|^-pi/;

/** The verb of each copy-like program, as the sentence says it. */
const COPY_VERBS: Record<string, () => string> = {
  cp: () => tr('copiar'),
  rsync: () => tr('copiar'),
  ln: () => tr('criar um atalho para'),
  mv: () => tr('mover'),
};

/** The risk of a file operation whose place may be missing: the place's write risk, or medium. */
function riskAt(place: Place | undefined): PlainRisk {
  return place ? writeRisk(place) : 'medio';
}

const copyRule: ExplainRule = ({ prog, args, ctx }) => {
  if (!COPY_LIKE.has(prog)) return undefined;
  const dest = args[args.length - 1];
  const sources = args.slice(0, -1);
  const destination = dest ? describePlace(dest, ctx) : unknownPlace();
  const from = sources.map((source) => describePlace(source, ctx));
  const risk = worstRisk(
    writeRisk(destination),
    ...(prog === 'mv' ? from.map(writeRisk) : []),
    ...from.map((place) => (place.zone === 'secrets' ? 'alto' : 'baixo') as PlainRisk),
  );
  const verb = COPY_VERBS[prog]();
  const what = sources.length
    ? tr('{0} {1} para {2}', [verb, filesPhrase(sources), destination.noun])
    : tr('{0} arquivos para {1}', [verb, destination.noun]);
  const why =
    prog === 'mv' && from.some((place) => place.zone !== 'project')
      ? tr('Risco médio: tira o arquivo de onde estava.')
      : destination.zone === 'project'
        ? tr('Risco baixo: cria um arquivo novo no projeto.')
        : writeWhy(destination, tr('gravar'));
  return cmdView(risk, what, risk === 'alto' ? tr('Risco alto: mexe em chaves, senhas ou pastas do sistema.') : why);
};

const mkdirRule: ExplainRule = ({ prog, args, ctx }) => {
  if (prog !== 'mkdir') return undefined;
  const place = args[0] ? describePlace(args[0], ctx) : undefined;
  const why = place ? writeWhy(place, tr('criar pasta')) : tr('Risco médio: cria uma pasta.');
  return cmdView(riskAt(place), tr('criar {0} {1}', [filesPhrase(args, true), place?.label ?? '']), why);
};

const touchRule: ExplainRule = ({ prog, args, ctx }) => {
  if (prog !== 'touch') return undefined;
  const place = args[0] ? describePlace(args[0], ctx) : undefined;
  const why = place ? writeWhy(place, tr('criar arquivo')) : tr('Risco médio: cria um arquivo.');
  return cmdView(riskAt(place), tr('criar {0} vazio {1}', [filesPhrase(args), place?.label ?? '']), why);
};

const inPlaceEditRule: ExplainRule = ({ prog, words, args, ctx }) => {
  if (!/^(sed|gsed|perl)$/.test(prog) || !words.some((word) => IN_PLACE_FLAG.test(word))) return undefined;
  const target = args[args.length - 1];
  const place = target && /[./]/.test(target) ? describePlace(target, ctx) : undefined;
  const what = place ? tr('alterar {0} {1} por um comando', [filesPhrase([target]), place.label]) : tr('alterar um arquivo por um comando');
  return cmdView(riskAt(place), what, place ? writeWhy(place, tr('editar')) : tr('Risco médio: edita um arquivo.'));
};

const redirectRule: ExplainRule = ({ seg, ctx }) => {
  if (!seg.redirect || seg.redirect === '/dev/null') return undefined;
  const place = describePlace(seg.redirect, ctx);
  const what = seg.append
    ? tr('acrescentar texto no fim do arquivo {0} {1}', [fileName(seg.redirect) || tr('indicado'), place.label])
    : tr('gravar {0} {1}', [filesPhrase([seg.redirect]), place.label]);
  return cmdView(writeRisk(place), what, writeWhy(place, tr('gravar')));
};

const teeRule: ExplainRule = ({ prog, args, ctx }) => {
  if (prog !== 'tee') return undefined;
  const target = args[0];
  const place = target ? describePlace(target, ctx) : undefined;
  const what = place ? tr('gravar {0} {1}', [filesPhrase([target]), place.label]) : tr('gravar um arquivo');
  return cmdView(riskAt(place), what, place ? writeWhy(place, tr('gravar')) : tr('Risco médio: grava um arquivo.'));
};

const archiveRule: ExplainRule = ({ prog }) =>
  ARCHIVE_PROGRAMS.test(prog)
    ? cmdView('medio', tr('compactar ou descompactar arquivos ({0})', [prog]), tr('Risco médio: cria arquivos novos.'))
    : undefined;

/** The file-writing rules, in the order they are tried. */
export const FILE_RULES: readonly ExplainRule[] = [copyRule, mkdirRule, touchRule, inPlaceEditRule, redirectRule, teeRule, archiveRule];
