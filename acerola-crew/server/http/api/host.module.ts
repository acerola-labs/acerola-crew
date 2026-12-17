// The routes of the host helper (the small program that runs on the computer outside Docker): it polls for work and
// acknowledges it. Only through the local port (never the remote one); outside Docker, only through loopback.
import { tr } from '../../../shared/i18n.module';
import { fail, hostWait, isLoopbackAddress, methodNotAllowed, readJson, runAsync, sendJson } from './response.util';
import type { ApiContext } from './types.type';

/** Largest body of a file acknowledgement (it carries the file itself). */
const FILES_ACK_MAX = 36 * 1024 * 1024;
/** Largest body of a dictation acknowledgement (the text only). */
const DICTATION_ACK_MAX = 512 * 1024;

/** What one host helper route needs: the feature it serves (absent = off), and how to poll and acknowledge. */
interface HostRoute {
  /** The feature object, or undefined when it is off. */
  feature: (context: ApiContext) => unknown;
  disabled: () => string;
  poll: (context: ApiContext) => void;
  ack: (context: ApiContext) => void;
}

/** Method, feature and caller checks shared by the host helper routes; answers the refusal and returns false. */
function allowed(context: ApiContext, route: HostRoute): boolean {
  const { res, method, trusted, shared } = context;
  if (method !== 'POST') {
    methodNotAllowed(res, 'POST');
    return false;
  }
  if (!route.feature(context)) {
    sendJson(res, 403, { error: route.disabled() });
    return false;
  }
  if (!trusted || (!shared.deps.inDocker && !isLoopbackAddress(context.req.socket.remoteAddress))) {
    sendJson(res, 403, { error: tr('só o auxiliar do próprio computador') });
    return false;
  }
  return true;
}

/** Reads the acknowledgement body and hands it to `ack`; answers {ok: true}. */
function acknowledge({ req, res }: ApiContext, max: number | undefined, ack: (body: unknown) => void): void {
  runAsync(res, async () => {
    ack(await readJson(req, max));
    sendJson(res, 200, { ok: true });
  });
}

const FILES: HostRoute = {
  feature: ({ shared }) => shared.deps.files,
  disabled: () => tr('arquivos desligados'),
  poll: ({ req, res, url, shared }) => {
    req.resume();
    hostWait(res, url, (waitMs, signal) => shared.deps.files!.pollWait(waitMs, signal)).then(
      (list) => list && sendJson(res, 200, { files: list }),
      (err) => fail(res, err),
    );
  },
  ack: (context) => acknowledge(context, FILES_ACK_MAX, (body) => context.shared.deps.files!.ack(body)),
};

const DICTATION: HostRoute = {
  feature: ({ shared }) => shared.deps.dictation,
  disabled: () => tr('ditado desligado'),
  poll: ({ req, res, url, shared }) => {
    req.resume();
    hostWait(res, url, (waitMs, signal) => shared.deps.dictation!.pollWait(waitMs, signal)).then(
      (list) => list && sendJson(res, 200, { dictations: list }),
      (err) => fail(res, err),
    );
  },
  ack: (context) => acknowledge(context, DICTATION_ACK_MAX, (body) => context.shared.deps.dictation!.ack(body)),
};

const SPAWN: HostRoute = {
  feature: ({ shared }) => shared.deps.spawn,
  disabled: () => tr('novo agente pelo escritório desligado'),
  poll: ({ req, res, shared }) => {
    req.resume();
    sendJson(res, 200, { spawns: shared.deps.spawn!.poll() });
  },
  ack: (context) => acknowledge(context, undefined, (body) => context.shared.deps.spawn!.ack(body)),
};

/** Serves a poll or an acknowledgement of a host helper route. */
function serve(context: ApiContext, route: HostRoute, pollPath: string): void {
  if (!allowed(context, route)) return;
  if (context.path === pollPath) route.poll(context);
  else route.ack(context);
}

/** /api/host/files/poll and /ack. */
export function handleHostFiles(context: ApiContext): void {
  serve(context, FILES, '/api/host/files/poll');
}

/** /api/host/dictation/poll and /ack. */
export function handleHostDictation(context: ApiContext): void {
  serve(context, DICTATION, '/api/host/dictation/poll');
}

/** /api/host/spawn/poll and /ack. */
export function handleHostSpawn(context: ApiContext): void {
  serve(context, SPAWN, '/api/host/spawn/poll');
}
