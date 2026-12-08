// Explanation rules for the rest: opening things, editors, the clipboard, other agents, read-only commands and scripts.
import { describePlace, fileName } from './explain-place.module';
import { READER_PROGRAMS } from './explain-patterns.data';
import type { ExplainRule } from './explain-rule.type';
import { cmdView, safe } from './explain-text.util';
import type { Zone } from './explain-types.type';
import { tr } from './i18n.module';

const OPENERS = new Set(['open', 'xdg-open', 'start']);
const EDITORS = /^(code|cursor|subl|vim|nvim|nano|emacs)$/;
const CLIPBOARD_PROGRAMS = /^(pbcopy|pbpaste|xclip|xsel)$/;
const AGENT_PROGRAMS = new Set(['claude', 'codex']);
const INTERPRETERS = /^(node|python3?|ruby|php|deno|bun|tsx|ts-node|perl|java)$/;
const PATH_LIKE_COMMAND = /^(\.{0,2}\/|~\/)/;
const SCRIPT_EXTENSION = /\.(sh|bash|zsh|py|rb|mjs|js|ts)$/;
/** Places a script can live in without worrying the user. */
const TRUSTED_SCRIPT_ZONES = new Set<Zone>(['project', 'temp', 'claude', 'crew']);
const MAX_SCRIPT_CHARS = 40;

const openRule: ExplainRule = ({ prog }) =>
  OPENERS.has(prog)
    ? cmdView('medio', tr('abrir algo no computador (programa, arquivo ou página)'), tr('Risco médio: abre uma janela fora do terminal.'))
    : undefined;

const editorRule: ExplainRule = ({ prog }) =>
  EDITORS.test(prog) ? cmdView('baixo', tr('abrir um arquivo no editor'), tr('Risco baixo: só abre.')) : undefined;

const clipboardRule: ExplainRule = ({ prog }) =>
  CLIPBOARD_PROGRAMS.test(prog) ? cmdView('baixo', tr('usar a área de transferência (copiar e colar)'), tr('Risco baixo.')) : undefined;

const otherAgentRule: ExplainRule = ({ prog }) =>
  AGENT_PROGRAMS.has(prog)
    ? cmdView(
        'medio',
        tr('abrir outro agente ({0}) pelo terminal', [prog]),
        tr('Risco médio: o outro agente trabalha com as próprias permissões.'),
      )
    : undefined;

const readOnlyRule: ExplainRule = ({ prog, text }) => {
  if (!READER_PROGRAMS.test(prog)) return undefined;
  if (prog === 'xargs' && /\b(rm|mv)\b/.test(text))
    return cmdView('alto', tr('apagar ou mover vários arquivos de uma vez'), tr('Risco alto: apaga ou move em lote.'));
  return cmdView('baixo', tr('ler ou conferir arquivos e informações no terminal'), tr('Risco baixo: só leitura, não muda nada.'));
};

const interpreterRule: ExplainRule = ({ prog, args, ctx }) => {
  if (!INTERPRETERS.test(prog) && !(prog === 'go' && args[0] === 'run')) return undefined;
  const script = args.find((arg) => /[./]/.test(arg) && !/^\d+(\.\d+)*$/.test(arg));
  if (!script) {
    return cmdView(
      'medio',
      tr('executar um trecho de código ({0}) no terminal', [prog]),
      tr('Risco médio: código escrito na hora; os detalhes técnicos mostram o que faz.'),
    );
  }
  const place = describePlace(script, ctx);
  const trusted = TRUSTED_SCRIPT_ZONES.has(place.zone);
  return cmdView(
    trusted ? 'baixo' : 'medio',
    tr('executar o script {0} {1}', [fileName(script) || safe(script, MAX_SCRIPT_CHARS), place.label]),
    trusted ? tr('Risco baixo: script do próprio projeto.') : tr('Risco médio: script de fora do projeto.'),
  );
};

const scriptPathRule: ExplainRule = ({ prog, words, ctx }) => {
  if (!PATH_LIKE_COMMAND.test(words[0]) && !SCRIPT_EXTENSION.test(words[0])) return undefined;
  const place = describePlace(words[0], ctx);
  const inProject = place.zone === 'project';
  return cmdView(
    inProject ? 'baixo' : 'medio',
    tr('executar o script {0} {1}', [fileName(words[0]) || prog, place.label]),
    inProject ? tr('Risco baixo: script do próprio projeto.') : tr('Risco médio: script de fora do projeto.'),
  );
};

/** The remaining rules, in the order they are tried. */
export const MISC_RULES: readonly ExplainRule[] = [
  openRule,
  editorRule,
  clipboardRule,
  otherAgentRule,
  readOnlyRule,
  interpreterRule,
  scriptPathRule,
];
