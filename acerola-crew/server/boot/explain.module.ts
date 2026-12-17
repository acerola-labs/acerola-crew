// Boot of the plain-language explanation of the requests (shared/explain.ts), refined by the local Claude Code: opt-in with
// CREW_EXPLICAR=claude (uses the plan of whoever runs Crew; without `claude`, only the automatic explanation stays).
import { tr } from '../../shared/i18n.module';
import type { PermissionRequestInfo, PlainExplanation } from '../../shared/types.type';
import { runnableClaudeBin } from '../claude-bin.util';
import { log } from '../log.module';
import { createClaudeRefiner } from '../permissions/explain-claude.module';

/** Refines the automatic explanation of a request with the local Claude Code. */
export type ExplainRefiner = (info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined>;

const OFF_VALUES = new Set(['0', 'off', 'false', 'no']);

/** The refiner made with the local `claude`, or undefined (with a warning) when it cannot be found. */
function claudeRefiner(): ExplainRefiner | undefined {
  const bin = runnableClaudeBin();
  if (!bin) {
    log.warn(tr('CREW_EXPLICAR=claude, mas o executável "claude" não foi encontrado: fica só a explicação automática.'));
    return undefined;
  }
  log.info(
    tr('Explicação dos pedidos refinada pelo Claude Code local (CREW_EXPLICAR=claude): usa o seu plano, uma chamada curta por pedido.'),
  );
  return createClaudeRefiner({ claudeBin: bin });
}

/** The refiner asked for by CREW_EXPLICAR, or undefined (the automatic explanation only). */
export function createExplainRefiner(env: NodeJS.ProcessEnv = process.env): ExplainRefiner | undefined {
  const explicar = env.CREW_EXPLICAR?.trim().toLowerCase();
  if (explicar === 'claude') return claudeRefiner();
  if (explicar && !OFF_VALUES.has(explicar)) {
    log.warn(tr('CREW_EXPLICAR={0} não é reconhecido (só "claude"): fica só a explicação automática.', [explicar]));
  }
  return undefined;
}
