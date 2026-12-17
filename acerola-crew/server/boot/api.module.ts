// Boot of the HTTP API: connects the routes to the stores, the office and the optional parts (each one absent when it is off).
import { isDemoId } from '../../shared/timeline/timeline.module';
import type { AccountsService } from '../accounts/service.module';
import type { CodexLive } from '../sources/codex/live.type';
import type { ServerConfig } from '../config.util';
import type { PgSearch } from '../db/repositories/search.module';
import type { PgTimelineStorage } from '../db/repositories/timeline.module';
import type { DeliveryIndex } from '../deliveries/deliveries.module';
import type { FileFetcher } from '../deliveries/fetcher.module';
import type { DictationService } from '../dictation/dictation.module';
import type { DayStatsService } from '../history/daystats.module';
import type { TimelineRecorder } from '../history/timeline.module';
import { createApiHandler } from '../http/app.module';
import type { Hub } from '../http/sse.module';
import { createPtyRoutes } from '../http/pty.util';
import type { TerminalStreams } from '../http/terminal.module';
import { createTimelineHandler } from '../http/timeline.util';
import { createMessageRoutes } from '../messages/http.util';
import type { MessageRegistry } from '../messages/registry.module';
import type { EngineStore } from '../model/engines.module';
import type { Office } from '../model/office.module';
import type { RoomAliases } from '../model/room-aliases.module';
import type { StyleStore } from '../model/styles.module';
import { createPermissionRoutes } from '../permissions/http.util';
import type { PermissionRegistry } from '../permissions/registry.module';
import type { PtyManager } from '../pty/manager.module';
import type { AttachmentStore } from '../spawn/attachments.module';
import { recentFolders } from '../spawn/folders.module';
import type { SpawnService } from '../spawn/spawn.module';
import type { HistorySet, SourceSet } from '../sources/source.module';
import type { BrandStore } from '../storage/brand.module';
import type { EngineIcons } from '../storage/engine-icons.module';

/** Every part the API routes use; the optional ones are absent when the feature is off. */
export interface ApiParts {
  config: ServerConfig;
  office: Office;
  hub: Hub;
  accounts: AccountsService;
  agents: SourceSet;
  engines: EngineStore;
  styles: StyleStore;
  roomAliases: RoomAliases;
  search: PgSearch;
  timelineStorage: PgTimelineStorage;
  timeline: TimelineRecorder | undefined;
  stats: DayStatsService;
  brandStore: BrandStore | undefined;
  engineIcons: EngineIcons | undefined;
  terminals: TerminalStreams | undefined;
  history: HistorySet | undefined;
  permissions: PermissionRegistry | undefined;
  messages: MessageRegistry | undefined;
  messageFiles: AttachmentStore | undefined;
  ptys: PtyManager | undefined;
  spawn: SpawnService | undefined;
  attachments: AttachmentStore | undefined;
  dictation: DictationService | undefined;
  deliveries: DeliveryIndex | undefined;
  deliveryFiles: FileFetcher | undefined;
  codexLive: CodexLive | undefined;
  codexHookKey: Buffer | undefined;
}

/** The folders offered for a new agent: the recent ones of the history and the rooms of the office, newest first. */
function spawnFolders({ hub, history }: ApiParts): () => Promise<ReturnType<typeof recentFolders>> {
  return async () => {
    const snap = hub.current();
    const last = new Map<string, number>();
    for (const agent of snap.agents) last.set(agent.roomId, Math.max(last.get(agent.roomId) ?? 0, agent.lastEventAt ?? 0));
    const rooms = snap.rooms.filter((room) => !isDemoId(room.id)).map((room) => ({ path: room.path, lastAt: last.get(room.id) ?? 0 }));
    return recentFolders(history ? await history.list().catch(() => []) : [], rooms);
  };
}

/** Updates an engine's settings and tells the office to redraw when it exists. */
function updateEngineRoute({
  engines,
  office,
}: ApiParts): (id: string, patch: Parameters<EngineStore['update']>[1]) => ReturnType<EngineStore['update']> {
  return (id, patch) => {
    const engine = engines.update(id, patch);
    if (engine) office.markDirty();
    return engine;
  };
}

/** Renames a room by the alias of its path; undefined when the room is unknown. */
function renameRoomRoute({
  office,
  roomAliases,
}: ApiParts): (id: string, name: string) => ReturnType<ApiParts['office']['roomName']> | undefined {
  return (id, name) => {
    const path = office.roomPath(id);
    if (!path) return undefined;
    roomAliases.set(path, name);
    office.refreshRoomNames();
    return office.roomName(id);
  };
}

/** The API handler, with every route connected to its part. */
export function createApi(parts: ApiParts): ReturnType<typeof createApiHandler> {
  const { config, office, hub, accounts, agents, styles, search, brandStore, messages, deliveryFiles } = parts;
  return createApiHandler({
    brand: brandStore ? { set: (name, png) => brandStore.set(name, png), remove: (name) => brandStore.remove(name) } : undefined,
    engineIcons: parts.engineIcons,
    search: (text, limit) => search.search(text, limit),
    styles: { list: () => styles.list(), add: (body) => styles.add(body), remove: (id) => styles.remove(id) },
    renameAccount: (id, name) => accounts.rename(id, name),
    updateEngine: updateEngineRoute(parts),
    renameRoom: renameRoomRoute(parts),
    office,
    hub,
    accounts,
    sources: () => agents.sources(),
    version: config.version,
    inDocker: config.inDocker,
    terminal: config.terminal,
    terminals: parts.terminals,
    sessions: parts.history,
    timeline: createTimelineHandler({ storage: parts.timelineStorage, recording: !!parts.timeline }),
    permissions: parts.permissions ? createPermissionRoutes(parts.permissions) : undefined,
    messages: messages
      ? createMessageRoutes(messages, deliveryFiles ? (root) => deliveryFiles.list(root) : undefined, parts.messageFiles)
      : undefined,
    pty: parts.ptys ? createPtyRoutes(parts.ptys) : undefined,
    spawn: parts.spawn,
    attachments: parts.attachments,
    dictation: parts.dictation,
    deliveries: parts.deliveries,
    files: deliveryFiles,
    spawnFolders: spawnFolders(parts),
    codexLive: parts.codexLive,
    codexHookKey: parts.codexHookKey,
    stats: parts.stats,
  });
}
