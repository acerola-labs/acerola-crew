// Windows: end a Claude Code session opened in another terminal without leaving that terminal "dirty".
// Claude Code turns on terminal modes (mouse, focus, extended keyboard, win32-input-mode, bracketed paste,
// alternate screen) and turns them off when it exits normally. Killed by force (TerminateProcess), nobody
// turns them off, and Windows Terminal starts sending mouse/focus events to the shell as text.
// So a helper PowerShell attaches to the session's console (AttachConsole), ends the process and writes to
// that console the sequences that turn those modes off, then gives the console's input mode back to normal.
// Before ending, the helper checks that the PID is still the same process (exact start, FILETIME): a PID reused
// by another program is not ended.
import { execFile } from 'node:child_process';
import { tr } from '../../shared/i18n.module';

/** Turns off what Claude Code turns on: mouse, focus, paste, keyboard (kitty and win32-input), alternate screen. */
export const TERMINAL_RESET =
  '\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[?2031l\x1b[?9001l\x1b[<u\x1b[>4;0m\x1b[?25h\x1b[0m\r\n';

function script(pid: number, fileTime: string): string {
  const reset = [...TERMINAL_RESET].map((character) => `[char]${character.charCodeAt(0)}`).join('+');
  return `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class CrewConsole {
  [DllImport("kernel32.dll")] public static extern bool FreeConsole();
  [DllImport("kernel32.dll")] public static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr sec, uint d, uint f, IntPtr t);
  [DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m);
  [DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool WriteConsoleW(IntPtr h, string s, uint n, out uint w, IntPtr r);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
}
"@
$target = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
if (-not $target -or $target.StartTime.ToFileTimeUtc() -ne ${fileTime}) { exit 4 }
[CrewConsole]::FreeConsole() | Out-Null
$attached = [CrewConsole]::AttachConsole(${pid})
Stop-Process -Id ${pid} -Force
if (-not $attached) { exit 3 }
for ($i = 0; $i -lt 30 -and (Get-Process -Id ${pid} -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 150
$out = [CrewConsole]::CreateFileW('CONOUT$', ([uint32]3221225472), 3, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)
$m = 0
if ([CrewConsole]::GetConsoleMode($out, [ref]$m)) { [CrewConsole]::SetConsoleMode($out, $m -bor 4) | Out-Null }
$s = ${reset}
$w = 0
[CrewConsole]::WriteConsoleW($out, $s, $s.Length, [ref]$w, [IntPtr]::Zero) | Out-Null
[CrewConsole]::CloseHandle($out) | Out-Null
$in = [CrewConsole]::CreateFileW('CONIN$', ([uint32]3221225472), 3, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)
if ([CrewConsole]::GetConsoleMode($in, [ref]$m)) {
  # Sem entrada VT (0x200) e com processamento, linha e eco: o shell volta a receber teclas normais.
  [CrewConsole]::SetConsoleMode($in, (($m -band (-bnot 0x200)) -bor 0x7)) | Out-Null
}
[CrewConsole]::CloseHandle($in) | Out-Null
[CrewConsole]::FreeConsole() | Out-Null
`;
}

/**
 * Ends `pid` (only if it still started at `fileTime`) and clears the terminal modes of that process. If the helper
 * fails before ending it, ends it directly, as long as `stillSame` confirms again that it is the same process (the
 * terminal may keep its modes on, as before).
 */
export function killWithConsoleReset(pid: number, fileTime: string, stillSame: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return Promise.reject(new Error(tr('pid inválido')));
  if (!/^\d+$/.test(fileTime)) return Promise.reject(new Error(tr('início do processo desconhecido')));
  const encoded = Buffer.from(script(pid, fileTime), 'utf16le').toString('base64');
  return new Promise((resolve, fail) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: timeoutMs },
      (err) => {
        if ((err as { code?: unknown } | null)?.code === 4) return fail(new Error(tr('o processo não é mais aquela sessão')));
        void stillSame()
          .then((same) => {
            if (same) process.kill(pid);
          })
          .catch(() => undefined)
          .finally(resolve);
      },
    );
  });
}
