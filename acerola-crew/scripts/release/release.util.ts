// Publishes the version of package.json on GitHub: checks that CHANGELOG.md has its section, creates the vX.Y.Z tag and the
// release with the text of that section as notes (it is what Crew opens in Settings > About > See what changed).
//   npm run release                -> publishes (needs an authenticated gh)
//   npm run release -- --dry-run   -> only checks and shows the notes
// Before: bump the version in package.json (npm version minor --no-git-tag-version), write the section in CHANGELOG.md and
// merge into main.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseReleaseArgs, type ReleaseArgs } from './release-args.util';
import { changelogSection, unwrapMarkdown } from './release-changelog.util';

export { parseReleaseArgs, type ReleaseArgs } from './release-args.util';
export { changelogSection, unwrapMarkdown } from './release-changelog.util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The only branch a release may be published from. */
const RELEASE_BRANCH = 'main';

/** Options of a command run from the repository root. */
interface CommandOptions {
  /** Hide the command's error output (a failure is expected and handled). */
  quiet?: boolean;
}

/** Runs a command in the repository root and returns its trimmed output. */
function runCommand(command: string, args: string[], options: CommandOptions = {}): string {
  const stdio: Array<'ignore' | 'pipe' | 'inherit'> = options.quiet ? ['ignore', 'pipe', 'ignore'] : ['ignore', 'pipe', 'inherit'];
  return execFileSync(command, args, { cwd: ROOT, encoding: 'utf8', stdio }).trim();
}

/** Prints the reason and stops the process with code 1. */
function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

/** Whether the tag already exists in the repository. */
function tagExists(tag: string): boolean {
  try {
    runCommand('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], { quiet: true });
    return true;
  } catch {
    return false;
  }
}

/** Fails unless the repository is in a state a release can be published from. */
function assertReleasable(tag: string): void {
  const branch = runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== RELEASE_BRANCH) fail(`publique a partir da main (você está em ${branch}).`);
  if (runCommand('git', ['status', '--porcelain'])) fail('há mudanças não commitadas.');
  runCommand('git', ['fetch', '--quiet', '--tags', 'origin']);
  if (runCommand('git', ['rev-parse', 'HEAD']) !== runCommand('git', ['rev-parse', 'origin/main']))
    fail('a main local não está igual à origin/main (faça git pull ou git push).');
  if (tagExists(tag)) fail(`a tag ${tag} já existe: suba a versão no package.json antes.`);
}

/** Creates the tag and the GitHub release with the notes, and prints the release URL. */
function publish(tag: string, notes: string): void {
  const dir = mkdtempSync(join(tmpdir(), 'crew-release-'));
  try {
    const file = join(dir, 'notas.md');
    writeFileSync(file, `${notes}\n`);
    runCommand('git', ['tag', '-a', tag, '-m', `Crew ${tag}`]);
    runCommand('git', ['push', 'origin', tag]);
    const url = runCommand('gh', ['release', 'create', tag, '--verify-tag', '--title', `Crew ${tag}`, '--notes-file', file]);
    console.log(`✓ Release publicada: ${url}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The options from the command line; a bad option ends the process. */
function readArgs(argv: string[]): ReleaseArgs {
  try {
    return parseReleaseArgs(argv);
  } catch (err) {
    return fail((err as Error).message);
  }
}

/** The release flow: check, show the notes and (unless --dry-run) publish. */
function main(argv: string[]): void {
  const args = readArgs(argv);
  if (args.help) {
    console.log('Uso: npm run release [-- --dry-run]\nPublica a versão do package.json no GitHub com as notas do CHANGELOG.md.');
    return;
  }

  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  const tag = `v${version}`;
  const section = changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version);
  if (!section) fail(`o CHANGELOG.md não tem a seção "## [${version}]" (ou ela está vazia): escreva o que entrou nesta versão.`);

  assertReleasable(tag);
  const notes = unwrapMarkdown(section);

  console.log(`Crew ${tag}\n\n${notes}\n`);
  if (args.dryRun) {
    console.log('(--dry-run: nada foi publicado)');
    return;
  }
  publish(tag, notes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
