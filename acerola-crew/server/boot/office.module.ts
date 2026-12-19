// Boot of the office model. The office, the accounts and the agent sources reference each other (change notices / sources), so
// the parts that come later are bound late.
import { tr } from '../../shared/i18n.module';
import type { AccountsService } from '../accounts/service.module';
import { createBuildReader } from '../build.util';
import type { ServerConfig } from '../config.util';
import type { MessageRegistry } from '../messages/registry.module';
import type { EngineStore } from '../model/engines.module';
import type { NameStore } from '../model/names.module';
import { Office } from '../model/office.module';
import type { RoomAliases } from '../model/room-aliases.module';
import type { PermissionRegistry } from '../permissions/registry.module';
import type { PtyManager } from '../pty/manager.module';
import type { CodexAppServerService } from '../sources/codex/appserver/service.module';
import type { SourceSet } from '../sources/source.module';

/** The parts that are created after the office and read by it (or by the accounts) at each notice. */
export interface LateBindings {
  office?: Office;
  agents?: SourceSet;
  permissions?: PermissionRegistry;
  messages?: MessageRegistry;
  codexAppServer?: CodexAppServerService;
  ptys?: PtyManager;
  ptyOff?: string;
}

/** What the office is built from. */
export interface OfficeInput {
  config: ServerConfig;
  late: LateBindings;
  names: NameStore;
  roomAliases: RoomAliases;
  accounts: AccountsService;
  engines: EngineStore;
  /** Whether the file store is on (the brand and the engine icons). */
  files: boolean;
  startedAt: number;
}

/** The office model, reading the late-bound parts through `late`. */
export function createOffice({ config, late, names, roomAliases, accounts, engines, files, startedAt }: OfficeInput): Office {
  return new Office({
    names,
    roomAlias: (path) => roomAliases.get(path),
    roomTitles: config.roomTitles,
    version: config.version,
    // In dev mode Vite serves the client straight from the source code: there is no build to compare.
    build: config.dev ? undefined : createBuildReader(config.rootDir),
    startedAt,
    accounts: (sessions) => accounts.list(sessions),
    sources: () => late.agents?.sources() ?? [],
    accountName: (id) => accounts.displayName(id),
    engines: () => engines.list(),
    files,
    terminal: config.terminal,
    permissions: () => late.permissions?.snapshot() ?? new Map(),
    messages: config.messages ? () => late.messages?.reachable() ?? new Set() : undefined,
    ptys: () =>
      late.ptys
        ? { status: late.ptys.status(), list: late.ptys.list() }
        : { status: { enabled: false, reason: late.ptyOff ?? tr('desligado') }, list: [] },
  });
}
