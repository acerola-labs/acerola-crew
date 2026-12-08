// An engine's icon, stored on the server (PUT/DELETE /api/engines/:id/icon; server/storage/engine-icons.ts). The PNG goes as
// JSON {data: base64}: the server only accepts writes with a JSON Content-Type (CSRF barrier: server/http/guard.ts).
import { tr } from '../../../shared/i18n.module';
import type { Provider } from '../../../shared/types.type';
import { failureMessage, JSON_HEADERS, noConnectionMessage } from './http-failure.util';

/** Largest icon accepted (the server checks again). */
export const ENGINE_ICON_MAX_BYTES = 256 * 1024;

/** Bytes per `String.fromCharCode` call: spreading a whole large file at once overflows the call stack. */
const BASE64_CHUNK_BYTES = 0x8000;

/** Base64 of bytes, in chunks (a single `String.fromCharCode(...bytes)` overflows the stack on large files). */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_BYTES) out += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK_BYTES));
  return btoa(out);
}

/** Sends the PNG as the engine's icon: undefined on success, or the message about what went wrong. */
export async function uploadEngineIcon(id: Provider, file: Blob): Promise<string | undefined> {
  if (file.size > ENGINE_ICON_MAX_BYTES) return tr('imagem grande demais (máximo {0} KB)', [Math.floor(ENGINE_ICON_MAX_BYTES / 1024)]);
  let response: Response;
  try {
    response = await fetch(`/api/engines/${encodeURIComponent(id)}/icon`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ data: toBase64(new Uint8Array(await file.arrayBuffer())) }),
    });
  } catch {
    return noConnectionMessage();
  }
  return response.ok ? undefined : failureMessage(response);
}

/** Goes back to the factory icon: undefined on success, or the message about what went wrong. */
export async function removeEngineIcon(id: Provider): Promise<string | undefined> {
  let response: Response;
  try {
    response = await fetch(`/api/engines/${encodeURIComponent(id)}/icon`, { method: 'DELETE', headers: JSON_HEADERS, body: '{}' });
  } catch {
    return noConnectionMessage();
  }
  return response.ok ? undefined : failureMessage(response);
}
