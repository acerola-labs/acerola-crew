// "Onde foi meu dia": amostra o escritório a cada segundo, acumula as estatísticas (shared/daystats.ts) e as
// persiste, um dia por vez (o dia no fuso do servidor), por um DayStatsStorage (Postgres: history.day_stats*), a cada
// 30 s e ao encerrar. No boot recarrega os dias guardados (o dia sobrevive a reinícios), apaga os de mais de 30 dias e
// monta um índice das horas com dados. Erro de gravação só vira aviso no log: o servidor nunca cai por isso.
//
// Agentes do demo (prefixo "demo:") nunca entram nos dados reais: com o demo ligado eles alimentam um balde
// separado, só em memória, semeado com um histórico fictício (shared/demo/daystats.ts) para o painel e os prints.
import type { AgentInfo, OfficeSnapshot } from '../../shared/types.type';
import {
  addDays,
  dayKeyOf,
  daysFromHours,
  DayData,
  fileDaysForQuery,
  parseDayFile,
  queryDay,
  RETENTION_DAYS,
  StatsBook,
  StatsTracker,
  systemTimeZone,
  type DayStatsResponse,
  type StatsDayFile,
  type StatsDaysResponse,
  type StatsSource,
  type StatsView,
} from '../../shared/daystats.module';
import { seedDemoHistory } from '../../shared/demo/daystats.util';
import { errMsg, log } from '../log.module';

/** Prefixo dos ids dos agentes do modo demonstração no servidor (ver Office.setDemo). */
export const DEMO_ID_PREFIX = 'demo:';

/** Where the days live between runs. A day is stored whole: saving replaces whatever was stored for it. */
export interface DayStatsStorage {
  /** Every stored day. */
  loadAll(): Promise<StatsDayFile[]>;
  saveDay(day: StatsDayFile): Promise<void>;
  /** Deletes the days before `key` (YYYY-MM-DD). */
  deleteBefore(key: string): Promise<void>;
}

/** Storage that lives only in this process (tests). It goes through the file format, so it also proves (de)serialization. */
export class MemoryDayStatsStorage implements DayStatsStorage {
  readonly days = new Map<string, string>();

  async loadAll(): Promise<StatsDayFile[]> {
    return [...this.days.values()].map((json) => JSON.parse(json) as StatsDayFile);
  }

  async saveDay(day: StatsDayFile): Promise<void> {
    this.days.set(day.day, JSON.stringify(day));
  }

  async deleteBefore(key: string): Promise<void> {
    for (const k of [...this.days.keys()]) if (k < key) this.days.delete(k);
  }
}

export interface DayStatsDeps {
  /** Where the days are kept; null = memory only. */
  storage: DayStatsStorage | null;
  /** Estado atual do escritório (agentes reais e do demo, salas e contas). */
  snapshot: () => Pick<OfficeSnapshot, 'agents' | 'rooms' | 'accounts' | 'meta'>;
  now?: () => number;
  /** Fuso dos dias guardados e da virada do dia (padrão: o do processo; no Docker, UTC). */
  tz?: string;
  sampleMs?: number;
  flushMs?: number;
}

export class DayStatsService {
  readonly tz: string;
  private readonly now: () => number;
  private readonly startedAt: number;
  private readonly book: StatsBook;
  private readonly tracker: StatsTracker;
  private demo: { book: StatsBook; tracker: StatsTracker } | null = null;
  /** Horas com dados de cada dia guardado (para listar os dias sem abrir todos). */
  private readonly index = new Map<string, number[]>();
  /** Os dias guardados, lidos no boot: a consulta de um dia que o livro já soltou lê daqui. */
  private readonly archive = new Map<string, DayData>();
  /** One storage operation at a time, in the order they were asked for. */
  private queue: Promise<void> = Promise.resolve();
  private sampleTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private retentionDay = '';

  constructor(private readonly deps: DayStatsDeps) {
    this.now = deps.now ?? Date.now;
    this.tz = deps.tz ?? systemTimeZone();
    this.startedAt = this.now();
    this.book = new StatsBook(
      (t) => dayKeyOf(t, this.tz),
      (key) => this.archive.get(key) ?? null,
    );
    this.tracker = new StatsTracker(this.book, { startedAt: this.startedAt });
  }

  /** Boot: lê os dias guardados, apaga o que passou da retenção e carrega ontem e hoje no livro. */
  async load(): Promise<void> {
    const today = this.today();
    if (this.deps.storage) {
      try {
        for (const file of await this.deps.storage.loadAll()) {
          const d = parseDayFile(file, file.day);
          if (d) this.archive.set(d.key, d);
          else log.warnOnce(`stats-corrupt:${file.day}`, `the stored stats of ${file.day} cannot be read; the day starts over.`);
        }
      } catch (err) {
        log.warnOnce('stats-read', `could not read the stored stats (${errMsg(err)}); starting empty.`);
      }
    }
    this.cleanup(today);
    for (const [key, d] of this.archive) this.index.set(key, d.hoursWithData());
    this.book.day(addDays(today, -1));
    this.book.day(today);
  }

  start(): void {
    this.sampleTimer = setInterval(() => this.safely('sample', () => this.sample()), this.deps.sampleMs ?? 1_000);
    this.flushTimer = setInterval(() => this.safely('flush', () => void this.flush()), this.deps.flushMs ?? 30_000);
    this.sampleTimer.unref?.();
    this.flushTimer.unref?.();
  }

  /** Para os relógios, faz a última amostra e grava (espere antes de fechar o banco). */
  async stop(): Promise<void> {
    if (this.sampleTimer) clearInterval(this.sampleTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.sampleTimer = null;
    this.flushTimer = null;
    this.safely('sample', () => this.sample());
    await this.flush();
  }

  /** Uma amostra do escritório (o relógio chama a cada segundo). */
  sample(now = this.now()): void {
    const snap = this.deps.snapshot();
    const realAgents: AgentInfo[] = [];
    const demoAgents: AgentInfo[] = [];
    // Demo = id e conta com o prefixo do simulador (uma pasta de conta chamada "demo" não vira demo).
    for (const a of snap.agents) (a.id.startsWith(DEMO_ID_PREFIX) && a.account.startsWith(DEMO_ID_PREFIX) ? demoAgents : realAgents).push(a);
    const real: StatsView = { agents: realAgents, rooms: snap.rooms, accounts: snap.accounts };
    const demo: StatsView = { agents: demoAgents, rooms: snap.rooms, accounts: snap.accounts };
    this.tracker.observe(real, now);
    if (snap.meta.demo) {
      if (!this.demo) {
        const book = new StatsBook((t) => dayKeyOf(t, this.tz));
        seedDemoHistory(book, { ...demo, accounts: snap.accounts.filter((a) => a.id.startsWith(DEMO_ID_PREFIX)) }, now, this.tz);
        this.demo = { book, tracker: new StatsTracker(book, { startedAt: now }) };
      }
      this.demo.tracker.observe(demo, now);
    } else {
      this.demo = null;
    }
  }

  /**
   * Grava os dias que mudaram, aplica a retenção na virada do dia e libera da memória os dias antigos. Resolve quando
   * tudo o que foi pedido até aqui terminou (um dia que não gravou volta a ficar "sujo" e vai de novo no próximo ciclo).
   */
  flush(): Promise<void> {
    const today = this.today();
    if (today !== this.retentionDay) this.cleanup(today);
    for (const d of this.book.list()) {
      if (!d.dirty) continue;
      // A cópia sai agora: o que mudar enquanto grava vai no próximo ciclo.
      const file = d.toFile();
      d.dirty = false;
      this.index.set(d.key, d.hoursWithData());
      this.archive.set(d.key, d);
      this.enqueue('stats-write', async (storage) => {
        try {
          await storage.saveDay(file);
          log.clearOnce('stats-write');
        } catch (err) {
          d.dirty = true;
          log.warnOnce('stats-write', `could not save the stats of ${d.key} (${errMsg(err)}); they stay in memory and are retried.`);
        }
      });
    }
    // Sem armazenamento, nada é tirado da memória (o que ficou sujo continua lá).
    if (this.deps.storage) this.book.evictBefore(addDays(today, -1));
    this.demo?.book.evictBefore(addDays(today, -1));
    return this.queue;
  }

  isDemo(): boolean {
    return this.demo !== null;
  }

  /** Hoje no fuso `tz`. */
  today(tz = this.tz): string {
    return dayKeyOf(this.now(), tz);
  }

  /** Dias com dados (no fuso `tz`), do mais recente ao mais antigo, dentro da retenção. */
  days(tz: string): StatsDaysResponse {
    const today = this.today(tz);
    const oldest = addDays(today, -RETENTION_DAYS);
    const real = new Set<string>();
    for (const [key, hours] of this.index) if (!this.book.peek(key)) for (const d of daysFromHours(hours, tz)) real.add(d);
    for (const d of this.book.list()) for (const k of daysFromHours(d.hoursWithData(), tz)) real.add(k);
    real.add(today);
    const list = (set: Set<string>) => [...set].filter((d) => d >= oldest && d <= today).sort().reverse();
    const out: StatsDaysResponse = { tz, today, days: list(real), demoAvailable: this.demo !== null };
    if (this.demo) {
      const demoDays = new Set([today]);
      for (const d of this.demo.book.list()) for (const k of daysFromHours(d.hoursWithData(), tz)) demoDays.add(k);
      out.demoDays = list(demoDays);
    }
    return out;
  }

  /**
   * Estatísticas do dia `day` (fuso `tz`). `source` ausente: o demo quando ele está ligado e o dia é hoje,
   * senão os dados reais. null = não há dados desse dia (ou o demo pedido está desligado).
   */
  day(day: string, tz: string, source?: StatsSource): DayStatsResponse | null {
    const now = this.now();
    const today = this.today(tz);
    const src: StatsSource = source ?? (this.demo && day === today ? 'demo' : 'real');
    if (src === 'demo' && !this.demo) return null;
    const known = src === 'demo' ? this.days(tz).demoDays ?? [] : this.days(tz).days;
    if (day !== today && !known.includes(day)) return null;
    const book = src === 'demo' ? this.demo!.book : this.book;
    const datas: DayData[] = [];
    for (const key of fileDaysForQuery(day, tz, this.tz)) {
      const d = book.peek(key) ?? (src === 'real' && this.index.has(key) ? this.archive.get(key) : null);
      if (d) datas.push(d);
    }
    return { source: src, demoAvailable: this.demo !== null, today, serverTime: now, stats: queryDay(datas, day, tz, now) };
  }

  // ---------------------------------------------------------------- armazenamento

  /** Pede uma operação ao armazenamento, depois das anteriores; sem armazenamento não faz nada. */
  private enqueue(what: string, op: (storage: DayStatsStorage) => Promise<void>): void {
    const storage = this.deps.storage;
    if (!storage) return;
    this.queue = this.queue.then(() => op(storage)).catch((err) => log.warnOnce(`${what}-fail`, `stats storage failed (${errMsg(err)}).`));
  }

  /** Esquece (e manda apagar) os dias de mais de RETENTION_DAYS dias. */
  private cleanup(today: string): void {
    this.retentionDay = today;
    const oldest = addDays(today, -RETENTION_DAYS);
    for (const key of [...this.archive.keys()]) if (key < oldest) this.archive.delete(key);
    for (const key of [...this.index.keys()]) if (key < oldest) this.index.delete(key);
    this.enqueue('stats-rm', (storage) => storage.deleteBefore(oldest));
  }

  private safely(what: string, fn: () => void): void {
    try {
      fn();
      log.clearOnce(`stats-${what}-fail`);
    } catch (err) {
      log.warnOnce(`stats-${what}-fail`, `stats ${what} failed: ${errMsg(err)}`);
    }
  }
}
