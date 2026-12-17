import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot } from '../../shared/types.type';
import {
  applyChanges,
  frameOf,
  type TimelineDelta,
  type TimelineKeyframe,
  type TimelineRecord,
} from '../../shared/timeline/timeline.module';
import { setQuiet } from '../log.module';
import { MemoryTimelineStorage, TimelineRecorder, type TimelineRecorderOptions, type TimelineStorage } from './timeline.module';

setQuiet(true);

const T0 = new Date(2026, 9, 7, 10, 0).getTime();

function agent(id: string, extra: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId: '/p/loja',
    name: 'Marina',
    look: 'f',
    role: 'Agente principal',
    sessionId: `s-${id}`,
    account: '.claude',
    status: 'working',
    recent: [],
    tasks: [],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: 1,
    ...extra,
  };
}

function snap(agents: AgentInfo[]): OfficeSnapshot {
  return {
    rev: 1,
    serverTime: T0,
    rooms: agents.length ? [{ id: '/p/loja', name: 'loja', path: '/p/loja', slot: 0, seed: 3, createdAt: T0 }] : [],
    agents,
    accounts: [],
    meta: { demo: false, sources: [], startedAt: T0, version: 't' },
  };
}

let storage: MemoryTimelineStorage;
let now: number;
let last: TimelineRecorder | null;

beforeEach(() => {
  storage = new MemoryTimelineStorage();
  now = T0;
  last = null;
});

const recorder = (opts: Partial<TimelineRecorderOptions> = {}, on: TimelineStorage = storage) =>
  (last = new TimelineRecorder({ storage: on, now: () => now, ...opts }));
/** What reached the storage (the last recorder is flushed first, as the server does every second). */
const read = async (day = '2026-10-07'): Promise<TimelineRecord[]> => {
  await last?.flush();
  return storage.records(day);
};

describe('gravador da linha do tempo', () => {
  it('keyframe primeiro; deltas com throttle de 1 s e só quando algo mudou', async () => {
    const rec = recorder();
    rec.ingest(snap([agent('.claude:1')]));
    let recs = await read();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ t: 'k', at: T0, boot: true, every: 300_000 });
    expect((recs[0] as TimelineKeyframe).agents.map((a) => a.id)).toEqual(['.claude:1']);

    now += 200;
    rec.ingest(snap([agent('.claude:1', { status: 'idle', statusSince: now })]));
    expect(await read()).toHaveLength(1); // dentro do throttle
    now += 300;
    rec.ingest(snap([agent('.claude:1', { status: 'waiting', statusSince: now, waitingFor: 'responder' })]));
    expect(await read()).toHaveLength(1);
    now += 600; // 1,1 s depois do keyframe: o relógio interno grava o estado mais recente
    rec.tick();
    recs = await read();
    expect(recs).toHaveLength(2);
    expect(recs[1]).toEqual({
      t: 'd',
      at: now,
      agents: [['.claude:1', { status: 'waiting', statusSince: T0 + 500, waitingFor: 'responder' }]],
    });

    // Mudança só no que o player não desenha (números, rev): nada.
    now += 5_000;
    rec.ingest({
      ...snap([
        agent('.claude:1', {
          status: 'waiting',
          statusSince: T0 + 500,
          waitingFor: 'responder',
          stats: { toolCalls: 9, tokensIn: 1, tokensOut: 1, subagents: 0 },
        }),
      ]),
      rev: 99,
    });
    rec.tick();
    expect(await read()).toHaveLength(2);

    // Agente novo e o antigo saindo, no mesmo delta.
    now += 1_000;
    rec.ingest(snap([agent('.claude:2', { name: 'Caio' })]));
    const d = (await read())[2] as TimelineDelta;
    expect(d.t).toBe('d');
    expect(new Map(d.agents)).toEqual(
      new Map([
        ['.claude:2', expect.objectContaining({ id: '.claude:2', name: 'Caio' })],
        ['.claude:1', null],
      ]),
    );
  });

  it('o dia reconstrói o último estado (keyframe + deltas)', async () => {
    const rec = recorder();
    const states = [
      [agent('.claude:1')],
      [agent('.claude:1', { activity: { id: 'a', kind: 'read', icon: '📖', text: 'Lendo App.tsx', at: T0 + 1 } })],
      [
        agent('.claude:1', { status: 'shell', shells: [{ id: 'j', label: 'Build', startedAt: T0, background: true, kind: 'shell' }] }),
        agent('s:x', { kind: 'sub', parentId: '.claude:1' }),
      ],
      [agent('.claude:1', { status: 'idle', activity: { id: 'b', kind: 'done', icon: '✅', text: 'Concluiu', at: T0 + 2 } })],
    ];
    for (const s of states) {
      rec.ingest(snap(s));
      now += 1_500;
    }
    const recs = await read();
    expect(recs.map((r) => r.t)).toEqual(['k', 'd', 'd', 'd']);
    const frame = frameOf(recs[0] as TimelineKeyframe);
    for (const r of recs.slice(1)) applyChanges(frame, r as TimelineDelta);
    expect([...frame.agents.keys()]).toEqual(['.claude:1']);
    expect(frame.agents.get('.claude:1')).toMatchObject({ status: 'idle', activity: { text: 'Concluiu' } });
    expect(frame.agents.get('.claude:1')!.shells).toBeUndefined();
  });

  it('keyframe periódico (a cada 5 min, mesmo sem mudança) e fim marcado ao parar', async () => {
    const rec = recorder();
    rec.ingest(snap([agent('.claude:1')]));
    now += 299_000;
    rec.tick();
    expect(await read()).toHaveLength(1);
    now += 1_000;
    rec.tick();
    const recs = await read();
    expect(recs).toHaveLength(2);
    expect(recs[1]).toMatchObject({ t: 'k', at: T0 + 300_000 });
    expect(recs[1]).not.toHaveProperty('boot');
    now += 10;
    await rec.stop();
    expect((await read()).at(-1)).toEqual({ t: 'end', at: T0 + 300_010 });
    // Reinício no mesmo dia: continua o mesmo dia, com um keyframe de boot.
    const again = recorder();
    await again.init();
    now += 60_000;
    again.ingest(snap([]));
    expect((await read()).at(-1)).toMatchObject({ t: 'k', boot: true, agents: [] });
  });

  it('virada do dia: dia novo começando com keyframe', async () => {
    now = new Date(2026, 9, 7, 23, 59, 59, 500).getTime();
    const rec = recorder();
    rec.ingest(snap([agent('.claude:1')]));
    now = new Date(2026, 9, 8, 0, 0, 0, 200).getTime();
    rec.tick();
    expect(await read('2026-10-07')).toHaveLength(1);
    const next = await read('2026-10-08');
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ t: 'k', at: now });
    expect(next[0]).not.toHaveProperty('boot');
    expect((next[0] as TimelineKeyframe).agents).toHaveLength(1);
  });

  it('retenção: apaga só os dias anteriores aos últimos 7 dias', async () => {
    const row = (day: string) => ({ day, at: 1, record: { t: 'end' as const, at: 1 }, bytes: 20 });
    const keep = ['2026-10-01', '2026-10-04', '2026-10-06'];
    const drop = ['2026-09-30', '2026-09-01', '2025-12-31'];
    await storage.append([...keep, ...drop].map(row));
    const rec = recorder();
    rec.ingest(snap([]));
    await rec.flush();
    expect((await storage.days()).map((d) => d.day).sort()).toEqual([...keep, '2026-10-07'].sort());
    // retentionDays 0 = nunca apaga (gerador do timelapse fictício)
    await storage.append([row('2020-01-01')]);
    now = new Date(2026, 9, 8, 9).getTime();
    const keepAll = recorder({ retentionDays: 0 });
    keepAll.ingest(snap([]));
    await keepAll.flush();
    expect((await storage.days()).map((d) => d.day)).toContain('2020-01-01');
  });

  it('limite de tamanho: grava menos depois do limite suave e para no limite duro até a virada', async () => {
    const rec = recorder({ softBytes: 1_500, hardBytes: 3_000, slowThrottleMs: 10_000, slowKeyframeMs: 600_000 });
    let i = 0;
    const step = (ms: number) => {
      now += ms;
      rec.ingest(
        snap([agent('.claude:1', { activity: { id: String(i), kind: 'read', icon: '📖', text: `Lendo arquivo-${i++}.ts`, at: now } })]),
      );
    };
    step(0);
    while (!rec.state.slow) step(1_000);
    const before = (await read()).length;
    step(1_000);
    step(1_000);
    expect(await read()).toHaveLength(before); // agora só a cada 10 s
    step(8_000);
    expect(await read()).toHaveLength(before + 1);
    // O keyframe seguinte já anuncia o intervalo longo.
    now += 600_000;
    rec.tick();
    expect((await read()).at(-1)).toMatchObject({ t: 'k', every: 600_000 });
    while (!rec.state.limited) step(10_000);
    const recs = await read();
    expect(recs.at(-1)).toMatchObject({ t: 'end', reason: 'limit' });
    step(60_000);
    now += 3_600_000;
    rec.tick();
    expect(await read()).toHaveLength(recs.length);
    // Dia seguinte: grava de novo.
    now = new Date(2026, 9, 8, 8).getTime();
    rec.tick();
    expect((await read('2026-10-08'))[0]).toMatchObject({ t: 'k' });
  });

  it('servidor reiniciado depois do limite duro continua parado até a virada', async () => {
    await storage.append([{ day: '2026-10-07', at: T0 - 1, record: { t: 'end', at: T0 - 1, reason: 'limit' }, bytes: 5_000 }]);
    const rec = recorder({ hardBytes: 3_000 });
    await rec.init();
    rec.ingest(snap([agent('.claude:1')]));
    expect(rec.state).toMatchObject({ day: '2026-10-07', limited: true });
    expect(await read()).toHaveLength(1);
    now = new Date(2026, 9, 8, 8).getTime();
    rec.tick();
    expect((await read('2026-10-08'))[0]).toMatchObject({ t: 'k' });
  });

  it('falha do armazenamento não lança: avisa, espera e volta com um keyframe', async () => {
    let down = true;
    const flaky: TimelineStorage = {
      append: async (rows) => {
        if (down) throw new Error('connection refused');
        return storage.append(rows);
      },
      dayBytes: (d) => storage.dayBytes(d),
      pruneBefore: (d) => storage.pruneBefore(d),
      days: () => storage.days(),
      lines: (d) => storage.lines(d),
    };
    const rec = recorder({ retryMs: 60_000 }, flaky);
    expect(() => rec.ingest(snap([agent('.claude:1')]))).not.toThrow();
    await rec.flush();
    expect(rec.state.failing).toBe(true);
    expect(await read()).toHaveLength(0);

    down = false;
    now += 30_000;
    rec.ingest(snap([agent('.claude:1', { status: 'idle' })]));
    await rec.flush();
    expect(await read()).toHaveLength(0); // ainda esperando
    now += 30_000;
    rec.tick();
    const recs = await read();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ t: 'k', agents: [expect.objectContaining({ status: 'idle' })] });
    expect(rec.state.failing).toBe(false);
  });
});

describe('MemoryTimelineStorage', () => {
  it('lista os dias com tamanho e horário do primeiro e do último registro, do mais recente ao mais antigo', async () => {
    const mem = new MemoryTimelineStorage();
    expect(await mem.days()).toEqual([]);
    const k = { t: 'k' as const, at: 100, v: 1, every: 1, rooms: [], agents: [], accounts: [] };
    await mem.append([
      { day: '2026-10-06', at: 100, record: k, bytes: 90 },
      { day: '2026-10-06', at: 250, record: { t: 'd', at: 250 }, bytes: 20 },
      { day: '2026-10-07', at: 500, record: { ...k, at: 500 }, bytes: 90 },
    ]);
    expect(await mem.days()).toEqual([
      { day: '2026-10-07', bytes: 90, from: 500, to: 500 },
      { day: '2026-10-06', bytes: 110, from: 100, to: 250 },
    ]);
    const lines: string[] = [];
    for await (const l of mem.lines('2026-10-06')) lines.push(l);
    expect(lines).toEqual([`${JSON.stringify(k)}\n`, '{"t":"d","at":250}\n']);
  });
});
