// Made-up (and coherent) output of the shell commands of the demo terminal. Pure: the same command and seed always give the
// same output.
import { hash32 } from '../../hash.util';
import { tr } from '../../i18n.module';
import { editPairsFor } from './content.data';
import type { TerminalContext } from './context.type';
import { extensionOf, numberBetween, pickFiles, shortHash } from './seed.util';

/** What an output builder works from. */
interface OutputInput {
  command: string;
  seed: number;
  ctx: TerminalContext;
  /** The branch of the agent. */
  branch: string;
  /** Two files of the project, chosen by the seed. */
  files: [string, string];
  /** A number between `min` and `max`, chosen by the seed. */
  between: (min: number, max: number) => number;
  /** A fake duration in seconds, like "3.42". */
  secs: string;
}

/** One output rule: the first whose pattern matches the command builds its output. */
interface OutputRule {
  pattern: RegExp;
  build: (input: OutputInput) => string;
}

const OUTPUT_RULES: readonly OutputRule[] = [
  {
    pattern: /playwright\s+test/,
    build: ({ between, secs }) => `Running ${between(8, 30)} tests using 4 workers\n\n  ✓ ${between(8, 30)} passed (${secs}s)`,
  },
  { pattern: /pytest/, build: ({ between, secs }) => `${'.'.repeat(between(12, 40))}\n${between(12, 40)} passed in ${secs}s` },
  {
    pattern: /\b(npm|pnpm|yarn)\s+(run\s+)?test\b|vitest|jest/,
    build: ({ between, secs }) => tr('✓ {0} testes passaram ({1} arquivos)\nDuração: {2}s', [between(20, 140), between(3, 12), secs]),
  },
  {
    pattern: /^git status/,
    build: ({ branch, files }) =>
      `On branch ${branch}\nChanges not staged for commit:\n\tmodified:   ${files[0]}\n\tmodified:   ${files[1]}\n\nno changes added to commit`,
  },
  { pattern: /^git diff/, build: gitDiffOutput },
  { pattern: /^git commit/, build: gitCommitOutput },
  {
    pattern: /^git push/,
    build: ({ ctx, seed, branch }) =>
      `To git.example.com:empresa/${ctx.project}.git\n   ${shortHash(seed)}..${shortHash(hash32(String(seed)))}  ${branch} -> ${branch}`,
  },
  { pattern: /^git pull/, build: () => 'Already up to date.' },
  {
    pattern: /\bdb:migrate\b/,
    build: ({ between }) => tr('Migração 004_refunds aplicada\nSeed concluído ({0} registros)', [between(10, 90)]),
  },
  {
    pattern: /\b(npm|pnpm|yarn)\s+(run\s+)?build\b|vite\s+build/,
    build: ({ between, secs }) => `vite v6.3.5 building for production...\n✓ ${between(80, 900)} modules transformed.\n✓ built in ${secs}s`,
  },
  { pattern: /\blint\b/, build: ({ between }) => tr('✓ Nenhum problema encontrado ({0} arquivos)', [between(20, 200)]) },
  {
    pattern: /\bnpm\s+(ci|install|i)\b/,
    build: ({ between }) =>
      `added ${between(120, 900)} packages, and audited ${between(900, 1200)} packages in ${between(3, 20)}s\n\nfound 0 vulnerabilities`,
  },
  { pattern: /\bpip3?\s+install\b/, build: () => 'Successfully installed pandas-2.2.3 numpy-2.1.3 python-dateutil-2.9.0' },
  {
    pattern: /docker\s+pull/,
    build: () => '17: Pulling from library/postgres\nDigest: sha256:3f1a…\nStatus: Downloaded newer image for postgres:17',
  },
  {
    pattern: /docker\s+compose\s+up/,
    build: ({ ctx }) => `[+] Running 2/2\n ✔ Container ${ctx.project}-db-1   Started\n ✔ Container ${ctx.project}-api-1  Started`,
  },
  { pattern: /^psql\b/, build: ({ between }) => ` count\n-------\n  ${between(100, 9000)}\n(1 row)` },
  { pattern: /^curl\b/, build: ({ between }) => `{"status":"ok","uptime":${between(100, 99_999)}}` },
  {
    pattern: /lighthouse/,
    build: ({ between }) => tr('Performance: {0}\nAcessibilidade: {1}\nBoas práticas: 100\nSEO: 100', [between(85, 99), between(90, 100)]),
  },
  { pattern: /\b(expo\s+start|npm\s+run\s+dev)\b/, build: () => tr('Servidor de desenvolvimento rodando em http://localhost:5173') },
  { pattern: /^python3?\s/, build: ({ between, secs }) => tr('Processados {0} registros em {1}s', [between(500, 20_000), secs]) },
];

/** A unified diff of one file, with an old -> new pair plausible for its extension. */
function gitDiffOutput({ between, seed, files }: OutputInput): string {
  const [file] = files;
  const pairs = editPairsFor(extensionOf(file));
  const [before, after] = pairs[seed % pairs.length];
  return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -${between(5, 80)},1 +${between(5, 80)},1 @@\n-${before}\n+${after}`;
}

/** The summary git prints after a commit. */
function gitCommitOutput({ command, branch, seed, between }: OutputInput): string {
  const message = /-m\s+["']([^"']+)["']/.exec(command)?.[1] ?? 'ajustes';
  return `[${branch} ${shortHash(seed)}] ${message}\n ${between(1, 6)} files changed, ${between(10, 160)} insertions(+), ${between(1, 40)} deletions(-)`;
}

/** Output of a command that matches no rule. */
function defaultOutput(): string {
  return tr('✓ Comando concluído');
}

/** Made-up (and coherent) output of a shell command. */
export function commandOutput(command: string, seed: number, ctx: TerminalContext): string {
  const input: OutputInput = {
    command,
    seed,
    ctx,
    branch: ctx.agent.gitBranch ?? 'main',
    files: pickFiles(ctx.pool, seed, 2) as [string, string],
    between: (min, max) => numberBetween(seed, min, max),
    secs: `${numberBetween(seed, 1, 9)}.${numberBetween(seed, 10, 99)}`,
  };
  const rule = OUTPUT_RULES.find((candidate) => candidate.pattern.test(command));
  return rule ? rule.build(input) : defaultOutput();
}
