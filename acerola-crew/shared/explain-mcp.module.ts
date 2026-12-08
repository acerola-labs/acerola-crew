// Explains a call to a tool of an MCP server (`mcp__<server>__<tool>`) from what its name says it does.
import { DESTROY_SQL } from './explain-patterns.data';
import { plain } from './explain-text.util';
import { tr } from './i18n.module';
import type { PlainExplanation } from './types.type';

/** What is known about an MCP call while it is being explained. */
interface McpCall {
  /** Server name as words ("claude_ai_Gmail" becomes "Gmail"). */
  server: string;
  /** Tool name as words. */
  tool: string;
  /** The server to show in a sentence (a generic name when the server has none). */
  shownServer: string;
  /** The tool name in lower case, for the patterns. */
  lowerTool: string;
  lowerServer: string;
  input: Record<string, unknown>;
}

type McpRule = (call: McpCall) => PlainExplanation | undefined;

const SEND_WORDS = /\b(send|reply|forward|post|publish|tweet|dm|message|mail|notify)\b/;
const READ_WORDS = /\b(get|list|read|search|fetch|draft)\b/;
const MONEY_WORDS = /\b(pay|payment|transfer|purchase|buy|order|charge|refund|invoice)\b/;
const DELETE_WORDS = /\b(delete|remove|drop|destroy|purge|trash|truncate|reset|wipe)\b/;
const BROWSER_SERVERS = /playwright|chrome|browser|puppeteer/;
const BROWSER_LOOKS = /\b(navigate|screenshot|read|snapshot|find|get|text|console|network|tabs context|list)\b/;
const QUERY_WORDS = /\b(get|list|read|search|fetch|query|find|describe|show|lookup|check|status|count|view|whoami|info)\b/;
const CHANGE_WORDS = /\b(create|update|write|set|insert|upsert|apply|modify|edit|rename|move)\b/;

/** The server and the tool of an MCP tool name, as words. */
function mcpParts(name: string): { server: string; tool: string } {
  const [, server = '', ...rest] = name.split('__');
  return { server: server.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' '), tool: rest.join('__').replace(/[_-]+/g, ' ') };
}

const sendRule: McpRule = ({ shownServer, tool, lowerTool }) =>
  SEND_WORDS.test(lowerTool) && !READ_WORDS.test(lowerTool)
    ? plain(
        'alto',
        tr('O agente quer enviar uma mensagem ou publicar algo pelo serviço {0} ({1}).', [shownServer, tool]),
        tr('Risco alto: sai algo em seu nome para outras pessoas.'),
      )
    : undefined;

const moneyRule: McpRule = ({ shownServer, tool, lowerTool }) =>
  MONEY_WORDS.test(lowerTool)
    ? plain(
        'alto',
        tr('O agente quer fazer uma operação com dinheiro pelo serviço {0} ({1}).', [shownServer, tool]),
        tr('Risco alto: envolve dinheiro.'),
      )
    : undefined;

const deleteRule: McpRule = ({ shownServer, tool, lowerTool, input }) =>
  DELETE_WORDS.test(lowerTool) || (/sql|query|execute/.test(lowerTool) && DESTROY_SQL.test(JSON.stringify(input)))
    ? plain(
        'alto',
        tr('O agente quer apagar algo no serviço {0} ({1}).', [shownServer, tool]),
        tr('Risco alto: apaga dados fora do computador.'),
      )
    : undefined;

const browserRule: McpRule = ({ lowerServer, lowerTool, tool }) => {
  if (!BROWSER_SERVERS.test(lowerServer)) return undefined;
  if (BROWSER_LOOKS.test(lowerTool))
    return plain('baixo', tr('O agente quer olhar uma página no navegador ({0}).', [tool]), tr('Risco baixo: só olha a página.'));
  return plain(
    'medio',
    tr('O agente quer agir numa página do navegador ({0}): clicar, digitar ou preencher.', [tool]),
    tr('Risco médio: age num site em seu nome.'),
  );
};

const queryRule: McpRule = ({ shownServer, tool, lowerTool }) =>
  QUERY_WORDS.test(lowerTool) && !CHANGE_WORDS.test(lowerTool)
    ? plain(
        'baixo',
        tr('O agente quer consultar o serviço {0} ({1}).', [shownServer, tool]),
        tr('Risco baixo: só leitura, não muda nada lá.'),
      )
    : undefined;

/** In the order they are tried; whatever is left is a change of something outside the computer. */
const MCP_RULES: readonly McpRule[] = [sendRule, moneyRule, deleteRule, browserRule, queryRule];

/** Explains an MCP tool call from its name. */
export function explainMcp(name: string, input: Record<string, unknown>): PlainExplanation {
  const { server, tool } = mcpParts(name);
  const call: McpCall = {
    server,
    tool,
    shownServer: server || tr('um serviço externo'),
    lowerTool: tool.toLowerCase(),
    lowerServer: server.toLowerCase(),
    input,
  };
  for (const rule of MCP_RULES) {
    const explanation = rule(call);
    if (explanation) return explanation;
  }
  return plain(
    'medio',
    tr('O agente quer criar ou alterar algo no serviço {0} ({1}).', [call.shownServer, tool]),
    tr('Risco médio: muda dados fora do computador.'),
  );
}
