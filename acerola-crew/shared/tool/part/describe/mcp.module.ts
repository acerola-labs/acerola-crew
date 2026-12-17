// How the tools of MCP servers read in the office: the browser ones by what they do, the others by the server's kind.
import type { ActivityDescription } from '../../../activity/part-description.type';
import { make } from '../../../description-make.util';
import { domainOf } from '../../../domain.util';
import { tr } from '../../../i18n.module';
import { stringOf } from '../../../text-mask.util';

/** The tool name as words: "get_page_text" becomes "get page text". */
function humanize(id: string): string {
  return id
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
}

/** What a browser tool does, tried in order; `describeBrowser` falls back to the tool name when none matches. */
type BrowserAction = [pattern: RegExp, describe: (tool: string, url: string) => ActivityDescription];

const BROWSER_ACTIONS: readonly BrowserAction[] = [
  [/navigate/, (_tool, url) => make('browser', '🧭', url ? tr('Abrindo {0}', [domainOf(url)]) : tr('Navegando no navegador'), url)],
  [/screenshot/, () => make('browser', '📸', tr('Tirando print da página'))],
  [/click/, () => make('browser', '🖱️', tr('Clicando na página'))],
  [/type|fill|form/, () => make('browser', '⌨️', tr('Preenchendo formulário'))],
  [/snapshot|read|get_page|find/, () => make('browser', '🧭', tr('Lendo a página'))],
];

function describeBrowser(tool: string, input: Record<string, unknown>): ActivityDescription {
  const url = stringOf(input.url);
  const action = BROWSER_ACTIONS.find(([pattern]) => pattern.test(tool));
  return action ? action[1](tool, url) : make('browser', '🧭', tr('Navegador: {0}', [humanize(tool)]));
}

/** How a server is described, by the kind of server its name says; tried in order. */
type ServerKind = [pattern: RegExp, describe: (server: string, tool: string, input: Record<string, unknown>) => ActivityDescription];

const SERVER_KINDS: readonly ServerKind[] = [
  [/playwright|chrome|browser|puppeteer/i, (_server, tool, input) => describeBrowser(tool, input)],
  [/github/i, (_server, tool) => make('mcp', '🐙', `GitHub: ${humanize(tool)}`)],
  [/gmail|mail/i, (_server, tool) => make('mcp', '✉️', `E-mail: ${humanize(tool)}`)],
  [/drive|docs|notion|confluence/i, (server, tool) => make('mcp', '📄', `${server}: ${humanize(tool)}`)],
  [/sql|postgres|mysql|mongo|elastic|redis|db/i, (server, tool) => make('mcp', '🗄️', tr('Banco ({0}): {1}', [server, humanize(tool)]))],
];

/** Describes a call to a tool of an MCP server (`mcp__<server>__<tool>`). */
export function describeMcp(name: string, input: Record<string, unknown>): ActivityDescription {
  const [, rawServer = '', ...rest] = name.split('__');
  const tool = rest.join('__');
  const server = rawServer.replace(/^claude_ai_/, '');
  const kind = SERVER_KINDS.find(([pattern]) => pattern.test(server));
  return kind ? kind[1](server, tool, input) : make('mcp', '🔌', `${server}: ${humanize(tool)}`);
}
