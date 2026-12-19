// Connects the pure decision (quota-alert.module.ts) to the interface: guards, storage and delivery of the notices.
// No DOM: the storage and `push` are injected (testable in node).
import type { Notice } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { safeLocalStorage } from './prefs.module';
import { evaluateQuota, QUOTA_KEY, sanitizeQuotaState, type QuotaLast, type QuotaState } from './quota-alert.module';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Warns when a usage window of an account crosses 80% and 95%, once per cycle (in this browser). */
export class QuotaToaster implements UiComponent {
  /** Last valid percentage seen by this page, per account and window. */
  private last: QuotaLast = {};
  /** State of the cycles when there is no usable `localStorage`. */
  private memory: QuotaState = {};

  constructor(
    private ctx: Pick<UiContext, 'store' | 'prefs' | 'now'>,
    private push: (notice: Notice) => void,
    private storage: StorageLike | null = safeLocalStorage(),
  ) {}

  /** Evaluates the accounts of the current snapshot and pushes the notices that are due. */
  render(): void {
    const { store, prefs } = this.ctx;
    // Option off: no state, and turning it back on starts a fresh baseline (QUOTA-19).
    if (!prefs.quotaAlerts) {
      this.last = {};
      return;
    }
    // Without a real server (including ?mock=1) or in the timelapse, the numbers do not count as current (QUOTA-14, QUOTA-15).
    if (store.connection !== 'open' || store.replaying) return;
    const snap = store.snapshot;
    if (!snap) return;
    const result = evaluateQuota({
      accounts: snap.accounts,
      now: this.ctx.now(),
      hidden: prefs.hiddenAccounts,
      state: this.read(),
      last: this.last,
    });
    this.last = result.last;
    // Write before pushing: another tab that reads right now already sees the notice as data.
    if (result.changed) this.write(result.state);
    for (const notice of result.notices) this.push(notice);
  }

  /** The stored state of the cycles, or what this page remembers when the storage is blocked or corrupted. */
  private read(): QuotaState {
    if (!this.storage) return this.memory;
    try {
      const raw = this.storage.getItem(QUOTA_KEY);
      return raw ? sanitizeQuotaState(JSON.parse(raw)) : {};
    } catch {
      // Storage blocked or corrupted JSON: carry on with what this page remembers.
      return this.memory;
    }
  }

  /** Remembers the state in memory and tries to store it. */
  private write(state: QuotaState): void {
    this.memory = state;
    try {
      this.storage?.setItem(QUOTA_KEY, JSON.stringify(state));
    } catch {
      // Full or blocked: it only holds for this page.
    }
  }
}
