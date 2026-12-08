// Command-line options of the release script.

/** What the command line asks for. */
export interface ReleaseArgs {
  dryRun: boolean;
  help: boolean;
}

/** Each known flag and what it turns on. */
const FLAGS: Record<string, keyof ReleaseArgs> = {
  '--dry-run': 'dryRun',
  '--help': 'help',
  '-h': 'help',
};

/** Reads the command line; an unknown option is an error. */
export function parseReleaseArgs(argv: string[]): ReleaseArgs {
  const args: ReleaseArgs = { dryRun: false, help: false };
  for (const argument of argv) {
    if (!Object.hasOwn(FLAGS, argument)) throw new Error(`opção desconhecida: ${argument}`);
    args[FLAGS[argument]] = true;
  }
  return args;
}
