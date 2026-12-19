// Detecting that a request was answered in the terminal itself: the tool_result shows up in the transcript, or the dialog closed.
import { scanToolCall } from '../transcript.module';
import { LEFT_WAITING_MS } from './limits.data';
import type { OfficeLike, Pending } from './types.type';

/**
 * The call's tool_result showed up in the transcript (answered in the terminal)? Never throws. Remembers the tool_use id
 * it found and when it looked.
 */
export function answeredInTerminal(request: Pending, now: number, transcriptPath: string | undefined): boolean {
  request.lastScanAt = now;
  if (!transcriptPath) return false;
  try {
    const scan = scanToolCall(transcriptPath, {
      tool: request.info.tool,
      signature: request.signature,
      knownId: request.toolUseId,
      createdAt: request.info.createdAt,
    });
    if (scan.toolUseId) request.toolUseId = scan.toolUseId;
    return scan.answered;
  } catch {
    return false;
  }
}

/**
 * The transcript of the agent that holds the request, when it is known. A subagent that the Crew does not follow (request
 * shown on the main agent) has no known transcript and the main one does not have the call: expiry and orphan remain.
 */
export function transcriptOf(request: Pending, lookup: ((agentId: string) => string | undefined) | undefined): string | undefined {
  if (request.hookAgentId && request.agentId !== `${request.sessionId}:${request.hookAgentId}`) return undefined;
  return lookup?.(request.agentId);
}

/**
 * Plan B for the answer in the terminal, only for requests of the main agent whose call was not found in the
 * transcript: the session registry showed the dialog open ('waiting') and then stopped showing it for LEFT_WAITING_MS.
 * (With the call found, only the tool_result counts: consecutive requests from the same agent pass through 'busy'
 * between one dialog and the next.)
 */
export function leftWaiting(office: OfficeLike, request: Pending, now: number): boolean {
  if (request.hookAgentId || request.toolUseId) return false;
  const agent = office.get(request.agentId);
  if (agent?.kind !== 'main') return false;
  if (agent.status === 'waiting') {
    request.sawWaiting = true;
    delete request.notWaitingSince;
    return false;
  }
  if (!request.sawWaiting) return false;
  request.notWaitingSince ??= now;
  return now - request.notWaitingSince >= LEFT_WAITING_MS;
}
