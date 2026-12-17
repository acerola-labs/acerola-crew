import { describe, expect, it } from 'vitest';
import { planFromScript } from './script-plan.util';

describe('planFromScript: the literal of tools.update_plan, read without executing it', () => {
  it('reads a JSON literal', () => {
    expect(planFromScript('tools.update_plan({"plan":[{"step":"a","status":"pending"}]})')).toEqual({
      plan: [{ step: 'a', status: 'pending' }],
    });
  });

  it('reads single quotes, backticks, unquoted keys and a trailing comma', () => {
    const script = "const x = 1;\ntools.update_plan({ plan: [{ step: 'it\\'s', status: `completed` },], explanation: 'ok' })";
    expect(planFromScript(script)).toEqual({ plan: [{ step: "it's", status: 'completed' }], explanation: 'ok' });
  });

  it('uses the last call in the script', () => {
    expect(planFromScript('tools.update_plan({a:1}); tools.update_plan({a:2})')).toEqual({ a: 2 });
  });

  it('brackets inside strings do not close the literal', () => {
    expect(planFromScript('tools.update_plan({ a: "}]" })')).toEqual({ a: '}]' });
  });

  it('undefined when there is no call, no literal or the literal does not close', () => {
    expect(planFromScript('nothing here')).toBeUndefined();
    expect(planFromScript('tools.update_plan(plan)')).toBeUndefined();
    expect(planFromScript('tools.update_plan({ a: 1')).toBeUndefined();
  });
});
