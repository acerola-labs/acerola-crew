// The tools whose explanation never depends on their input: the same risk and the same two sentences every time.
import { forKeys } from './explain-args.util';
import { tr } from './i18n.module';
import type { PlainRisk } from './types.type';

/** A fixed explanation: its risk and the two sentences (built when needed, so they follow the active language). */
export interface StaticExplanation {
  risk: PlainRisk;
  what: () => string;
  why: () => string;
}

const followOutput: StaticExplanation = {
  risk: 'baixo',
  what: () => tr('O agente quer acompanhar a saída de um comando que já está rodando.'),
  why: () => tr('Risco baixo: não mexe nos seus arquivos.'),
};

const stopOwnCommand: StaticExplanation = {
  risk: 'baixo',
  what: () => tr('O agente quer parar um comando que ele mesmo deixou rodando.'),
  why: () => tr('Risco baixo: não mexe nos seus arquivos.'),
};

const ownTaskList: StaticExplanation = {
  risk: 'baixo',
  what: () => tr('O agente quer organizar a própria lista de tarefas.'),
  why: () => tr('Risco baixo: só anotações do agente.'),
};

const scheduleWhat = (): string => tr('O agente quer agendar (ou mudar) uma tarefa que roda sozinha depois.');

/** The tools with a fixed explanation, by tool name. */
export const STATIC_EXPLANATIONS: Record<string, StaticExplanation> = {
  ...forKeys(['BashOutput', 'TaskOutput', 'Monitor'], followOutput),
  ...forKeys(['KillShell', 'KillBash', 'TaskStop'], stopOwnCommand),
  ...forKeys(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'EnterPlanMode', 'ExitPlanMode'], ownTaskList),
  Workflow: {
    risk: 'medio',
    what: () => tr('O agente quer rodar um fluxo com vários ajudantes ao mesmo tempo.'),
    why: () => tr('Risco médio: vários agentes trabalhando de uma vez gastam mais e pedem mais permissões.'),
  },
  ListAgents: {
    risk: 'baixo',
    what: () => tr('O agente quer ver quais outros agentes estão rodando.'),
    why: () => tr('Risco baixo: só consulta.'),
  },
  ...forKeys(['PushNotification', 'SendUserFile'], {
    risk: 'baixo',
    what: () => tr('O agente quer mandar algo para você (um aviso ou um arquivo).'),
    why: () => tr('Risco baixo: vai só para você.'),
  } satisfies StaticExplanation),
  ...forKeys(['ToolSearch', 'ListMcpResourcesTool', 'ReadMcpResourceTool'], {
    risk: 'baixo',
    what: () => tr('O agente quer consultar as ferramentas que tem disponíveis.'),
    why: () => tr('Risco baixo: só consulta.'),
  } satisfies StaticExplanation),
  ...forKeys(['Artifact', 'ArtifactData', 'ArtifactComments'], {
    risk: 'medio',
    what: () => tr('O agente quer publicar ou atualizar uma página na sua conta do claude.ai.'),
    why: () => tr('Risco médio: a página fica fora do computador (privada até você compartilhar).'),
  } satisfies StaticExplanation),
  ...forKeys(['CronCreate', 'CronDelete', 'ScheduleWakeup', 'RemoteTrigger'], {
    risk: 'medio',
    what: scheduleWhat,
    why: () => tr('Risco médio: algo passa a rodar sem você pedir na hora.'),
  } satisfies StaticExplanation),
  CronList: { risk: 'baixo', what: scheduleWhat, why: () => tr('Risco médio: algo passa a rodar sem você pedir na hora.') },
  ...forKeys(['EnterWorktree', 'ExitWorktree'], {
    risk: 'baixo',
    what: () => tr('O agente quer trabalhar numa cópia separada do projeto (worktree do git).'),
    why: () => tr('Risco baixo: não mexe na cópia principal.'),
  } satisfies StaticExplanation),
  StructuredOutput: { risk: 'baixo', what: () => tr('O agente quer entregar o resultado.'), why: () => tr('Risco baixo.') },
  request_permissions: {
    risk: 'medio',
    what: () => tr('O agente quer mais permissões do que tem agora.'),
    why: () => tr('Risco médio: depois disso ele pede menos vezes.'),
  },
  write_stdin: {
    risk: 'medio',
    what: () => tr('O agente quer digitar numa janela de terminal que já está aberta.'),
    why: () => tr('Risco médio: o que ele digita pode responder a um programa em andamento.'),
  },
};
