// The delivery routes: the list of what the agents delivered and the files that came with it. Deliveries show the whole answer
// and the agent's files, so the same lock as the terminal.
import { tr } from '../../../shared/i18n.module';
import type { DeliveryIndex } from '../../deliveries/deliveries.module';
import { fail, methodNotAllowed, sendFile, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** GET /api/deliveries/file/:id: an attachment, from the capture itself or from the host's file helper. */
function handleAttachmentFile({ res, path, shared }: ApiContext, deliveries: DeliveryIndex): void {
  const att = deliveries.attachment(decodeURIComponent(path.slice('/api/deliveries/file/'.length)));
  if (!att) return sendJson(res, 404, { error: tr('anexo desconhecido: atualize a lista de entregas') });
  if (att.kind === 'capture') return sendFile(res, att.data, att.type, att.name);
  if (!shared.deps.files) return sendJson(res, 404, { error: tr('arquivos desligados') });
  shared.deps.files.get(att.path).then(
    (result) => ('data' in result ? sendFile(res, result.data, att.type, att.name) : sendJson(res, result.status, { error: result.error })),
    (err) => fail(res, err),
  );
}

/** /api/deliveries and /api/deliveries/*: the list and the attachments. */
export function handleDeliveries(context: ApiContext): void {
  const { res, path, isRead, trusted, shared } = context;
  const deliveries = shared.deps.deliveries;
  if (!deliveries) return sendJson(res, 403, { error: tr('entregas desligadas (precisam do terminal: acesso local)') });
  if (!isRead) return methodNotAllowed(res, 'GET');
  if (!trusted) return sendJson(res, 403, { error: tr('as entregas só abrem pelo próprio computador (http://localhost)') });
  if (path === '/api/deliveries') {
    return void deliveries.list().then(
      (list) => sendJson(res, 200, { deliveries: list }),
      (err) => fail(res, err),
    );
  }
  if (path.startsWith('/api/deliveries/file/')) return handleAttachmentFile(context, deliveries);
  sendJson(res, 404, { error: tr('rota desconhecida') });
}
