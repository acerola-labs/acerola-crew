// Explains ONE command segment: the first rule that recognizes it decides the risk and the sentences.
import { DANGER_RULES } from './explain-rules-danger.module';
import { DEV_RULES } from './explain-rules-dev.module';
import { FILE_RULES } from './explain-rules-files.module';
import { GIT_RULES } from './explain-rules-git.module';
import { MISC_RULES } from './explain-rules-misc.module';
import { SYSTEM_RULES } from './explain-rules-system.module';
import { positional } from './explain-args.util';
import type { ExplainRule } from './explain-rule.type';
import { cmdView, safe } from './explain-text.util';
import type { CmdView, ExplainContext, Seg } from './explain-types.type';
import { tr } from './i18n.module';

/** The rules in the order they are tried (the order is part of the meaning: the first match wins). */
const RULES: readonly ExplainRule[] = [...DANGER_RULES, ...GIT_RULES, ...DEV_RULES, ...SYSTEM_RULES, ...FILE_RULES, ...MISC_RULES];

/** Longest program name shown when nothing recognizes the command. */
const MAX_PROGRAM_CHARS = 24;

/** Describes ONE command segment; `whole` is the full command line (SQL checks look beyond the words). */
export function describeSeg(seg: Seg, ctx: ExplainContext, whole: string): CmdView {
  if (seg.sudo) {
    const inner = describeSeg({ ...seg, sudo: false }, ctx, whole);
    return cmdView(
      'alto',
      tr('{0}, como administrador do computador (sudo)', [inner.what]),
      tr('Risco alto: com sudo o comando pode mudar qualquer coisa do sistema.'),
    );
  }
  const env = { seg, prog: seg.prog, words: seg.words, args: positional(seg.words), text: seg.words.join(' '), ctx, whole };
  for (const rule of RULES) {
    const view = rule(env);
    if (view) return view;
  }
  return cmdView(
    'medio',
    tr('rodar o programa {0} no terminal', [safe(seg.prog, MAX_PROGRAM_CHARS)]),
    tr('Risco médio: comando que o Crew não reconhece; veja os detalhes técnicos.'),
  );
}
