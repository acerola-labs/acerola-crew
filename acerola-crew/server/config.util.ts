// Server configuration from the environment variables (documented in server/README.md).
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverObservedClaudeDirs } from './accounts/detect.module';
import { parseAllowedHosts } from './http/guard.util';
import { parseS3Config, type S3Config } from './storage/object-store.module';
import { tr } from '../shared/i18n.module';

/** Server settings, read once at start from the environment (see loadConfig). */
export interface ServerConfig {
  port: number;
  host: string;
  /** `--dev`: Vite in middleware mode (HMR) on the same server. */
  dev: boolean;
  /** Turns the demo simulator on at start. */
  demo: boolean;
  /** Running inside a container (PIDs in the registry belong to the host and cannot be checked). */
  inDocker: boolean;
  home: string;
  /** Claude Code config dirs observed (one per account). */
  claudeDirs: string[];
  /**
   * Crew's file folder (CREW_DATA_DIR): today only the custom brand (brand/) and, on the first boot after an update, the
   * old JSON files the importer reads. Everything else lives in Postgres. Default: <repo>/data/app (Docker: /data).
   */
  dataDir: string;
  /** Other folders where files from earlier versions were left (~/.crew): the importer reads them too. Empty in Docker. */
  legacyDirs: string[];
  /** Postgres connection string (CREW_DATABASE_URL). The app does not start without the database. */
  databaseUrl: string;
  /** S3-compatible object store for the files the app owns (CREW_S3_*); absent = those features are off. */
  s3?: S3Config;
  /** Why the object store ended up off with a half-filled configuration (goes to the log at start). */
  s3Warning?: string;
  /**
   * Folder with the usage captured by Claude Code's statusline (Crew's mod):
   * CREW_USAGE_DIR or ~/.crew/usage. In Docker, docker-up mounts this folder at /usage.
   */
  usageDir: string;
  /** Extra names accepted in the Host/Origin header (CREW_ALLOWED_HOSTS); localhost and IPs always count. */
  allowedHosts: Set<string>;
  /**
   * Terminal (GET /api/agents/:id/terminal) on: only with a local bind, that is, with Crew reachable only from
   * this computer itself (see terminalOffReason). It is the lock on everything that shows or acts on the sessions.
   */
  terminal: boolean;
  /**
   * Messages from the office (POST /api/messages and the crew-mensagens plugin's inbox) on: the terminal lock and
   * CREW_MENSAGENS not turned off (see messagesOffReason).
   */
  messages: boolean;
  /** Records the office timeline for the timelapse (in the database); CREW_TIMELINE=0 turns it off. */
  timeline: boolean;
  /** Names each room with the title of the main agent's session, instead of the folder name; CREW_ROOM_TITLES=1 turns it on. */
  roomTitles: boolean;
  /** Project root (where package.json is); serves dist/client from here. */
  rootDir: string;
  version: string;
  /** GitHub repository ("owner/name", from the `repository` field of package.json) where new versions are published. */
  /** Watches the Codex sessions (sources/codex/); CREW_CODEX=0 turns it off. */
  codex: boolean;
  /** OpenCode server observed (sources/opencode/); absent = off (without CREW_OPENCODE_URL). */
  opencode?: OpenCodeConfig;
  /** Why the OpenCode source was turned off by a wrong configuration (goes to the log at start). */
  opencodeWarning?: string;
  /**
   * Parallel approval channel of Codex (sources/codex/appserver/service.ts: joins the app-server daemon that the
   * TUI already started): Codex on, outside Docker, the terminal lock and CREW_CODEX_APPSERVER not turned off (see
   * codexAppServerOffReason).
   */
  codexAppServer: boolean;
}

/** OpenCode server settings: its origin and the optional basic-auth password. */
export interface OpenCodeConfig {
  /** Server origin (CREW_OPENCODE_URL, without a trailing slash), e.g. http://127.0.0.1:4096. */
  url: string;
  /** Basic auth password (user `opencode`): from the CREW_OPENCODE_PASSWORD_FILE file or from CREW_OPENCODE_PASSWORD. */
  password?: string;
}

/**
 * The OpenCode source only turns on with CREW_OPENCODE_URL (an http(s) origin, without user, path or parameters). The password
 * comes from the CREW_OPENCODE_PASSWORD_FILE file (preferred) or from the CREW_OPENCODE_PASSWORD variable. An unreadable file
 * turns the source off (it never tries without the password the server asked for).
 */
export function parseOpenCodeConfig(env: NodeJS.ProcessEnv): { config?: OpenCodeConfig; warning?: string } {
  const raw = env.CREW_OPENCODE_URL?.trim();
  if (!raw) return {};
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { warning: tr('CREW_OPENCODE_URL recusada: não é uma URL. OpenCode desligado.') };
  }
  const urlWarning = openCodeUrlWarning(url);
  if (urlWarning) return { warning: urlWarning };
  const secret = readOpenCodePassword(env);
  if ('warning' in secret) return { warning: secret.warning };
  const { password } = secret;
  return { config: { url: url.origin, ...(password ? { password } : {}) } };
}

/** Why an OpenCode URL is refused (undefined = acceptable: an http(s) origin without user, path or parameters). */
function openCodeUrlWarning(url: URL): string | undefined {
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return tr('CREW_OPENCODE_URL recusada: use http:// ou https://. OpenCode desligado.');
  const hasExtras = url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '');
  if (!hasExtras) return undefined;
  return tr('CREW_OPENCODE_URL recusada: só a origem (http://127.0.0.1:4096), sem usuário, caminho nem parâmetros. OpenCode desligado.');
}

/** Reads the OpenCode password from the password file (preferred) or from the variable; an unreadable file is a warning. */
function readOpenCodePassword(env: NodeJS.ProcessEnv): { password?: string } | { warning: string } {
  const file = env.CREW_OPENCODE_PASSWORD_FILE?.trim();
  if (!file) return { password: env.CREW_OPENCODE_PASSWORD?.trim() || undefined };
  try {
    const path = file === '~' || file.startsWith('~/') ? join(env.HOME || homedir(), file.slice(1)) : resolve(file);
    return { password: readFileSync(path, 'utf8').trim() || undefined };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? tr('erro de leitura');
    return { warning: tr('CREW_OPENCODE_PASSWORD_FILE não pôde ser lido ({0}). OpenCode desligado.', [code]) };
  }
}

/** True when an environment flag is set to a truthy word (1, true, yes, sim, on). */
export function isTruthy(value: string | undefined): boolean {
  return !!value && /^(1|true|yes|sim|on)$/i.test(value.trim());
}

/** Names the project's package.json has had ('crew' until the rename to acerola-crew). */
const PACKAGE_NAMES = ['acerola-crew', 'crew'];

/** True when the folder has a package.json named like this project (unreadable or foreign ones do not count). */
function isProjectRoot(dir: string): boolean {
  const pkg = join(dir, 'package.json');
  if (!existsSync(pkg)) return false;
  try {
    const name = (JSON.parse(readFileSync(pkg, 'utf8')) as { name?: unknown }).name;
    return !!name && PACKAGE_NAMES.includes(name as string);
  } catch {
    return false; // package.json unreadable: keeps walking up
  }
}

/** Walks up from `from` until it finds the project's package.json. */
export function findRoot(from: string): string {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    if (isProjectRoot(dir)) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(from, '..');
}

/** Version and repository from package.json. */
function readPackage(rootDir: string): { version: string } {
  try {
    const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as { version?: unknown; repository?: unknown };
    return { version: typeof pkg.version === 'string' ? pkg.version : '0.0.0' };
  } catch {
    return { version: '0.0.0' };
  }
}

/** True when the server runs inside a container (CREW_IN_DOCKER, or the /.dockerenv marker). */
export function detectDocker(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CREW_IN_DOCKER !== undefined) return isTruthy(env.CREW_IN_DOCKER);
  return existsSync('/.dockerenv');
}

/**
 * Listen address that only this computer itself can reach: 127.0.0.0/8, `::1` (with or without brackets)
 * or `localhost`. `0.0.0.0`, `::`, network IPs and any other names do not count.
 */
export function isLoopbackBind(value: string | undefined): boolean {
  let address = value?.trim().toLowerCase() ?? '';
  if (address.startsWith('[') && address.endsWith(']')) address = address.slice(1, -1);
  if (address === 'localhost') return true;
  const family = isIP(address);
  if (family === 4) return address.startsWith('127.');
  if (family !== 6) return false;
  try {
    // Canonical form (0:0:0:0:0:0:0:1 -> [::1]).
    return new URL(`http://[${address}]/`).hostname === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Why the terminal is off (undefined = on). The transcripts hold the whole conversation, so it only turns on when
 * Crew is not exposed beyond this computer itself:
 * - Node: CREW_HOST must be loopback;
 * - Docker: the process always listens on 0.0.0.0 inside the container, and the published port on the host decides
 *   the exposure: CREW_BIND (compose.yml passes the same value to the container). Absent or empty = off: without it
 *   there is no way to know whether the port is exposed.
 * CREW_TERMINAL with any value that is not "on" (0, false, off...) turns it off; there is no way to turn it on with
 * the port exposed.
 */
export function terminalOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const flag = env.CREW_TERMINAL?.trim();
  if (flag && !isTruthy(flag)) return `CREW_TERMINAL=${flag}`;
  if (inDocker) {
    const bind = env.CREW_BIND?.trim();
    if (!bind) return tr('CREW_BIND não chegou ao container, então a porta pode estar exposta na rede');
    return isLoopbackBind(bind) ? undefined : tr('a porta está exposta na rede: CREW_BIND={0}', [bind]);
  }
  return isLoopbackBind(host) ? undefined : tr('a porta está exposta na rede: CREW_HOST={0}', [host]);
}

/**
 * Why messages from the office are off (undefined = on). They go into the session as if you had typed them, so they
 * follow the terminal lock; CREW_MENSAGENS with any value that is not "on" (0, false, off, no...) turns off only them.
 */
export function messagesOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const flag = env.CREW_MENSAGENS?.trim();
  if (flag && !isTruthy(flag)) return `CREW_MENSAGENS=${flag}`;
  const terminal = terminalOffReason(env, host, inDocker);
  return terminal ? tr('mesma trava do terminal: {0}', [terminal]) : undefined;
}

/**
 * Why the Codex parallel approval channel is off (undefined = on). It answers codex requests in the terminal, so it
 * follows the terminal lock; in Docker the daemon (the host's AF_UNIX socket) is not reachable; CREW_CODEX
 * or CREW_CODEX_APPSERVER with any value that is not "on" (0, false, off...) turns it off.
 */
export function codexAppServerOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const codex = env.CREW_CODEX?.trim();
  if (codex && !isTruthy(codex)) return `CREW_CODEX=${codex}`;
  const flag = env.CREW_CODEX_APPSERVER?.trim();
  if (flag && !isTruthy(flag)) return `CREW_CODEX_APPSERVER=${flag}`;
  if (inDocker) return tr('no Docker o daemon do Codex (no host) não é alcançável');
  const terminal = terminalOffReason(env, host, inDocker);
  return terminal ? tr('mesma trava do terminal: {0}', [terminal]) : undefined;
}

function s3Settings(env: NodeJS.ProcessEnv): { s3?: S3Config; s3Warning?: string } {
  const { config, warning } = parseS3Config(env);
  return { ...(config ? { s3: config } : {}), ...(warning ? { s3Warning: warning } : {}) };
}

/** The listen port from CREW_PORT (4747 when absent or out of range). */
function parsePort(env: NodeJS.ProcessEnv): number {
  const port = Number.parseInt(env.CREW_PORT ?? '', 10);
  return Number.isFinite(port) && port > 0 && port < 65536 ? port : 4747;
}

/** Where the app keeps its data: CREW_DATA_DIR, or /data in Docker, or <repo>/data/app. */
function resolveDataDir(env: NodeJS.ProcessEnv, inDocker: boolean, rootDir: string): string {
  return resolve(env.CREW_DATA_DIR?.trim() || (inDocker ? '/data' : join(rootDir, '..', 'data', 'app')));
}

/** Builds the server configuration from the environment and the command-line arguments. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): ServerConfig {
  const home = env.HOME || homedir();
  const inDocker = detectDocker(env);
  const rootDir = findRoot(dirname(fileURLToPath(import.meta.url)));
  const host = env.CREW_HOST?.trim() || '127.0.0.1';
  const pkg = readPackage(rootDir);
  const opencode = parseOpenCodeConfig(env);
  return {
    port: parsePort(env),
    host,
    dev: argv.includes('--dev'),
    demo: isTruthy(env.CREW_DEMO) || argv.includes('--demo'),
    inDocker,
    home,
    claudeDirs: discoverObservedClaudeDirs(env, home),
    databaseUrl: env.CREW_DATABASE_URL?.trim() || 'postgres://crew:crew@127.0.0.1:5432/crew',
    ...s3Settings(env),
    dataDir: resolveDataDir(env, inDocker, rootDir),
    legacyDirs: inDocker ? [] : [join(home, '.crew')],
    usageDir: resolve(env.CREW_USAGE_DIR?.trim() || join(home, '.crew', 'usage')),
    allowedHosts: parseAllowedHosts(env.CREW_ALLOWED_HOSTS),
    terminal: terminalOffReason(env, host, inDocker) === undefined,
    messages: messagesOffReason(env, host, inDocker) === undefined,
    timeline: !env.CREW_TIMELINE?.trim() || isTruthy(env.CREW_TIMELINE),
    roomTitles: isTruthy(env.CREW_ROOM_TITLES),
    rootDir,
    version: pkg.version,
    codex: !env.CREW_CODEX?.trim() || isTruthy(env.CREW_CODEX),
    opencode: opencode.config,
    opencodeWarning: opencode.warning,
    codexAppServer: codexAppServerOffReason(env, host, inDocker) === undefined,
  };
}
