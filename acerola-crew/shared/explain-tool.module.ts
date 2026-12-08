// Explains a permission request for a tool call to a lay person: what the agent wants to do, where, and the risk of approving.
import { explainCommand } from './explain-command.module';
import { explainMcp } from './explain-mcp.module';
import { describePlace, fileName, filesPhrase, writeRisk, writeWhy } from './explain-place.module';
import { worstRisk } from './explain-risk.util';
import { plain, safe, hostOfUrl } from './explain-text.util';
import { STATIC_EXPLANATIONS } from './explain-tool-static.data';
import type { ExplainContext, Place } from './explain-types.type';
import { forKeys } from './explain-args.util';
import { tr } from './i18n.module';
import { recordOf, stringOf } from './text-mask.util';
import type { PlainExplanation, PlainRisk } from './types.type';

/** One permission request while it is being explained. */
interface ExplainCall {
  tool: string;
  input: Record<string, unknown>;
  ctx: ExplainContext;
  /** The place the file path points at, when the input has one. */
  place: Place | undefined;
  /** Short file name for the sentence; empty when there is none. */
  fname: string;
}

/** Explains one tool; undefined means that tool needs no explanation. */
type ToolExplainer = (call: ExplainCall) => PlainExplanation | undefined;

const MAX_QUERY_CHARS = 60;
const MAX_TASK_CHARS = 60;
const MAX_NAME_CHARS = 40;

/** "o arquivo X" / "um arquivo". */
function theFile(fname: string): string {
  return fname ? tr('o arquivo {0}', [fname]) : tr('um arquivo');
}

/** The context for the explanation: what the agent was doing right before. */
function recentContext(ctx: ExplainContext): string | undefined {
  const last = ctx.recent
    ?.filter((activity) => activity.text && activity.kind !== 'wait' && activity.kind !== 'ask' && activity.kind !== 'think')
    .slice(-1)[0];
  return last ? tr('Logo antes, o agente estava: {0}.', [last.text.replace(/[.…]+$/, '').toLowerCase()]) : undefined;
}

/** Files of an apply_patch (Codex) patch. */
function patchFiles(patch: string): Array<{ op: string; path: string }> {
  return [...patch.slice(0, 200_000).matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)].map((match) => ({
    op: match[1],
    path: match[2].trim(),
  }));
}

const explainRead: ToolExplainer = ({ tool, place, fname }) => {
  if (tool === 'Read' && place) {
    const secret = place.zone === 'secrets';
    return plain(
      secret ? 'medio' : 'baixo',
      tr('O agente quer ler {0}, {1}.', [theFile(fname), place.label]),
      secret
        ? tr('Risco médio: o arquivo pode ter senhas ou chaves; ler não muda nada, mas o agente passa a conhecê-las.')
        : tr('Risco baixo: só leitura, não muda nada.'),
    );
  }
  const where = place ? ` ${place.label}` : '';
  return plain(
    'baixo',
    tr('O agente quer procurar arquivos ou trechos de código{0}.', [where]),
    tr('Risco baixo: só leitura, não muda nada.'),
  );
};

const explainEdit: ToolExplainer = ({ place, fname }) => {
  if (!place) return plain('medio', tr('O agente quer alterar um arquivo.'), tr('Risco médio: o Crew não sabe qual arquivo.'));
  return plain(writeRisk(place), tr('O agente quer alterar {0} {1}.', [theFile(fname), place.label]), writeWhy(place, tr('editar')));
};

const explainWrite: ToolExplainer = ({ place, fname }) => {
  if (!place) return plain('medio', tr('O agente quer gravar um arquivo.'), tr('Risco médio: o Crew não sabe qual arquivo.'));
  return plain(
    writeRisk(place),
    tr('O agente quer gravar {0} {1} (cria ou substitui o conteúdo).', [theFile(fname), place.label]),
    writeWhy(place, tr('gravar')),
  );
};

const explainBash: ToolExplainer = ({ input, ctx }) =>
  explainCommand(stringOf(input.command), stringOf(input.description) || undefined, ctx);

const explainWebFetch: ToolExplainer = ({ input }) => {
  const host = hostOfUrl(stringOf(input.url));
  return plain(
    'baixo',
    host ? tr('O agente quer ler uma página do site {0}.', [host]) : tr('O agente quer ler uma página da internet.'),
    tr('Risco baixo: só leitura; nada seu sai do computador além do endereço da página.'),
  );
};

const explainWebSearch: ToolExplainer = ({ input }) =>
  plain(
    'baixo',
    tr('O agente quer pesquisar na internet: “{0}”.', [safe(stringOf(input.query), MAX_QUERY_CHARS)]),
    tr('Risco baixo: só uma busca.'),
  );

const explainDelegate: ToolExplainer = ({ input }) => {
  const description = safe(stringOf(input.description), MAX_TASK_CHARS);
  return plain(
    'baixo',
    description
      ? tr('O agente quer chamar um ajudante (subagente) para: {0}.', [description])
      : tr('O agente quer chamar um ajudante (subagente).'),
    tr('Risco baixo: o que o ajudante fizer pede permissão por conta própria.'),
  );
};

const explainSendMessage: ToolExplainer = ({ input }) =>
  plain(
    'medio',
    tr('O agente quer mandar uma mensagem para outro agente ({0}) neste computador.', [
      safe(stringOf(input.to), MAX_NAME_CHARS) || tr('outro agente'),
    ]),
    tr('Risco médio: nada sai do computador; o outro agente passa a agir com base nela.'),
  );

const explainSkill: ToolExplainer = ({ input }) =>
  plain(
    'baixo',
    tr('O agente quer seguir um roteiro pronto (skill {0}).', [safe(stringOf(input.skill) || stringOf(input.command), MAX_NAME_CHARS)]),
    tr('Risco baixo: o roteiro só dá instruções; o que ele fizer depois pede permissão.'),
  );

/** The verb of a patch: create when everything is added, delete when everything is removed, else change. */
function patchVerb(files: Array<{ op: string }>): string {
  if (files.every((file) => file.op === 'Add')) return tr('criar');
  return files.every((file) => file.op === 'Delete') ? tr('apagar') : tr('alterar');
}

const explainApplyPatch: ToolExplainer = ({ input, ctx }) => {
  const files = patchFiles(stringOf(input.command) || stringOf(input.patch) || stringOf(input.input));
  if (!files.length)
    return plain('medio', tr('O agente quer aplicar mudanças em arquivos (patch).'), tr('Risco médio: o Crew não sabe quais arquivos.'));
  const places = files.map((file) => describePlace(file.path, ctx));
  const risk = worstRisk(...places.map(writeRisk), ...files.map((file) => (file.op === 'Delete' ? 'alto' : 'baixo') as PlainRisk));
  const what = tr('O agente quer {0} {1} {2}.', [patchVerb(files), filesPhrase(files.map((file) => file.path)), places[0].label]);
  return plain(
    risk,
    what,
    files.some((file) => file.op === 'Delete') ? tr('Risco alto: apaga arquivos.') : writeWhy(places[0], tr('editar')),
  );
};

/** The tools whose explanation depends on their input, by tool name. */
const DYNAMIC_EXPLAINERS: Record<string, ToolExplainer> = {
  AskUserQuestion: () => undefined,
  ...forKeys(['Read', 'LS', 'Glob', 'Grep'], explainRead),
  ...forKeys(['Edit', 'MultiEdit', 'NotebookEdit'], explainEdit),
  Write: explainWrite,
  Bash: explainBash,
  WebFetch: explainWebFetch,
  WebSearch: explainWebSearch,
  ...forKeys(['Agent', 'Task'], explainDelegate),
  SendMessage: explainSendMessage,
  ...forKeys(['Skill', 'SlashCommand'], explainSkill),
  apply_patch: explainApplyPatch,
};

/** The explanation of a tool with no special case: a fixed one, an MCP tool, or "unknown tool". */
function explainOther(call: ExplainCall): PlainExplanation {
  const { tool, input } = call;
  if (Object.hasOwn(STATIC_EXPLANATIONS, tool)) {
    const fixed = STATIC_EXPLANATIONS[tool];
    return plain(fixed.risk, fixed.what(), fixed.why());
  }
  if (tool.startsWith('mcp__')) return explainMcp(tool, input);
  return plain(
    'medio',
    tr('O agente quer usar a ferramenta {0}.', [safe(tool, MAX_NAME_CHARS)]),
    tr('Risco médio: ferramenta que o Crew não conhece; veja os detalhes técnicos.'),
  );
}

function explain(tool: string, rawInput: unknown, ctx: ExplainContext): PlainExplanation | undefined {
  const input = recordOf(rawInput);
  const file = stringOf(input.file_path) || stringOf(input.notebook_path) || stringOf(input.path);
  const call: ExplainCall = { tool, input, ctx, place: file ? describePlace(file, ctx) : undefined, fname: file ? fileName(file) : '' };
  const explainer = Object.hasOwn(DYNAMIC_EXPLAINERS, tool) ? DYNAMIC_EXPLAINERS[tool] : explainOther;
  const explanation = explainer(call);
  const context = recentContext(ctx);
  return explanation && context ? { ...explanation, context } : explanation;
}

/**
 * Explains a permission request to someone who is not a programmer: what the agent wants to do, where, and the risk of
 * approving. undefined = the tool needs no explanation (AskUserQuestion: the card already shows the questions).
 * Never throws: any strange input becomes a generic medium-risk explanation.
 */
export function explainForLayperson(tool: string, rawInput: unknown, ctx: ExplainContext = {}): PlainExplanation | undefined {
  try {
    return explain(tool, rawInput, ctx);
  } catch {
    return plain(
      'medio',
      tr('O agente quer usar a ferramenta {0}.', [safe(tool, MAX_NAME_CHARS)]),
      tr('Risco médio: o Crew não conseguiu ler o pedido; veja os detalhes técnicos.'),
    );
  }
}
