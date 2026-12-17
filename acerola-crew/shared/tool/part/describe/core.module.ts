// How the core tools read in the office: files, shell, search and the web.
import { basename } from '../../../basename.util';
import { make } from '../../../description-make.util';
import { domainOf } from '../../../domain.util';
import { describeCommand } from '../../../shell/part-describe.module';
import { tr } from '../../../i18n.module';
import { maskedCut, stringOf } from '../../../text-mask.util';
import type { ToolDescriber } from '../../call.type';
import { describeAs } from '../../table.util';

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|svg|bmp|ico|heic)$/i;
const PDF_EXTENSION = /\.pdf$/i;

const describeRead: ToolDescriber = ({ file }) => {
  if (IMAGE_EXTENSION.test(file)) return make('read', '🖼️', tr('Olhando {0}', [basename(file)]), file);
  if (PDF_EXTENSION.test(file)) return make('read', '📕', tr('Lendo {0}', [basename(file)]), file);
  return make('read', '📖', file ? tr('Lendo {0}', [basename(file)]) : tr('Lendo arquivo'), file);
};

const describeEdit: ToolDescriber = ({ file }) =>
  make('edit', '✏️', file ? tr('Editando {0}', [basename(file)]) : tr('Editando arquivo'), file);

const describeWrite: ToolDescriber = ({ file }) =>
  make('write', '📝', file ? tr('Escrevendo {0}', [basename(file)]) : tr('Escrevendo arquivo'), file);

const describeNotebookEdit: ToolDescriber = ({ file }) => make('edit', '📓', tr('Editando notebook {0}', [basename(file)]), file);

const describeGlob: ToolDescriber = ({ input }) =>
  make('search', '🔎', tr('Procurando {0}', [maskedCut(stringOf(input.pattern) || tr('arquivos'), 30)]), stringOf(input.pattern));

const describeGrep: ToolDescriber = ({ input }) => {
  const pattern = stringOf(input.pattern);
  return make('search', '🔎', pattern ? tr('Buscando “{0}”', [maskedCut(pattern, 26)]) : tr('Buscando no código'), pattern);
};

const describeList: ToolDescriber = ({ file }) => make('read', '📂', tr('Listando {0}', [basename(file) || tr('pasta')]), file);

const describeBash: ToolDescriber = ({ input }) => describeCommand(stringOf(input.command), stringOf(input.description));

const describeShellOutput: ToolDescriber = () => make('run', '📟', tr('Conferindo saída do terminal'));

const describeMonitor: ToolDescriber = ({ input }) =>
  make('run', '📟', tr('Monitorando um processo'), stringOf(input.description) || stringOf(input.command));

const describeStopProcess: ToolDescriber = () => make('run', '🛑', tr('Parando um processo'));

const describeWebSearch: ToolDescriber = ({ input }) => {
  const query = stringOf(input.query);
  return make('web', '🌐', query ? tr('Pesquisando “{0}”', [maskedCut(query, 28)]) : tr('Pesquisando na web'), query);
};

const describeWebFetch: ToolDescriber = ({ input }) => {
  const url = stringOf(input.url);
  return make('web', '🌐', url ? tr('Lendo {0}', [domainOf(url)]) : tr('Lendo uma página'), url);
};

/** Describers of the core tools, by tool name. */
export const CORE_TOOLS: Record<string, ToolDescriber> = {
  Read: describeRead,
  ...describeAs(['Edit', 'MultiEdit'], describeEdit),
  Write: describeWrite,
  NotebookEdit: describeNotebookEdit,
  Glob: describeGlob,
  Grep: describeGrep,
  LS: describeList,
  Bash: describeBash,
  ...describeAs(['BashOutput', 'TaskOutput'], describeShellOutput),
  Monitor: describeMonitor,
  ...describeAs(['KillShell', 'KillBash', 'TaskStop'], describeStopProcess),
  WebSearch: describeWebSearch,
  WebFetch: describeWebFetch,
};
