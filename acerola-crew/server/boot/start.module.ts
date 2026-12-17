// Boot of the running parts: starts the sources, the hub, the recorders and the clock of the office.
import { tr } from '../../shared/i18n.module';
import type { AccountsService } from '../accounts/service.module';
import type { DayStatsService } from '../history/daystats.module';
import type { TimelineRecorder } from '../history/timeline.module';
import type { Hub } from '../http/sse.module';
import { errMsg, log } from '../log.module';
import type { MessageRegistry } from '../messages/registry.module';
import type { Office } from '../model/office.module';
import type { PermissionRegistry } from '../permissions/registry.module';
import type { CodexAppServerService } from '../sources/codex/appserver/service.module';
import type { SourceSet } from '../sources/source.module';

/** The parts that start working when the boot is done. */
export interface StartParts {
  demo: boolean;
  office: Office;
  agents: SourceSet;
  accounts: AccountsService;
  hub: Hub;
  timeline: TimelineRecorder | undefined;
  permissions: PermissionRegistry | undefined;
  codexAppServer: CodexAppServerService | undefined;
  messages: MessageRegistry | undefined;
  stats: DayStatsService;
}

/** Starts everything, in order, and returns the clock of the office (stopped by the shutdown). */
export function startParts(parts: StartParts): ReturnType<typeof setInterval> {
  const { office, agents, accounts, hub, timeline } = parts;
  if (parts.demo) office.setDemo(true);
  // The synchronous sources (Claude Code's) finish the boot here, before the hub starts streaming.
  void agents.start();
  accounts.start();
  hub.start();
  if (timeline) {
    timeline.start();
    timeline.ingest(hub.current());
  }
  parts.permissions?.start();
  parts.codexAppServer?.start();
  parts.messages?.start();
  parts.stats.start();
  return setInterval(() => {
    try {
      office.tick();
    } catch (err) {
      log.warnOnce(`tick:${errMsg(err)}`, tr('Falha no relógio do escritório: {0}', [errMsg(err)]));
    }
  }, 250);
}
