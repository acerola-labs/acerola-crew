// The dictation routes: turning speech into text for "New agent" and the message box.
import { tr } from '../../../shared/i18n.module';
import { AUDIO_BODY_MAX, type DictationService } from '../../dictation/dictation.module';
import { methodNotAllowed, readJson, runAsync, sendJson, submitErrorStatus } from './response.util';
import type { ApiContext } from './types.type';

/** /api/dictation: availability (GET) and a new dictation (POST). */
function handleRoot({ req, res, method, isRead }: ApiContext, dictation: DictationService): void {
  if (isRead) return sendJson(res, 200, { available: dictation.available() });
  if (method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  runAsync(res, async () => {
    const outcome = dictation.submit(await readJson(req, AUDIO_BODY_MAX));
    if ('dictation' in outcome) return sendJson(res, 201, outcome.dictation);
    sendJson(res, submitErrorStatus(outcome.error), { error: outcome.reason });
  });
}

/** /api/dictation/:id: the status of a dictation. */
function handleStatus({ res, path, isRead }: ApiContext, dictation: DictationService): void {
  if (!isRead) return methodNotAllowed(res, 'GET');
  const info = dictation.get(decodeURIComponent(path.slice('/api/dictation/'.length)));
  if (info) sendJson(res, 200, info);
  else sendJson(res, 404, { error: tr('ditado desconhecido') });
}

/**
 * /api/dictation and /api/dictation/*: dictation for "New agent" and the message box; the text becomes a request or a message,
 * which keep their own lock when sent.
 */
export function handleDictation(context: ApiContext): void {
  const { res, path, trusted, shared } = context;
  const dictation = shared.deps.dictation;
  if (!dictation) return sendJson(res, 403, { error: tr('ditado desligado') });
  if (!trusted) return sendJson(res, 403, { error: tr('o ditado só funciona pelo próprio computador (http://localhost)') });
  if (path === '/api/dictation') handleRoot(context, dictation);
  else handleStatus(context, dictation);
}
