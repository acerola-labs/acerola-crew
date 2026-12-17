import { describe, expect, it } from 'vitest';
import { isTerminalStatus, notificationOutcome } from './outcome.util';

describe('notificationOutcome', () => {
  it('reads the status word first', () => {
    expect(notificationOutcome('shell', 'completed', undefined)).toBe('ok');
    expect(notificationOutcome('shell', 'completed', 'exit code 2')).toBe('failed');
    expect(notificationOutcome('shell', 'completed', 'exit code 0')).toBe('ok');
    expect(notificationOutcome('shell', ' timed_out ', undefined)).toBe('failed');
    expect(notificationOutcome('monitor', 'Cancelled', undefined)).toBe('killed');
  });

  it('ignores a status that does not end the shell', () => {
    expect(notificationOutcome('shell', 'running', undefined)).toBeUndefined();
  });

  it('without a status, a monitor event does not end it and a shell reads the summary', () => {
    expect(notificationOutcome('monitor', undefined, 'new line')).toBeUndefined();
    expect(notificationOutcome('shell', undefined, 'Command was killed')).toBe('killed');
    expect(notificationOutcome('shell', undefined, 'Command failed')).toBe('failed');
    expect(notificationOutcome('shell', undefined, 'exit code 3')).toBe('failed');
    expect(notificationOutcome('shell', undefined, undefined)).toBe('ok');
  });
});

describe('isTerminalStatus', () => {
  it('is true without a status or with an ending one', () => {
    expect(isTerminalStatus(undefined)).toBe(true);
    expect(isTerminalStatus('done')).toBe(true);
    expect(isTerminalStatus('running')).toBe(false);
  });
});
