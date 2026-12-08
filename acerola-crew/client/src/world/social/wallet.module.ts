// Wallets of the characters (fictional coins). Whoever arrives at the office starts with a balance, earns more for every finished
// task and wins or loses in bets against colleagues.
//
// It lives in the browser (localStorage), per agent: each browser has its own economy (the bets are drawn in the local simulation).
// Without localStorage (tests, blocked private window) it only lives in memory.
import { tr } from '../../../../shared/i18n.module';
import { LEDGER_MAX, loadWallets, saveWallets } from './wallet-storage.module';
import type { LedgerEntry, StorageLike, WalletAgent, WalletEntry } from './wallet.type';

export { browserStorage } from './wallet-storage.module';
export type { LedgerEntry, StorageLike, WalletAgent, WalletEntry } from './wallet.type';

/** Balance of whoever arrives at the office. */
export const START_COINS: Readonly<Record<'main' | 'sub', number>> = { main: 100, sub: 30 };
/** A finished item of the task list. */
export const TASK_REWARD = 10;
/** A subagent delivered its result to the agent that called it (its task). */
export const DELIVERY_REWARD = 15;
/** A user request was fulfilled (end of turn). */
export const TURN_REWARD = 5;

const PAID_MAX = 300;
/** Wallets of agents that have not shown up for longer than this are forgotten. */
const FORGET_MS = 3 * 24 * 3_600_000;
const MAX_WALLETS = 400;
/** How often a wallet that is already known is marked as seen again. */
const SEEN_REFRESH_MS = 60_000;

function taskKey(task: { id: string; title: string }): string {
  return `${task.id}|${task.title}`;
}

/** The wallets of every agent, with their saving and forgetting. */
export class Wallets {
  private map = new Map<string, WalletEntry>();
  /** Whether something changed since the last save. */
  private dirty = false;

  constructor(private readonly storage: StorageLike | null) {
    loadWallets(storage, this.map);
  }

  /** The wallet of an agent, if it has one. */
  get(id: string): WalletEntry | undefined {
    return this.map.get(id);
  }

  /** The balance of an agent (0 without a wallet). */
  coins(id: string): number {
    return this.map.get(id)?.coins ?? 0;
  }

  /**
   * Makes sure the agent has a wallet. The first time: starting balance, and the tasks that were already finished are paid
   * silently (whoever worked before the page opened does not lose what they did).
   */
  ensure(agent: WalletAgent, now: number): { entry: WalletEntry; created: boolean } {
    const known = this.map.get(agent.id);
    if (known) return { entry: this.refresh(known, agent, now), created: false };
    return { entry: this.open(agent, now), created: true };
  }

  /** Keeps the name current and marks the wallet as seen (at most once a minute). */
  private refresh(wallet: WalletEntry, agent: WalletAgent, now: number): WalletEntry {
    if (wallet.name !== agent.name) wallet.name = agent.name;
    if (now - wallet.seenAt > SEEN_REFRESH_MS) {
      wallet.seenAt = now;
      this.touch();
    }
    return wallet;
  }

  /** First wallet of an agent: starting balance plus the tasks it had already finished. */
  private open(agent: WalletAgent, now: number): WalletEntry {
    const start = START_COINS[agent.kind] ?? START_COINS.main;
    const wallet: WalletEntry = {
      name: agent.name,
      coins: start,
      earned: start,
      wins: 0,
      losses: 0,
      vs: {},
      paid: [],
      ledger: [],
      createdAt: now,
      seenAt: now,
    };
    this.map.set(agent.id, wallet);
    this.log(wallet, { at: now, delta: start, icon: '🏢', text: tr('Chegou ao escritório') });
    this.payFinishedBeforeArrival(wallet, agent, now);
    this.touch();
    return wallet;
  }

  private payFinishedBeforeArrival(wallet: WalletEntry, agent: WalletAgent, now: number): void {
    const done = agent.tasks.filter((task) => task.status === 'completed');
    if (!done.length) return;
    for (const task of done) wallet.paid.push(taskKey(task));
    const total = done.length * TASK_REWARD;
    wallet.coins += total;
    wallet.earned += total;
    this.log(wallet, {
      at: now,
      delta: total,
      icon: '✅',
      text: done.length === 1 ? tr('1 tarefa já concluída') : tr('{0} tarefas já concluídas', [done.length]),
    });
  }

  /** Pays the finished tasks that have not been paid yet. Returns how much it paid now. */
  payTasks(agent: WalletAgent, now: number): number {
    const wallet = this.map.get(agent.id);
    if (!wallet) return 0;
    let total = 0;
    for (const task of agent.tasks) if (task.status === 'completed' && this.payTask(wallet, task, now)) total += TASK_REWARD;
    if (total) this.touch();
    return total;
  }

  /** Pays one finished task unless it was paid before. Returns whether it paid. */
  private payTask(wallet: WalletEntry, task: { id: string; title: string }, now: number): boolean {
    const key = taskKey(task);
    if (wallet.paid.includes(key)) return false;
    wallet.paid.push(key);
    if (wallet.paid.length > PAID_MAX) wallet.paid.splice(0, wallet.paid.length - PAID_MAX);
    wallet.coins += TASK_REWARD;
    wallet.earned += TASK_REWARD;
    this.log(wallet, { at: now, delta: TASK_REWARD, icon: '✅', text: tr('Tarefa concluída: {0}', [task.title]) });
    return true;
  }

  /** Credit for work (request fulfilled, subagent delivery). */
  // quality-allow: positional signature is public API (tests and the debug panel call it that way)
  credit(id: string, amount: number, icon: string, text: string, now: number): number {
    const wallet = this.map.get(id);
    if (!wallet || amount <= 0) return 0;
    wallet.coins += amount;
    wallet.earned += amount;
    this.log(wallet, { at: now, delta: amount, icon, text });
    this.touch();
    return amount;
  }

  /**
   * Pays a bet: takes up to `amount` from the loser (never leaves it negative) and gives it to the winner.
   * Returns the amount that really changed hands.
   */
  // quality-allow: positional signature is public API (tests call it that way)
  transfer(fromId: string, toId: string, amount: number, icon: string, what: string, now: number): number {
    const from = this.map.get(fromId);
    const receiver = this.map.get(toId);
    if (!from || !receiver || fromId === toId) return 0;
    const moved = Math.max(0, Math.min(Math.floor(amount), from.coins));
    if (!moved) return 0;
    from.coins -= moved;
    receiver.coins += moved;
    this.log(from, { at: now, delta: -moved, icon, text: tr('Perdeu {0} para {1}', [what, receiver.name]) });
    this.log(receiver, { at: now, delta: moved, icon, text: tr('Ganhou {0} de {1}', [what, from.name]) });
    this.touch();
    return moved;
  }

  /** Score of a match/bet (it counts even without money at stake). */
  recordMatch(winnerId: string, loserId: string): void {
    const winner = this.map.get(winnerId);
    const loser = this.map.get(loserId);
    if (!winner || !loser) return;
    winner.wins++;
    loser.losses++;
    (winner.vs[loserId] ??= [0, 0])[0]++;
    (loser.vs[winnerId] ??= [0, 0])[1]++;
    this.touch();
  }

  /** Saves in the browser what changed (called at low frequency). */
  save(now: number): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.prune(now);
    saveWallets(this.storage, this.map);
  }

  /** Forgets the wallets of whoever has not shown up for days (and caps the total). */
  prune(now: number): void {
    const entries = [...this.map];
    for (const [id, wallet] of entries) if (now - wallet.seenAt > FORGET_MS) this.map.delete(id);
    const left = entries.filter(([id]) => this.map.has(id));
    if (left.length <= MAX_WALLETS) return;
    const oldest = left.sort((first, second) => first[1].seenAt - second[1].seenAt);
    for (const [id] of oldest.slice(0, left.length - MAX_WALLETS)) this.map.delete(id);
  }

  private touch(): void {
    this.dirty = true;
  }

  private log(wallet: WalletEntry, entry: LedgerEntry): void {
    wallet.ledger.unshift(entry);
    if (wallet.ledger.length > LEDGER_MAX) wallet.ledger.length = LEDGER_MAX;
  }
}
