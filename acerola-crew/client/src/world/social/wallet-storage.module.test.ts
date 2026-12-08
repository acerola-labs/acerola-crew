// Reading and writing the saved wallets: what is kept, what is repaired and what is dropped.
import { describe, expect, it } from 'vitest';
import { LEDGER_MAX, loadWallets, saveWallets, STORAGE_KEY } from './wallet-storage.module';
import type { StorageLike, WalletEntry } from './wallet.type';

function memoryStorage(initial?: string): StorageLike {
  const data = new Map<string, string>(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

function load(raw: unknown): Map<string, WalletEntry> {
  const wallets = new Map<string, WalletEntry>();
  loadWallets(memoryStorage(JSON.stringify({ v: 1, wallets: raw })), wallets);
  return wallets;
}

describe('wallet storage', () => {
  it('repairs missing fields and floors the balance', () => {
    const wallet = load({ ana: { coins: 12.9 } }).get('ana')!;
    expect(wallet).toMatchObject({
      name: 'ana',
      coins: 12,
      earned: 12.9,
      wins: 0,
      losses: 0,
      vs: {},
      paid: [],
      ledger: [],
      createdAt: 0,
      seenAt: 0,
    });
  });

  it('drops entries without a usable balance', () => {
    const wallets = load({ a: { coins: 'x' }, b: null, c: { coins: Infinity }, d: { coins: -5 } });
    expect([...wallets.keys()]).toEqual(['d']);
    expect(wallets.get('d')!.coins).toBe(0);
  });

  it('keeps only the recent ledger lines and the string task keys', () => {
    const ledger = Array.from({ length: LEDGER_MAX + 5 }, (_, index) => ({ at: index, delta: 1, icon: 'x', text: 'y' }));
    const wallet = load({ ana: { coins: 1, ledger, paid: ['1|a', 7, '2|b'] } }).get('ana')!;
    expect(wallet.ledger).toHaveLength(LEDGER_MAX);
    expect(wallet.paid).toEqual(['1|a', '2|b']);
  });

  it('ignores an unreadable save and a missing storage', () => {
    const wallets = new Map<string, WalletEntry>();
    loadWallets(memoryStorage('{junk'), wallets);
    loadWallets(null, wallets);
    expect(wallets.size).toBe(0);
  });

  it('saves what it loads', () => {
    const storage = memoryStorage();
    const wallets = load({ ana: { coins: 5, name: 'Ana' } });
    saveWallets(storage, wallets);
    const again = new Map<string, WalletEntry>();
    loadWallets(storage, again);
    expect(again.get('ana')).toEqual(wallets.get('ana'));
  });
});
