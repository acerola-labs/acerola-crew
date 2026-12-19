// Calls the office store makes to the real server (everything but the live stream): permissions, project characters and the
// message box. Each function is one request; the mock-mode and replay rules stay in the store.
import type {
  AgentDetail,
  Activity,
  OutboxMessage,
  PermissionDecision,
  PermissionRequestInfo,
  SessionCommand,
} from '../../../../shared/types.type';
import type { AppearanceParts } from '../../../../shared/appearance/appearance.module';
import { tr } from '../../../../shared/i18n.module';
import { JSON_HEADERS, noConnectionMessage } from '../http-failure.util';

/** HTTP status of a successfully created resource. */
const HTTP_CREATED = 201;
const HTTP_NOT_FOUND = 404;

/** The JSON body of a response, or undefined when there is none (e.g. a guard's plain-text rejection). */
async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/** The `error` text of a JSON body, when it has one. */
function errorTextOf(body: unknown): string | undefined {
  const error = (body as { error?: unknown } | null | undefined)?.error;
  return typeof error === 'string' ? error : undefined;
}

/** POSTs JSON to the server. */
function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
}

/** The long history of an agent (GET /api/agents/:id), or null when the server has none. */
export async function fetchAgentHistory(agentId: string): Promise<Activity[] | null> {
  const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}`);
  if (!response.ok) return null;
  return ((await response.json()) as AgentDetail).history;
}

/** Switches the demonstration agents on or off on the server; returns whether the server accepted. */
export async function postDemoEnabled(enabled: boolean): Promise<boolean> {
  return (await postJson('/api/demo', { enabled })).ok;
}

/** One permission request with its arguments (GET /api/permissions/:id), or undefined when the server refuses. */
export async function fetchPermission(id: string): Promise<PermissionRequestInfo | undefined> {
  const response = await fetch(`/api/permissions/${encodeURIComponent(id)}`);
  if (!response.ok) return undefined;
  return (await response.json()) as PermissionRequestInfo;
}

/** Answers a permission request: undefined on success, or the server's error text (or a generic one). */
export async function postPermissionDecision(id: string, decision: PermissionDecision): Promise<string | undefined> {
  const response = await postJson(`/api/permissions/${encodeURIComponent(id)}/decision`, decision);
  if (response.ok) return undefined;
  return errorTextOf(await readJson(response)) ?? tr('Não foi possível responder (erro {0}).', [response.status]);
}

/** Saves (PUT) or deletes (DELETE) the project's character: undefined on success, or the error text. */
export async function requestCharacter(agentId: string, method: 'PUT' | 'DELETE', body: object): Promise<string | undefined> {
  let response: Response;
  try {
    response = await fetch(`/api/agents/${encodeURIComponent(agentId)}/character`, {
      method,
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
    });
  } catch {
    return noConnectionMessage();
  }
  if (response.ok) return undefined;
  return errorTextOf(await readJson(response)) ?? tr('Não foi possível salvar o personagem (erro {0}).', [response.status]);
}

/** What POST /api/messages needs. */
export interface MessageRequest {
  agentId: string;
  text: string;
  attachments: readonly string[];
}

/** Sends a message to an agent: the created message or the server's error. Throws without a connection. */
export async function postMessage(request: MessageRequest): Promise<{ message: OutboxMessage } | { error: string }> {
  const { agentId, text, attachments } = request;
  const response = await postJson('/api/messages', { agentId, text, ...(attachments.length ? { attachments } : {}) });
  const body = await readJson(response);
  if (response.status === HTTP_CREATED && body && typeof body === 'object') return { message: body as OutboxMessage };
  return { error: errorTextOf(body) ?? tr('erro {0}', [response.status]) };
}

/** The slash commands of the agent's session (GET /api/messages/commands/:id). Throws on failure. */
export async function fetchSessionCommands(agentId: string): Promise<SessionCommand[]> {
  const response = await fetch(`/api/messages/commands/${encodeURIComponent(agentId)}`);
  if (!response.ok) throw new Error(tr('erro {0}', [response.status]));
  const commands = ((await response.json()) as { commands?: unknown }).commands;
  return Array.isArray(commands) ? (commands as SessionCommand[]) : [];
}

/** What POST /api/messages/attachments needs: the file's name, type and base64 data. */
export interface AttachmentUpload {
  name: string;
  type: string;
  data: string;
}

/** Uploads an attachment for the next message: its id, or the reason it was refused. Throws without a connection. */
export async function postAttachment(upload: AttachmentUpload): Promise<{ id: string } | { error: string }> {
  const response = await postJson('/api/messages/attachments', upload);
  const body = await readJson(response);
  const id = (body as { id?: unknown } | undefined)?.id;
  if (response.status === HTTP_CREATED && typeof id === 'string') return { id };
  return { error: errorTextOf(body) ?? tr('erro {0}', [response.status]) };
}

/** Files of the agent's project matching `query` (GET /api/messages/files/:id). Throws on failure. */
export async function fetchProjectFiles(agentId: string, query: string): Promise<string[]> {
  const response = await fetch(`/api/messages/files/${encodeURIComponent(agentId)}?q=${encodeURIComponent(query)}`);
  if (!response.ok) throw new Error(tr('erro {0}', [response.status]));
  const files = ((await response.json()) as { files?: unknown }).files;
  return Array.isArray(files) ? files.filter((file): file is string => typeof file === 'string') : [];
}

/** Status of a message (GET /api/messages/:id); null when the server does not know it (404). Throws on other failures. */
export async function fetchMessageStatus(id: string): Promise<OutboxMessage | null> {
  const response = await fetch(`/api/messages/${encodeURIComponent(id)}`);
  if (response.status === HTTP_NOT_FOUND) return null;
  if (!response.ok) throw new Error(tr('erro {0}', [response.status]));
  return (await response.json()) as OutboxMessage;
}
