import { describe, expect, it } from 'vitest';
import { approvesShutdown, backgroundIdOf, forkDirective, parseTaskNotification } from './text.util';

describe('parseTaskNotification', () => {
  it('reads the tagged fields and leaves the missing ones out', () => {
    const text = '<task-notification><task-id> t1 </task-id><status>completed</status></task-notification>';
    expect(parseTaskNotification(text)).toEqual({ taskId: 't1', toolUseId: undefined, status: 'completed', summary: undefined });
  });
});

describe('backgroundIdOf', () => {
  it('prefers the fields of the tool result', () => {
    expect(backgroundIdOf({ backgroundTaskId: ' abc ' }, '', 'Bash')).toBe('abc');
    expect(backgroundIdOf({ taskId: 'mon1' }, '', 'Monitor')).toBe('mon1');
  });

  it('reads the id from the start of a Bash text in the background form', () => {
    expect(backgroundIdOf({}, 'Command running in background with ID: bo0ov3q3l\nmore', 'Bash')).toBe('bo0ov3q3l');
    expect(backgroundIdOf({}, 'ls output\nCommand running in background with ID: nope', 'Bash')).toBeUndefined();
  });

  it('reads Monitor texts and ignores other tools', () => {
    expect(backgroundIdOf({}, 'Monitor started with task id: m-77abc', 'Monitor')).toBe('m-77abc');
    expect(backgroundIdOf({}, 'Command running in background with ID: abcd', 'Read')).toBeUndefined();
  });
});

describe('forkDirective', () => {
  it('takes the text after the boilerplate and drops the label', () => {
    expect(forkDirective('<fork-boilerplate>x</fork-boilerplate>\n Your directive: do it ')).toBe('do it');
    expect(forkDirective('  plain  ')).toBe('plain');
  });
});

describe('approvesShutdown', () => {
  it('accepts an object or JSON text with an approved shutdown_response', () => {
    expect(approvesShutdown({ type: 'shutdown_response', approve: true })).toBe(true);
    expect(approvesShutdown('{"type":"shutdown_response","approve":true}')).toBe(true);
  });

  it('refuses everything else', () => {
    expect(approvesShutdown({ type: 'shutdown_response', approve: false })).toBe(false);
    expect(approvesShutdown('hello')).toBe(false);
    expect(approvesShutdown('shutdown_response {')).toBe(false);
    expect(approvesShutdown(null)).toBe(false);
  });
});
