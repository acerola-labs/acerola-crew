// O ícone de uma engine, guardado no servidor (PUT/DELETE /api/engines/:id/icon; server/storage/engine-icons.ts). O PNG vai
// como JSON {data: base64}: o servidor só aceita escrita com Content-Type JSON (barreira contra CSRF: server/http/guard.ts).
import { tr } from '../../../shared/i18n';
import type { Provider } from '../../../shared/types';

/** Maior ícone aceito (o servidor confere de novo). */
export const ENGINE_ICON_MAX_BYTES = 256 * 1024;

async function failure(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data.error === 'string') return data.error;
  } catch {
    // sem corpo legível: cai na mensagem genérica
  }
  return tr('erro {0}', [res.status]);
}

/** Base64 de bytes, em pedaços (um `String.fromCharCode(...bytes)` de uma vez estoura a pilha em arquivos grandes). */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Envia o PNG como ícone da engine: undefined se deu certo, ou a mensagem do que deu errado. */
export async function uploadEngineIcon(id: Provider, file: Blob): Promise<string | undefined> {
  if (file.size > ENGINE_ICON_MAX_BYTES) return tr('imagem grande demais (máximo {0} KB)', [Math.floor(ENGINE_ICON_MAX_BYTES / 1024)]);
  let res: Response;
  try {
    res = await fetch(`/api/engines/${encodeURIComponent(id)}/icon`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: toBase64(new Uint8Array(await file.arrayBuffer())) }),
    });
  } catch {
    return tr('Sem conexão com o Crew.');
  }
  return res.ok ? undefined : failure(res);
}

/** Volta ao ícone de fábrica: undefined se deu certo, ou a mensagem do que deu errado. */
export async function removeEngineIcon(id: Provider): Promise<string | undefined> {
  let res: Response;
  try {
    res = await fetch(`/api/engines/${encodeURIComponent(id)}/icon`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  } catch {
    return tr('Sem conexão com o Crew.');
  }
  return res.ok ? undefined : failure(res);
}
