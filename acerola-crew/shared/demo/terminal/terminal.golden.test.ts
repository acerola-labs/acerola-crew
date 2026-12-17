/// <reference types="node" />
// Regression net for demoTerminalEntries: the fake conversations of every agent of a few seeded simulator runs plus a
// synthetic activity of every kind (for Claude Code and Codex agents) are serialized and hashed, then compared with
// terminal.golden.json. Re-record only when the demo conversation changes ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/demo/terminal.golden.test.ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Activity, ActivityKind, AgentInfo } from '../../types.type';
import { DemoSimulator } from '../simulator/simulator.module';
import { demoTerminalEntries } from './terminal.util';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'terminal.golden.json');
const START = 1_700_000_000_000;
const ROOT = '/Users/dev/projetos';

const KINDS: ActivityKind[] = [
  'prompt',
  'think',
  'respond',
  'read',
  'search',
  'edit',
  'write',
  'run',
  'test',
  'git',
  'web',
  'browser',
  'plan',
  'delegate',
  'communicate',
  'ask',
  'mcp',
  'skill',
  'wait',
  'error',
  'compact',
  'done',
];
const DETAILS: Array<string | undefined> = [
  undefined,
  `${ROOT}/site-institucional/src/pages/index.astro`,
  `${ROOT}/data-pipeline/pipelines/ingest.py`,
  `${ROOT}/loja-virtual/src/components/Cart.tsx`,
  `${ROOT}/api-pagamentos/src/db/migrations/004_refunds.sql`,
  '**/*.ts',
  'useCart',
  'npm test',
  'git commit -m "feat: x"',
  'https://developer.mozilla.org/pt-BR/docs/Web',
  'react checkout form validation',
  '2/4',
  'Explore — mapear arquivos',
];
const TEXTS = [
  'Pensando…',
  'Procurando **/*.ts',
  'Procurando useCart',
  'Pesquisando “react checkout”',
  'Precisa de você: aprovar uma permissão',
  'Interrompido por você',
  'Concluiu em 2 min',
  'Nova tarefa: “Mapear arquivos”',
  'Juntando os resultados da equipe',
  'algo qualquer',
];

const baseAgent = (over: Partial<AgentInfo>): AgentInfo => ({
  id: 'demo:x-1',
  kind: 'main',
  roomId: `demo:${ROOT}/loja-virtual`,
  name: 'Marina',
  look: 'f',
  role: 'Agente principal',
  title: 'Cria a página de checkout',
  sessionId: 'demo:sess-1',
  account: 'demo:.claude',
  status: 'working',
  recent: [],
  tasks: [
    { id: '1', title: 'Criar página de checkout', status: 'completed' },
    { id: '2', title: 'Validar formulário', status: 'in_progress' },
    { id: '3', title: 'Escrever testes', status: 'pending' },
  ],
  gitBranch: 'feat/checkout',
  startedAt: START,
  lastEventAt: START,
  statusSince: START,
  stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
  seed: 1,
  ...over,
});

/** One synthetic activity per (kind, detail, text, error) combination, spread over a few tools. */
function syntheticHistory(): Activity[] {
  const history: Activity[] = [];
  let seq = 0;
  for (const kind of KINDS) {
    DETAILS.forEach((detail, index) => {
      const text = TEXTS[(index + seq) % TEXTS.length];
      const tool = index % 5 === 0 ? 'SomeTool' : index % 7 === 0 ? 'ShellDone' : undefined;
      history.push({
        id: `syn-${++seq}`,
        kind,
        icon: '•',
        text,
        at: START + seq * 1_000,
        ...(detail ? { detail } : {}),
        ...(tool ? { tool } : {}),
        ...(seq % 11 === 0 ? { error: true } : {}),
      });
    });
  }
  history.push({ id: 'syn-bg', kind: 'run', icon: '•', text: 'x', detail: 'npm test', at: START + 999_000 });
  history.push({ id: 'syn-bg-wait', kind: 'wait', icon: '•', text: 'Esperando shell', tool: 'ShellWait', at: START + 999_000 });
  history.push({
    id: 'syn-sd',
    kind: 'done',
    icon: '•',
    text: 'Shell terminou: x (3s)',
    detail: 'npm test',
    tool: 'ShellDone',
    at: START + 999_500,
  });
  history.push({
    id: 'syn-msg',
    kind: 'other',
    icon: '•',
    text: 'Mensagem pelo Crew',
    detail: 'oi',
    tool: 'Message',
    at: START + 999_600,
  } as Activity);
  return history;
}

function hashEntries(entries: unknown): string {
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

/** Runs the simulator, keeps every agent's last info and full activity history, and hashes their conversations. */
function simulatedConversations(seed: number, speed: number): string {
  const sim = new DemoSimulator({ seed, speed, sessions: 6, idPrefix: 'demo:' }, START);
  const agents = new Map<string, AgentInfo>();
  const histories = new Map<string, Activity[]>();
  for (let step = 1; step <= 3000; step++) {
    const now = START + step * 250;
    for (const item of sim.tick(now).feed)
      (histories.get(item.agentId) ?? histories.set(item.agentId, []).get(item.agentId)!).push(item.activity);
    if (step % 25 === 0) for (const agent of sim.snapshot(now).agents) agents.set(agent.id, agent);
  }
  const hash = createHash('sha256');
  for (const [id, agent] of [...agents].sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(JSON.stringify(demoTerminalEntries(agent, histories.get(id) ?? [])));
  }
  return hash.digest('hex');
}

describe('demoTerminalEntries golden', () => {
  it('matches the recorded conversations', () => {
    const history = syntheticHistory();
    const current = {
      synthetic: hashEntries(demoTerminalEntries(baseAgent({}), history)),
      syntheticCodex: hashEntries(demoTerminalEntries(baseAgent({ provider: 'codex' }), history)),
      syntheticSub: hashEntries(demoTerminalEntries(baseAgent({ kind: 'sub', title: 'Mapear arquivos' }), history)),
      syntheticPipeline: hashEntries(demoTerminalEntries(baseAgent({ roomId: `demo:${ROOT}/data-pipeline` }), history)),
      syntheticSite: hashEntries(demoTerminalEntries(baseAgent({ roomId: `demo:${ROOT}/site-institucional` }), history)),
      noHistory: hashEntries(demoTerminalEntries(baseAgent({}), [])),
      noRoot: hashEntries(demoTerminalEntries(baseAgent({ roomId: 'room' }), history.slice(0, 40))),
      sim1: simulatedConversations(1, 10),
      sim2: simulatedConversations(2, 20),
      sim3: simulatedConversations(3, 5),
    };
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 2)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  }, 120_000);
});
