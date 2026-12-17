// The approval requests of the app-server: each one becomes a card in the permission registry, and its answer goes back by the channel.
import { tr } from '../../../../../shared/i18n.module';
import type { CodexDecision } from '../../../../../shared/types.type';
import type { ParallelRequestInput } from '../../../../permissions/registry.module';
import { unwrapCommand } from '../../command.util';
import type { ApprovalRequest } from '../client.module';
import { ALL_DECISIONS, OFFICE_DECISIONS } from './constants.data';
import { ownThread } from './threads.module';
import type { AccountState, Conn, ServiceContext } from './types.type';

/** Request key in the registry: `<account>:<requestId>` (a string id is quoted: 0 and "0" are distinct requests). */
export function requestKey(account: string, requestId: string | number): string {
  return `${account}:${typeof requestId === 'number' ? requestId : JSON.stringify(requestId)}`;
}

/** The registry input of an approval request: the tool, the command or patch, and the decisions the card offers. */
function parallelInput(accountId: string, req: ApprovalRequest, decisions: CodexDecision[]): ParallelRequestInput {
  const input: ParallelRequestInput = {
    key: requestKey(accountId, req.requestId),
    account: accountId,
    threadId: req.threadId,
    tool: req.kind === 'command' ? 'exec_command' : 'apply_patch',
    // The command comes the way the shell receives it (`pwsh.exe -NoProfile -Command '…'`): the card shows the inner one.
    input: { command: req.kind === 'command' ? unwrapCommand(req.command ?? '').text : (req.patch ?? '') },
    decisions,
  };
  if (req.cwd) input.cwd = req.cwd;
  if (req.reason) input.reason = req.reason;
  return input;
}

/** A new approval request: opens its card, unless the office has nothing to answer it with. */
export function onApproval(ctx: ServiceContext, accountState: AccountState, conn: Conn, req: ApprovalRequest): void {
  if (conn.closed) return;
  // The app-server only sends the request to whoever subscribes to the thread.
  ownThread(conn, req.threadId, ctx.now());
  conn.activeAt.set(req.threadId, ctx.now());
  conn.retry.delete(req.threadId);
  // availableDecisions missing = all four; present without accept, acceptForSession or decline (only cancel, or only policy
  // amendments) = the office has nothing to answer with (it never sends cancel): no card, the terminal counts (the thread stays
  // subscribed, so its hook goes without deciding).
  const decisions = req.decisions ?? [...ALL_DECISIONS];
  if (!decisions.some((decision) => OFFICE_DECISIONS.has(decision))) {
    ctx.say(
      tr(
        'Codex ({0}): pedido de aprovação sem nenhuma decisão que o escritório saiba dar (aprovar, aprovar nesta sessão ou recusar); fica só com o terminal.',
        [accountState.id],
      ),
    );
    return;
  }
  const input = parallelInput(accountState.id, req, decisions);
  // skip (agent outside the office, too many requests): no card, the terminal counts.
  if ('id' in ctx.opts.registry.registerParallel(input)) conn.open.set(input.key, req.requestId);
}

/** The request was answered (in the terminal or here): closes its card. */
export function onResolved(ctx: ServiceContext, accountState: AccountState, conn: Conn, requestId: string | number): void {
  const key = requestKey(accountState.id, requestId);
  if (conn.open.delete(key)) ctx.opts.registry.resolveParallel(key);
}
