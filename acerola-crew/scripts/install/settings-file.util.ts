// Helpers of the host installers: reading and writing the settings.json of an account (with a backup), finding `node`,
// paths with `~` and the captured-usage folder.
import { accessSync, chmodSync, constants, existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** The content of a settings file: a JSON object with unknown values. */
export type Settings = Record<string, unknown>;

/** Mode of a settings file that did not exist before (readable only by its owner). */
const NEW_FILE_MODE = 0o600;
/** The permission bits of a file mode. */
const PERMISSION_BITS = 0o777;
/** Seconds in a minute and minutes in an hour: the units formatAge steps through. */
const SECONDS_PER_MINUTE = 60;
/** Hours up to which an age is still shown in hours. */
const HOURS_BEFORE_DAYS = 48;
/** Shell characters that force single quotes around a path. */
const UNSAFE_IN_DOUBLE_QUOTES = /^[^"$`\\]*$/;

/** Folders where a `node` outside version managers stays stable across updates. */
function stableNodeDirs(home: string): string[] {
  return [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    join(home, '.volta', 'bin'),
    join(home, '.asdf', 'shims'),
    join(home, '.local', 'share', 'mise', 'shims'),
  ];
}

/** Shell single quotes (the only special character inside is the quote itself). */
export function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** A path between double quotes (readable); with `$`, backtick, `"` or `\\`, single quotes. */
export function quotePath(path: string): string {
  return UNSAFE_IN_DOUBLE_QUOTES.test(path) ? `"${path}"` : shellQuote(path);
}

/** Whether the path is an executable file. */
function canExecute(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The node command for the statusline: the absolute path when the PATH `node` is in a stable place (Homebrew,
 * /usr/local...); otherwise just `node` — nvm/fnm paths change with every version, and the original statusline (npx...)
 * already depends on node being on the PATH anyway.
 */
export function detectNodeCommand(env: NodeJS.ProcessEnv, home: string, isExecutable: (path: string) => boolean = canExecute): string {
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, 'node');
    if (!isExecutable(candidate)) continue;
    return stableNodeDirs(home).includes(dirname(candidate)) ? candidate : 'node';
  }
  return 'node';
}

/** An age in milliseconds as seconds, minutes, hours or days. */
export function formatAge(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`;
  const minutes = Math.round(seconds / SECONDS_PER_MINUTE);
  if (minutes < SECONDS_PER_MINUTE) return `${minutes} min`;
  const hours = Math.round(minutes / SECONDS_PER_MINUTE);
  if (hours < HOURS_BEFORE_DAYS) return `${hours} h`;
  return tr('{0} dias', [Math.round(hours / 24)]);
}

/** A date as `YYYYMMDD-HHMMSS` in local time, for backup names. */
function stamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** `~/...` for what is in the HOME; on Windows also with `\` (the rest comes out with `/`, as Git Bash writes it). */
export function tildify(path: string, home: string): string {
  if (path !== home && !path.startsWith(`${home}/`) && !path.startsWith(`${home}${sep}`)) return path;
  return `~${path.slice(home.length).split(sep).join('/')}`;
}

/** The parsed settings (and the raw text), or the reason it could not be used. */
export type SettingsRead = { settings: Settings; raw?: string } | { error: string };

/** Reads a settings file: a missing or blank one is empty settings; one that is not a JSON object is an error. */
export function readSettings(file: string): SettingsRead {
  if (!existsSync(file)) return { settings: {} };
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    return { error: tr('não consegui ler ({0})', [(err as Error).message]) };
  }
  if (!raw.trim()) return { settings: {}, raw };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { error: tr('não é um objeto JSON; nada foi alterado') };
    return { settings: parsed as Settings, raw };
  } catch {
    return { error: tr('JSON inválido; nada foi alterado') };
  }
}

/** The current text of the file, or undefined when it does not exist; any other failure is thrown after dropping the temp file. */
function readCurrent(file: string, tmp: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    unlinkSync(tmp);
    throw err;
  }
}

/** The first backup path that does not exist yet (`-2`, `-3`... when the same second already has one). */
function freeBackupPath(file: string, now: Date): string {
  const base = `${file}.crew-backup-${stamp(now)}`;
  let backup = base;
  for (let attempt = 2; existsSync(backup); attempt++) backup = `${base}-${attempt}`;
  return backup;
}

/** Backup + atomic write keeping the file permission. Returns the backup path. */
export function writeSettings(file: string, settings: Settings, raw: string | undefined, now: Date): string | undefined {
  const mode = raw === undefined ? NEW_FILE_MODE : statSync(file).mode & PERMISSION_BITS;
  const tmp = `${file}.crew-tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, { mode });
  chmodSync(tmp, mode);
  // Read again now: the backup is what the rename replaces. If it changed since the reading, abort (no merge).
  const current = readCurrent(file, tmp);
  if (current !== raw) {
    unlinkSync(tmp);
    throw new Error(tr('o arquivo mudou desde a leitura; nada foi alterado, rode o comando de novo'));
  }
  let backup: string | undefined;
  if (current !== undefined) {
    backup = freeBackupPath(file, now);
    writeFileSync(backup, current, { mode: NEW_FILE_MODE });
  }
  renameSync(tmp, file);
  return backup;
}

/** Folder of the captured usage (CREW_USAGE_DIR or ~/.crew/usage); also used by mod-install. */
export function usageDirOf(env: NodeJS.ProcessEnv, home: string): string {
  const explicit = env.CREW_USAGE_DIR?.trim();
  return explicit ? resolve(explicit.replace(/^~(?=\/|$)/, home)) : join(home, '.crew', 'usage');
}
