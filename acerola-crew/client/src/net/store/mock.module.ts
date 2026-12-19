// The ?mock=1 mode: a local simulator stands in for the server (snapshots, feed, notices, permission answers and message delivery).
import type { AgentInfo, FeedItem, Notice, OfficeSnapshot, OutboxMessage, PermissionDecision } from '../../../../shared/types.type';
import { DemoSimulator } from '../../../../shared/demo/simulator/simulator.module';
import { tr } from '../../../../shared/i18n.module';

/** How often the simulator advances (ms). */
const MOCK_TICK_MS = 250;
/** Delay before the simulator "delivers" a message (ms). */
const MOCK_DELIVERY_MS = 1_000;
/** Largest simulation speed accepted from the query string. */
const MAX_MOCK_SPEED = 50;
/** Largest number of simulated sessions accepted from the query string. */
const MAX_MOCK_SESSIONS = 40;
const DEFAULT_MOCK_SESSIONS = 4;

/** Simulator options as the page's query string describes them. */
export interface MockOptions {
  speed: number;
  sessions: number;
  seed?: number;
  codexNoQuota?: boolean;
}

/** A finite number from a query-string parameter, or null when missing, blank or not a number. */
function numberParam(params: URLSearchParams, name: string): number | null {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Simulator options from the query string (?speed=2&sessions=6). `sessions=0` is valid: an empty office. For screenshots:
 * `seed=N` repeats the same office and `noquota=1` leaves the Codex account "out of quota".
 */
export function mockOptionsFrom(search: string): MockOptions {
  const params = new URLSearchParams(search);
  const speed = numberParam(params, 'speed');
  const sessions = numberParam(params, 'sessions');
  const seed = numberParam(params, 'seed');
  return {
    speed: speed !== null && speed > 0 ? Math.min(speed, MAX_MOCK_SPEED) : 1,
    sessions: sessions !== null && sessions >= 0 ? Math.min(Math.floor(sessions), MAX_MOCK_SESSIONS) : DEFAULT_MOCK_SESSIONS,
    ...(seed !== null && seed >= 0 ? { seed: Math.floor(seed) } : {}),
    ...(params.get('noquota') === '1' ? { codexNoQuota: true } : {}),
  };
}

/** Where the simulator delivers what happens. */
export interface MockSinks {
  snapshot(snapshot: OfficeSnapshot): void;
  feed(items: FeedItem[]): void;
  notice(notice: Notice): void;
}

/** The simulated backend of the ?mock=1 mode. */
export class MockOffice {
  private simulator: DemoSimulator | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Messages sent in mock mode (the simulator delivers them after about a second). */
  private readonly outbox = new Map<string, OutboxMessage>();
  private sequence = 0;

  /** Is the simulator ticking? */
  get running(): boolean {
    return this.timer !== null;
  }

  /** Starts the simulator: publishes the first snapshot and then ticks. */
  start(search: string, sinks: MockSinks): void {
    const simulator = new DemoSimulator(mockOptionsFrom(search));
    this.simulator = simulator;
    sinks.snapshot(simulator.snapshot());
    this.timer = setInterval(() => {
      const now = Date.now();
      const result = simulator.tick(now);
      if (result.changed) sinks.snapshot(simulator.snapshot(now));
      sinks.feed(result.feed);
      result.notices.forEach((notice) => sinks.notice(notice));
    }, MOCK_TICK_MS);
  }

  /** Stops ticking (the simulator itself is kept). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Answers a fictitious permission request; returns the new snapshot, or null if it had already been answered. */
  decidePermission(id: string, decision: PermissionDecision): OfficeSnapshot | null {
    return this.simulator?.decidePermission(id, decision) ? this.simulator.snapshot() : null;
  }

  /** A fresh number for ids of fictitious messages and attachments. */
  nextSequence(): number {
    return ++this.sequence;
  }

  /** Queues a fictitious message for `agent`: the created message, or the reason it was refused. */
  send(
    agent: AgentInfo | undefined,
    text: string,
    onDelivered: (snapshot: OfficeSnapshot) => void,
  ): { message: OutboxMessage } | { error: string } {
    if (!agent) return { error: tr('agente desconhecido: ele já saiu do escritório?') };
    if (!agent.canMessage || agent.kind !== 'main' || agent.status === 'offline')
      return { error: tr('este agente não recebe mensagens agora') };
    const now = Date.now();
    const message: OutboxMessage = {
      id: `mock-${now.toString(36)}-${++this.sequence}`,
      agentId: agent.id,
      status: 'queued',
      createdAt: now,
      updatedAt: now,
    };
    this.outbox.set(message.id, message);
    setTimeout(() => this.deliver(message, text, onDelivered), MOCK_DELIVERY_MS);
    return { message: { ...message } };
  }

  /** Status of a fictitious message, or null when unknown. */
  status(id: string): OutboxMessage | null {
    const message = this.outbox.get(id);
    return message ? { ...message } : null;
  }

  private deliver(message: OutboxMessage, text: string, onDelivered: (snapshot: OfficeSnapshot) => void): void {
    const simulator = this.simulator;
    const delivered = !!simulator?.receiveMessage(message.agentId, text);
    Object.assign(
      message,
      { status: delivered ? 'delivered' : 'failed', updatedAt: Date.now() },
      delivered ? {} : { error: tr('o agente saiu do escritório') },
    );
    if (delivered && simulator) onDelivered(simulator.snapshot());
  }
}
