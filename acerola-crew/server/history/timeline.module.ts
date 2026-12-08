// Gravador da linha do tempo do escritório (timelapse). Grava, por um TimelineStorage (Postgres: history.timeline_frames),
// um keyframe a cada ~5 min e na virada do dia (dia local; formato em shared/timeline.ts) e, a cada snapshot novo do
// Office em que algo que o player desenha mudou, um delta (no máximo um por segundo). Guarda só os resumos que o
// /api/snapshot já expõe (atividades mascaradas): nada de transcript.
//
// Limites: passou de ~20 MB no dia, grava menos (delta a cada 15 s, keyframe a cada 15 min); passou de ~30 MB, para até a
// virada do dia. Retenção: os últimos 7 dias (os mais antigos são apagados). Os registros saem em lotes, na ordem, e o
// player lê o dia como linhas JSON (NDJSON).
// Falha do armazenamento nunca derruba o servidor: o gravador avisa no log uma vez, espera 1 min e tenta de novo (com um
// keyframe, já que os deltas do intervalo se perderam).
import type { OfficeSnapshot } from '../../shared/types.type';
import { compactSnapshot, dayKey, diffFrames, isDemoId, keyframeOf, shiftDay, type TimelineFrame, type TimelineRecord } from '../../shared/timeline.module';
import { errMsg, log } from '../log.module';

export const KEYFRAME_MS = 5 * 60_000;
export const THROTTLE_MS = 1_000;
/** Acima disto (bytes no dia), grava com menos frequência. */
export const SOFT_LIMIT_BYTES = 20 * 1024 * 1024;
/** Acima disto, para de gravar até a virada do dia. */
export const HARD_LIMIT_BYTES = 30 * 1024 * 1024;
export const SLOW_THROTTLE_MS = 15_000;
export const SLOW_KEYFRAME_MS = 15 * 60_000;
export const RETENTION_DAYS = 7;
export const RETRY_MS = 60_000;
const TICK_MS = 500;

/** One record, with what the storage needs to index it. */
export interface TimelineRow {
  /** AAAA-MM-DD (local day of the server). */
  day: string;
  at: number;
  record: TimelineRecord;
  /** Size of the record as a JSON line, newline included. */
  bytes: number;
}

export interface TimelineDayInfo {
  /** AAAA-MM-DD. */
  day: string;
  bytes: number;
  /** Horário do primeiro e do último registro (epoch ms). */
  from: number;
  to: number;
}

/** Where the records live. Records of a day are read back in the order they were appended. */
export interface TimelineStorage {
  append(rows: TimelineRow[]): Promise<void>;
  /** Bytes stored for the day (0 = nothing recorded). */
  dayBytes(day: string): Promise<number>;
  /** Deletes the days before `day` (AAAA-MM-DD). */
  pruneBefore(day: string): Promise<void>;
  /** Days with records, most recent first. */
  days(): Promise<TimelineDayInfo[]>;
  /** The records of a day as JSON lines (each one ends with a newline), in order. */
  lines(day: string): AsyncIterable<string>;
}

/** Storage that lives only in this process (tests). */
export class MemoryTimelineStorage implements TimelineStorage {
  readonly rows: TimelineRow[] = [];

  async append(rows: TimelineRow[]): Promise<void> {
    this.rows.push(...rows);
  }

  async dayBytes(day: string): Promise<number> {
    return this.rows.filter((r) => r.day === day).reduce((n, r) => n + r.bytes, 0);
  }

  async pruneBefore(day: string): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i].day < day) this.rows.splice(i, 1);
  }

  async days(): Promise<TimelineDayInfo[]> {
    const out = new Map<string, TimelineDayInfo>();
    for (const r of this.rows) {
      const d = out.get(r.day);
      if (d) {
        d.bytes += r.bytes;
        d.from = Math.min(d.from, r.at);
        d.to = Math.max(d.to, r.at);
      } else out.set(r.day, { day: r.day, bytes: r.bytes, from: r.at, to: r.at });
    }
    return [...out.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }

  async *lines(day: string): AsyncIterable<string> {
    for (const r of this.rows) if (r.day === day) yield `${JSON.stringify(r.record)}\n`;
  }

  /** The records of a day, for tests. */
  records(day: string): TimelineRecord[] {
    return this.rows.filter((r) => r.day === day).map((r) => r.record);
  }
}

export interface TimelineRecorderOptions {
  storage: TimelineStorage;
  now?: () => number;
  /** Quem é do modo demonstração (gravado com `demo: true`). Padrão: id com prefixo "demo:". */
  isDemo?: (id: string) => boolean;
  keyframeMs?: number;
  throttleMs?: number;
  softBytes?: number;
  hardBytes?: number;
  slowThrottleMs?: number;
  slowKeyframeMs?: number;
  /** Dias guardados (contando hoje); 0 ou Infinity = nunca apaga. */
  retentionDays?: number;
  retryMs?: number;
}

export class TimelineRecorder {
  private readonly storage: TimelineStorage;
  private readonly now: () => number;
  private readonly isDemo: (id: string) => boolean;
  private readonly keyframeMs: number;
  private readonly throttleMs: number;
  private readonly softBytes: number;
  private readonly hardBytes: number;
  private readonly slowThrottleMs: number;
  private readonly slowKeyframeMs: number;
  private readonly retentionDays: number;
  private readonly retryMs: number;

  /** Último estado recebido. */
  private latest: TimelineFrame | null = null;
  /** Estado que o que foi gravado reconstrói até o último registro. */
  private written: TimelineFrame | null = null;
  private day: string | null = null;
  private bytes = 0;
  /** O que o armazenamento já tinha do dia em que o servidor subiu (ver `init`). */
  private initial: { day: string; bytes: number } | null = null;
  private lastKeyAt = 0;
  private lastDeltaAt = 0;
  private pending = false;
  private needKeyframe = true;
  private booted = false;
  /** O dia chegou ao limite: nada mais até a virada. */
  private limited = false;
  private failedAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Registros ainda não enviados ao armazenamento. */
  private buffer: TimelineRow[] = [];
  /** Uma operação de armazenamento por vez, na ordem em que foram pedidas. */
  private queue: Promise<void> = Promise.resolve();

  constructor(opts: TimelineRecorderOptions) {
    this.storage = opts.storage;
    this.now = opts.now ?? Date.now;
    this.isDemo = opts.isDemo ?? isDemoId;
    this.keyframeMs = opts.keyframeMs ?? KEYFRAME_MS;
    this.throttleMs = opts.throttleMs ?? THROTTLE_MS;
    this.softBytes = opts.softBytes ?? SOFT_LIMIT_BYTES;
    this.hardBytes = opts.hardBytes ?? HARD_LIMIT_BYTES;
    this.slowThrottleMs = opts.slowThrottleMs ?? SLOW_THROTTLE_MS;
    this.slowKeyframeMs = opts.slowKeyframeMs ?? SLOW_KEYFRAME_MS;
    this.retentionDays = opts.retentionDays ?? RETENTION_DAYS;
    this.retryMs = opts.retryMs ?? RETRY_MS;
  }

  /**
   * Antes de gravar: lê o tamanho do dia de hoje (servidor reiniciado no meio do dia continua de onde parou, e depois do
   * limite duro continua parado até a virada). Sem isto o dia começa em zero.
   */
  async init(): Promise<void> {
    const day = dayKey(this.now());
    try {
      this.initial = { day, bytes: await this.storage.dayBytes(day) };
    } catch (err) {
      log.warnOnce('timeline-init', `could not read the size of today's timeline (${errMsg(err)}); counting from zero.`);
    }
  }

  /** Relógio interno: deltas pendentes (throttle), keyframes periódicos e virada do dia. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  /** Para o relógio e marca o fim no dia (o player mostra "sem dados" depois disso). Espere antes de fechar o banco. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const now = this.now();
    if (this.written && !this.limited && this.day === dayKey(now) && this.failedAt === null) {
      if (this.pending) this.writeDelta(now);
      this.append({ t: 'end', at: now });
    }
    await this.flush();
  }

  /** Snapshot novo do Office (o hub chama a cada commit com mudança). */
  ingest(snap: OfficeSnapshot): void {
    try {
      this.latest = compactSnapshot(snap, this.isDemo);
      this.pending = true;
    } catch (err) {
      log.warnOnce(`timeline-ingest:${errMsg(err)}`, `snapshot ignored by the timeline: ${errMsg(err)}`);
      return;
    }
    this.tick();
  }

  tick(): void {
    try {
      this.pump();
      this.send();
    } catch (err) {
      log.warnOnce(`timeline-tick:${errMsg(err)}`, `timeline recorder failed: ${errMsg(err)}`);
    }
  }

  /** Resolve quando tudo o que foi gravado até aqui chegou ao armazenamento (testes, encerramento). */
  flush(): Promise<void> {
    this.send(true);
    return this.queue;
  }

  /** Para os testes e o /api/health. */
  get state(): { day: string | null; bytes: number; limited: boolean; failing: boolean; slow: boolean } {
    return { day: this.day, bytes: this.bytes, limited: this.limited, failing: this.failedAt !== null, slow: this.bytes >= this.softBytes };
  }

  // ---------------------------------------------------------------- internos

  private pump(): void {
    if (!this.latest) return;
    const now = this.now();
    if (this.failedAt !== null && now - this.failedAt < this.retryMs) return;
    const day = dayKey(now);
    if (day !== this.day) this.openDay(day);
    if (this.limited) return;
    if (this.bytes >= this.hardBytes) return this.hitLimit(now);
    const slow = this.bytes >= this.softBytes;
    const every = slow ? this.slowKeyframeMs : this.keyframeMs;
    if (this.needKeyframe || !this.written || now - this.lastKeyAt >= every) {
      this.writeKeyframe(now, every);
      return;
    }
    if (this.pending && now - this.lastDeltaAt >= (slow ? this.slowThrottleMs : this.throttleMs)) this.writeDelta(now);
  }

  private openDay(day: string): void {
    this.day = day;
    this.written = null;
    this.needKeyframe = true;
    this.bytes = this.initial?.day === day ? this.initial.bytes : 0;
    // Servidor reiniciado depois do limite: continua parado até a virada (o 'end' já está no dia).
    this.limited = this.bytes >= this.hardBytes;
    this.prune(day);
  }

  private writeKeyframe(now: number, every: number): void {
    const latest = this.latest!;
    if (!this.append(keyframeOf(latest, now, every, !this.booted))) return;
    this.booted = true;
    this.written = latest;
    this.lastKeyAt = now;
    this.lastDeltaAt = now;
    this.pending = false;
    this.needKeyframe = false;
  }

  private writeDelta(now: number): void {
    const latest = this.latest!;
    this.pending = false;
    const changes = this.written ? diffFrames(this.written, latest) : null;
    if (!changes) return;
    if (!this.append({ t: 'd', at: now, ...changes })) return;
    this.written = latest;
    this.lastDeltaAt = now;
  }

  private hitLimit(now: number): void {
    this.limited = true;
    this.append({ t: 'end', at: now, reason: 'limit' });
    log.warn(`timeline of ${this.day} reached ${Math.round(this.bytes / 1024 / 1024)} MB: recording stops until the day changes.`);
  }

  /** Põe o registro na fila de envio. Devolve false se não há dia aberto (nada a gravar). */
  private append(rec: TimelineRecord): boolean {
    if (!this.day) return false;
    const bytes = Buffer.byteLength(JSON.stringify(rec)) + 1;
    this.buffer.push({ day: this.day, at: rec.at, record: rec, bytes });
    this.bytes += bytes;
    return true;
  }

  /**
   * Manda o que está na fila ao armazenamento, em lote e na ordem. Em falha o lote se perde (como se perdia o disco):
   * avisa uma vez, espera `retryMs` e volta com um keyframe, que reconstrói o estado sem os deltas que faltam.
   */
  private send(force = false): void {
    if (!this.buffer.length) return;
    if (!force && this.failedAt !== null && this.now() - this.failedAt < this.retryMs) return;
    this.queue = this.queue.then(async () => {
      const batch = this.buffer.splice(0);
      if (!batch.length) return;
      try {
        await this.storage.append(batch);
      } catch (err) {
        this.failedAt = this.now();
        this.needKeyframe = true;
        log.warnOnce('timeline-write', `could not save the timeline (${errMsg(err)}); trying again in ${Math.round(this.retryMs / 1000)} s.`);
        return;
      }
      if (this.failedAt !== null) {
        this.failedAt = null;
        log.clearOnce('timeline-write');
        log.info('timeline: recording again.');
      }
    });
  }

  /** Apaga os dias fora da retenção. */
  private prune(today: string): void {
    if (!(this.retentionDays > 0) || !Number.isFinite(this.retentionDays)) return;
    const oldest = shiftDay(today, -(this.retentionDays - 1));
    this.queue = this.queue.then(() => this.storage.pruneBefore(oldest)).catch((err) => log.warnOnce('timeline-prune', `could not delete old timeline days (${errMsg(err)}).`));
  }
}
