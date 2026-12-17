// Boot of the deliveries: the end of each request, read from the transcripts of the history (same lock as the terminal). The
// delivered files are read here (Node, or an account folder mounted in Docker) or by the host helper.
import type { AgentInfo } from '../../shared/types.type';
import type { AccountsService } from '../accounts/service.module';
import { DeliveryIndex } from '../deliveries/deliveries.module';
import { FileFetcher } from '../deliveries/fetcher.module';
import type { Office } from '../model/office.module';
import type { HistorySet } from '../sources/source.module';

/** Remembers the last state of each session's agent: deliveries from those who already left the office keep name and avatar. */
// shortcut: in memory only, gone when the server restarts; persist it if this bothers anyone.
export function trackSeenAgents(office: Office): Map<string, AgentInfo> {
  const seenAgents = new Map<string, AgentInfo>();
  office.onChange(() => {
    for (const agent of office.list()) if (agent.kind === 'main') seenAgents.set(`${agent.account}:${agent.sessionId}`, agent);
  });
  return seenAgents;
}

/** What the delivery index reads from the rest of the server. */
export interface DeliveriesInput {
  history: HistorySet;
  office: Office;
  seenAgents: Map<string, AgentInfo>;
}

/** The index of the deliveries of the recent sessions. */
export function createDeliveryIndex({ history, office, seenAgents }: DeliveriesInput): DeliveryIndex {
  return new DeliveryIndex({
    sessions: () => history.list(),
    resolve: (account, sessionId) => {
      const resolution = history.resolve(account, sessionId);
      return 'path' in resolution ? resolution : undefined;
    },
    isBusy: (id) => {
      const status = office.list().find((agent) => agent.id === id)?.status;
      return status === 'working' || status === 'waiting' || status === 'shell';
    },
    agentName: (id) => office.list().find((agent) => agent.id === id)?.name,
    lastSeen: (account, sessionId) => {
      const seen = seenAgents.get(`${account}:${sessionId}`);
      return (
        seen && {
          name: seen.name,
          appearance: { seed: seen.seed, look: seen.look, kind: seen.kind, ...(seen.parts ? { parts: seen.parts } : {}) },
        }
      );
    },
  });
}

/** The reader of the delivered files: direct outside Docker; inside it, the account folder mounted maps the host path. */
export function createDeliveryFetcher(accounts: AccountsService, inDocker: boolean): FileFetcher {
  return new FileFetcher({
    direct: !inDocker,
    mapHostPath: (filePath) => {
      for (const entry of accounts.entries()) {
        const host = entry.detected.configDir.replace(/\/+$/, '');
        if (host && filePath.startsWith(`${host}/`)) return `${entry.dir.replace(/\/+$/, '')}${filePath.slice(host.length)}`;
      }
      return undefined;
    },
  });
}
