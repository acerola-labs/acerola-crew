// Explanation rules for git and the GitHub command line.
import { forKeys } from './explain-args.util';
import type { ExplainRule } from './explain-rule.type';
import { cmdView, safe } from './explain-text.util';
import type { CmdView } from './explain-types.type';
import { tr } from './i18n.module';
import { gitSubcommandIndex } from './shell-command.util';

/** What a git call looks like: the subcommand, the words after it and whether it forces. */
interface GitCall {
  sub: string;
  rest: string[];
  force: boolean;
}

type GitExplainer = (call: GitCall) => CmdView;

/** Longest subcommand shown in a sentence. */
const MAX_SUB_CHARS = 20;

const readOnlyGit: GitExplainer = ({ sub, rest, force }) => {
  if (sub === 'branch' && force)
    return cmdView('alto', tr('apagar uma branch do git à força'), tr('Risco alto: commits só daquela branch podem se perder.'));
  if (sub === 'branch' && rest.some((word) => word === '-d' || word === '--delete')) {
    return cmdView('medio', tr('apagar uma branch já incorporada do git'), tr('Risco médio: o git só deixa apagar branch já mesclada.'));
  }
  return cmdView('baixo', tr('conferir o histórico ou as mudanças no git (só leitura)'), tr('Risco baixo: só leitura, não muda nada.'));
};

const gitAdd: GitExplainer = () =>
  cmdView('baixo', tr('preparar arquivos para o próximo commit (git add)'), tr('Risco baixo: não muda o conteúdo dos arquivos.'));

const gitCommit: GitExplainer = () =>
  cmdView(
    'medio',
    tr('salvar as mudanças no histórico do git (commit)'),
    tr('Risco médio: entra no histórico do código, mas dá para voltar.'),
  );

const gitPush: GitExplainer = ({ force }) =>
  force
    ? cmdView(
        'alto',
        tr('sobrescrever o histórico no servidor do código (force push)'),
        tr('Risco alto: pode apagar commits de outras pessoas.'),
      )
    : cmdView(
        'medio',
        tr('enviar os commits para o servidor do código (git push)'),
        tr('Risco médio: o código sai do computador e vai para o repositório remoto.'),
      );

const gitDownload: GitExplainer = ({ sub }) =>
  cmdView(
    'medio',
    tr('baixar as atualizações do repositório remoto (git {0})', [sub]),
    tr('Risco médio: acessa a rede e pode mudar arquivos do projeto.'),
  );

const gitClone: GitExplainer = () =>
  cmdView('medio', tr('baixar um repositório da internet (git clone)'), tr('Risco médio: acessa a rede e cria uma pasta nova.'));

const gitReset: GitExplainer = ({ rest }) =>
  rest.includes('--hard')
    ? cmdView(
        'alto',
        tr('descartar as mudanças não salvas do projeto (git reset --hard)'),
        tr('Risco alto: o que não estava em commit se perde.'),
      )
    : cmdView('medio', tr('desfazer um passo do git (reset)'), tr('Risco médio: mexe no estado do git, mas sem apagar arquivos.'));

const gitClean: GitExplainer = () =>
  cmdView(
    'alto',
    tr('apagar os arquivos que o git não controla (git clean)'),
    tr('Risco alto: apaga arquivos novos que ainda não foram salvos no git.'),
  );

const gitCheckout: GitExplainer = ({ sub, rest }) =>
  sub === 'restore' || rest.includes('--') || rest.includes('.')
    ? cmdView(
        'medio',
        tr('voltar arquivos à última versão salva no git'),
        tr('Risco médio: mudanças não salvas nesses arquivos se perdem.'),
      )
    : cmdView('baixo', tr('trocar de branch no git'), tr('Risco baixo: só muda qual versão está aberta.'));

const gitMerge: GitExplainer = ({ sub }) =>
  cmdView('medio', tr('juntar mudanças de outra branch (git {0})', [sub]), tr('Risco médio: muda o histórico local; pode dar conflito.'));

const gitStash: GitExplainer = () =>
  cmdView('medio', tr('guardar as mudanças de lado (git stash)'), tr('Risco médio: as mudanças somem da tela, mas ficam guardadas.'));

const gitConfigure: GitExplainer = ({ sub }) =>
  cmdView('medio', tr('mudar a configuração do git ({0})', [sub]), tr('Risco médio: afeta o repositório, não os seus arquivos.'));

const gitUnknown: GitExplainer = ({ sub }) =>
  cmdView(
    'medio',
    sub ? tr('usar o git ({0})', [safe(sub, MAX_SUB_CHARS)]) : tr('usar o git'),
    tr('Risco médio: comando do git não reconhecido.'),
  );

/** How each git subcommand is explained. */
const GIT_EXPLAINERS: Record<string, GitExplainer> = {
  ...forKeys(['status', 'diff', 'log', 'show', 'blame', 'branch'], readOnlyGit),
  add: gitAdd,
  commit: gitCommit,
  push: gitPush,
  ...forKeys(['pull', 'fetch'], gitDownload),
  clone: gitClone,
  reset: gitReset,
  clean: gitClean,
  ...forKeys(['checkout', 'switch', 'restore'], gitCheckout),
  ...forKeys(['merge', 'rebase', 'cherry-pick'], gitMerge),
  stash: gitStash,
  ...forKeys(['tag', 'remote', 'worktree', 'config'], gitConfigure),
};

const gitRule: ExplainRule = ({ prog, words }) => {
  if (prog !== 'git') return undefined;
  const subIndex = gitSubcommandIndex(words, 1);
  const sub = words[subIndex] ?? '';
  const rest = words.slice(subIndex + 1);
  const force = rest.some((word) => word === '-f' || word === '--force' || word.startsWith('--force-with-lease') || word === '-D');
  const explain = Object.hasOwn(GIT_EXPLAINERS, sub) ? GIT_EXPLAINERS[sub] : gitUnknown;
  return explain({ sub, rest, force });
};

const GITHUB_DELETE_FLAG = /-X\s+DELETE|--method\s+DELETE/i;

const githubRule: ExplainRule = ({ prog, args, text }) => {
  if (prog !== 'gh') return undefined;
  const sub = `${args[0] ?? ''} ${args[1] ?? ''}`.trim();
  const shown = safe(sub, 30);
  if (/^(repo delete|api)/.test(sub) && (/delete/.test(sub) || GITHUB_DELETE_FLAG.test(text))) {
    return cmdView('alto', tr('apagar algo no GitHub ({0})', [shown]), tr('Risco alto: apaga no GitHub, fora do computador.'));
  }
  if (/\b(view|list|status|diff|checks)\b/.test(sub) || /^(auth status|pr view|issue view|run view)/.test(sub)) {
    return cmdView('baixo', tr('consultar o GitHub ({0})', [shown]), tr('Risco baixo: só leitura.'));
  }
  if (/^(pr merge)/.test(sub))
    return cmdView('alto', tr('fazer o merge de um pull request no GitHub'), tr('Risco alto: muda o código principal do repositório.'));
  return cmdView('medio', tr('publicar algo no GitHub ({0})', [shown]), tr('Risco médio: cria ou altera algo no GitHub, em seu nome.'));
};

/** The git and GitHub rules, in the order they are tried. */
export const GIT_RULES: readonly ExplainRule[] = [gitRule, githubRule];
