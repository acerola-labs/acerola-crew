// The text helpers of the explanations: masked one-line snippets and the explanation object itself.
import { maskSecrets, truncate } from './text-mask.util';
import type { CmdView } from './explain-types.type';
import type { PlainExplanation, PlainRisk } from './types.type';

/** Longest "what" sentence (the card shows the explanation highlighted; the rest stays in the details). */
export const PLAIN_WHAT_MAX = 240;
/** Longest "why" sentence and "context" sentence. */
export const PLAIN_WHY_MAX = 160;

/** Characters of raw text read per visible character, before the mask runs. */
const RAW_CHARS_PER_VISIBLE = 8;

/** Agent text (path, command, description) that is going to show: masked and on one line. */
export function safe(text: string, max = 80): string {
  return truncate(maskSecrets(text.slice(0, max * RAW_CHARS_PER_VISIBLE)), max);
}

/** An explanation with its sentences masked and cut. */
export function plain(risk: PlainRisk, what: string, why: string, context?: string): PlainExplanation {
  const out: PlainExplanation = { risk, what: truncate(maskSecrets(what), PLAIN_WHAT_MAX), why: truncate(maskSecrets(why), PLAIN_WHY_MAX) };
  if (context) out.context = truncate(maskSecrets(context), PLAIN_WHY_MAX);
  return out;
}

/** What one command segment means: its risk, what it does and why. */
export function cmdView(risk: PlainRisk, what: string, why: string): CmdView {
  return { risk, what, why };
}

/** The host of an address without the `www.`; empty when it does not parse. */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
