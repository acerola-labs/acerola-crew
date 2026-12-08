// Shapes of the character wallets: the saved entry, its ledger lines, the agent data the wallet reads and the storage it writes to.

/** One line of a wallet ledger. */
export interface LedgerEntry {
  at: number;
  delta: number;
  icon: string;
  text: string;
}

/** The wallet of one agent. */
export interface WalletEntry {
  name: string;
  coins: number;
  /** Total earned by working (starting balance, tasks, deliveries, requests). */
  earned: number;
  wins: number;
  losses: number;
  /** Record against each opponent (id): [wins, losses]. */
  vs: Record<string, [number, number]>;
  /** Tasks already paid ("id|title"). */
  paid: string[];
  /** Ledger: the most recent movements first. */
  ledger: LedgerEntry[];
  createdAt: number;
  seenAt: number;
}

/** The minimum of AgentInfo that the wallet uses. */
export interface WalletAgent {
  id: string;
  name: string;
  kind: 'main' | 'sub';
  tasks: readonly { id: string; title: string; status: string }[];
}

/** The part of localStorage the wallets need (so tests can pass an in-memory one). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}
