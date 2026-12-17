// Shell rules for files: searching, listing, reading, writing and editing from the terminal.
import type { ActivityDescription } from '../../activity/part-description.type';
import { make } from '../../description-make.util';
import { tr } from '../../i18n.module';
import { basename } from '../../basename.util';
import { filesLabel, looksLikeFile, positionals, stdoutTarget } from '../command.util';
import type { RuleVerdict, ShellRule } from '../rule.type';
import { whenProg } from '../rule.util';
import { maskedCut } from '../../text-mask.util';

/** Flags of grep and ripgrep that take a value as the next word. */
const GREP_VALUED = new Set([
  '-e',
  '-f',
  '-A',
  '-B',
  '-C',
  '-m',
  '-d',
  '-D',
  '--regexp',
  '--file',
  '--max-count',
  '--context',
  '--include',
  '--exclude',
  '--exclude-dir',
  '-g',
  '-t',
  '-T',
  '--glob',
  '--type',
  '--type-not',
  '-j',
  '--threads',
  '-M',
  '--max-columns',
]);

/** Flags of the file readers that take a value as the next word. */
const READER_VALUED: Record<string, ReadonlySet<string>> = {
  head: new Set(['-n', '-c', '--lines', '--bytes']),
  tail: new Set(['-n', '-c', '-s', '--lines', '--bytes']),
  sed: new Set(['-e', '-f', '-l']),
  gsed: new Set(['-e', '-f', '-l']),
  awk: new Set(['-F', '-v', '-f']),
  gawk: new Set(['-F', '-v', '-f']),
  jq: new Set(['-f', '--indent', '--tab']),
  sort: new Set(['-k', '-t', '-o', '-S', '-T']),
  cut: new Set(['-d', '-f', '-c', '-b']),
  column: new Set(['-s', '-c', '-o']),
  bat: new Set(['-l', '--language', '-r', '--line-range', '-H', '--highlight-line', '--style']),
  less: new Set(['-p', '-x', '-y', '-z']),
};

const JQ_NAMED_VALUE = /^--(arg|argjson|slurpfile|rawfile)$/;
const PROGRAM_FIRST = /^(sed|gsed|awk|gawk|jq)$/;
const IN_PLACE_FLAG = /^-i|^--in-place|^-pi/;
const WRITER_PROGRAMS = new Set(['cat', 'tee', 'echo', 'printf']);

const grepRule: ShellRule = whenProg(/^(rg|grep|egrep|fgrep|ag|ack|git-grep)$/, ({ args }) => {
  const flagged = args.findIndex((arg) => arg === '-e' || arg === '--regexp');
  const pattern = flagged >= 0 ? args[flagged + 1] : positionals(args, GREP_VALUED)[0];
  const shown = pattern?.replace(/\\\|/g, ' | ').replace(/\\([.()[\]{}+?*^$])/g, '$1');
  return make('search', '🔎', shown ? tr('Buscando “{0}”', [maskedCut(shown, 24)]) : tr('Buscando no código'));
});

const listRule: ShellRule = whenProg(/^(ls|find|tree|fd|du|df|eza|exa)$/, () => make('read', '📂', tr('Explorando pastas')));

const changeDirectoryRule: ShellRule = whenProg(/^(cd|pushd)$/, () => make('read', '📂', tr('Mudando de pasta')));

/** `cat > file <<EOF`, `cat <<'EOF' >> file`, `echo x > file`, `tee [-a] file`: writing; a bare `cat` is a read. */
const writerRule: ShellRule = ({ prog, args }) => {
  if (!WRITER_PROGRAMS.has(prog)) return undefined;
  const written = prog === 'tee' ? positionals(args)[0] : stdoutTarget(args);
  if (written && looksLikeFile(written) && written !== '/dev/null') return make('write', '📝', tr('Escrevendo {0}', [basename(written)]));
  if (prog === 'tee') return make('write', '📝', tr('Escrevendo um arquivo'));
  return prog === 'cat' ? undefined : make('run', '💬', tr('Mostrando texto no terminal'));
};

const inPlaceEditRule: ShellRule = ({ prog, args }) => {
  if (!/^(sed|gsed|perl)$/.test(prog) || !args.some((arg) => IN_PLACE_FLAG.test(arg))) return undefined;
  const last = positionals(args, new Set(['-e', '-f'])).pop();
  const edited = last && looksLikeFile(last) && /[./]/.test(last);
  return make('edit', '✏️', edited ? tr('Editando {0}', [basename(last)]) : tr('Editando via terminal'));
};

/** What a file reader was asked to read. */
interface ReaderView {
  args: string[];
  files: string[];
  /** The readable files in a short phrase, if any. */
  label: string | undefined;
}

/** The files a reader names: `jq --arg name value` takes two values, and sed/awk/jq take the program first. */
function readerFiles(prog: string, args: string[]): string[] {
  const kept =
    prog === 'jq' ? args.filter((_, i) => !JQ_NAMED_VALUE.test(args[i - 1] ?? '') && !JQ_NAMED_VALUE.test(args[i - 2] ?? '')) : args;
  const files = positionals(kept, READER_VALUED[prog]);
  return PROGRAM_FIRST.test(prog) && !args.includes('-e') && !args.includes('-f') ? files.slice(1) : files;
}

const describeLineCount = ({ files, label }: ReaderView): ActivityDescription => {
  const count = files.filter(looksLikeFile).length;
  const text =
    count > 2 ? tr('Contando linhas de {0} arquivos', [count]) : label ? tr('Contando linhas de {0}', [label]) : tr('Contando linhas');
  return make('read', '🔢', text);
};

/** Readers that say something different from "reading X"; undefined falls back to the plain reading text. */
const SPECIAL_READERS: Record<string, (view: ReaderView) => RuleVerdict> = {
  wc: describeLineCount,
  tail: ({ args, label }) =>
    args.some((arg) => arg === '-f' || arg === '-F')
      ? make('read', '📜', label ? tr('Acompanhando {0}', [label]) : tr('Acompanhando um log'))
      : undefined,
  jq: ({ label }) => (label ? undefined : make('read', '🔎', tr('Filtrando JSON'))),
  sort: ({ label }) => (label ? undefined : null),
  uniq: ({ label }) => (label ? undefined : null),
  cut: ({ label }) => (label ? undefined : null),
  column: ({ label }) => (label ? undefined : null),
};

const readerRule: ShellRule = whenProg(
  /^(cat|head|tail|less|more|bat|nl|sed|gsed|awk|gawk|jq|wc|strings|xxd|od|hexdump|column|sort|uniq|cut)$/,
  ({ prog, args }) => {
    const files = readerFiles(prog, args);
    const view: ReaderView = { args, files, label: filesLabel(files) };
    const special = Object.hasOwn(SPECIAL_READERS, prog) ? SPECIAL_READERS[prog](view) : undefined;
    if (special !== undefined) return special;
    return make('read', '📖', view.label ? tr('Lendo {0}', [view.label]) : tr('Lendo arquivo'));
  },
);

const fileOperationRule: ShellRule = whenProg(/^(rm|mv|cp|mkdir|rmdir|touch|chmod|chown|ln|rsync|tar|zip|unzip|gzip|gunzip|xattr)$/, () =>
  make('run', '🗂️', tr('Organizando arquivos')),
);

/** The file rules, in the order they are tried. */
export const FILE_RULES: readonly ShellRule[] = [
  grepRule,
  listRule,
  changeDirectoryRule,
  writerRule,
  inPlaceEditRule,
  readerRule,
  fileOperationRule,
];
