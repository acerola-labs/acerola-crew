// The processes of the channel: the daemon check and the `codex app-server proxy` of an account.
import { execFile, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { DAEMON_CHECK_TIMEOUT_MS } from './constants.data';
import type { CodexProxy } from './types.type';

/** Whether the path is a folder (false when it does not exist). */
export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** `codex app-server daemon version` with the account's CODEX_HOME: exit code 0 = the daemon is running. Only queries. Never rejects. */
export function daemonRunning(bin: string, home: string): Promise<boolean> {
  return new Promise((done) => {
    try {
      execFile(
        bin,
        ['app-server', 'daemon', 'version'],
        { env: { ...process.env, CODEX_HOME: home }, timeout: DAEMON_CHECK_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 },
        (err) => done(!err),
      );
    } catch {
      done(false);
    }
  });
}

/** Opens the account's `codex app-server proxy` (the default socket of the CODEX_HOME). A failure to open (ENOENT) becomes 'exit'. */
export function spawnCodexProxy(bin: string, home: string): CodexProxy {
  const child = spawn(bin, ['app-server', 'proxy'], {
    env: { ...process.env, CODEX_HOME: home },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  // EPIPE when writing after the proxy exited: the drop is handled by 'exit'.
  child.stdin.on('error', () => {});
  const listeners: Array<() => void> = [];
  let exited = false;
  const onExit = (): void => {
    if (exited) return;
    exited = true;
    for (const callback of listeners.splice(0)) callback();
  };
  child.on('exit', onExit);
  child.on('error', onExit);
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    kill: () => {
      try {
        child.kill();
      } catch {
        // already exited
      }
    },
    on: (_ev, callback) => {
      if (exited) callback();
      else listeners.push(callback);
    },
  };
}
