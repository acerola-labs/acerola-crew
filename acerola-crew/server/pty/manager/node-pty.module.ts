// Loading node-pty (an optional dependency) and checking that it can open a terminal.
import { chmodSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import { errMsg } from '../../log.module';
import type { PtyProcess, SpawnPty } from './types.type';

type NativeSpawn = (file: string, args: string[] | string, options: Record<string, unknown>) => PtyProcess;

/** The spawn function of the node-pty module, whether it is exported by name or as default; undefined when it has none. */
function spawnOf(mod: { spawn?: NativeSpawn; default?: { spawn: NativeSpawn } }): NativeSpawn | undefined {
  return mod.spawn ?? mod.default?.spawn;
}

/**
 * Loads node-pty (an optional dependency) and checks that it can open a terminal. Returns null + reason if it cannot:
 * without this, "Take over" would shut down the session there and only then find out it cannot open the one here.
 */
export async function loadPty(): Promise<{ spawn: SpawnPty | null; reason?: string }> {
  let ptySpawn: NativeSpawn | undefined;
  try {
    ptySpawn = spawnOf((await import('node-pty')) as unknown as Parameters<typeof spawnOf>[0]);
  } catch (err) {
    return { spawn: null, reason: tr('node-pty não instalado ({0})', [errMsg(err)]) };
  }
  if (!ptySpawn) return { spawn: null, reason: tr('node-pty sem spawn()') };
  const nativeSpawn = ptySpawn;
  const spawn: SpawnPty = (file, args, options) =>
    nativeSpawn(file, args, { name: 'xterm-256color', cwd: options.cwd, cols: options.cols, rows: options.rows, env: options.env });
  // On Windows there is no spawn-helper; the spawn test was designed for macOS and Linux.
  if (process.platform === 'win32') return { spawn };
  const dir = nodePtyDir();
  if (dir) fixSpawnHelper(dir);
  const problem = await spawnProblem(spawn);
  return problem ? { spawn: null, reason: problem } : { spawn };
}

/** Folder of the node-pty package (undefined if it cannot be found). */
function nodePtyDir(): string | undefined {
  try {
    return dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
  } catch {
    return undefined;
  }
}

/**
 * node-pty 1.1.0 publishes the macOS `spawn-helper` (prebuilds/darwin-*) without execute permission, and no install script
 * restores it: without it, every terminal fails with "posix_spawnp failed". Restores the permission in the folders where
 * node-pty looks for the native binary (the spawn-helper used is the one next to it).
 */
export function fixSpawnHelper(ptyDir: string, platform: NodeJS.Platform = process.platform, arch: string = process.arch): void {
  for (const sub of ['build/Release', 'build/Debug', `prebuilds/${platform}-${arch}`]) {
    const file = join(ptyDir, sub, 'spawn-helper');
    try {
      const mode = statSync(file).mode;
      if (!(mode & 0o100)) chmodSync(file, (mode & 0o777) | 0o111);
    } catch {
      // does not exist (or could not be changed): the spawn test says whether the terminal opens
    }
  }
}

/** Opens a test terminal (Node itself, which exits right away): null if it worked, otherwise the reason. */
export function spawnProblem(spawn: SpawnPty, timeoutMs = 5_000): Promise<string | null> {
  let proc: PtyProcess;
  try {
    proc = spawn(process.execPath, ['-e', ''], { cwd: process.cwd(), cols: 80, rows: 24, env: process.env });
  } catch (err) {
    return Promise.resolve(tr('node-pty não consegue abrir terminais ({0})', [errMsg(err)]));
  }
  return new Promise((finish) => {
    // Opened and did not exit in time: spawn works, which is what matters here.
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // already exited
      }
      finish(null);
    }, timeoutMs);
    proc.onExit(({ exitCode }) => {
      clearTimeout(timer);
      finish(exitCode === 0 ? null : tr('node-pty abriu o terminal de teste, mas ele saiu com o código {0}', [exitCode]));
    });
  });
}
