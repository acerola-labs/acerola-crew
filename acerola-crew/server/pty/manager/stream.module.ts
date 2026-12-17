// The output side of a terminal: what the browser clients receive over SSE, and how a terminal and its clients are closed.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { frame } from '../../http/sse.module';
import type { Pty } from './types.type';

/** What `wirePty` needs from the manager: the clock and the "the list changed" notice. */
export interface WireHooks {
  now(): number;
  onChange(): void;
}

/** Sends an event to every client that is already live (the ones still waiting for the screen get it from their queue). */
export function broadcast(pty: Pty, event: string, data: unknown): void {
  const framed = frame(event, data);
  for (const client of pty.clients) client.write(framed);
}

/** Connects an SSE client: the current screen first, then the live output. */
export function attachClient(pty: Pty, req: IncomingMessage, res: ServerResponse): void {
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  // Output that arrives while the screen is still processing what came before goes to this client's queue.
  const queue: string[] = [];
  pty.pending.set(res, queue);
  const drop = () => {
    pty.pending.delete(res);
    pty.clients.delete(res);
  };
  req.on('close', drop);
  res.on('close', drop);
  res.on('error', drop);
  pty.screen.write('', () => {
    if (!pty.pending.delete(res) || res.writableEnded) return;
    res.write(frame('reset', pty.screen.serialize()));
    for (const data of queue) res.write(frame('data', data));
    if (pty.info.exitedAt !== undefined) res.write(frame('exit', { code: pty.info.exitCode ?? 0 }));
    pty.clients.add(res);
  });
}

/** Sends the process output to the screen and the clients, and records how it ended. */
export function wirePty(pty: Pty, hooks: WireHooks): void {
  pty.proc.onData((data) => {
    pty.screen.write(data);
    for (const queue of pty.pending.values()) queue.push(data);
    broadcast(pty, 'data', data);
  });
  pty.proc.onExit(({ exitCode }) => {
    pty.info.exitedAt = hooks.now();
    pty.info.exitCode = exitCode;
    broadcast(pty, 'exit', { code: exitCode });
    hooks.onChange();
  });
}

/** Ends every client connection of the terminal and frees its screen. */
export function disposePty(pty: Pty): void {
  for (const client of pty.clients) client.end();
  for (const client of pty.pending.keys()) client.end();
  pty.screen.dispose();
}
