// The three risk levels of an approval: ordering them and naming them.
import { tr } from '../i18n.module';
import type { PlainRisk } from '../types.type';

/** How serious each risk is, from the mildest. */
const RISK_RANK: Record<PlainRisk, number> = { baixo: 0, medio: 1, alto: 2 };

/** The label of each risk level. */
const RISK_LABELS: Record<PlainRisk, () => string> = {
  alto: () => tr('Risco alto'),
  medio: () => tr('Risco médio'),
  baixo: () => tr('Risco baixo'),
};

/** The greatest of the risks. */
export function worstRisk(...risks: PlainRisk[]): PlainRisk {
  return risks.reduce((worst, next) => (RISK_RANK[next] > RISK_RANK[worst] ? next : worst), 'baixo');
}

/** Label of the risk badge, one per risk level. */
export function riskLabel(risk: PlainRisk): string {
  return (RISK_LABELS[risk] ?? RISK_LABELS.baixo)();
}
