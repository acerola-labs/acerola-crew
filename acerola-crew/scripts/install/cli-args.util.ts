// Command-line helpers shared by the host installers: the fatal error, the port check, a cursor over the arguments and
// the health probe of the local Crew.

/** A user-facing failure: the message is printed and the process exits with code 1. */
export class FatalError extends Error {}

/** Highest valid TCP port plus one. */
const PORT_LIMIT = 65_536;
/** How long the health probe waits for the local Crew. */
const HEALTH_TIMEOUT_MS = 1_500;

/** Whether the number is a valid TCP port (1 to 65535). */
export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port > 0 && port < PORT_LIMIT;
}

/** The port in CREW_PORT, or the fallback when it is missing or invalid. */
export function portFromEnv(env: NodeJS.ProcessEnv, fallback: number): number {
  const port = Number.parseInt(env.CREW_PORT ?? '', 10);
  return isValidPort(port) ? port : fallback;
}

/** A cursor over the command-line arguments: value options take the next argument, whatever it is. */
export class ArgReader {
  private index = 0;

  constructor(private readonly argv: readonly string[]) {}

  /** Whether there are arguments left. */
  hasNext(): boolean {
    return this.index < this.argv.length;
  }

  /** The next argument (undefined past the end), advancing the cursor. */
  next(): string | undefined {
    return this.argv[this.index++];
  }
}

/** The /api/health answer of the local Crew, or undefined when it is down or answers something else. */
export async function fetchHealth<Health>(port: number): Promise<Health | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!response.ok) return undefined;
    return (await response.json()) as Health;
  } catch {
    return undefined;
  }
}
