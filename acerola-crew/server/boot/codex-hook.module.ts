// Boot of the local key of the Codex hook (codex/key.ts), only with Codex in the office: the proof of the hook calls that do not
// come through the loopback (in Docker, all of them). Outside Docker, ~/.crew/codex-hook.key (the folder of the codex-hook.json
// that the hook reads), created if missing; in Docker, only read from the file that docker:up mounts (CREW_CODEX_HOOK_KEY,
// ending in codex-hook.key).
import { basename, dirname, join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { HOOK_KEY_FILE, loadHookKey } from '../codex/key.module';
import type { ServerConfig } from '../config.util';
import { log } from '../log.module';

/** The key from where this environment keeps it, or undefined when there is none. */
function readCodexHookKey(config: ServerConfig): Buffer | undefined {
  if (!config.inDocker) return loadHookKey(join(config.home, '.crew'), { create: true });
  const file = process.env.CREW_CODEX_HOOK_KEY?.trim();
  return file && basename(file) === HOOK_KEY_FILE ? loadHookKey(dirname(file)) : undefined;
}

/** The key of the Codex hook (only when Codex is in the office), warning when it could not be read. */
export function loadCodexHookKey(config: ServerConfig, codexEnabled: boolean): Buffer | undefined {
  if (!codexEnabled) return undefined;
  const key = readCodexHookKey(config);
  if (!key) {
    log.warn(
      config.inDocker
        ? tr(
            'Codex: sem a chave do hook (CREW_CODEX_HOOK_KEY); os eventos do hook do Codex vão ser recusados no container. Rode o npm run docker:up de novo.',
          )
        : tr(
            'Codex: não consegui ler nem criar {0} (precisa ter 32 bytes; apague para recriar); as chamadas do hook do Codex só valem pelo loopback.',
            [join(config.home, '.crew', HOOK_KEY_FILE)],
          ),
    );
  }
  return key;
}
