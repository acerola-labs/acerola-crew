// Interactive terminal: Crew opens Claude Code in a pseudo-terminal (node-pty) and the browser shows and
// controls that terminal (xterm.js). Output goes over SSE at GET /api/pty/:id/stream; input, resize and
// shutdown go over POST (routes in http/pty.ts).
//
// Three uses: a new session in a folder; "take over" a session opened in another terminal (that process is
// shut down and the same conversation continues here with `claude --resume`); and stop an agent, whether it is
// here or in another terminal (only processes that the Claude Code session registry confirms as a session, and
// whose start and executable match the registry: pty/procinfo.ts).
//
// Security: whoever controls such a terminal runs commands on the machine. The feature is opt-in (CREW_PTY=1),
// the routes only accept connections from the computer itself (see http/pty.ts), and it stays off in Docker.
export { claudeBinFrom, findExecutable, isExecutableFile } from '../claude-bin.util';
export { PtyError } from './manager/error.util';
export { PtyManager } from './manager/manager.module';
export { fixSpawnHelper, loadPty, spawnProblem } from './manager/node-pty.module';
export { MAX_PTYS } from './manager/plan.util';
export { rawScreen } from './manager/raw-screen.util';
export { conversationExists } from './manager/sessions.util';
export type { PtyAccount, PtyAgentRef, PtyManagerOptions, PtyProcess, PtyScreen, ScreenFactory, SpawnPty } from './manager/types.type';
