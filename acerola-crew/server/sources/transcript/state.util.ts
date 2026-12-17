// Creation and reading of the transcript state.
import { maskedCut } from '../../../shared/activity/activity.module';
import type { TranscriptState } from './state.type';

/** Creates an empty transcript state, optionally tracking the prefix data needed for merging. */
export function createTranscriptState(opts: { trackPrefix?: boolean } = {}): TranscriptState {
  return {
    tasks: [],
    pendingTaskCreates: new Map(),
    taskOpsLog: opts.trackPrefix ? [] : null,
    sawTaskReplace: false,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    costSeen: false,
    ended: false,
    pendingTools: new Map(),
    toolNames: new Map(),
    stopRequests: new Map(),
    github: new Map(),
    usageByMsg: new Map(),
    firstMsgIds: opts.trackPrefix ? new Set() : null,
    seq: 0,
  };
}

/** Displayed title: custom-title > agent-name > ai-title > last prompt (truncated). */
export function titleOf(state: TranscriptState): string | undefined {
  const title = state.customTitle ?? state.agentName ?? state.aiTitle ?? state.lastPrompt;
  return title ? maskedCut(title, 90) : undefined;
}
