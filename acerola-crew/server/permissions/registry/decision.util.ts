// Rules that reject a decision from the page before anything is delivered (demo requests and hook requests).
import { checkAnswers } from '../../../shared/answers.module';
import type { PermissionDecision, PermissionRequestInfo } from '../../../shared/types.type';
import { parallelChoice, unsupportedByCodex, wrongKind } from '../registry-parse.module';
import type { DecideResult, Pending } from './types.type';

/** The decision answers questions that do not match the request's questions. */
function answersMismatch(info: PermissionRequestInfo, decision: PermissionDecision): boolean {
  return decision.behavior === 'answer' && !checkAnswers(info.questions ?? [], decision.answers);
}

/** Why a decision on a demo request must be refused (the same rules as a real one); undefined = it is fine, or not a demo. */
export function demoVerdict(demo: PermissionRequestInfo | undefined, decision: PermissionDecision): DecideResult | undefined {
  if (!demo) return undefined;
  const choice = demo.mode === 'parallel' ? parallelChoice(demo, decision) : undefined;
  if (choice === 'unsupported' || choice === 'invalid-answer') return choice;
  if (unsupportedByCodex(demo, decision)) return 'unsupported';
  return wrongKind(demo, decision) || answersMismatch(demo, decision) ? 'invalid-answer' : undefined;
}

/**
 * Why a decision on a hook request must be refused; undefined = it can go on. A Codex hook with the deadline passed already
 * gave up (it does not wait again) and the terminal asks for approval; the decision would not reach anyone, so it counts as
 * an expired request. The Claude Code hook may wait again: nothing changes there.
 */
export function hookDecisionError(request: Pending, decision: PermissionDecision, now: () => number): DecideResult | undefined {
  if (request.codex && now() > request.info.expiresAt) return 'not-found';
  if (unsupportedByCodex(request.info, decision)) return 'unsupported';
  if (decision.forSession) return 'invalid';
  const unknownSuggestion =
    decision.suggestion !== undefined && !request.info.suggestions?.some((suggestion) => suggestion.index === decision.suggestion);
  return unknownSuggestion ? 'invalid' : undefined;
}
