// Estilos de personagem salvos pelo usuário (GET/POST /api/styles, DELETE /api/styles/:id; server/model/styles.ts).
import type { AppearanceParts } from '../../../shared/appearance';
import { tr } from '../../../shared/i18n';

export interface SavedStyle {
  id: string;
  name: string;
  look: 'f' | 'm';
  seed: number;
  parts: AppearanceParts;
}

export type StyleBody = Omit<SavedStyle, 'id'>;

async function failure(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data.error === 'string') return data.error;
  } catch {
    // sem corpo legível: cai na mensagem genérica
  }
  return tr('erro {0}', [res.status]);
}

/** Os estilos salvos, ou a mensagem do que deu errado. */
export async function listStyles(): Promise<SavedStyle[] | string> {
  let res: Response;
  try {
    res = await fetch('/api/styles');
  } catch {
    return tr('Sem conexão com o Crew.');
  }
  if (!res.ok) return failure(res);
  return ((await res.json()) as { styles: SavedStyle[] }).styles;
}

/** Salva um estilo novo: devolve o salvo, ou a mensagem do que deu errado. */
export async function saveStyle(body: StyleBody): Promise<SavedStyle | string> {
  let res: Response;
  try {
    res = await fetch('/api/styles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return tr('Sem conexão com o Crew.');
  }
  return res.ok ? ((await res.json()) as SavedStyle) : failure(res);
}

/** Apaga um estilo: undefined se deu certo, ou a mensagem do que deu errado. */
export async function deleteStyle(id: string): Promise<string | undefined> {
  let res: Response;
  try {
    // O servidor só aceita escrita com Content-Type JSON (barreira contra CSRF: server/http/guard.ts), mesmo sem corpo útil.
    res = await fetch(`/api/styles/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  } catch {
    return tr('Sem conexão com o Crew.');
  }
  return res.ok ? undefined : failure(res);
}
