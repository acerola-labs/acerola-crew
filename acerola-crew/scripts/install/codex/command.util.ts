// The command line Codex runs for each Crew hook, and how to read the script path back out of an installed command.
import { quotePath } from '../settings-file.util';

/** Characters that PowerShell ($ and the backtick) and cmd (%VAR%) expand inside the double quotes of the Windows command. */
export const WINDOWS_EXPANDS = /[$`%]/;

/** The script path inside an installed command: in double quotes, in single quotes, or bare. */
const SCRIPT_IN_COMMAND = /("[^"]*crew-codex[\\/]+hook\.mjs"|'(?:[^']|'\\'')*crew-codex[\\/]+hook\.mjs'|\S*crew-codex[\\/]+hook\.mjs)/;

/**
 * A path in the hook command. On Windows Codex runs the hook through the session shell: PowerShell
 * (`powershell.exe -NoProfile -Command "<command>"`, in Codex 0.173) or `cmd.exe /C "<command>"`. Neither understands
 * single quotes (the ones quotePath uses for paths with `\`), and PowerShell does not run a quoted path at the start of
 * the line. So there the command is `node "<hook>"` (see chooseNode/probeNode), with double quotes, which a Windows
 * path cannot contain, and `/` slashes, which Node accepts. On the other systems, the ones from quotePath (POSIX shell).
 */
export function quoteHookPath(path: string, platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? `"${path.replace(/\\/g, '/')}"` : quotePath(path);
}

/**
 * `node "<hook>"` (or `"<node>" "<hook>"` with a chosen Node, see chooseNode), without options: the command goes into
 * the hash of Codex's trust. On Windows, only `node "<hook>"` runs in both PowerShell and cmd.
 */
export function hookCommand(scriptPath: string, nodeBin?: string, platform: NodeJS.Platform = process.platform): string {
  return `${nodeBin ? quoteHookPath(nodeBin, platform) : 'node'} ${quoteHookPath(scriptPath, platform)}`;
}

/**
 * The command on Windows, where Codex runs each hook as `pwsh.exe -NoProfile -Command "<command>"` (with no shell
 * configured, `cmd /C "<command>"`): `node "<hook>"`, with `/` slashes and double quotes, runs in PowerShell, cmd and
 * sh. With a chosen Node, the command stays `"<node>" "<hook>"` (without `&`): PowerShell's `& "<node>"` does not run
 * in cmd. The installer warns to put a Node 22+ on the PATH and stay with `node "<hook>"`.
 */
export function windowsHookCommand(scriptPath: string, nodeBin?: string): string {
  return hookCommand(scriptPath, nodeBin, 'win32');
}

/** The script path in an installed command (in double or single quotes, or bare). */
export function scriptPathOf(command: string): string | undefined {
  const match = SCRIPT_IN_COMMAND.exec(command);
  if (!match) return undefined;
  const quoted = match[1];
  if (quoted.startsWith('"')) return quoted.slice(1, -1);
  if (quoted.startsWith("'")) return quoted.slice(1, -1).replace(/'\\''/g, "'");
  return quoted;
}
