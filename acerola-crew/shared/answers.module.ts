// Answers to the AskUserQuestion questions given through the office (the `answer` decision of
// POST /api/permissions/:id/decision): checking against the request's questions and the summary for the timeline.
// Pure code, used by the server (server/permissions/registry.ts), by the demo simulator and by the page (answer card).
import { maskedCut, truncate } from './activity/activity.module';
import type { AskQuestion, PermissionAnswer } from './types.type';
import { tr } from './i18n.module';

/** Longest free text ("Other") accepted in an answer. */
export const ANSWER_OTHER_MAX = 2_000;
/** The tool that asks the user questions. */
export const ASK_TOOL = 'AskUserQuestion';

const SUMMARY_MAX = 300;
const SUMMARY_OTHER_MAX = 80;
const SUMMARY_HEADER_FALLBACK_MAX = 40;

/** Indexes the answers by question; undefined when one is malformed or a question is answered twice. */
function indexAnswers(answers: readonly PermissionAnswer[]): Map<number, PermissionAnswer> | undefined {
  const byQuestion = new Map<number, PermissionAnswer>();
  for (const answer of answers) {
    if (!answer || typeof answer !== 'object' || byQuestion.has(answer.question)) return undefined;
    byQuestion.set(answer.question, answer);
  }
  return byQuestion;
}

/** Normalizes the option picks of an answer (unique, ascending); undefined when one is not an option of the question. */
function normalizeOptions(question: AskQuestion, answer: PermissionAnswer): number[] | undefined {
  const raw = Array.isArray(answer.options) ? answer.options : [];
  const options = [...new Set(raw)].sort((first, second) => first - second);
  if (options.length !== raw.length) return undefined;
  const known = (index: number): boolean => question.options.some((option) => option.index === index);
  return options.every(known) ? options : undefined;
}

/** Checks and normalizes the answer to one question; undefined when it does not fit. */
function checkOneAnswer(question: AskQuestion, answer: PermissionAnswer | undefined): PermissionAnswer | undefined {
  if (!answer) return undefined;
  const options = normalizeOptions(question, answer);
  if (!options) return undefined;
  const other = typeof answer.other === 'string' ? answer.other.trim() : '';
  if (other.length > ANSWER_OTHER_MAX) return undefined;
  const picks = options.length + (other ? 1 : 0);
  if (question.multiSelect ? picks < 1 : picks !== 1) return undefined;
  return { question: question.index, ...(options.length ? { options } : {}), ...(other ? { other } : {}) };
}

/**
 * Checks the answers against the request's questions and returns them normalized (in question order, options in
 * ascending order, free text trimmed, no empty fields). undefined = unusable: a question without an answer or answered
 * twice, a question or option the request does not have, without multiSelect anything other than exactly one option OR
 * the free text, with multiSelect no choice at all.
 */
export function checkAnswers(
  questions: readonly AskQuestion[],
  answers: readonly PermissionAnswer[] | undefined,
): PermissionAnswer[] | undefined {
  if (!questions.length || !Array.isArray(answers) || answers.length !== questions.length) return undefined;
  const byQuestion = indexAnswers(answers);
  if (!byQuestion) return undefined;
  const checked: PermissionAnswer[] = [];
  for (const question of questions) {
    const result = checkOneAnswer(question, byQuestion.get(question.index));
    if (!result) return undefined;
    checked.push(result);
  }
  return checked;
}

/** The labels of the choices of one answer, with the (masked) free text last. */
function answerLabels(question: AskQuestion, answer: PermissionAnswer): string[] {
  const labels = (answer.options ?? []).map(
    (index) => question.options.find((option) => option.index === index)?.label ?? tr('opção {0}', [index + 1]),
  );
  if (answer.other) labels.push(`“${maskedCut(answer.other, SUMMARY_OTHER_MAX)}”`);
  return labels;
}

/**
 * Short summary of the choices for the timeline, with the question texts already masked (the free text is masked
 * here): "Banco: Redis · Testes: Unidade, E2E".
 */
export function answerSummary(questions: readonly AskQuestion[], answers: readonly PermissionAnswer[]): string {
  const parts = answers.flatMap((answer) => {
    const question = questions.find((candidate) => candidate.index === answer.question);
    if (!question) return [];
    const header = question.header ?? truncate(question.question, SUMMARY_HEADER_FALLBACK_MAX);
    return [`${header}: ${answerLabels(question, answer).join(', ')}`];
  });
  return truncate(parts.join(' · '), SUMMARY_MAX);
}
