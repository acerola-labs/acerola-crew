// The label and command of a Bash/Monitor call that the agent is going to wait for.
import { MAX_DETAIL, MAX_TEXT } from '../description-make.util';
import { domainOf } from '../domain.util';
import { tr } from '../i18n.module';
import { describeCommand } from './part-describe.module';
import { maskedCut, recordOf, stringOf } from '../text-mask.util';

/** A shell job the agent waits for: its label, its command (masked) and whether it is a shell or a monitor. */
export interface ShellJobDescription {
  label: string;
  command?: string;
  kind: 'shell' | 'monitor';
}

/** The label of a job: the tool's `description`, or what the monitor listens to, or the summary of the command. */
function jobLabel(kind: ShellJobDescription['kind'], description: string, webSocketUrl: string, command: string): string {
  if (description) return maskedCut(description, MAX_TEXT);
  if (kind === 'monitor') return webSocketUrl ? tr('Escutando {0}', [domainOf(webSocketUrl)]) : tr('Monitorando um processo');
  return command ? describeCommand(command).text : tr('Comando no terminal');
}

/**
 * Label (up to 46 characters) and command (up to 300) of a Bash/Monitor that the agent is going to wait for, already masked.
 * The label is the `description` of the tool; without it, the summary of the command ("Rodando testes").
 */
export function describeShellJob(name: string, rawInput: unknown): ShellJobDescription {
  const input = recordOf(rawInput);
  const kind = name === 'Monitor' ? 'monitor' : 'shell';
  const webSocketUrl = input.ws && typeof input.ws === 'object' ? stringOf((input.ws as Record<string, unknown>).url) : '';
  const command = stringOf(input.command).trim() || webSocketUrl.trim();
  const description = stringOf(input.description).trim();
  const job: ShellJobDescription = { label: jobLabel(kind, description, webSocketUrl, command), kind };
  if (command) job.command = maskedCut(command, MAX_DETAIL);
  return job;
}
