import { describe, expect, it } from 'vitest';
import { UNSUBSCRIBE_AFTER_MS } from './constants.data';
import { ClosedTurns } from './closed-turns.module';

describe('ClosedTurns', () => {
  it('a closed turn becomes idle only after UNSUBSCRIBE_AFTER_MS', () => {
    const turns = new ClosedTurns();
    turns.close('acc', 't1', 1_000);
    expect(turns.has('acc', 't1')).toBe(true);
    expect(turns.isIdle('acc', 't1', 1_000 + UNSUBSCRIBE_AFTER_MS - 1)).toBe(false);
    expect(turns.isIdle('acc', 't1', 1_000 + UNSUBSCRIBE_AFTER_MS)).toBe(true);
  });

  it('a second close does not postpone the deadline', () => {
    const turns = new ClosedTurns();
    turns.close('acc', 't1', 1_000);
    turns.close('acc', 't1', 50_000);
    expect(turns.isIdle('acc', 't1', 1_000 + UNSUBSCRIBE_AFTER_MS)).toBe(true);
  });

  it('reopening forgets the thread, and the account once it has no closed turns', () => {
    const turns = new ClosedTurns();
    turns.close('acc', 't1', 1_000);
    turns.reopen('acc', 't1');
    expect(turns.has('acc', 't1')).toBe(false);
    expect(turns.isIdle('acc', 't1', 10_000_000)).toBe(false);
    turns.reopen('acc', 'unknown');
  });

  it('threads the daemon unloaded stay closed without a deadline until they are armed', () => {
    const turns = new ClosedTurns();
    turns.close('acc', 'loaded', 1_000);
    turns.close('acc', 'gone', 1_000);
    turns.forgetUnloaded('acc', new Set(['loaded']));
    expect(turns.isUnarmed('acc', 'gone')).toBe(true);
    expect(turns.isUnarmed('acc', 'loaded')).toBe(false);
    expect(turns.isIdle('acc', 'gone', 10_000_000)).toBe(false);
    turns.arm('acc', 'gone', 5_000);
    expect(turns.isUnarmed('acc', 'gone')).toBe(false);
    expect(turns.isIdle('acc', 'gone', 5_000 + UNSUBSCRIBE_AFTER_MS)).toBe(true);
  });

  it('rearm restarts an expired or unarmed deadline, keeps a running one and ignores unmarked threads', () => {
    const turns = new ClosedTurns();
    turns.close('acc', 'expired', 1_000);
    turns.close('acc', 'running', 1_000);
    turns.close('acc', 'unarmed', 1_000);
    turns.forgetUnloaded('acc', new Set(['expired', 'running']));
    const now = 1_000 + UNSUBSCRIBE_AFTER_MS;
    turns.rearm('acc', 'expired', now);
    turns.rearm('acc', 'running', 1_000 + UNSUBSCRIBE_AFTER_MS - 1);
    turns.rearm('acc', 'unarmed', now);
    turns.rearm('acc', 'unmarked', now);
    expect(turns.isIdle('acc', 'expired', now + UNSUBSCRIBE_AFTER_MS - 1)).toBe(false);
    expect(turns.isIdle('acc', 'running', now)).toBe(true);
    expect(turns.isUnarmed('acc', 'unarmed')).toBe(false);
    expect(turns.has('acc', 'unmarked')).toBe(false);
  });

  it('dropAccount and clear forget the closed turns', () => {
    const turns = new ClosedTurns();
    turns.close('a', 't', 1);
    turns.close('b', 't', 1);
    turns.dropAccount('a');
    expect(turns.has('a', 't')).toBe(false);
    expect(turns.has('b', 't')).toBe(true);
    turns.clear();
    expect(turns.has('b', 't')).toBe(false);
  });
});
