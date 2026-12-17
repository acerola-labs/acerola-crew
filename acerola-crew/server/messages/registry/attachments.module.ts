// Attachments of a message: taking them out of the store and writing them on the session's computer.
import { truncate } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import { errMsg } from '../../log.module';
import { messageWithAttachments, type Attachment } from '../../spawn/attachments.module';
import type { MessageBook } from './book.module';
import type { CodexDelivery } from './codex-delivery.module';
import { isFinal } from './entry.util';
import { ERROR_MAX } from './limits.config';
import type { Entry, MessageRegistryOptions } from './types.type';

/** What preparing the attachments of a message needs. */
export interface PrepareContext {
  opts: MessageRegistryOptions;
  book: MessageBook;
  codex: CodexDelivery;
  now: () => number;
}

/** Takes the attachments out of the store; or the refusal telling why that is not possible. */
export function takeAttachments(opts: MessageRegistryOptions, ids: string[]): Attachment[] | { error: 'unavailable'; reason: string } {
  if (!ids.length) return [];
  const delivery = opts.attachments;
  if (!delivery) return { error: 'unavailable', reason: tr('anexos desligados') };
  const taken = delivery.store.take(ids);
  return 'error' in taken ? { error: 'unavailable', reason: taken.error } : taken;
}

/**
 * Writes the message's attachments on the session's computer and puts the paths at the end of the text; until then it stays in the queue
 * not going out. If it could not write: the message fails, with the reason. The demo one has no session: attachments are discarded.
 */
export function prepareAttachments(context: PrepareContext, entry: Entry, files: readonly Attachment[]): void {
  const { opts, book, codex, now } = context;
  const delivery = opts.attachments;
  const bytes = files.reduce((total, file) => total + file.data.length, 0);
  if (!delivery || entry.demo) return void delivery?.store.release(bytes);
  entry.preparing = true;
  delivery
    .write(entry.msg.id, files)
    .catch((err: unknown) => ({ error: errMsg(err) }))
    .then((result) => {
      delivery.store.release(bytes);
      delete entry.preparing;
      // While writing, the message may have failed (the agent left, the queue deadline passed).
      if (isFinal(entry)) return;
      if ('error' in result) return book.fail(entry, now(), tr('não deu para gravar os anexos: {0}', [truncate(result.error, ERROR_MAX)]));
      entry.text = messageWithAttachments(entry.text, result);
      if (entry.codex) codex.pump();
    });
}
