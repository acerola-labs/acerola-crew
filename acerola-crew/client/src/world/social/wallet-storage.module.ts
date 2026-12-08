// Where the wallets live in the browser: localStorage under one key, read defensively (anything unreadable is dropped) and
// written as { v, wallets }. Without localStorage (tests, blocked private window) the wallets only live in memory.
import type { StorageLike, WalletEntry } from './wallet.type';

/** Key of the office economy in localStorage. */
export const STORAGE_KEY = 'crew.wallets.v1';
/** How many ledger lines a wallet keeps. */
export const LEDGER_MAX = 12;
/** Version written next to the wallets. */
const STORAGE_VERSION = 1;

/** localStorage, if it exists and works (a blocked or private window throws on access). */
export function browserStorage(): StorageLike | null {
  try {
    const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!storage) return null;
    storage.getItem(STORAGE_KEY);
    return storage;
  } catch {
    return null;
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

/** A saved wallet with every field checked (null when it has no usable balance). */
function sanitizeWallet(id: string, saved: Partial<WalletEntry> | null): WalletEntry | null {
  if (!saved || typeof saved.coins !== 'number' || !Number.isFinite(saved.coins)) return null;
  return {
    name: typeof saved.name === 'string' ? saved.name : id,
    coins: Math.max(0, Math.floor(saved.coins)),
    earned: numberOr(saved.earned, saved.coins),
    wins: numberOr(saved.wins, 0),
    losses: numberOr(saved.losses, 0),
    vs: saved.vs && typeof saved.vs === 'object' ? saved.vs : {},
    paid: Array.isArray(saved.paid) ? saved.paid.filter((task): task is string => typeof task === 'string') : [],
    ledger: Array.isArray(saved.ledger) ? saved.ledger.slice(0, LEDGER_MAX) : [],
    createdAt: numberOr(saved.createdAt, 0),
    seenAt: numberOr(saved.seenAt, 0),
  };
}

/** Reads the saved wallets into `into` (an unreadable save is ignored: it starts from zero). */
export function loadWallets(storage: StorageLike | null, into: Map<string, WalletEntry>): void {
  if (!storage) return;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as { v?: number; wallets?: Record<string, Partial<WalletEntry>> };
    for (const [id, wallet] of Object.entries(saved.wallets ?? {})) {
      const clean = sanitizeWallet(id, wallet);
      if (clean) into.set(id, clean);
    }
  } catch {
    // unreadable: starts from zero
  }
}

/** Writes the wallets (a full or blocked storage is ignored: it carries on in memory only). */
export function saveWallets(storage: StorageLike | null, wallets: ReadonlyMap<string, WalletEntry>): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ v: STORAGE_VERSION, wallets: Object.fromEntries(wallets) }));
  } catch {
    // quota full or blocked: carries on in memory only
  }
}
