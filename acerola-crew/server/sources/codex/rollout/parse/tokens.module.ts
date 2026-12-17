// token_count events: the cumulative token numbers and the plan usage (rate_limits).
import { usageFromRateLimits } from '../meta.util';
import { num, rec, str, type Rec } from '../util.util';
import type { LineEmitter } from './emitter.module';

/** Cumulative: assigns (the input already includes the cache; the output already includes the reasoning). */
function applyTotals(emitter: LineEmitter, total: Rec | undefined): void {
  if (!total) return;
  const tokensIn = num(total.input_tokens) ?? 0;
  const tokensOut = num(total.output_tokens) ?? 0;
  const { stats } = emitter.state;
  if (tokensIn === stats.tokensIn && tokensOut === stats.tokensOut) return;
  stats.tokensIn = tokensIn;
  stats.tokensOut = tokensOut;
  emitter.changed();
}

/** The plan usage of the rate_limits: the plan type, the latest usage and the 'usage' signal. */
function applyRateLimits(emitter: LineEmitter, rateLimits: Rec): void {
  const plan = str(rateLimits.plan_type);
  if (plan) emitter.state.planType = plan;
  const usage = usageFromRateLimits(rateLimits, emitter.timestamp);
  if (!usage) return;
  const { state } = emitter;
  if (!state.usage || usage.fetchedAt >= state.usage.fetchedAt) state.usage = usage;
  emitter.out.signals.push(plan ? { type: 'usage', usage, plan } : { type: 'usage', usage });
}

/** token_count: the total tokens and, when present, the plan usage. */
export function tokens(emitter: LineEmitter, payload: Rec): void {
  applyTotals(emitter, rec(rec(payload.info)?.total_token_usage));
  const rateLimits = rec(payload.rate_limits);
  if (rateLimits) applyRateLimits(emitter, rateLimits);
}
