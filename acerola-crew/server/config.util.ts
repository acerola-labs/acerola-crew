// Configuração do servidor a partir das variáveis de ambiente (documentadas em server/README.md).
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverObservedClaudeDirs } from './accounts/detect.module';
import { parseAllowedHosts } from './http/guard.util';
import { parseS3Config, type S3Config } from './storage/object-store.module';
import { tr } from '../shared/i18n.module';

export interface ServerConfig {
  port: number;
  host: string;
  /** `--dev`: Vite em middleware mode (HMR) no mesmo servidor. */
  dev: boolean;
  /** Liga o simulador de demonstração ao iniciar. */
  demo: boolean;
  /** Rodando dentro de um container (PIDs do registro são do host: não dá para checá-los). */
  inDocker: boolean;
  home: string;
  /** Config dirs do Claude Code observados (um por conta). */
  claudeDirs: string[];
  /**
   * Pasta de arquivos do Crew (CREW_DATA_DIR): hoje só a marca customizada (brand/) e, no primeiro boot depois de atualizar, os
   * JSON antigos que o importador lê. Tudo o mais fica no Postgres. Padrão: <repo>/data/app (Docker: /data).
   */
  dataDir: string;
  /** Outras pastas onde ficaram arquivos de versões anteriores (~/.crew): o importador as lê também. Vazio no Docker. */
  legacyDirs: string[];
  /** Postgres connection string (CREW_DATABASE_URL). The app does not start without the database. */
  databaseUrl: string;
  /** S3-compatible object store for the files the app owns (CREW_S3_*); absent = those features are off. */
  s3?: S3Config;
  /** Why the object store ended up off with a half-filled configuration (goes to the log at start). */
  s3Warning?: string;
  /**
   * Pasta com o uso capturado pelo statusline do Claude Code (o mod do Crew):
   * CREW_USAGE_DIR ou ~/.crew/usage. No Docker, o docker-up monta essa pasta em /usage.
   */
  usageDir: string;
  /** Nomes extras aceitos no cabeçalho Host/Origin (CREW_ALLOWED_HOSTS); localhost e IPs sempre valem. */
  allowedHosts: Set<string>;
  /**
   * Terminal (GET /api/agents/:id/terminal) ligado: só com bind local, isto é, com o Crew acessível apenas
   * pelo próprio computador (ver terminalOffReason). É a trava de tudo o que mostra ou age sobre as sessões.
   */
  terminal: boolean;
  /**
   * Mensagens pelo escritório (POST /api/messages e a caixa de entrada do plugin crew-mensagens) ligadas: a
   * trava do terminal e CREW_MENSAGENS sem desligar (ver messagesOffReason).
   */
  messages: boolean;
  /** Grava a linha do tempo do escritório para o timelapse (no banco); CREW_TIMELINE=0 desliga. */
  timeline: boolean;
  /** Nomeia cada sala com o título da sessão do agente principal, em vez do nome da pasta; CREW_ROOM_TITLES=1 liga. */
  roomTitles: boolean;
  /** Raiz do projeto (onde fica o package.json); serve dist/client a partir daqui. */
  rootDir: string;
  version: string;
  /** Repositório no GitHub ("dono/nome", do campo `repository` do package.json) onde saem as versões novas. */
  /** Observa as sessões do Codex (sources/codex/); CREW_CODEX=0 desliga. */
  codex: boolean;
  /** Servidor do OpenCode observado (sources/opencode/); ausente = desligada (sem CREW_OPENCODE_URL). */
  opencode?: OpenCodeConfig;
  /** Por que a fonte do OpenCode ficou desligada com a configuração errada (vai para o log ao iniciar). */
  opencodeWarning?: string;
  /**
   * Canal paralelo de aprovação do Codex (sources/codex/appserver/service.ts: junta-se ao daemon do app-server que o
   * TUI já subiu): o Codex ligado, fora do Docker, a trava do terminal e CREW_CODEX_APPSERVER sem desligar (ver
   * codexAppServerOffReason).
   */
  codexAppServer: boolean;
}

export interface OpenCodeConfig {
  /** Origem do servidor (CREW_OPENCODE_URL, sem barra no fim), ex.: http://127.0.0.1:4096. */
  url: string;
  /** Senha do basic auth (usuário `opencode`): do arquivo de CREW_OPENCODE_PASSWORD_FILE ou de CREW_OPENCODE_PASSWORD. */
  password?: string;
}

/**
 * A fonte do OpenCode só liga com CREW_OPENCODE_URL (origem http(s), sem usuário, caminho nem parâmetros). A senha
 * vem do arquivo CREW_OPENCODE_PASSWORD_FILE (preferido) ou da variável CREW_OPENCODE_PASSWORD. Arquivo ilegível
 * desliga a fonte (nunca tenta sem a senha que o servidor pediu).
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
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { warning: tr('CREW_OPENCODE_URL recusada: use http:// ou https://. OpenCode desligado.') };
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    return { warning: tr('CREW_OPENCODE_URL recusada: só a origem (http://127.0.0.1:4096), sem usuário, caminho nem parâmetros. OpenCode desligado.') };
  }
  const file = env.CREW_OPENCODE_PASSWORD_FILE?.trim();
  let password: string | undefined;
  if (file) {
    try {
      const path = file === '~' || file.startsWith('~/') ? join(env.HOME || homedir(), file.slice(1)) : resolve(file);
      password = readFileSync(path, 'utf8').trim() || undefined;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? tr('erro de leitura');
      return { warning: tr('CREW_OPENCODE_PASSWORD_FILE não pôde ser lido ({0}). OpenCode desligado.', [code]) };
    }
  } else {
    password = env.CREW_OPENCODE_PASSWORD?.trim() || undefined;
  }
  return { config: { url: url.origin, ...(password ? { password } : {}) } };
}

export function isTruthy(v: string | undefined): boolean {
  return !!v && /^(1|true|yes|sim|on)$/i.test(v.trim());
}

/** Nomes que o package.json do projeto já teve ('crew' até o rename para acerola-crew). */
const PACKAGE_NAMES = ['acerola-crew', 'crew'];

/** Sobe a partir de `from` até achar o package.json do projeto. */
export function findRoot(from: string): string {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        const name = (JSON.parse(readFileSync(pkg, 'utf8')) as { name?: unknown }).name;
        if (name && PACKAGE_NAMES.includes(name as string)) return dir;
      } catch {
        // package.json ilegível: continua subindo
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(from, '..');
}

/** Versão e repositório do package.json. */
function readPackage(rootDir: string): { version: string } {
  try {
    const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as { version?: unknown; repository?: unknown };
    return { version: typeof pkg.version === 'string' ? pkg.version : '0.0.0' };
  } catch {
    return { version: '0.0.0' };
  }
}

export function detectDocker(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CREW_IN_DOCKER !== undefined) return isTruthy(env.CREW_IN_DOCKER);
  return existsSync('/.dockerenv');
}

/**
 * Endereço de escuta que só o próprio computador alcança: 127.0.0.0/8, `::1` (com ou sem colchetes)
 * ou `localhost`. `0.0.0.0`, `::`, IPs de rede e nomes quaisquer não contam.
 */
export function isLoopbackBind(value: string | undefined): boolean {
  let v = value?.trim().toLowerCase() ?? '';
  if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1);
  if (v === 'localhost') return true;
  const family = isIP(v);
  if (family === 4) return v.startsWith('127.');
  if (family !== 6) return false;
  try {
    // Forma canônica (0:0:0:0:0:0:0:1 -> [::1]).
    return new URL(`http://[${v}]/`).hostname === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Por que o terminal fica desligado (undefined = ligado). Os transcripts têm a conversa inteira, então ele
 * só liga quando o Crew não fica exposto além do próprio computador:
 * - Node: o CREW_HOST precisa ser loopback;
 * - Docker: o processo sempre escuta em 0.0.0.0 dentro do container e quem decide a exposição é a porta
 *   publicada no host, CREW_BIND (o compose.yml repassa o mesmo valor ao container). Ausente
 *   ou vazia = desligado: sem ela não dá para saber se a porta está exposta.
 * CREW_TERMINAL com qualquer valor que não seja "ligado" (0, false, off...) desliga; não existe forma
 * de ligar com a porta exposta.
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
 * Por que as mensagens pelo escritório ficam desligadas (undefined = ligadas). Elas entram na sessão como se você
 * as tivesse digitado, então seguem a trava do terminal; CREW_MENSAGENS com qualquer valor que não seja
 * "ligado" (0, false, off, no...) desliga só elas.
 */
export function messagesOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const flag = env.CREW_MENSAGENS?.trim();
  if (flag && !isTruthy(flag)) return `CREW_MENSAGENS=${flag}`;
  const terminal = terminalOffReason(env, host, inDocker);
  return terminal ? tr('mesma trava do terminal: {0}', [terminal]) : undefined;
}

/**
 * Por que o canal paralelo de aprovação do Codex fica desligado (undefined = ligado). Ele responde pedidos do codex no
 * terminal, então segue a trava do terminal; no Docker o daemon (socket AF_UNIX do host) não é alcançável; CREW_CODEX
 * ou CREW_CODEX_APPSERVER com qualquer valor que não seja "ligado" (0, false, off...) desliga.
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

export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): ServerConfig {
  const home = env.HOME || homedir();
  const inDocker = detectDocker(env);
  const port = Number.parseInt(env.CREW_PORT ?? '', 10);
  const rootDir = findRoot(dirname(fileURLToPath(import.meta.url)));
  const host = env.CREW_HOST?.trim() || '127.0.0.1';
  const pkg = readPackage(rootDir);
  const opencode = parseOpenCodeConfig(env);
  return {
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : 4747,
    host,
    dev: argv.includes('--dev'),
    demo: isTruthy(env.CREW_DEMO) || argv.includes('--demo'),
    inDocker,
    home,
    claudeDirs: discoverObservedClaudeDirs(env, home),
    databaseUrl: env.CREW_DATABASE_URL?.trim() || 'postgres://crew:crew@127.0.0.1:5432/crew',
    ...s3Settings(env),
    dataDir: resolve(env.CREW_DATA_DIR?.trim() || (inDocker ? '/data' : join(rootDir, '..', 'data', 'app'))),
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
