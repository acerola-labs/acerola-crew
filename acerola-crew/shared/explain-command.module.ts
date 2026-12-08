// Explains a whole terminal command to a lay person: the risk is the worst among the segments; the sentence comes from the first "real" one.
import { describeSeg } from './explain-segment.module';
import { isDownloadAndRun, shellSegments } from './explain-shell.module';
import { plain, safe } from './explain-text.util';
import type { CmdView, ExplainContext, Seg } from './explain-types.type';
import { VERBS_EN } from './explain-verbs.data';
import { worstRisk } from './explain-risk.util';
import { tr } from './i18n.module';
import { looksPortugueseLite } from './portuguese.util';
import type { PlainExplanation } from './types.type';

/** Longest agent description quoted in the explanation. */
const MAX_SAID_CHARS = 120;

/** What the agent said in the Bash `description`, in lay-person words (empty when it said nothing). */
export function agentSays(description: string | undefined): string | undefined {
  const text = description?.trim();
  if (!text) return undefined;
  const shown = safe(text, MAX_SAID_CHARS);
  if (looksPortugueseLite(text)) return tr('O agente descreve: “{0}”.', [shown]);
  const firstWord = /^[A-Za-z]+/.exec(text)?.[0].toLowerCase() ?? '';
  const verb = Object.hasOwn(VERBS_EN, firstWord) ? VERBS_EN[firstWord] : undefined;
  return verb
    ? tr('O agente descreve (em inglês): “{0}” — ou seja, {1}…', [shown, verb])
    : tr('O agente descreve (em inglês): “{0}”.', [shown]);
}

/** The segments of a command; a command the splitter cannot read has none. */
function segmentsOf(command: string): Seg[] {
  try {
    return shellSegments(command);
  } catch {
    return [];
  }
}

/** "The agent wants X", plus the other segments when there are any ("and also Y" / "and N more commands"). */
function whatTheAgentWants(main: CmdView, others: CmdView[]): string {
  if (others.length === 1) return tr('O agente quer {0}, e também {1}.', [main.what, others[0].what]);
  if (others.length > 1) return tr('O agente quer {0} (e mais {1} comandos).', [main.what, others.length]);
  return tr('O agente quer {0}.', [main.what]);
}

/** Explains a whole terminal command: the risk is the worst among the segments; the sentence comes from the first "real" one. */
export function explainCommand(command: string, description: string | undefined, ctx: ExplainContext): PlainExplanation {
  const text = command.trim();
  const segs = segmentsOf(text);
  const says = agentSays(description);
  if (!segs.length) {
    const what = tr('O agente quer rodar um comando no terminal.');
    return plain(
      'medio',
      says ? `${what} ${says}` : what,
      tr('Risco médio: o Crew não conseguiu ler o comando; veja os detalhes técnicos.'),
    );
  }
  // `curl … | sh`: the download is part of "download and run"; it does not count as another command.
  const feeders = new Set(segs.filter(isDownloadAndRun).map((seg) => seg.pipedFrom));
  const views = segs.filter((seg) => !feeders.has(seg)).map((seg) => describeSeg(seg, ctx, text));
  const risk = worstRisk(...views.map((view) => view.risk));
  // The sentence of the highest-risk segment; on a tie, the first.
  const main = views.find((view) => view.risk === risk) ?? views[0];
  const others = views.filter((view) => view !== main && view.what !== main.what);
  const what = whatTheAgentWants(main, others);
  return plain(risk, says ? `${what} ${says}` : what, main.why);
}
