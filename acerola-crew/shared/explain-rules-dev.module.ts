// Explanation rules for developer tooling: tests, package managers, builds, linters, containers and cloud command lines.
import { CLOUD_PROGRAMS, PACKAGE_MANAGERS } from './explain-patterns.data';
import { projectName } from './explain-place.module';
import type { ExplainRule, SegmentEnv } from './explain-rule.type';
import { cmdView, safe } from './explain-text.util';
import type { CmdView } from './explain-types.type';
import { tr } from './i18n.module';

const TEST_RUNNERS =
  /\b(vitest|jest|pytest|phpunit|mocha|ava|rspec)\b|\b(go|cargo|deno|bun)\s+test\b|playwright\s+test|\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|\bnode\s+--test\b/;
const INSTALL_SUBCOMMANDS = /^(i|install|add|ci|up|update|upgrade)$/;
const OTHER_INSTALLERS = /^(pip3?|pipx|uv|poetry|cargo|gem|composer|go)$/;
const OTHER_INSTALL_SUBCOMMANDS = /^(install|add|get|sync|require)$/;
const SYSTEM_PACKAGE_MANAGERS = new Set(['brew', 'apt', 'apt-get', 'dnf', 'yum', 'pacman', 'port']);
const COMPILER_PROGRAMS = /^(tsc|vite|webpack|esbuild|rollup|make|gradle|mvn)$/;
const LINT_PROGRAMS = /^(eslint|prettier|ruff|black|biome|rubocop|stylelint|oxlint)$/;
const CONTAINER_PROGRAMS = new Set(['docker', 'docker-compose', 'podman']);
const SCRIPT_RUN_SUBCOMMANDS = /^(run|exec|x)$/;
const BUILD_SCRIPTS = /^(build|compile)$/;
const CHECK_SCRIPTS = /^(typecheck|type-check|check-types|lint|format|check)$/;
const SERVE_SCRIPTS = /^(dev|start|serve|preview)$/;
const RELEASE_SCRIPTS = /^(deploy|publish|release)$/;
const SHORT_SCRIPTS = /^(build|start|dev|lint|typecheck)$/;
const MAX_SCRIPT_CHARS = 30;
const MAX_PACKAGE_CHARS = 40;
const MAX_DOCKER_ARGS_CHARS = 30;

/** "Risco baixo: roda dentro do projeto X." (without the name when the project is not known). */
function inProjectWhy({ ctx }: SegmentEnv): string {
  const name = projectName(ctx.project);
  return name ? tr('Risco baixo: roda dentro do projeto {0}.', [name]) : tr('Risco baixo: roda dentro do projeto.');
}

const testsRule: ExplainRule = (env) =>
  TEST_RUNNERS.test(env.text) ? cmdView('baixo', tr('rodar os testes automáticos do projeto'), inProjectWhy(env)) : undefined;

const packageInstallRule: ExplainRule = ({ prog, words, args }) => {
  if (!PACKAGE_MANAGERS.test(prog) || !INSTALL_SUBCOMMANDS.test(args[0] ?? '')) return undefined;
  if (words.some((word) => word === '-g' || word === '--global')) {
    return cmdView(
      'medio',
      tr('instalar um programa no computador inteiro ({0} -g)', [prog]),
      tr('Risco médio: instala fora do projeto, para todos os projetos.'),
    );
  }
  const what = args[1]
    ? tr('instalar a biblioteca {0} no projeto', [safe(args[1], MAX_PACKAGE_CHARS)])
    : tr('instalar as bibliotecas que o projeto usa');
  return cmdView('medio', what, tr('Risco médio: baixa código da internet para o projeto.'));
};

const libraryInstallRule: ExplainRule = ({ prog, args }) =>
  OTHER_INSTALLERS.test(prog) && OTHER_INSTALL_SUBCOMMANDS.test(args[0] ?? '')
    ? cmdView('medio', tr('instalar bibliotecas ({0})', [prog]), tr('Risco médio: baixa código da internet.'))
    : undefined;

const systemPackageRule: ExplainRule = ({ prog, args }) => {
  if (!SYSTEM_PACKAGE_MANAGERS.has(prog)) return undefined;
  const subcommand = args[0] ?? '';
  if (/^(install|upgrade|update|reinstall)$/.test(subcommand)) {
    return cmdView(
      'medio',
      tr('instalar ou atualizar um programa no computador ({0})', [prog]),
      tr('Risco médio: muda os programas do computador.'),
    );
  }
  if (/^(uninstall|remove|purge)$/.test(subcommand)) {
    return cmdView('alto', tr('desinstalar um programa do computador ({0})', [prog]), tr('Risco alto: remove um programa do computador.'));
  }
  return cmdView('baixo', tr('consultar o gerenciador de programas ({0})', [prog]), tr('Risco baixo: só consulta.'));
};

/** How a script run through a package manager (`npm run <script>`) is explained, by the kind of script; tried in order. */
const SCRIPT_KINDS: ReadonlyArray<[RegExp, (env: SegmentEnv, script: string) => CmdView]> = [
  [BUILD_SCRIPTS, (env) => cmdView('baixo', tr('compilar (montar) o projeto'), inProjectWhy(env))],
  [CHECK_SCRIPTS, (env, script) => cmdView('baixo', tr('conferir o código do projeto ({0})', [script]), inProjectWhy(env))],
  [SERVE_SCRIPTS, (env) => cmdView('baixo', tr('subir o servidor local do projeto para testar'), inProjectWhy(env))],
  [
    RELEASE_SCRIPTS,
    (env, script) =>
      cmdView('alto', tr('publicar o projeto ({0} {1})', [env.prog, script]), tr('Risco alto: põe uma versão nova no ar, para quem usa.')),
  ],
];

const packageScriptRule: ExplainRule = (env) => {
  const { prog, args } = env;
  if (!PACKAGE_MANAGERS.test(prog) || !SCRIPT_RUN_SUBCOMMANDS.test(args[0] ?? '') || !args[1]) return undefined;
  const script = args[1];
  const kind = SCRIPT_KINDS.find(([pattern]) => pattern.test(script));
  return kind
    ? kind[1](env, script)
    : cmdView('baixo', tr('rodar o script {0} do projeto', [safe(script, MAX_SCRIPT_CHARS)]), inProjectWhy(env));
};

const packagePublishRule: ExplainRule = ({ prog, args }) =>
  PACKAGE_MANAGERS.test(prog) && args[0] === 'publish'
    ? cmdView('alto', tr('publicar o pacote na internet ({0} publish)', [prog]), tr('Risco alto: sai do computador para todo mundo.'))
    : undefined;

const packageShortScriptRule: ExplainRule = (env) =>
  PACKAGE_MANAGERS.test(env.prog) && SHORT_SCRIPTS.test(env.args[0] ?? '')
    ? cmdView('baixo', tr('rodar o script {0} do projeto', [env.args[0]]), inProjectWhy(env))
    : undefined;

const compileRule: ExplainRule = (env) => {
  const { prog, args } = env;
  const compiles = COMPILER_PROGRAMS.test(prog) || (prog === 'cargo' && args[0] === 'build') || (prog === 'go' && args[0] === 'build');
  return compiles ? cmdView('baixo', tr('compilar (montar) o projeto'), inProjectWhy(env)) : undefined;
};

const lintRule: ExplainRule = (env) =>
  LINT_PROGRAMS.test(env.prog) ? cmdView('baixo', tr('conferir e arrumar o estilo do código'), inProjectWhy(env)) : undefined;

const containerRule: ExplainRule = ({ prog, args, text }) => {
  if (!CONTAINER_PROGRAMS.has(prog)) return undefined;
  if (/^(rm|rmi|prune|system)$/.test(args[0] ?? '') || /\bprune\b/.test(text)) {
    return cmdView('alto', tr('apagar containers ou imagens do Docker'), tr('Risco alto: apaga, e não dá para desfazer.'));
  }
  if (/^(ps|logs|images|inspect|version|info)$/.test(args[0] ?? ''))
    return cmdView('baixo', tr('consultar o Docker'), tr('Risco baixo: só leitura.'));
  return cmdView(
    'medio',
    tr('mexer nos containers do Docker ({0})', [safe(args.slice(0, 2).join(' '), MAX_DOCKER_ARGS_CHARS)]),
    tr('Risco médio: sobe, para ou muda programas em containers.'),
  );
};

const cloudRule: ExplainRule = ({ prog, text }) => {
  if (!CLOUD_PROGRAMS.test(prog)) return undefined;
  if (/\b(delete|destroy|rm|remove|teardown)\b/.test(text)) {
    return cmdView(
      'alto',
      tr('apagar algo na nuvem ({0})', [prog]),
      tr('Risco alto: apaga recursos na nuvem, que podem custar dinheiro para refazer.'),
    );
  }
  if (/\b(get|list|describe|ls|status|plan|show|logs|whoami)\b/.test(text))
    return cmdView('baixo', tr('consultar a nuvem ({0})', [prog]), tr('Risco baixo: só consulta.'));
  return cmdView('alto', tr('mudar algo na nuvem ({0})', [prog]), tr('Risco alto: mexe em serviços no ar, e pode gerar custo.'));
};

/** The developer-tooling rules, in the order they are tried. */
export const DEV_RULES: readonly ExplainRule[] = [
  testsRule,
  packageInstallRule,
  libraryInstallRule,
  systemPackageRule,
  packageScriptRule,
  packagePublishRule,
  packageShortScriptRule,
  compileRule,
  lintRule,
  containerRule,
  cloudRule,
];
