// The questions of an AskUserQuestion call, shaped for the office card (masked, cut and counted).
import { cleanText } from './text-mask.util';
import type { AskQuestion } from './types.type';

/**
 * Questions the office shows from each AskUserQuestion. Above this the question can only be answered in the terminal, and the
 * page says so: the hook only answers when ALL of them have an answer (server/permissions/registry.ts).
 */
export const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 6;
const MAX_QUESTION_CHARS = 300;
const MAX_OPTION_LABEL_CHARS = 80;
const MAX_OPTION_DESCRIPTION_CHARS = 200;
const MAX_HEADER_CHARS = 30;

/** Whether a value is a non-null object. */
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

/**
 * How many real questions (with text) the original carries. It is the count the registry compares with what the office
 * managed to show: it used to be written twice, here and there, and two counts of the same thing drift apart silently.
 */
export function askRealCount(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  return raw.filter((entry) => {
    const text = (entry as Record<string, unknown> | null)?.question;
    return typeof text === 'string' && !!text.trim();
  }).length;
}

/** The options of one question, each keeping its position in the original (the answer comes back by it). */
function askOptions(raw: unknown): AskQuestion['options'] {
  const options = Array.isArray(raw) ? raw.slice(0, MAX_OPTIONS) : [];
  return options.flatMap((option, index) => {
    if (!isObject(option)) return [];
    const label = cleanText(option.label, MAX_OPTION_LABEL_CHARS);
    if (!label) return [];
    const description = cleanText(option.description, MAX_OPTION_DESCRIPTION_CHARS);
    return [{ index, label, ...(description ? { description } : {}) }];
  });
}

/** Questions of an AskUserQuestion to show in the office (masked and cut, like the rest). */
export function askQuestions(raw: unknown): AskQuestion[] {
  // Positions count in the original (invalid entries included): the answer through the office comes back by them.
  const questions = Array.isArray(raw) ? raw.slice(0, MAX_QUESTIONS) : [];
  return questions.flatMap((entry, index) => {
    if (!isObject(entry)) return [];
    const question = cleanText(entry.question, MAX_QUESTION_CHARS);
    if (!question) return [];
    const header = cleanText(entry.header, MAX_HEADER_CHARS);
    return [
      {
        index,
        question,
        ...(header ? { header } : {}),
        ...(entry.multiSelect === true ? { multiSelect: true } : {}),
        options: askOptions(entry.options),
      },
    ];
  });
}
