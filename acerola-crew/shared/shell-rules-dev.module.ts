// Shell rules for developer tooling: tests, git, package managers, builds, linters, containers, cloud, HTTP and databases.
import { make } from './description-make.util';
import { tr } from './i18n.module';
import { describeHttp } from './http-describe.util';
import { gitSubcommandIndex } from './shell-command.util';
import type { ShellRule } from './shell-rule.type';
import { whenProg, whenText } from './shell-rule.util';

/** Icon and text of each git subcommand. */
const GIT_TEXT: Record<string, [string, string]> = {
  commit: ['📦', tr('Fazendo commit')],
  push: ['🚀', tr('Enviando commits (git push)')],
  pull: ['⬇️', tr('Atualizando do remoto (git pull)')],
  fetch: ['⬇️', tr('Buscando do remoto (git fetch)')],
  checkout: ['🌿', tr('Trocando de branch')],
  switch: ['🌿', tr('Trocando de branch')],
  merge: ['🔀', tr('Fazendo merge')],
  rebase: ['🔀', tr('Fazendo rebase')],
  status: ['🌿', tr('Conferindo o git status')],
  diff: ['🌿', tr('Conferindo as mudanças (diff)')],
  show: ['🌿', tr('Olhando um commit (git show)')],
  log: ['🌿', tr('Lendo o histórico do git')],
  add: ['🌿', tr('Preparando arquivos (git add)')],
  stash: ['🌿', tr('Guardando mudanças (stash)')],
  clone: ['⬇️', tr('Clonando repositório')],
  branch: ['🌿', tr('Conferindo as branches')],
  worktree: ['🌿', tr('Mexendo nas worktrees')],
  reset: ['🌿', tr('Desfazendo mudanças (git reset)')],
  restore: ['🌿', tr('Restaurando arquivos (git restore)')],
  tag: ['🏷️', tr('Mexendo nas tags')],
  blame: ['🌿', tr('Vendo quem mudou cada linha')],
  'cherry-pick': ['🍒', tr('Trazendo um commit (cherry-pick)')],
};

const TEST_RUNNERS =
  /\b(vitest|jest|pytest|phpunit|mocha|ava|rspec)\b|\b(go|cargo|deno|bun)\s+test\b|playwright\s+test|\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|\bnode\s+--test\b|-m\s+(pytest|unittest)\b/;
const DEPENDENCY_INSTALLS =
  /\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b|\bpip3?\s+install\b|\bbrew\s+install\b|\bcomposer\s+(install|require)\b|\bpoetry\s+(add|install)\b|\bcargo\s+add\b|\bgo\s+get\b|\buv\s+(add|sync|pip\s+install)\b/;
const TYPECHECKS = /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(typecheck|type-check|check-types)\b/;
const BUILDS =
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?build\b|\bvite\s+build\b|^tsc\b|\bwebpack\b|\bcargo\s+build\b|\bgo\s+build\b|^make\b|\bgradle\b|\bmvn\b|\besbuild\b|\brollup\b/;
const DEV_SERVERS =
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|preview)\b|^vite(\s|$)(?!build)|^(next|nuxt|astro)\s+dev\b|^expo\s+start\b|^nodemon\b|^tsx\s+watch\b/;
const LINTERS = /\b(eslint|prettier|ruff|black|biome|rubocop|phpcs|stylelint|oxlint)\b|\b(npm|pnpm|yarn)\s+(run\s+)?(lint|format)\b/;

const testsRule: ShellRule = whenText(TEST_RUNNERS, () => make('test', '🧪', tr('Rodando testes')));

const gitRule: ShellRule = whenProg(/^git$/, ({ args }) => {
  const sub = args[gitSubcommandIndex(args, 0)] ?? '';
  const [icon, text] = GIT_TEXT[sub] ?? ['🌿', sub ? `git ${sub}` : tr('Usando o git')];
  return make('git', icon, text);
});

const githubCliRule: ShellRule = whenProg(/^gh$/, ({ args }) =>
  make('git', '🐙', tr('GitHub CLI: gh {0}', [args.slice(0, 2).join(' ')]).trim()),
);

const installRule: ShellRule = whenText(DEPENDENCY_INSTALLS, () => make('run', '📦', tr('Instalando dependências')));

const typecheckRule: ShellRule = (command) =>
  (command.prog === 'tsc' && command.args.includes('--noEmit')) || TYPECHECKS.test(command.text)
    ? make('run', '🔍', tr('Conferindo os tipos (TypeScript)'))
    : undefined;

const buildRule: ShellRule = whenText(BUILDS, () => make('run', '🏗️', tr('Compilando o projeto')));

const devServerRule: ShellRule = whenText(DEV_SERVERS, ({ text }) =>
  make('run', '▶️', /\bpreview\b/.test(text) ? tr('Subindo o preview do build') : tr('Subindo o servidor de dev')),
);

const lintRule: ShellRule = whenText(LINTERS, () => make('run', '🧹', tr('Rodando o linter')));

const packageScriptRule: ShellRule = whenProg(/^(npm|pnpm|yarn|bun)$/, ({ args }) =>
  args[0] === 'run' && args[1] ? make('run', '▶️', tr('Rodando o script {0}', [args[1]])) : undefined,
);

const dockerRule: ShellRule = whenProg(/^(docker|docker-compose)$/, ({ args }) =>
  make(
    'run',
    '🐳',
    tr('Docker: {0}', [
      args
        .filter((arg) => !arg.startsWith('-'))
        .slice(0, 2)
        .join(' '),
    ]).trim(),
  ),
);

const cloudRule: ShellRule = whenProg(/^(kubectl|helm|terraform|aws|gcloud|az|flyctl|fly|vercel|wrangler|netlify|railway)$/, ({ prog }) =>
  make('run', '☁️', tr('Mexendo na nuvem ({0})', [prog])),
);

const httpRule: ShellRule = whenProg(/^(curl|wget|http|https|xh)$/, ({ args }) => make('web', '🌐', describeHttp(args)));

const databaseRule: ShellRule = whenProg(/^(psql|mysql|sqlite3|redis-cli|mongosh|mongo|duckdb)$/, () =>
  make('run', '🗄️', tr('Consultando o banco de dados')),
);

/** The developer-tooling rules, in the order they are tried. */
export const DEV_RULES: readonly ShellRule[] = [
  testsRule,
  gitRule,
  githubCliRule,
  installRule,
  typecheckRule,
  buildRule,
  devServerRule,
  lintRule,
  packageScriptRule,
  dockerRule,
  cloudRule,
  httpRule,
  databaseRule,
];
