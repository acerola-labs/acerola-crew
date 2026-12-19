// Crew server: watches the open Claude Code sessions (all accounts),
// keeps the office model and streams it over SSE. No runtime dependencies.
//   npm run dev    -> tsx server/main.ts --dev (Vite in middleware mode, HMR on the same server)
//   npm run demo   -> same, with --demo (simulator on, as CREW_DEMO=1)
//   npm start      -> node dist/server/main.js (serves dist/client)
// The boot steps live in boot/; this file only runs them, in order.
import { AccountsService } from './accounts/service.module';
import { createApi } from './boot/api.module';
import { loadCodexHookKey } from './boot/codex-hook.module';
import { createDeliveryFetcher, createDeliveryIndex, trackSeenAgents } from './boot/deliveries.module';
import { createExplainRefiner } from './boot/explain.module';
import { connectFileStores } from './boot/file-store.module';
import { createHttpServer } from './boot/http.module';
import { createMessageRegistry } from './boot/messages.module';
import { createOffice, type LateBindings } from './boot/office.module';
import { createPtyManager, loadPtySupport } from './boot/pty.module';
import { logStartupReport } from './boot/report.module';
import { installShutdown } from './boot/shutdown.module';
import { startParts } from './boot/start.module';
import { loadStores } from './boot/stores.module';
import { runnableClaudeBin } from './claude-bin.util';
import { codexAccountOf } from './codex/http.util';
import { isTruthy, loadConfig } from './config.util';
import { connectDatabase } from './db/connect-database.module';
import { PgDayStatsStorage } from './db/repositories/daystats.module';
import { PgSearch } from './db/repositories/search.module';
import { PgTimelineStorage } from './db/repositories/timeline.module';
import { createWhisperTranscriber, findWhisper } from './dictation/whisper.module';
import { DictationService } from './dictation/dictation.module';
import { DayStatsService } from './history/daystats.module';
import { TimelineRecorder } from './history/timeline.module';
import { isLoopbackHost } from './http/guard.util';
import { Hub } from './http/sse.module';
import { TerminalStreams } from './http/terminal.module';
import { log } from './log.module';
import { findCodexBin } from './messages/codex.module';
import { PermissionRegistry } from './permissions/registry.module';
import { claudeBinFrom } from './pty/manager.module';
import { createCliRunner, createOpener, SpawnService } from './spawn/spawn.module';
import { AttachmentStore } from './spawn/attachments.module';
import { discoverCodexDirs } from './sources/codex/accounts.util';
import { CodexAppServerService } from './sources/codex/appserver/service.module';
import { CodexHistory } from './sources/codex/history.module';
import type { CodexLive } from './sources/codex/live.type';
import { CodexSource } from './sources/codex/source/source.module';
import { openMainAgent, SessionHistory } from './sources/history.module';
import { OpenCodeSource } from './sources/opencode/source.module';
import { HistorySet, SourceSet } from './sources/source.module';
import { ClaudeWatcher } from './sources/watcher.module';
import { BrandStore } from './storage/brand.module';
import { EngineIcons } from './storage/engine-icons.module';
import { importBrandFiles } from './storage/import-brand.util';

const config = loadConfig();
// Postgres first: nothing else starts until the schema is up to date.
const database = await connectDatabase(config.databaseUrl).catch((err: Error) => {
  log.error(err.message);
  process.exit(1);
});
const startedAt = Date.now();

const { names, roomAliases, accountNames, engines, styles } = await loadStores(config, database.db);
const { objectStore, fileStore } = await connectFileStores(config, database.db);
const brandStore = fileStore ? new BrandStore(fileStore) : undefined;
await brandStore?.load();
if (brandStore) await importBrandFiles([config.dataDir, ...config.legacyDirs], brandStore);

// Office, accounts and agent sources reference each other (change notices / sources): late binding.
const late: LateBindings = {};
const accounts = new AccountsService({
  names: accountNames,
  dirs: config.claudeDirs,
  home: config.home,
  env: process.env,
  usageDir: config.usageDir,
  onChange: () => late.office?.markDirty(),
});
const office = createOffice({ config, late, names, roomAliases, accounts, engines, files: !!fileStore, startedAt });
// Agent sources, one per tool (sources/source.ts): Claude Code's and, after it, Codex's (when there are Codex folders;
// CREW_CODEX=0 turns it off), with its history in the HistorySet below and the accounts registered by it itself
// (accounts.setProviderAccounts). `codex` also receives the events from the Codex hooks (CodexLive).
const claude = new ClaudeWatcher({ accounts, office, inDocker: config.inDocker });
const agents = new SourceSet([claude]);
const codexDirs = config.codex ? discoverCodexDirs(process.env, config.home) : [];
// Each thread's turn goes to the parallel channel (created further below, only when it is on), which frees the thread
// from a closed TUI: read at each notice, through the late binding.
const codex = codexDirs.length
  ? new CodexSource({
      accounts,
      office,
      dirs: codexDirs,
      env: process.env,
      home: config.home,
      onTurn: (account, thread, open) => late.codexAppServer?.setTurnOpen(account, thread, open),
    })
  : undefined;
if (codex) agents.add(codex);
// OpenCode source (sources/opencode/): off by default; turn it on with CREW_OPENCODE_URL (see config.ts).
const opencode = config.opencode ? new OpenCodeSource({ accounts, office, config: config.opencode }) : undefined;
if (opencode) agents.add(opencode);
// Events from the Codex hooks (POST /api/codex/events, mod/crew-codex/hook.mjs): they go to the live Codex source
// (CodexLive); without it (no Codex folder or CREW_CODEX=0) the route answers {ok: false}.
const codexLive: CodexLive | undefined = codex;
const codexHookKey = loadCodexHookKey(config, !!codex);
late.office = office;
late.agents = agents;
// Page that can answer for the office: only with the local Host.
const hub = new Hub(office, {
  canAnswer: (req) => isLoopbackHost(req.headers.host),
});
// "My day": samples the office every second and persists it to the database (see history/daystats.ts).
const stats = new DayStatsService({ storage: new PgDayStatsStorage(database.db), snapshot: () => hub.current() });
await stats.load();
// Terminal: only exists with local bind (see terminalOffReason in config.ts).
// Each agent with its tool's parser (Claude Code's by default).
const terminals = config.terminal
  ? new TerminalStreams({ office, transcriptPathOf: (id) => agents.transcriptPathOf(id), parserFor: (id) => agents.parserFor(id) })
  : undefined;
// Terminal history (recent sessions, open or closed, of all tools): same lock.
const history = config.terminal
  ? new HistorySet([
      new SessionHistory({ accounts: () => accounts.entries(), openAgentOf: (acc, sid) => openMainAgent(office.list(), acc, sid) }),
    ])
  : undefined;
if (history && codex)
  history.add(
    new CodexHistory({ accounts: () => accounts.entriesOf('codex'), openAgentOf: (acc, sid) => openMainAgent(office.list(), acc, sid) }),
  );
// Deliveries: the end of each request, read from the transcripts of the history (same lock as the terminal).
const seenAgents = trackSeenAgents(office);
const deliveries = history ? createDeliveryIndex({ history, office, seenAgents }) : undefined;
const deliveryFiles = deliveries ? createDeliveryFetcher(accounts, config.inDocker) : undefined;
// Timeline of the timelapse: records each new snapshot (throttled) in Postgres (history.timeline_frames).
const timelineStorage = new PgTimelineStorage(database.db);
const timeline = config.timeline ? new TimelineRecorder({ storage: timelineStorage }) : undefined;
await timeline?.init();
if (timeline) hub.onSnapshot((snap) => timeline.ingest(snap));
const explainRefiner = createExplainRefiner();

// Answering for the office (PermissionRequest hook): acts on the sessions, so it follows the same lock.
const permissions = config.terminal
  ? new PermissionRegistry({
      office,
      viewers: () => hub.localSize,
      // Only Claude Code: the lookup of the answer given in the terminal reads its transcript format.
      transcriptPathOf: (id) => claude.transcriptPathOf(id),
      // Codex hook requests: the account by the CODEX_HOME folder it sends.
      codexAccount: (account, codexHome) => codexAccountOf(accounts.entriesOf('codex'), account, codexHome),
      demoDecide: (id, decision) => office.decideDemoPermission(id, decision),
      demoDetail: (id) => office.demoPermission(id),
      home: () => config.home,
      refine: explainRefiner,
    })
  : undefined;
late.permissions = permissions;
// Codex approval in the terminal through the office (parallel channel, sources/codex/appserver/service.ts): joins the
// app-server daemon that the TUI already started on each Codex account (never starts it). Same lock as the terminal,
// outside Docker, and CREW_CODEX_APPSERVER=0 turns it off (config.codexAppServer). The binary is searched for here,
// apart from the one for messages (which is only searched when they are on).
const codexAppServerBin = codex && config.codexAppServer ? findCodexBin(process.env) : undefined;
const codexAppServer =
  permissions && codex && config.codexAppServer
    ? new CodexAppServerService({
        accounts: () => accounts.entriesOf('codex').map((entry) => ({ id: entry.id, home: entry.detected.configDir })),
        registry: permissions,
        codexBin: codexAppServerBin,
        version: config.version,
      })
    : undefined;
late.codexAppServer = codexAppServer;
permissions?.setParallelSink(codexAppServer);
// Messages from the office (crew-mensagens plugin): they enter the session as if you had typed them, so they follow the
// same lock (and CREW_MENSAGENS=0 turns only them off). To Codex they go through `codex queue` (messages/codex.ts):
// outside Docker the server runs the command itself (CREW_CODEX_BIN or `codex` from the PATH); in Docker, the host
// helper (npm run codex:bridge).
const codexBin = config.messages && !config.inDocker ? findCodexBin(process.env) : undefined;
// Interactive terminal and New agent: both run Claude Code on this computer, so they ask for the same release,
// CREW_PTY=1 (accepts the same values as CREW_TERMINAL).
const ptyFlag = process.env.CREW_PTY?.trim();
const ptyOptIn = isTruthy(ptyFlag);
// New agent from the office (background Claude Code session, or the Claude app's screen filled in): the release above
// plus the messages lock. In Docker, the host helper (npm run codex:bridge) runs it.
const spawnOn = config.messages && ptyOptIn;
const attachments = spawnOn ? new AttachmentStore() : undefined;
const spawnBin = config.inDocker ? undefined : runnableClaudeBin(process.env);
const spawn = spawnOn
  ? new SpawnService(
      config.inDocker ? { attachments } : { opener: createOpener(), cli: spawnBin ? createCliRunner(spawnBin) : undefined, attachments },
    )
  : undefined;
// Dictation: in Docker the host helper transcribes; in Node, the server does, if it finds the local Whisper.
const whisper = config.messages && !config.inDocker ? findWhisper() : undefined;
const dictation = config.messages
  ? new DictationService(whisper && !('missing' in whisper) ? { transcriber: createWhisperTranscriber(whisper) } : {})
  : undefined;
// Message attachments (images and files pasted or dragged into the box): written to the session's computer, in
// ~/.crew/attachments/, and the message carries the paths. In Node the server writes; in Docker, the host helper.
const messageFiles = config.messages && (!config.inDocker || deliveryFiles) ? new AttachmentStore() : undefined;
const messages = config.messages
  ? createMessageRegistry({ office, accounts, inDocker: config.inDocker, codexBin, deliveryFiles, messageFiles })
  : undefined;
late.messages = messages;

// Interactive terminal (open/take over sessions and end agents): opt-in with CREW_PTY=1, only with local bind, outside
// Docker, with node-pty and the claude executable on the PATH.
const claudeBin = claudeBinFrom();
const ptySupport = await loadPtySupport({ config, ptyFlag, ptyOptIn, claudeBin });
const ptys = createPtyManager({ support: ptySupport, claudeBin, config, accounts, office });
const { ptyOff } = ptySupport;
late.ptys = ptys;
late.ptyOff = ptyOff;

const ticker = startParts({ demo: config.demo, office, agents, accounts, hub, timeline, permissions, codexAppServer, messages, stats });

const api = createApi({
  config,
  office,
  hub,
  accounts,
  agents,
  engines,
  styles,
  roomAliases,
  search: new PgSearch(database.db),
  timelineStorage,
  timeline,
  stats,
  brandStore,
  engineIcons: fileStore ? new EngineIcons(fileStore, engines, () => office.markDirty()) : undefined,
  terminals,
  history,
  permissions,
  messages,
  messageFiles,
  ptys,
  spawn,
  attachments,
  dictation,
  deliveries,
  deliveryFiles,
  codexLive,
  codexHookKey,
});

const { server, closeVite } = await createHttpServer({ config, api, brandStore });

server.listen(config.port, config.host, () =>
  logStartupReport({
    config,
    accounts,
    agents,
    office,
    codex,
    codexAppServer,
    codexAppServerBin,
    codexBin,
    ptys,
    ptyOff,
    claudeBin,
    ptyOptIn,
    spawn,
    spawnBin,
    timeline,
  }),
);

installShutdown({
  ticker,
  stats,
  agents,
  accounts,
  hub,
  terminals,
  timeline,
  codexAppServer,
  permissions,
  messages,
  ptys,
  names,
  roomAliases,
  accountNames,
  engines,
  styles,
  objectStore,
  database,
  closeVite,
  server,
});
