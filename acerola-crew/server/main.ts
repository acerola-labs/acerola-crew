// Crew server: watches the open Claude Code sessions (all accounts),
// keeps the office model and streams it over SSE. No runtime dependencies.
//   npm run dev    -> tsx server/main.ts --dev (Vite in middleware mode, HMR on the same server)
//   npm run demo   -> same, with --demo (simulator on, as CREW_DEMO=1)
//   npm start      -> node dist/server/main.js (serves dist/client)
import http from 'node:http';
import { basename, dirname, join } from 'node:path';
import { codexDirsRefused, isDefaultDir } from './accounts/detect.module';
import { AccountsService } from './accounts/service.module';
import { connectDatabase } from './db/connect-database.module';
import { importLegacyFiles } from './db/import-legacy.util';
import { PgAccountNameStorage, PgEngineStorage } from './db/repositories/engines.module';
import { PgDayStatsStorage } from './db/repositories/daystats.module';
import { PgTimelineStorage } from './db/repositories/timeline.module';
import { PgNamesStorage, PgRoomAliasStorage } from './db/repositories/names.module';
import { PgSearch } from './db/repositories/search.module';
import { PgStyleStorage } from './db/repositories/styles.module';
import { StyleStore } from './model/styles.module';
import { AccountNames } from './accounts/names.module';
import { EngineStore } from './model/engines.module';
import { codexAppServerOffReason, isTruthy, loadConfig, messagesOffReason, terminalOffReason } from './config.util';
import { createApiHandler, sendJson } from './http/app.module';
import { createRequestGuard, isLoopbackHost } from './http/guard.util';
import { Hub } from './http/sse.module';
import { createBrandHandler } from './http/brand.module';
import { PgFileRegistry } from './db/repositories/files.module';
import { BrandStore } from './storage/brand.module';
import { EngineIcons } from './storage/engine-icons.module';
import { FileStore } from './storage/file-store.module';
import { importBrandFiles } from './storage/import-brand.util';
import { S3ObjectStore } from './storage/object-store.module';
import { createStaticHandler } from './http/static.module';
import { TerminalStreams } from './http/terminal.module';
import { createTimelineHandler } from './http/timeline.util';
import { TimelineRecorder } from './history/timeline.module';
import { DayStatsService } from './history/daystats.module';
import { errMsg, log } from './log.module';
import { NameStore } from './model/names.module';
import { Office } from './model/office.module';
import { RoomAliases } from './model/room-aliases.module';
import { createPtyRoutes } from './http/pty.util';
import { claudeBinFrom, isExecutableFile, loadPty, PtyManager, type ScreenFactory, type SpawnPty } from './pty/manager.module';
import { loadHeadlessScreen } from './pty/screen.util';
import { openMainAgent, SessionHistory } from './sources/history.module';
import { HistorySet, SourceSet } from './sources/source.module';
import { createPermissionRoutes } from './permissions/http.util';
import { PermissionRegistry } from './permissions/registry.module';
import { codexAccountOf } from './codex/http.util';
import { HOOK_KEY_FILE, loadHookKey } from './codex/key.module';
import { createCodexQueueRunner, findCodexBin } from './messages/codex.module';
import { createMessageRoutes } from './messages/http.util';
import { MessageRegistry } from './messages/registry.module';
import { CodexAppServerService } from './sources/codex/appserver/service.module';
import type { CodexLive } from './sources/codex/live.type';
import { ClaudeWatcher } from './sources/watcher.module';
import { discoverCodexDirs } from './sources/codex/accounts.util';
import { CodexHistory } from './sources/codex/history.module';
import { CodexSource } from './sources/codex/source/source.module';
import { OpenCodeSource } from './sources/opencode/source.module';
import { createBuildReader } from './build.util';
import { getLocale, tr } from '../shared/i18n.module';
import type { PermissionRequestInfo, PlainExplanation } from '../shared/types.type';
import { createCliRunner, createOpener, SpawnService } from './spawn/spawn.module';
import { runnableClaudeBin } from './claude-bin.util';
import { createClaudeRefiner } from './permissions/explain-claude.module';
import { AttachmentStore, attachmentsRoot, pruneAttachments, writeAttachments } from './spawn/attachments.module';
import { recentFolders } from './spawn/folders.module';
import { isDemoId } from '../shared/timeline/timeline.module';
import { DictationService } from './dictation/dictation.module';
import { createWhisperTranscriber, findWhisper } from './dictation/whisper.module';
import { DeliveryIndex } from './deliveries/deliveries.module';
import { FileFetcher } from './deliveries/fetcher.module';
import type { AgentInfo } from '../shared/types.type';

const config = loadConfig();
// Postgres first: nothing else starts until the schema is up to date.
const database = await connectDatabase(config.databaseUrl).catch((err: Error) => {
  log.error(err.message);
  process.exit(1);
});
const startedAt = Date.now();

// What the app kept in JSON files before the database existed is imported once, then the stores read from Postgres.
await importLegacyFiles(database.db, [config.dataDir, ...config.legacyDirs]);
const names = new NameStore(new PgNamesStorage(database.db));
await names.load();
// Room names chosen by the user (right click > Rename).
const roomAliases = new RoomAliases(new PgRoomAliasStorage(database.db));
await roomAliases.load();
// Names the user chose for the accounts and the engines.
const accountNames = new AccountNames(new PgAccountNameStorage(database.db));
await accountNames.load();
const engines = new EngineStore(new PgEngineStorage(database.db));
await engines.load();
const styles = new StyleStore(new PgStyleStorage(database.db));
await styles.load();
// The files the app owns (the brand, the engine icons) live in an S3-compatible bucket. Optional: without it, or while it is
// down, those features are off and the app runs with the default brand.
let objectStore: S3ObjectStore | undefined;
let fileStore: FileStore | undefined;
if (config.s3) {
  const candidate = new S3ObjectStore(config.s3);
  try {
    await candidate.check();
    objectStore = candidate;
    fileStore = new FileStore(candidate, new PgFileRegistry(database.db));
  } catch (err) {
    candidate.close();
    log.warn(
      `the file store (${config.s3.endpoint}, bucket ${config.s3.bucket}) is not reachable (${errMsg(err)}); the custom brand and the engine icons stay off.`,
    );
  }
} else if (config.s3Warning) {
  log.warn(config.s3Warning);
}
const brandStore = fileStore ? new BrandStore(fileStore) : undefined;
await brandStore?.load();
if (brandStore) await importBrandFiles([config.dataDir, ...config.legacyDirs], brandStore);

// Office, accounts and agent sources reference each other (change notices / sources): late binding.
const late: {
  office?: Office;
  agents?: SourceSet;
  permissions?: PermissionRegistry;
  messages?: MessageRegistry;
  codexAppServer?: CodexAppServerService;
  ptys?: PtyManager;
  ptyOff?: string;
} = {};
const accounts = new AccountsService({
  names: accountNames,
  dirs: config.claudeDirs,
  home: config.home,
  env: process.env,
  usageDir: config.usageDir,
  onChange: () => late.office?.markDirty(),
});
const office = new Office({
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
  files: !!fileStore,
  terminal: config.terminal,
  permissions: () => late.permissions?.snapshot() ?? new Map(),
  messages: config.messages ? () => late.messages?.reachable() ?? new Set() : undefined,
  ptys: () =>
    late.ptys
      ? { status: late.ptys.status(), list: late.ptys.list() }
      : { status: { enabled: false, reason: late.ptyOff ?? tr('desligado') }, list: [] },
});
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
// Local key of the Codex hook (codex/key.ts), only with Codex in the office: the proof of the hook calls that do not
// come through the loopback (in Docker, all of them). Outside Docker, ~/.crew/codex-hook.key (the folder of the
// codex-hook.json that the hook reads), created if missing; in Docker, only read from the file that docker:up mounts
// (CREW_CODEX_HOOK_KEY, ending in codex-hook.key).
function loadCodexHookKey(): Buffer | undefined {
  if (!config.inDocker) return loadHookKey(join(config.home, '.crew'), { create: true });
  const file = process.env.CREW_CODEX_HOOK_KEY?.trim();
  return file && basename(file) === HOOK_KEY_FILE ? loadHookKey(dirname(file)) : undefined;
}
const codexHookKey = codex ? loadCodexHookKey() : undefined;
if (codex && !codexHookKey) {
  log.warn(
    config.inDocker
      ? tr(
          'Codex: sem a chave do hook (CREW_CODEX_HOOK_KEY); os eventos do hook do Codex vão ser recusados no container. Rode o npm run docker:up de novo.',
        )
      : tr(
          'Codex: não consegui ler nem criar {0} (precisa ter 32 bytes; apague para recriar); as chamadas do hook do Codex só valem pelo loopback.',
          [join(config.home, '.crew', HOOK_KEY_FILE)],
        ),
  );
}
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
// Last state of each session's agent: deliveries from those who already left the office (without agentId) keep name and avatar.
// shortcut: in memory only, gone when the server restarts; persist it if this bothers anyone.
const seenAgents = new Map<string, AgentInfo>();
office.onChange(() => {
  for (const agent of office.list()) if (agent.kind === 'main') seenAgents.set(`${agent.account}:${agent.sessionId}`, agent);
});
// Deliveries: the end of each request, read from the transcripts of the history (same lock as the terminal). The
// delivered files are read here (Node, or an account folder mounted in Docker) or by the host helper.
const deliveries = history
  ? new DeliveryIndex({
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
    })
  : undefined;
const deliveryFiles = deliveries
  ? new FileFetcher({
      direct: !config.inDocker,
      mapHostPath: (filePath) => {
        for (const entry of accounts.entries()) {
          const host = entry.detected.configDir.replace(/\/+$/, '');
          if (host && filePath.startsWith(`${host}/`)) return `${entry.dir.replace(/\/+$/, '')}${filePath.slice(host.length)}`;
        }
        return undefined;
      },
    })
  : undefined;
// Timeline of the timelapse: records each new snapshot (throttled) in Postgres (history.timeline_frames).
const timelineStorage = new PgTimelineStorage(database.db);
const timeline = config.timeline ? new TimelineRecorder({ storage: timelineStorage }) : undefined;
await timeline?.init();
if (timeline) hub.onSnapshot((snap) => timeline.ingest(snap));
// Plain-language explanation of the requests (shared/explain.ts), refined by the local Claude Code: opt-in with
// CREW_EXPLICAR=claude (uses the plan of whoever runs Crew; without `claude`, only the automatic explanation stays).
const explicar = process.env.CREW_EXPLICAR?.trim().toLowerCase();
let explainRefiner: ((info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined>) | undefined;
if (explicar === 'claude') {
  const bin = runnableClaudeBin();
  if (bin) {
    explainRefiner = createClaudeRefiner({ claudeBin: bin });
    log.info(
      tr('Explicação dos pedidos refinada pelo Claude Code local (CREW_EXPLICAR=claude): usa o seu plano, uma chamada curta por pedido.'),
    );
  } else log.warn(tr('CREW_EXPLICAR=claude, mas o executável "claude" não foi encontrado: fica só a explicação automática.'));
} else if (explicar && explicar !== '0' && explicar !== 'off' && explicar !== 'false' && explicar !== 'no') {
  log.warn(tr('CREW_EXPLICAR={0} não é reconhecido (só "claude"): fica só a explicação automática.', [explicar]));
}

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
  ? new MessageRegistry({
      office,
      attachments: messageFiles
        ? {
            store: messageFiles,
            write: config.inDocker
              ? (id, files) => deliveryFiles!.write(id, files)
              : async (id, files) => {
                  const root = attachmentsRoot();
                  pruneAttachments(root);
                  return writeAttachments(root, id, files);
                },
          }
        : undefined,
      demoAgent: (id) => office.demoAgent(id),
      demoDeliver: (id, text) => office.deliverDemoMessage(id, text),
      codex: {
        run: codexBin ? createCodexQueueRunner(codexBin) : undefined,
        homeOf: (account) => accounts.entriesOf('codex').find((entry) => entry.id === account)?.detected.configDir,
      },
    })
  : undefined;
late.messages = messages;

// Interactive terminal (open/take over sessions and end agents): opt-in with CREW_PTY=1, only with local bind, outside
// Docker, with node-pty and the claude executable on the PATH.
const claudeBinSetting = process.env.CREW_CLAUDE_BIN?.trim();
const claudeBin = claudeBinFrom();
let spawnPty: SpawnPty | null = null;
let ptyScreen: ScreenFactory | undefined;
let ptyOff: string | undefined;
if (!ptyOptIn) ptyOff = ptyFlag ? tr('desligado por CREW_PTY={0}', [ptyFlag]) : tr('desligado (ligue com CREW_PTY=1)');
else if (config.inDocker) ptyOff = tr('indisponível no Docker (rode com npm start)');
else if (!config.terminal) ptyOff = tr('mesma trava do terminal ({0})', [terminalOffReason(process.env, config.host, config.inDocker)]);
else if (!claudeBin)
  ptyOff = claudeBinSetting
    ? tr('CREW_CLAUDE_BIN não encontrado no PATH ({0})', [claudeBinSetting])
    : tr('executável "claude" não encontrado no PATH (defina CREW_CLAUDE_BIN)');
else if (!isExecutableFile(claudeBin)) ptyOff = tr('o executável do Claude Code não roda: {0} (confira o CREW_CLAUDE_BIN)', [claudeBin]);
else {
  const loaded = await loadPty();
  spawnPty = loaded.spawn;
  ptyOff = loaded.reason;
  if (spawnPty) {
    const screen = await loadHeadlessScreen();
    ptyScreen = screen.create ?? undefined;
    if (screen.reason)
      log.warn(
        tr('Terminal interativo sem a tela completa ({0}): ao reconectar, modos como a colagem entre colchetes podem se perder.', [
          screen.reason,
        ]),
      );
  }
}
const ptys = spawnPty
  ? new PtyManager({
      spawn: spawnPty,
      claudeBin: claudeBin ?? 'claude',
      accounts: () =>
        accounts.entries().map((entry) => ({ id: entry.id, dir: entry.dir, isDefault: isDefaultDir(entry.dir, config.home) })),
      agent: (id) => {
        const agent = office.get(id);
        return (
          agent && {
            id: agent.id,
            kind: agent.kind,
            account: agent.account,
            sessionId: agent.sessionId,
            cwd: office.roomPath(agent.roomId),
          }
        );
      },
      onChange: () => office.markDirty(),
      createScreen: ptyScreen,
    })
  : undefined;
late.ptys = ptys;
late.ptyOff = ptyOff;

if (config.demo) office.setDemo(true);
// The synchronous sources (Claude Code's) finish the boot here, before the hub starts streaming.
void agents.start();
accounts.start();
hub.start();
if (timeline) {
  timeline.start();
  timeline.ingest(hub.current());
}
permissions?.start();
codexAppServer?.start();
messages?.start();
stats.start();
const ticker = setInterval(() => {
  try {
    office.tick();
  } catch (err) {
    log.warnOnce(`tick:${errMsg(err)}`, tr('Falha no relógio do escritório: {0}', [errMsg(err)]));
  }
}, 250);

const search = new PgSearch(database.db);
const engineIcons = fileStore ? new EngineIcons(fileStore, engines, () => office.markDirty()) : undefined;
const api = createApiHandler({
  brand: brandStore ? { set: (name, png) => brandStore.set(name, png), remove: (name) => brandStore.remove(name) } : undefined,
  engineIcons,
  search: (text, limit) => search.search(text, limit),
  styles: { list: () => styles.list(), add: (body) => styles.add(body), remove: (id) => styles.remove(id) },
  renameAccount: (id, name) => accounts.rename(id, name),
  updateEngine: (id, patch) => {
    const engine = engines.update(id, patch);
    if (engine) office.markDirty();
    return engine;
  },
  renameRoom: (id, name) => {
    const path = office.roomPath(id);
    if (!path) return undefined;
    roomAliases.set(path, name);
    office.refreshRoomNames();
    return office.roomName(id);
  },
  office,
  hub,
  accounts,
  sources: () => agents.sources(),
  version: config.version,
  inDocker: config.inDocker,
  terminal: config.terminal,
  terminals,
  sessions: history,
  timeline: createTimelineHandler({ storage: timelineStorage, recording: !!timeline }),
  permissions: permissions ? createPermissionRoutes(permissions) : undefined,
  messages: messages
    ? createMessageRoutes(messages, deliveryFiles ? (root) => deliveryFiles.list(root) : undefined, messageFiles)
    : undefined,
  pty: ptys ? createPtyRoutes(ptys) : undefined,
  spawn,
  attachments,
  dictation,
  deliveries,
  files: deliveryFiles,
  spawnFolders: async () => {
    const snap = hub.current();
    const last = new Map<string, number>();
    for (const agent of snap.agents) last.set(agent.roomId, Math.max(last.get(agent.roomId) ?? 0, agent.lastEventAt ?? 0));
    const rooms = snap.rooms.filter((room) => !isDemoId(room.id)).map((room) => ({ path: room.path, lastAt: last.get(room.id) ?? 0 }));
    return recentFolders(history ? await history.list().catch(() => []) : [], rooms);
  },
  codexLive,
  codexHookKey,
  stats,
});

const server = http.createServer();
let closeVite: (() => Promise<void>) | undefined;

function parseUrl(req: http.IncomingMessage): URL {
  try {
    return new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return new URL('/', 'http://localhost');
  }
}

/** Serves whatever is not /api: Vite (dev) or the files in dist/client (production). */
let fallback: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => void;
if (config.dev) {
  // Dynamic import: the production bundle never loads Vite.
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(config.rootDir, 'vite.config.ts'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
  closeVite = () => vite.close();
  fallback = (req, res) => vite.middlewares(req, res);
} else {
  const serveStatic = createStaticHandler(join(config.rootDir, 'dist', 'client'));
  fallback = (req, res, url) => serveStatic(req, res, url.pathname);
}

// Custom brand (<data folder>/brand/) comes before the default client, in dev, in production and on the remote port.
const brand = createBrandHandler(config.dataDir, brandStore);

// Host/Origin/Content-Type: blocks DNS rebinding and CSRF before any route (including Vite).
const guard = createRequestGuard({ allowedHosts: config.allowedHosts, looseLoopbackOrigin: config.dev });

server.on('request', (req, res) => {
  const url = parseUrl(req);
  try {
    if (guard(req, res)) return;
    if (!api(req, res, url) && !brand(req, res, url.pathname)) fallback(req, res, url);
  } catch (err) {
    log.warn(tr('Erro ao responder {0} {1}: {2}', [req.method, url.pathname, errMsg(err)]));
    if (!res.headersSent) sendJson(res, 500, { error: tr('erro interno') });
    else res.destroy();
  }
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') log.error(tr('A porta {0} já está em uso (defina CREW_PORT para usar outra).', [config.port]));
  else log.error(tr('Erro no servidor HTTP: {0}', [errMsg(err)]));
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const host = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  log.info(
    tr('🏢 Crew {0}{1}{2} em http://{3}:{4}', [
      config.version,
      config.dev ? ' (dev)' : '',
      config.inDocker ? ' (docker)' : '',
      host,
      config.port,
    ]),
  );
  const list = accounts.entries();
  if (!list.length) log.warn(tr('Nenhuma pasta do Claude Code encontrada (defina CREW_CLAUDE_DIRS).'));
  for (const dir of codexDirsRefused(process.env, config.home)) {
    log.warn(tr('{0} é uma pasta do Codex, não do Claude Code: fica fora das contas do Claude Code.', [dir]));
  }
  for (const account of list) {
    const source = agents.sources().find((item) => item.label === account.id);
    const usage = accounts.usageView(account.id).status;
    log.info(
      tr('   Conta {0} ({1}): {2} sessão(ões) aberta(s) · uso: {3} · {4}', [
        account.detected.short,
        account.id,
        source?.sessions ?? 0,
        usage,
        account.dir,
      ]),
    );
  }
  if (codex) {
    const codexAccounts = codex.accountEntries();
    const open = codex.sources().reduce((total, source) => total + source.sessions, 0);
    log.info(tr('   Codex: {0} conta(s), {1} sessão(ões) aberta(s).', [codexAccounts.length, open]));
    for (const account of codexAccounts) {
      log.info(
        tr('   Conta {0} do Codex ({1}): uso: {2} · {3}', [
          account.detected.short,
          account.id,
          accounts.usageView(account.id).status,
          account.detected.configDir,
        ]),
      );
    }
    // Without the binary, the service itself already warned in start().
    if (!codexAppServer)
      log.info(
        tr('   Aprovação do codex no terminal pelo escritório: desligada ({0}).', [
          codexAppServerOffReason(process.env, config.host, config.inDocker),
        ]),
      );
    else if (codexAppServerBin)
      log.info(
        tr('   Aprovação do codex no terminal pelo escritório: pelo daemon do app-server, quando o codex o deixar no ar ({0}).', [
          codexAppServerBin,
        ]),
      );
  } else {
    log.info(
      tr('   Codex: {0}.', [
        config.codex ? tr('nenhuma pasta do Codex encontrada (defina CREW_CODEX_DIRS)') : tr('desligado (CREW_CODEX=0)'),
      ]),
    );
  }
  const openCode = config.opencode;
  if (openCode) log.info(tr('   OpenCode: ligado em {0} ({1}).', [openCode.url, openCode.password ? tr('com senha') : tr('sem senha')]));
  else if (config.opencodeWarning) log.warn(`   ${config.opencodeWarning}`);
  if (office.isDemo()) log.info(tr('   Modo demonstração ligado (agentes simulados misturados aos reais).'));
  if (config.terminal) log.info(tr('   Terminal: ligado (acesso só local).'));
  else log.info(tr('   Terminal: desligado ({0}).', [terminalOffReason(process.env, config.host, config.inDocker)]));
  log.info(
    ptys ? tr('   Terminal interativo: ligado ({0}).', [claudeBin]) : tr('   Terminal interativo: {0}.', [ptyOff ?? tr('desligado')]),
  );
  log.info(
    !spawn
      ? tr('   Novo agente: desligado ({0}).', [!ptyOptIn ? tr('ligue com CREW_PTY=1') : tr('mesma trava das mensagens')])
      : config.inDocker
        ? tr('   Novo agente: ligado, pelo auxiliar do host (deixe npm run codex:bridge rodando no computador).')
        : spawnBin
          ? tr('   Novo agente: ligado ({0} --bg; pasta ainda não confiável abre no app do Claude).', [spawnBin])
          : tr('   Novo agente: ligado, só pelo app do Claude (claude não encontrado no PATH).'),
  );
  log.info(
    timeline
      ? tr('   Linha do tempo (timelapse): gravando no banco.')
      : tr('   Linha do tempo (timelapse): gravação desligada (CREW_TIMELINE).'),
  );
  log.info(
    tr('   Responder pelo escritório: {0}.', [
      config.terminal ? tr('ligado (precisa do mod: npm run mod:install)') : tr('desligado (mesma trava do terminal)'),
    ]),
  );
  log.info(
    config.messages
      ? tr('   Mensagens pelo escritório: ligadas (precisa do plugin crew-mensagens: npm run mod:install).')
      : tr('   Mensagens pelo escritório: desligadas ({0}).', [messagesOffReason(process.env, config.host, config.inDocker)]),
  );
  if (config.messages) {
    log.info(
      codexBin
        ? tr('   Mensagens ao Codex: pelo codex queue ({0}).', [codexBin])
        : config.inDocker
          ? tr('   Mensagens ao Codex: pelo auxiliar do host (deixe npm run codex:bridge rodando no Mac).')
          : tr(
              '   Mensagens ao Codex: sem o binário do Codex (codex no PATH ou CREW_CODEX_BIN); o auxiliar npm run codex:bridge também serve.',
            ),
    );
  }
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(tr('Encerrando ({0})…', [signal]));
  clearInterval(ticker);
  const statsStopped = stats.stop();
  agents.stop();
  accounts.stop();
  hub.stop();
  terminals?.stop();
  const timelineStopped = timeline?.stop();
  codexAppServer?.stop();
  permissions?.stop();
  messages?.stop();
  ptys?.stopAll();
  // Pending writes go out before the connections close.
  void Promise.all([
    statsStopped,
    timelineStopped,
    names.flush(),
    roomAliases.flush(),
    accountNames.flush(),
    engines.flush(),
    styles.flush(),
  ]).finally(() => {
    objectStore?.close();
    return database.close();
  });
  void closeVite?.();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Ctrl+Break in the Windows console (on macOS and Linux, Node only ignores the registration).
process.on('SIGBREAK', () => shutdown('SIGBREAK'));
