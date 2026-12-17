// Server side of the dictation button (ui/dictation.component.ts): the browser can record, the Crew server can
// transcribe (local Whisper on the Mac), and the audio goes up as a job that is polled until it is done.
import { tr } from '../../../../shared/i18n.module';

const POLL_MS = 600;
const WAIT_MS = 150_000;
const AVAILABLE_TTL_MS = 30_000;

/** A dictation job as the server describes it. */
export interface DictationReply {
  id: string;
  status: 'queued' | 'sent' | 'done' | 'failed';
  text?: string;
  lang?: string;
  error?: string;
}

/** The browser can record audio here (secure page, microphone API and MediaRecorder). */
export function canRecord(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

/** Reads a recording as base64 (without the data URL prefix). */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error(tr('não deu para ler a gravação')));
    reader.readAsDataURL(blob);
  });
}

/** Calls the Crew API; a failure carries the server message (or the HTTP status) as the error. */
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new Error(tr('o Crew não respondeu'));
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? tr('erro {0}', [response.status]));
  return body;
}

let availableCache: { at: number; value: Promise<boolean> } | null = null;

/** Does dictation work from here (the browser records and the Mac has Whisper)? One query every 30 s, shared by the boxes. */
export function dictationAvailable(now = Date.now()): Promise<boolean> {
  if (!canRecord()) return Promise.resolve(false);
  if (availableCache && now - availableCache.at < AVAILABLE_TTL_MS) return availableCache.value;
  const value = api<{ available: boolean }>('/api/dictation').then(
    (reply) => reply.available === true,
    () => false,
  );
  availableCache = { at: now, value };
  return value;
}

/** Sends the recording and waits for the transcription; throws when the job fails or the computer does not answer in time. */
export async function transcribeRecording(blob: Blob, type: string): Promise<DictationReply> {
  let reply = await api<DictationReply>('/api/dictation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: type.split(';')[0], data: await blobToBase64(blob) }),
  });
  const deadline = Date.now() + WAIT_MS;
  while ((reply.status === 'queued' || reply.status === 'sent') && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    reply = await api<DictationReply>(`/api/dictation/${encodeURIComponent(reply.id)}`);
  }
  if (reply.status !== 'done') throw new Error(reply.error || tr('o computador não respondeu a tempo'));
  return reply;
}
