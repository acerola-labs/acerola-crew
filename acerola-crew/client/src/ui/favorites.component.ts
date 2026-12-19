// Favorite sessions: browser storage, shared by the History popover and the drawer (agent and room star). The pure model
// lives in favorites-model.module.ts. Whoever draws subscribes to changes with favorites.subscribe; another tab
// announces through the `storage` event.
import type { RecentSession } from '../../../shared/types.type';
import { parseFavorites, sessionKey, toggleFavorite } from './favorites-model.module';

export { agentSession, MAX_FAVORITES, parseFavorites, sessionKey, splitFavorites, toggleFavorite } from './favorites-model.module';

/** localStorage key of the saved favorite snapshots. */
export const FAVORITES_KEY = 'crew.history.favorites';

/** The part of Storage the favorites need. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Favorite snapshots persisted in a storage, with change subscriptions. */
export class FavoritesStore {
  private list: RecentSession[] | undefined;
  private listeners = new Set<() => void>();
  private watching = false;

  constructor(private storage: () => StorageLike | undefined) {}

  /** Saved snapshots (loaded from storage on first read). */
  all(): readonly RecentSession[] {
    return (this.list ??= this.load());
  }

  /** Whether the session with this key is a favorite. */
  has(key: string): boolean {
    return this.all().some((favorite) => sessionKey(favorite) === key);
  }

  /** Toggles the session and notifies the subscribers. */
  toggle(session: RecentSession): void {
    this.list = toggleFavorite(this.all(), session);
    this.save();
    this.notify();
  }

  /** Saves the list updated by the server merge (new snapshots); does not notify: the caller is already drawing. */
  replace(list: RecentSession[]): void {
    this.list = list;
    this.save();
  }

  /** Subscribes to changes (a toggle here or in another tab); returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.watch();
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private watch(): void {
    if (this.watching || typeof window === 'undefined') return;
    this.watching = true;
    window.addEventListener('storage', (event) => {
      if (event.key !== FAVORITES_KEY && event.key !== null) return;
      this.list = this.load();
      this.notify();
    });
  }

  private load(): RecentSession[] {
    try {
      return parseFavorites(JSON.parse(this.storage()?.getItem(FAVORITES_KEY) ?? '[]'));
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      this.storage()?.setItem(FAVORITES_KEY, JSON.stringify(this.list ?? []));
    } catch {
      // No storage: favorites last only until the page reloads.
    }
  }
}

/** The browser's favorites. */
export const favorites = new FavoritesStore(() => (typeof localStorage === 'undefined' ? undefined : localStorage));
