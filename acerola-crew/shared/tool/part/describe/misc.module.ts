// How the delegation, messaging, skill, scheduling and worktree tools read in the office.
import { make } from '../../../description-make.util';
import { tr } from '../../../i18n.module';
import { stringOf } from '../../../text-mask.util';
import type { ToolDescriber } from '../../call.type';
import { describeAs } from '../../table.util';

const describeDelegate: ToolDescriber = ({ input }) => {
  const description = stringOf(input.description);
  const agentType = stringOf(input.subagent_type);
  const text = description ? tr('Delegando: {0}', [description]) : tr('Chamando um subagente');
  return make('delegate', '👥', text, [agentType, stringOf(input.prompt)].filter(Boolean).join(' — '));
};

const describeWorkflow: ToolDescriber = () => make('delegate', '🕸️', tr('Orquestrando um workflow'));

const describeStructuredOutput: ToolDescriber = () => make('communicate', '📤', tr('Entregando o resultado'));

const describeListAgents: ToolDescriber = () => make('communicate', '👥', tr('Conferindo a equipe'));

const describeSendMessage: ToolDescriber = ({ input }) =>
  make('communicate', '💬', tr('Mensagem para {0}', [stringOf(input.to) || tr('outro agente')]), stringOf(input.message));

const describeSkill: ToolDescriber = ({ input }) =>
  make('skill', '🧩', tr('Usando a skill {0}', [stringOf(input.skill) || stringOf(input.command)]));

const describeSlashCommand: ToolDescriber = ({ input }) => make('skill', '⌨️', tr('Rodando {0}', [stringOf(input.command)]));

const describeToolSearch: ToolDescriber = () => make('other', '🧰', tr('Procurando ferramentas'));

const describeMcpResources: ToolDescriber = () => make('mcp', '🔌', tr('Lendo recursos MCP'));

const describeArtifactPublish: ToolDescriber = () => make('other', '🖼️', tr('Publicando uma página'));

const describeArtifactUpdate: ToolDescriber = () => make('other', '🖼️', tr('Atualizando uma página publicada'));

const describeSchedule: ToolDescriber = () => make('plan', '⏰', tr('Agendando uma tarefa'));

const describeWorktree: ToolDescriber = () => make('git', '🌿', tr('Trocando de worktree'));

const describeNotify: ToolDescriber = () => make('communicate', '📣', tr('Enviando algo para você'));

/** Describers of the delegation, messaging, skill, scheduling and worktree tools, by tool name. */
export const MISC_TOOLS: Record<string, ToolDescriber> = {
  ...describeAs(['Agent', 'Task'], describeDelegate),
  Workflow: describeWorkflow,
  StructuredOutput: describeStructuredOutput,
  ListAgents: describeListAgents,
  SendMessage: describeSendMessage,
  Skill: describeSkill,
  SlashCommand: describeSlashCommand,
  ToolSearch: describeToolSearch,
  ...describeAs(['ListMcpResourcesTool', 'ReadMcpResourceTool'], describeMcpResources),
  Artifact: describeArtifactPublish,
  ...describeAs(['ArtifactData', 'ArtifactComments'], describeArtifactUpdate),
  ...describeAs(['CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup', 'RemoteTrigger'], describeSchedule),
  ...describeAs(['EnterWorktree', 'ExitWorktree'], describeWorktree),
  ...describeAs(['PushNotification', 'SendUserFile'], describeNotify),
};
