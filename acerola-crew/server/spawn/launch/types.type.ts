// Types of the spawn requests and of the ways to run them.

/** A request to start a new agent: the folder to work in and the first message. */
export interface SpawnRequest {
  folder: string;
  prompt: string;
}

/** Lifecycle of a spawn request: queued, sent to the helper, opened, or failed. */
export type SpawnStatus = 'queued' | 'sent' | 'opened' | 'failed';

/** How it opened: `cli` = already running in the background; `app` = the app's screen filled in, waiting for Enter on the Mac. */
export type SpawnHow = 'cli' | 'app';

/** The state of a spawn request as the page sees it. */
export interface SpawnInfo {
  id: string;
  folder: string;
  status: SpawnStatus;
  error?: string;
  how?: SpawnHow;
  /** With how `app` after trying `claude --bg`: why it did not run by itself. */
  note?: string;
}

/** Outcome of opening a URL: ok, or the error text. */
export type OpenResult = { ok: true } | { ok: false; error: string };
/** Opens a URL in the operating system, returning whether it worked. */
export type Opener = (url: string) => Promise<OpenResult>;
/** Outcome of running `claude --bg`: the session id, or the error text. */
export type CliResult = { ok: true; id: string } | { ok: false; error: string };
/** Runs the request as a background session of Claude Code. */
export type CliRunner = (req: SpawnRequest) => Promise<CliResult>;
/** Outcome of launching a request: how it opened, with an optional note, or the error text. */
export type LaunchResult = { ok: true; how: SpawnHow; note?: string } | { ok: false; error: string };
