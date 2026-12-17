// Server calls of the "New agent" panel: JSON requests, attachment upload, start-and-wait and the remembered folder.
import { tr } from '../../../../shared/i18n.module';
import { LAST_FOLDER_KEY, POLL_MS, WAIT_MS } from './spawn.config';
import type { SpawnInfo } from './spawn.type';

/** What the server needs to start a session. */
export interface SpawnRequest {
  folder: string;
  prompt: string;
  attachmentIds: string[];
}

/** Reads a file as base64 (without the data: prefix). */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error(tr('não deu para ler o arquivo')));
    reader.readAsDataURL(file);
  });
}

/** Fetches JSON from the local server; rejects with a readable reason. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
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

/** POSTs a JSON body and returns the JSON answer. */
function postJson<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** The last chosen folder ('' when none or storage is unavailable). */
export function readLastFolder(): string {
  try {
    return localStorage.getItem(LAST_FOLDER_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Remembers the chosen folder. */
export function writeLastFolder(path: string): void {
  try {
    localStorage.setItem(LAST_FOLDER_KEY, path);
  } catch {
    // No storage: it just does not remember.
  }
}

/** Uploads one attachment and returns its id. */
export async function uploadAttachment(file: File): Promise<string> {
  const reply = await postJson<{ id: string }>('/api/spawn/attachments', {
    name: file.name,
    type: file.type,
    data: await fileToBase64(file),
  });
  return reply.id;
}

/** Waits a poll interval. */
function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, POLL_MS));
}

/** Starts a session and polls until it opens, fails or the wait runs out; returns the last known state. */
export async function startSpawn(request: SpawnRequest): Promise<SpawnInfo> {
  const { folder, prompt, attachmentIds } = request;
  let info = await postJson<SpawnInfo>('/api/spawn', { folder, prompt, ...(attachmentIds.length ? { attachments: attachmentIds } : {}) });
  const deadline = Date.now() + WAIT_MS;
  while ((info.status === 'queued' || info.status === 'sent') && Date.now() < deadline) {
    await pause();
    info = await api<SpawnInfo>(`/api/spawn/${encodeURIComponent(info.id)}`);
  }
  return info;
}
