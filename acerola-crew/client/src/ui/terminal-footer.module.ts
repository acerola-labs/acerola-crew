// The status line at the bottom of the terminal window: what the agent is doing, imitating Claude Code.
import type { AgentInfo, AgentStatus, Provider, TaskItem } from '../../../shared/types.type';
import { shellWaitIn } from './model.module';
import { CODEX_SPINNER, SPINNER } from './terminal.config';
import type { TerminalFooter, TerminalFooterKind } from './terminal-entry.type';
import { tr } from '../../../shared/i18n.module';

/** Glyph of the footer states that do not animate. */
const STILL_GLYPHS: Record<Exclude<TerminalFooterKind, 'working'>, string> = { waiting: '✋', shell: '⏳', idle: '○', ended: '■' };

/** Spinner frames of the footer of each tool. */
export function spinnerFrames(provider: Provider): readonly string[] {
  return provider === 'codex' ? CODEX_SPINNER : SPINNER;
}

/** Still symbol of the footer (without animation, or outside "working"). */
export function footerGlyph(kind: TerminalFooterKind, provider: Provider): string {
  if (kind === 'working') return provider === 'codex' ? '•' : '✻';
  return STILL_GLYPHS[kind];
}

/**
 * Step that the collapsed task list shows beside the count: the one in progress (in its gerund form, when given) or,
 * if none, the next pending one. A fully completed list says so; an empty list gives ''.
 */
export function currentTaskText(tasks: readonly TaskItem[]): string {
  const doing = tasks.find((task) => task.status === 'in_progress');
  if (doing) return doing.activeForm?.trim() || doing.title;
  const next = tasks.find((task) => task.status === 'pending');
  if (next) return next.title;
  return tasks.length ? tr('Tudo concluído') : '';
}

function workingFooter(agent: AgentInfo): TerminalFooter {
  const activity = agent.activity?.text?.trim().replace(/(?:…|\.{1,3})$/, '');
  return { kind: 'working', text: `${activity || tr('Trabalhando')}…`, since: agent.statusSince };
}

function waitingFooter(agent: AgentInfo): TerminalFooter {
  const text = agent.waitingFor ? tr('Esperando você: {0}', [agent.waitingFor]) : tr('Esperando você');
  if (agent.permission) return { kind: 'waiting', text, since: agent.statusSince };
  // Without the request in Crew (the hook already returned to the session, the session opened without the plugin or no
  // page was open when it arrived): the buttons do not come, so say where to answer.
  const hint =
    agent.provider === 'codex'
      ? tr('{0} · responda no Codex: este pedido não chegou ao Crew ou passou do tempo de espera', [text])
      : tr('{0} · responda no Claude Code: este pedido não chegou ao Crew ou passou do tempo de espera', [text]);
  return { kind: 'waiting', text: hint, since: agent.statusSince };
}

function idleFooter(): TerminalFooter {
  return { kind: 'idle', text: tr('Aguardando o próximo prompt') };
}

function shellFooter(wait: NonNullable<ReturnType<typeof shellWaitIn>>): TerminalFooter {
  const label = wait.main?.label?.trim();
  const more = wait.jobs.length > 1 ? ` (+${wait.jobs.length - 1})` : '';
  return {
    kind: 'shell',
    text: label ? tr('Esperando o shell: {0}{1}', [label, more]) : tr('Esperando o shell terminar'),
    since: wait.since,
  };
}

/** Footer of the statuses that depend on what the agent is doing; any other status reads as idle. */
const FOOTER_BY_STATUS: Partial<Record<AgentStatus, (agent: AgentInfo) => TerminalFooter>> = {
  working: workingFooter,
  waiting: waitingFooter,
};

/** Status line at the bottom, imitating Claude Code, from the live agent in the snapshot. */
export function terminalFooter(agent: AgentInfo | undefined, agents: readonly AgentInfo[], now: number): TerminalFooter {
  if (!agent || agent.status === 'offline') return { kind: 'ended', text: tr('Sessão encerrada') };
  if (agent.status === 'done') return { kind: 'ended', text: tr('Subagente concluído · sessão encerrada') };
  const wait = shellWaitIn(agent, agents, now);
  if (wait) return shellFooter(wait);
  return (FOOTER_BY_STATUS[agent.status] ?? idleFooter)(agent);
}
