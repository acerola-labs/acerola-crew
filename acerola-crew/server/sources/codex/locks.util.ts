// Open Codex sessions: <CODEX_HOME>/thread-writer-locks/<threadId>.lock stays locked while a Codex process has the thread
// loaded. The lock is only PROBED, never acquired: if Crew held it at the moment Codex tries to resume the thread, Codex
// would fail ("already has an active writer"). So here there is only open 'r' + a read of 1 byte, stat, statfs and the
// reading of /proc/locks.
import { closeSync, openSync, readFileSync, readSync, statfsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

/** held = someone holds the lock (live session); free = exists and nobody holds it (orphan); unknown = cannot tell (the existence rule + 12 h applies). */
export type LockState = 'held' | 'free' | 'unknown';
/** Probes whether a thread's writer lock is held, without ever acquiring it. */
export interface LockProber {
  /** 'win32' (EBUSY), 'proc' (/proc/locks), 'exists' (existence only). */
  readonly mode: 'win32' | 'proc' | 'exists';
  probe(lockPath: string): LockState;
  /** One probe for a whole cycle (/proc/locks read only once); without it, `probe` applies. */
  snapshot?(): (lockPath: string) => LockState;
}

const PROC_LOCKS = '/proc/locks';

/**
 * Filesystem types (statfs f_type) where the lock may belong to another kernel or not show up as FLOCK in the local
 * /proc/locks: 9p (WSL2's /mnt/c), NFS, CIFS/SMB2, FUSE, virtiofs and VirtualBox's vboxsf.
 */
const FOREIGN_FS = new Set([0x01021997, 0x6969, 0xff534d42, 0xfe534d42, 0x65735546, 0x6a656a63, 0x786f4256]);

/** The minimum of node:fs that the Windows probe uses (injectable in tests). Only opens with 'r'. */
export interface ProbeFs {
  openSync(path: string, flags: 'r'): number;
  readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number): number;
  closeSync(fd: number): void;
}
const NODE_FS: ProbeFs = { openSync, readSync, closeSync };

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | undefined)?.code;

/** File that does not exist: nobody holds the lock (the consumer treats it as a vanished lock). */
const isMissing = (err: unknown) => codeOf(err) === 'ENOENT';

/**
 * Windows: Codex locks the whole file (exclusive LockFileEx), so reading 1 byte fails with EBUSY
 * (ERROR_LOCK_VIOLATION) while the thread is loaded. A read that passes (0 bytes: the file is empty) = free;
 * ENOENT = free; EBUSY (on open or on read) = held; other error = unknown. The handle is always closed.
 */
export function probeWin32(lockPath: string, fileSystem: ProbeFs = NODE_FS): LockState {
  const fromError = (err: unknown): LockState => (codeOf(err) === 'EBUSY' ? 'held' : isMissing(err) ? 'free' : 'unknown');
  let fileDescriptor: number;
  try {
    fileDescriptor = fileSystem.openSync(lockPath, 'r');
  } catch (err) {
    return fromError(err);
  }
  try {
    fileSystem.readSync(fileDescriptor, Buffer.alloc(1), 0, 1, 0);
    return 'free';
  } catch (err) {
    return fromError(err);
  } finally {
    try {
      fileSystem.closeSync(fileDescriptor);
    } catch {
      // the handle is no longer valid: nothing to release
    }
  }
}

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

/** st_dev (glibc encoding, which Node returns) → major/minor, as the kernel prints in /proc/locks. */
export function decodeDev(dev: bigint): { major: number; minor: number } {
  return {
    major: Number(((dev >> 8n) & 0xfffn) | ((dev >> 32n) & 0xfffff000n)),
    minor: Number((dev & 0xffn) | ((dev >> 12n) & 0xffffff00n)),
  };
}

/**
 * Lock line in /proc/locks: "1: FLOCK  ADVISORY  WRITE 1234 08:01:131074 0 EOF". The kernel prints major:minor in
 * hexadecimal ("%02x:%02x") and the inode in decimal. Lines "1: -> FLOCK …" are processes waiting for the lock (they
 * do not hold it) and do not match.
 */
const LOCK_LINE = /^\s*\d+:\s+FLOCK\s+\S+\s+WRITE\s+-?\d+\s+([0-9a-f]+):([0-9a-f]+):(\d+)\s/i;

/**
 * Linux: Codex uses flock(LOCK_EX), which does not prevent reading; the way to see the lock without taking it is to
 * find the device:inode of the file on a FLOCK WRITE line of /proc/locks (found = held; not found = free). Vanished
 * file = free; unreadable /proc/locks or another error on stat = unknown.
 */
export function probeProc(
  lockPath: string,
  procLocksPath: string = PROC_LOCKS,
  statLock: (path: string) => { dev: bigint; ino: bigint } = (filePath) => statSync(filePath, { bigint: true }),
): LockState {
  return probeProcText(lockPath, () => readText(procLocksPath), statLock);
}

/** probeProc with the /proc/locks text from outside (read only if the file exists; undefined = unreadable). */
function probeProcText(
  lockPath: string,
  procText: () => string | undefined,
  statLock: (path: string) => { dev: bigint; ino: bigint } = (filePath) => statSync(filePath, { bigint: true }),
): LockState {
  let stat: { dev: bigint; ino: bigint };
  try {
    stat = statLock(lockPath);
  } catch (err) {
    return isMissing(err) ? 'free' : 'unknown';
  }
  const text = procText();
  return text === undefined ? 'unknown' : lockStateInProcLocks(text, stat);
}

/** Whether a FLOCK WRITE line of the /proc/locks text is for the file with this device and inode (held) or none is (free). */
function lockStateInProcLocks(text: string, stat: { dev: bigint; ino: bigint }): LockState {
  const { major, minor } = decodeDev(stat.dev);
  let anonSameInode = false;
  for (const line of text.split('\n')) {
    const match = LOCK_LINE.exec(line);
    if (!match || BigInt(match[3]) !== stat.ino) continue;
    const lineMajor = parseInt(match[1], 16);
    if (lineMajor === major && parseInt(match[2], 16) === minor) return 'held';
    // btrfs (subvolumes) and overlayfs: stat and /proc/locks show different anonymous devices (major 0) for the
    // same file; then the inode applies.
    if (lineMajor === 0 && major === 0) anonSameInode = true;
  }
  return anonSameInode ? 'held' : 'free';
}

/** Existence only (macOS, Docker, Linux without /proc/locks): exists → unknown; does not exist → free. */
function probeExists(lockPath: string): LockState {
  try {
    statSync(lockPath);
    return 'unknown';
  } catch (err) {
    return isMissing(err) ? 'free' : 'unknown';
  }
}

/** Picks how to probe writer locks on this platform: Windows, Linux with /proc/locks, or existence only. */
export function createLockProber(opts: {
  platform: NodeJS.Platform;
  inDocker: boolean;
  procLocksPath?: string;
  /** statfs f_type of a folder (injectable in tests). */
  fsType?: (dir: string) => number;
}): LockProber {
  const byExistence = (): LockProber => ({ mode: 'exists', probe: probeExists });
  // In Docker, the host's locks do not cross the bind mount (and /proc/locks is the container's).
  if (opts.inDocker) return byExistence();
  if (opts.platform === 'win32') return { mode: 'win32', probe: (lockPath) => probeWin32(lockPath) };
  if (opts.platform === 'linux') {
    const procLocksPath = opts.procLocksPath ?? PROC_LOCKS;
    if (readText(procLocksPath) !== undefined) return procProber(procLocksPath, opts.fsType ?? ((dir) => Number(statfsSync(dir).type)));
  }
  // macOS and others: there is no way to see the lock without trying to acquire it.
  return byExistence();
}

/**
 * Linux with /proc/locks: a lock folder on another kernel or on the network (FOREIGN_FS) counts by existence, because
 * its lock does not appear in the local /proc/locks and the live session would look orphaned. The type is read once
 * per folder; unreadable = local.
 */
function procProber(procLocksPath: string, fsType: (dir: string) => number): LockProber {
  const foreign = new Map<string, boolean>();
  const isForeign = (lockPath: string): boolean => {
    const dir = dirname(lockPath);
    let known = foreign.get(dir);
    if (known === undefined) {
      try {
        known = FOREIGN_FS.has(fsType(dir));
      } catch {
        known = false;
      }
      foreign.set(dir, known);
    }
    return known;
  };
  const withText = (procText: () => string | undefined) => (lockPath: string) =>
    isForeign(lockPath) ? probeExists(lockPath) : probeProcText(lockPath, procText);
  return {
    mode: 'proc',
    probe: withText(() => readText(procLocksPath)),
    snapshot: () => {
      let text: string | undefined | null = null;
      return withText(() => (text === null ? (text = readText(procLocksPath)) : text));
    },
  };
}
