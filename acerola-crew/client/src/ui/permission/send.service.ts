// Server calls of the permission card: sending a decision and loading the full request for the details.
import type { PermissionDecision, PermissionRequestInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { tr } from '../../../../shared/i18n.module';

/** Sends the decision; returns the error text, or undefined on success. */
export async function submitDecision(ctx: UiContext, requestId: string, decision: PermissionDecision): Promise<string | undefined> {
  try {
    return await ctx.store.decidePermission(requestId, decision);
  } catch {
    return tr('Não foi possível falar com o Crew. Responda no terminal.');
  }
}

/** Loads the full request (with the input); null when it is not available (non-local access, or already answered). */
export async function loadPermissionDetail(ctx: UiContext, agentId: string, requestId: string): Promise<PermissionRequestInfo | null> {
  try {
    return (await ctx.store.permissionDetail(agentId, requestId)) ?? null;
  } catch {
    return null;
  }
}
