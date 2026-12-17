// Background reads of the beginning of the transcripts: one at a time, in order, so a long session never competes with itself.
import { tr } from '../../../shared/i18n.module';
import { errMsg, log } from '../../log.module';
import { mergePrefix, scanPrefix } from '../transcript.util';
import type { PrefixRequest } from './prefix.type';

/** Runs the reads of the start of the transcripts in a chain (the failure of one only warns). */
export class PrefixQueue {
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;

  /** Queues the read of the start of a transcript; `done` receives what it found. */
  queue({ path, end, state, done, opts = {} }: PrefixRequest): void {
    const skip = new Set(state.firstMsgIds ?? []);
    this.chain = this.chain
      .then(async () => {
        if (this.stopped) return;
        const prefix = await scanPrefix(path, end, skip, opts);
        mergePrefix(state, prefix.state);
        done(prefix.signals, prefix.activities, prefix.shellEvents);
      })
      .catch((err) => log.warnOnce(`prefix:${path}`, tr('Não foi possível ler o início de um transcript ({0}).', [errMsg(err)])));
  }

  /** From now on the queued reads are skipped. */
  stop(): void {
    this.stopped = true;
  }

  /** Waits for the pending reads (tests). */
  idle(): Promise<void> {
    return this.chain;
  }
}
