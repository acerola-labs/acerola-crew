// Character styles saved by the user (GET/POST /api/styles, DELETE /api/styles/:id; server/model/styles.ts).
import type { AppearanceParts } from '../../../shared/appearance/appearance.module';
import { failureMessage, JSON_HEADERS, noConnectionMessage } from './http-failure.util';

/** A character style the user saved: look, seed and the chosen appearance parts. */
export interface SavedStyle {
  id: string;
  name: string;
  look: 'f' | 'm';
  seed: number;
  parts: AppearanceParts;
}

/** What is sent to save a new style (the server assigns the id). */
export type StyleBody = Omit<SavedStyle, 'id'>;

/** The saved styles, or the message about what went wrong. */
export async function listStyles(): Promise<SavedStyle[] | string> {
  let response: Response;
  try {
    response = await fetch('/api/styles');
  } catch {
    return noConnectionMessage();
  }
  if (!response.ok) return failureMessage(response);
  return ((await response.json()) as { styles: SavedStyle[] }).styles;
}

/** Saves a new style: returns the saved one, or the message about what went wrong. */
export async function saveStyle(body: StyleBody): Promise<SavedStyle | string> {
  let response: Response;
  try {
    response = await fetch('/api/styles', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  } catch {
    return noConnectionMessage();
  }
  return response.ok ? ((await response.json()) as SavedStyle) : failureMessage(response);
}

/** Deletes a style: undefined on success, or the message about what went wrong. */
export async function deleteStyle(id: string): Promise<string | undefined> {
  let response: Response;
  try {
    // The server needs a JSON Content-Type on every write, even without a useful body.
    response = await fetch(`/api/styles/${encodeURIComponent(id)}`, { method: 'DELETE', headers: JSON_HEADERS, body: '{}' });
  } catch {
    return noConnectionMessage();
  }
  return response.ok ? undefined : failureMessage(response);
}
