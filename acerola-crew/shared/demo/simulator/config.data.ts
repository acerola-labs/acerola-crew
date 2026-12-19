// Constants of the demo simulator: end-of-turn questions, models, background and foreground jobs, chances, accounts and
// timings. The texts shown to the user stay in Portuguese.
import type { ReplyOption } from '../../types.type';
import { tr } from '../../i18n.module';
import type { DemoAccount } from './simulator.type';

/** Root folder of the fake projects. */
export const ROOT = '/Users/dev/projetos';

/**
 * End-of-turn questions of the demo (the "next step" box of the Claude Code app, see PendingReply): the agent ends the
 * turn and leaves a question with buttons, to be answered through the office.
 */
export const REPLIES: Array<{ recap: string; ask: string; options: ReplyOption[] }> = [
  {
    recap: tr('Testes passando e nada quebrado no caminho. Falta só gravar: a mudança está só na cópia de trabalho.'),
    ask: tr('Commito essa mudança?'),
    options: [
      { label: tr('Commita'), message: tr('Pode commitar.') },
      { label: tr('Deixa comigo'), message: tr('Deixa comigo, eu commito depois.') },
    ],
  },
  {
    recap: tr('A correção está de pé e cobre os dois casos do relato. O resto do módulo continua como estava.'),
    ask: tr('Sigo para a próxima tarefa?'),
    options: [
      { label: tr('Segue'), message: tr('Pode seguir para a próxima.') },
      { label: tr('Espera'), message: tr('Espera, quero conferir antes.') },
    ],
  },
  {
    recap: tr('Branch pronta e empurrada. O PR é o passo que falta, e ele sai daqui ou do Claude Code.'),
    ask: tr('Abro o PR agora?'),
    options: [
      { label: tr('Abre o PR'), appAction: 'create_pr' },
      { label: tr('Agora não'), message: tr('Agora não, deixa a branch assim.') },
    ],
  },
];

/** Agent types of the subagents of a Claude Code session. */
export const SUB_TYPES = ['Explore', 'general-purpose', 'Plan', 'code-reviewer', 'test-runner'];
/** Tasks the subagents are given. */
export const SUB_TASKS = [
  tr('Mapear arquivos envolvidos'),
  tr('Revisar código existente'),
  tr('Pesquisar documentação'),
  tr('Rodar suíte de testes'),
  tr('Investigar causa do bug'),
  tr('Propor plano de implementação'),
  tr('Verificar cobertura de testes'),
  tr('Analisar logs de erro'),
];
/** Models of the Claude Code sessions. */
export const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-1'];
/** Models of the Codex sessions. */
export const CODEX_MODELS = ['gpt-5.3-codex', 'gpt-5.2-codex', 'gpt-5.1-codex-mini'];
/** Roles of the Codex subagents (the `agent_role` of what Codex spawns). */
export const CODEX_SUB_ROLES = ['explorer', 'worker', 'reviewer'];
/** Share (percent) of the new sessions that open in Codex (decided by the hash of the session id). */
export const CODEX_SHARE = 30;
/** Share (percent) of the new Codex sessions in the TUI linked to the daemon (parallel channel), by the hash of the session id. */
export const CODEX_PARALLEL_SHARE = 50;

/** A command an agent runs, with the description shown for it. */
export interface DemoJob {
  description: string;
  command: string;
}

/** Commands the agents leave running in the background (and end the turn waiting for). */
export const BACKGROUND_JOBS: DemoJob[] = [
  { description: tr('Rodar a suíte de testes'), command: 'npm test -- --runInBand' },
  { description: tr('Build de produção'), command: 'npm run build -- --mode production' },
  { description: tr('Migração do banco'), command: 'npm run db:migrate && npm run db:seed' },
  { description: tr('Rodar os testes de integração'), command: 'pytest -q tests/integration' },
  { description: tr('Gerar o relatório completo'), command: 'python pipelines/report.py --full' },
  { description: tr('Subir os containers'), command: 'docker compose up --build --wait' },
  { description: tr('Testes de ponta a ponta'), command: 'npx playwright test' },
  { description: tr('Auditoria de desempenho'), command: 'npx lighthouse http://localhost:4321 --quiet' },
];
/** Long foreground commands (the agent stays still waiting for the result). */
export const FOREGROUND_JOBS: DemoJob[] = [
  { description: tr('Instalar as dependências'), command: 'npm ci' },
  { description: tr('Rodar os testes do módulo'), command: 'npm test -- src/api' },
  { description: tr('Compilar o projeto'), command: 'npm run build' },
  { description: tr('Baixar a imagem do banco'), command: 'docker pull postgres:17' },
];
/** Chance, at the end of a turn, of leaving a shell running in the background. */
export const SHELL_CHANCE = 0.35;
/** Chance, at the end of a turn, of leaving an end-of-turn question waiting for an answer. */
export const REPLY_CHANCE = 0.45;
/** Chance, on each action, of running a long foreground command (at most one per turn). */
export const FOREGROUND_CHANCE = 0.07;
/** Chance of a background shell failing. */
export const SHELL_FAIL_CHANCE = 0.15;

// With ?mock=1 the accounts imitate the real scenario (C and D on Claude Code, plus a Codex one). Mixed with real data on
// the server (idPrefix), the demo uses its own accounts, unmistakable from the real ones.
/** The Claude Code accounts of the demo. */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    id: '.claude',
    short: 'C',
    name: 'Conta C',
    email: 'dev@empresa.example',
    organization: tr('Empresa'),
    plan: 'Max',
    color: '#f08a3c',
    configDir: '~/.claude',
  },
  {
    id: '.claude-conta2',
    short: 'D',
    name: 'Conta D',
    email: 'dev@pessoal.example',
    plan: 'Max',
    color: '#4aa8e8',
    configDir: '~/.claude-conta2',
  },
];
/** The Codex account (one CODEX_HOME): no email (Crew does not read credentials), with the plan from the `rate_limits`. */
export const DEMO_CODEX_ACCOUNT: DemoAccount = {
  id: '.codex',
  provider: 'codex',
  short: 'X',
  name: 'Codex',
  plan: 'Team',
  color: '#a77bf3',
  configDir: '~/.codex',
};
/** The look of the Claude Code accounts when the demo is mixed with real data. */
export const MERGED_ACCOUNTS: Array<Pick<DemoAccount, 'short' | 'name' | 'color'>> = [
  { short: 'X', name: 'Demo X', color: '#5cc97b' },
  { short: 'Y', name: 'Demo Y', color: '#a77bf3' },
];
/** The look of the Codex account when the demo is mixed with real data. */
export const MERGED_CODEX_ACCOUNT: Pick<DemoAccount, 'short' | 'name' | 'color'> = { short: 'Z', name: 'Demo Codex', color: '#f06fa0' };

/** One hour, in milliseconds. */
export const HOUR = 3_600_000;
/** One minute, in milliseconds. */
export const MINUTE = 60_000;
/** Codex usage older than 30 min (with no session running) shows as stale, like on the server. */
export const CODEX_STALE_MS = 30 * MINUTE;
/** Message for an idle Codex session: its owner checks the queue every ~10 s (it enters between 2 and 8 s, in the demo). */
export const CODEX_QUEUE_MIN_MS = 2_000;
/** The spread added to CODEX_QUEUE_MIN_MS. */
export const CODEX_QUEUE_SPREAD_MS = 6_000;

/** How long a freed room slot stays unused. */
export const SLOT_COOLDOWN_MS = 30_000;
/** How long an agent that ended its session stays visible as offline. */
export const OFFLINE_GRACE_MS = 20_000;
/** How long a finished subagent stays visible. */
export const DONE_GRACE_MS = 25_000;
