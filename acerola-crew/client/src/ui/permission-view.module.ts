// What one render of the permission card needs, derived once from the agent and its request. Pure: no DOM.
import type { AgentInfo, PermissionRequestInfo } from '../../../shared/types.type';
import type { LabelContext } from './permission-labels.util';
import {
  isQuestionRequest,
  parallelOptions,
  permissionOptions,
  plainView,
  type ParallelOptions,
  type PermissionOptions,
  type PlainView,
} from './permission-model.module';

/** Everything one render of the card needs. */
export interface CardView extends LabelContext {
  agent: AgentInfo;
  request: PermissionRequestInfo;
  now: number;
  options: PermissionOptions;
  parallelChannel: ParallelOptions | undefined;
  plain: PlainView | null;
  /** The card cannot answer right now. */
  busy: boolean;
}

/** Derives the view of a request for an agent at a given moment. */
export function makeCardView(input: { agent: AgentInfo; request: PermissionRequestInfo; now: number; busy: boolean }): CardView {
  const { agent, request, now, busy } = input;
  const parallelChannel = parallelOptions(request);
  return {
    agent,
    request,
    now,
    options: permissionOptions(request, agent),
    parallelChannel,
    plain: plainView(request),
    ask: isQuestionRequest(request),
    codex: request.provider === 'codex',
    parallel: !!parallelChannel,
    busy,
  };
}
