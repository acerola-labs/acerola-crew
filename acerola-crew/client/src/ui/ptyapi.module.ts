// Calls to the interactive terminal API (server/http/pty.ts). Errors become an Error with the server's message.
import { isDemoId } from '../../../shared/timeline/timeline.module';
import type { AgentInfo, PtyInfo } from '../../../shared/types.type';
import { providerOf } from './provider.module';
import { tr } from '../../../shared/i18n.module';

/** Size of a new pty, in character cells. */
const PTY_SIZE = { cols: 120, rows: 32 };

/** First half of a UTF-16 surrogate pair (an emoji is two of these code units). */
const HIGH_SURROGATE_FIRST = 0xd800;
const HIGH_SURROGATE_LAST = 0xdbff;

/**
 * Can this agent be ended or taken over from the office? Only the main agent of a Claude Code session: Codex has no
 * session registry nor `--resume` here, and the demo agents do not really exist.
 */
export function ptyControllable(agent: Pick<AgentInfo, 'id' | 'kind' | 'provider'> | null | undefined): boolean {
  return !!agent && agent.kind === 'main' && providerOf(agent) === 'claude' && !isDemoId(agent.id);
}

/** POSTs a JSON body to the terminal API; returns the JSON answer (undefined for 204) or throws the server's error. */
export async function postPty<T = unknown>(url: string, body: unknown): Promise<T | undefined> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  if (res.status === 204) return undefined;
  const answer = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(answer.error ?? tr('erro {0}', [res.status]));
  return answer as T;
}

/** A new Claude Code session in the given folder (and account). */
export function createPty(cwd: string, account?: string): Promise<PtyInfo | undefined> {
  return postPty<PtyInfo>('/api/pty', { cwd, account, ...PTY_SIZE });
}

/** Ends the session in another terminal and continues the same conversation here. */
export function takeoverAgent(agentId: string): Promise<PtyInfo | undefined> {
  return postPty<PtyInfo>(`/api/agents/${encodeURIComponent(agentId)}/takeover`, PTY_SIZE);
}

/** Ends the agent (here or in another terminal). */
export async function stopAgent(agentId: string): Promise<void> {
  await postPty(`/api/agents/${encodeURIComponent(agentId)}/stop`, {});
}

/** Closes the pty of a session that runs inside the Crew. */
export async function closePty(id: string): Promise<void> {
  await postPty(`/api/pty/${encodeURIComponent(id)}/close`, {});
}

/** Size of each input send: the server refuses more than 64 K characters per POST (server/pty/manager.ts, input). */
export const INPUT_CHUNK = 16 * 1024;

/** Cuts the input into pieces of up to `max` characters without splitting a surrogate pair (emoji). */
export function splitInput(data: string, max = INPUT_CHUNK): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.length;) {
    let end = Math.min(i + max, data.length);
    const code = data.charCodeAt(end - 1);
    if (end < data.length && code >= HIGH_SURROGATE_FIRST && code <= HIGH_SURROGATE_LAST) end--;
    out.push(data.slice(i, end));
    i = end;
  }
  return out;
}

type SendInput = (id: string, data: string) => Promise<unknown>;

interface InputQueue {
  pending: string;
  sending: Promise<void>;
}

const postInput: SendInput = (id, data) => postPty(`/api/pty/${encodeURIComponent(id)}/input`, { data });

/**
 * Input queues, one per pty: the keys of a pty go out in order, together while the previous send has not returned, and
 * a big paste goes in pieces. A slow (or gone) pty does not hold back the keys of another.
 */
export class InputQueues {
  private queues = new Map<string, InputQueue>();

  constructor(
    private onError: (id: string, err: Error) => void,
    private post: SendInput = postInput,
  ) {}

  /** Queues `data` for the pty `id`; resolves when everything queued so far was sent. */
  send(id: string, data: string): Promise<void> {
    let queue = this.queues.get(id);
    if (!queue) {
      queue = { pending: '', sending: Promise.resolve() };
      this.queues.set(id, queue);
    }
    const target = queue;
    target.pending += data;
    target.sending = target.sending.then(() => this.drain(id, target));
    return target.sending;
  }

  /** Sends what accumulated in the queue, piece by piece. */
  private async drain(id: string, queue: InputQueue): Promise<void> {
    if (!queue.pending) return;
    const all = queue.pending;
    queue.pending = '';
    try {
      for (const chunk of splitInput(all)) await this.post(id, chunk);
    } catch (err) {
      this.onError(id, err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (!queue.pending && this.queues.get(id) === queue) this.queues.delete(id);
    }
  }
}
