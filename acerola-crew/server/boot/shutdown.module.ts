// Boot of the shutdown: on SIGINT/SIGTERM (and Ctrl+Break on Windows) everything stops, the pending writes go out and the
// connections close.
import type http from 'node:http';
import { tr } from '../../shared/i18n.module';
import type { AccountNames } from '../accounts/names.module';
import type { AccountsService } from '../accounts/service.module';
import type { Database } from '../db/connect-database.module';
import type { DayStatsService } from '../history/daystats.module';
import type { TimelineRecorder } from '../history/timeline.module';
import type { Hub } from '../http/sse.module';
import type { TerminalStreams } from '../http/terminal.module';
import { log } from '../log.module';
import type { MessageRegistry } from '../messages/registry.module';
import type { EngineStore } from '../model/engines.module';
import type { NameStore } from '../model/names.module';
import type { RoomAliases } from '../model/room-aliases.module';
import type { StyleStore } from '../model/styles.module';
import type { PermissionRegistry } from '../permissions/registry.module';
import type { PtyManager } from '../pty/manager.module';
import type { CodexAppServerService } from '../sources/codex/appserver/service.module';
import type { SourceSet } from '../sources/source.module';
import type { S3ObjectStore } from '../storage/object-store.module';

/** Everything that has to stop, and the stores that have pending writes. */
export interface ShutdownParts {
  ticker: ReturnType<typeof setInterval>;
  stats: DayStatsService;
  agents: SourceSet;
  accounts: AccountsService;
  hub: Hub;
  terminals: TerminalStreams | undefined;
  timeline: TimelineRecorder | undefined;
  codexAppServer: CodexAppServerService | undefined;
  permissions: PermissionRegistry | undefined;
  messages: MessageRegistry | undefined;
  ptys: PtyManager | undefined;
  names: NameStore;
  roomAliases: RoomAliases;
  accountNames: AccountNames;
  engines: EngineStore;
  styles: StyleStore;
  objectStore: S3ObjectStore | undefined;
  database: Database;
  closeVite: (() => Promise<void>) | undefined;
  server: http.Server;
}

/** Stops the live parts; returns the promises of the ones that finish later (the stats and the timeline). */
function stopLiveParts(parts: ShutdownParts): Array<Promise<void> | undefined> {
  clearInterval(parts.ticker);
  const statsStopped = parts.stats.stop();
  parts.agents.stop();
  parts.accounts.stop();
  parts.hub.stop();
  parts.terminals?.stop();
  const timelineStopped = parts.timeline?.stop();
  parts.codexAppServer?.stop();
  parts.permissions?.stop();
  parts.messages?.stop();
  parts.ptys?.stopAll();
  return [statsStopped, timelineStopped];
}

/** Runs the shutdown once: stops, writes what is pending, closes the connections and exits. */
function shutdown(signal: string, parts: ShutdownParts): void {
  log.info(tr('Encerrando ({0})…', [signal]));
  const [statsStopped, timelineStopped] = stopLiveParts(parts);
  // Pending writes go out before the connections close.
  void Promise.all([
    statsStopped,
    timelineStopped,
    parts.names.flush(),
    parts.roomAliases.flush(),
    parts.accountNames.flush(),
    parts.engines.flush(),
    parts.styles.flush(),
  ]).finally(() => {
    parts.objectStore?.close();
    return parts.database.close();
  });
  void parts.closeVite?.();
  parts.server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_500).unref();
}

/** Installs the signal handlers that shut the server down (only the first signal counts). */
export function installShutdown(parts: ShutdownParts): void {
  let shuttingDown = false;
  const onSignal = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    shutdown(signal, parts);
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
  // Ctrl+Break in the Windows console (on macOS and Linux, Node only ignores the registration).
  process.on('SIGBREAK', () => onSignal('SIGBREAK'));
}
