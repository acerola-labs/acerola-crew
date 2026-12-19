// The activities (feed entries) the registry adds to an agent when a request opens and when it is answered in the office.
import { truncate } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { Activity, CodexDecision, PermissionDecision, PermissionRequestInfo } from '../../../shared/types.type';
import { PARALLEL_DONE } from './limits.data';
import type { Pending } from './types.type';

/** The agent waits for the first question of an AskUserQuestion. */
export function questionActivity(agentId: string, info: PermissionRequestInfo, first: string): Activity {
  const all = info.questions!.map((question) => question.question).join(' · ');
  return {
    id: `${agentId}#perm:${info.id}`,
    at: info.createdAt,
    kind: 'wait',
    icon: '❓',
    text: truncate(tr('Pergunta: {0}', [first]), 46),
    detail: truncate(all, 300),
    tool: 'PermissionRequest',
  };
}

/** The agent asks permission; `reason` (from the app-server) is added to the detail. */
export function askedActivity(agentId: string, info: PermissionRequestInfo, reason = ''): Activity {
  return {
    id: `${agentId}#perm:${info.id}`,
    at: info.createdAt,
    kind: 'wait',
    icon: '🔐',
    text: truncate(tr('Pede permissão: {0}', [info.text]), 46),
    detail: reason ? `${info.title} — ${reason}` : info.title,
    tool: 'PermissionRequest',
  };
}

/** Approved in the office (with "always allow" when a rule suggestion was applied). */
function approvedActivity(request: Pending, decision: PermissionDecision, now: number): Activity {
  return {
    id: `${request.agentId}#perm-ok:${request.info.id}`,
    at: now,
    kind: 'other',
    icon: '✅',
    text: decision.suggestion !== undefined ? tr('Aprovado no Crew (sempre permitir)') : tr('Aprovado no Crew'),
    detail: request.info.title,
    tool: 'PermissionRequest',
  };
}

/** Refused in the office (with the reason, when given). */
function refusedActivity(request: Pending, decision: PermissionDecision, now: number): Activity {
  return {
    id: `${request.agentId}#perm-no:${request.info.id}`,
    at: now,
    kind: 'wait',
    icon: '🚫',
    text: tr('Recusado no Crew'),
    detail: decision.message ? `${request.info.title} — ${decision.message}` : request.info.title,
    tool: 'PermissionRequest',
  };
}

const VERDICT_ACTIVITIES: Record<'allow' | 'deny', (request: Pending, decision: PermissionDecision, now: number) => Activity> = {
  allow: approvedActivity,
  deny: refusedActivity,
};

/** The activity that records an allow/deny taken in the office. */
export function verdictActivity(request: Pending, verdict: 'allow' | 'deny', decision: PermissionDecision, now: number): Activity {
  return VERDICT_ACTIVITIES[verdict](request, decision, now);
}

/** The questions of an AskUserQuestion were answered in the office. */
export function answeredActivity(request: Pending, summary: string, now: number): Activity {
  return {
    id: `${request.agentId}#perm-answer:${request.info.id}`,
    at: now,
    kind: 'other',
    icon: '💬',
    text: tr('Respondido no Crew'),
    detail: summary,
    tool: 'PermissionRequest',
  };
}

/** The app-server accepted a decision taken in the office on a 'parallel' request. */
export function parallelDecidedActivity(request: Pending, choice: CodexDecision, now: number): Activity {
  const accepted = choice === 'accept' || choice === 'acceptForSession';
  return {
    id: `${request.agentId}#perm-${accepted ? 'ok' : 'no'}:${request.info.id}`,
    at: now,
    kind: accepted ? 'other' : 'wait',
    icon: accepted ? '✅' : '🚫',
    text: PARALLEL_DONE[choice],
    detail: request.info.title,
    tool: 'PermissionRequest',
  };
}
