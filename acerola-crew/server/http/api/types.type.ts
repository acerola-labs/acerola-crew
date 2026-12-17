// Types of the API router: what it needs from the server (ApiDeps) and what each route handler receives for one request.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SearchHit } from '../../db/repositories/search.module';
import type { BrandName } from '../../storage/brand.module';
import type { EngineIconImage } from '../../storage/engine-icons.module';
import type { CharacterStyle } from '../../model/styles.module';
import type { EngineInfo, SourceInfo } from '../../../shared/types.type';
import type { AccountsService } from '../../accounts/service.module';
import type { CodexHookAuth } from '../../codex/http.util';
import type { DayStatsService } from '../../history/daystats.module';
import type { Office } from '../../model/office.module';
import type { CodexLive } from '../../sources/codex/live.type';
import type { SessionLookup } from '../../sources/source.module';
import type { Hub } from '../sse.module';
import type { TerminalStreams } from '../terminal.module';
import type { SpawnService } from '../../spawn/spawn.module';
import type { AttachmentStore } from '../../spawn/attachments.module';
import type { SpawnFolder } from '../../spawn/folders.module';
import type { DictationService } from '../../dictation/dictation.module';
import type { DeliveryIndex } from '../../deliveries/deliveries.module';
import type { FileFetcher } from '../../deliveries/fetcher.module';

/** Everything the `/api/*` router needs: the office, the hub, the accounts and the optional features (each one is off when absent). */
export interface ApiDeps {
  office: Office;
  hub: Hub;
  accounts: AccountsService;
  sources: () => SourceInfo[];
  version: string;
  inDocker: boolean;
  /** Terminal on (ServerConfig.terminal: only with a local bind). */
  terminal?: boolean;
  /** Terminal streams; without them the feature stays off even with `terminal`. */
  terminals?: TerminalStreams;
  /**
   * Terminal session history (GET /api/sessions/*, http/sessions.ts): the HistorySet of all tools
   * (or one provider alone); same lock as the terminal.
   */
  sessions?: SessionLookup;
  /** Timelapse routes (/api/timeline/*, see http/timeline.ts); returns false for the rest. */
  timeline?: (req: IncomingMessage, res: ServerResponse, url: URL) => boolean;
  /**
   * Routes of /api/permissions (answering from the office, server/permissions/http.ts). They only exist with a local bind
   * (ServerConfig.terminal); the local Host lock is checked here before they are called. `codexHook` is the guard for the
   * Codex hook calls, the same one as POST /api/codex/events (a single set of nonces): only the Codex hook calls (provider
   * 'codex') are checked with verifyHookCall (codex/http.ts) and refuse 'denied' with 403. The Claude hook calls never are:
   * in Docker they also arrive through the gateway without proof, and keep only the usual lock.
   */
  permissions?: (req: IncomingMessage, res: ServerResponse, path: string, codexHook: CodexHookAuth) => void;
  /**
   * Message routes from the office (/api/messages, the plugin's inbox at /api/mod/inbox and the Codex helper's at
   * /api/codex/bridge/*, server/messages/http.ts). They only exist with ServerConfig.messages (the terminal lock and
   * CREW_MENSAGENS); the local Host lock is checked here before they are called.
   */
  messages?: (req: IncomingMessage, res: ServerResponse, path: string) => void;
  /**
   * Interactive terminal and agent actions (/api/pty/*, POST /api/agents/:id/stop|takeover; http/pty.ts).
   * Absent = off (without CREW_PTY=1, in Docker, without node-pty or without a local bind).
   */
  pty?: (req: IncomingMessage, res: ServerResponse, path: string) => void;
  /**
   * Live Codex source: receives the Codex hook events (POST /api/codex/events, server/codex/http.ts). Without it the
   * route answers {ok: false}. Only with a local Host and the hook guard (verifyHookCall: via loopback or, in Docker,
   * with a nonce and proof from the local hook key); the events only observe: they do not depend on the terminal lock.
   */
  codexLive?: CodexLive;
  /**
   * Local key of the Codex hook (server/codex/key.ts): outside Docker, ~/.crew/codex-hook.key; in Docker, the file
   * that docker:up mounts. Without it, no hook call from outside the loopback is accepted.
   */
  codexHookKey?: Buffer;
  /** New agent from the office (/api/spawn and, for the host helper, /api/host/spawn/*; server/spawn/spawn.ts). */
  spawn?: SpawnService;
  /** Folders suggested in "New agent" (GET /api/spawn/folders; spawn/folders.ts): recent projects. */
  spawnFolders?: () => Promise<SpawnFolder[]>;
  /** Attachments of "New agent" (POST /api/spawn/attachments; spawn/attachments.ts). */
  attachments?: AttachmentStore;
  /** Dictation (/api/dictation and, for the host helper, /api/host/dictation/*; dictation/dictation.ts). */
  dictation?: DictationService;
  /** Deliveries (GET /api/deliveries and the attachments at /api/deliveries/file/:id; deliveries/deliveries.ts). */
  deliveries?: DeliveryIndex;
  /** Who reads the delivery files (and, for the host helper, /api/host/files/*; deliveries/fetcher.ts). */
  files?: FileFetcher;
  /** Renames the room (POST /api/rooms/rename {id, name}; empty goes back to the default). Returns the name in use, or undefined if the room does not exist. */
  renameRoom?: (id: string, name: string) => string | undefined;
  /** Renames an account (POST /api/accounts/rename {id, name}; empty goes back to the detected name). Returns the name now shown, or undefined if there is no such account. */
  renameAccount?: (id: string, name: string) => string | undefined;
  /** Changes the name and/or color of an engine (POST /api/engines/update {id, name?, color?}). Returns the engine, or undefined if it does not exist; throws RangeError on a bad value. */
  updateEngine?: (id: string, patch: { name?: unknown; color?: unknown }) => EngineInfo | undefined;
  /**
   * Saved character styles (GET/POST /api/styles, DELETE /api/styles/:id). `add` throws RangeError for a bad body and
   * StyleLimitError at the limit; `remove` returns false for an unknown id.
   */
  /** Custom brand PNGs in the file store (PUT/DELETE /api/brand/logo|signage). Absent: the file store is off. */
  brand?: { set: (name: BrandName, png: Buffer) => Promise<void>; remove: (name: BrandName) => Promise<boolean> };
  /** Engine icons in the file store (PUT/DELETE/GET /api/engines/:id/icon). Absent: the file store is off. */
  engineIcons?: {
    set: (id: string, png: Buffer) => Promise<EngineInfo | undefined>;
    remove: (id: string) => Promise<EngineInfo | undefined>;
    read: (id: string) => Promise<EngineIconImage | null>;
  };
  /** Full-text search over what the user named (GET /api/search?q=&limit=; db/repositories/search.ts). */
  search?: (text: string, limit: number) => Promise<SearchHit[]>;
  styles?: { list: () => CharacterStyle[]; add: (body: unknown) => CharacterStyle; remove: (id: string) => boolean };
  /** Stats for "My day" (GET /api/stats, http/stats.ts). */
  stats?: DayStatsService;
}

/** What every request shares: the dependencies and the two things worked out once from them. */
export interface ApiShared {
  deps: ApiDeps;
  /** Terminal streams, only when the terminal is on. */
  terminals: TerminalStreams | undefined;
  /** Guard of the Codex hook calls (one set of nonces for the whole server). */
  codexHook: CodexHookAuth;
}

/** One API request, as the route handlers receive it. */
export interface ApiContext {
  shared: ApiShared;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  path: string;
  method: string;
  /** GET or HEAD. */
  isRead: boolean;
  /** The "this computer only" lock: the request's Host is loopback. */
  trusted: boolean;
}

/** A route of the API: whether it takes the path, and what it does with the request. */
export interface ApiRoute {
  matches: (path: string) => boolean;
  handle: (context: ApiContext) => void;
}
