import { describe, expect, it } from 'vitest';
import {
  approvalRequestOf,
  COMMAND_APPROVAL,
  decisionsOf,
  FILE_APPROVAL,
  isGuardianThread,
  isPlainCommand,
  patchFromChanges,
} from './approval.util';

describe('patchFromChanges', () => {
  it('builds an apply_patch text from add, delete and update changes', () => {
    const text = patchFromChanges([
      { path: 'a.txt', kind: { type: 'add' }, diff: 'one\n' },
      { path: 'b.txt', kind: { type: 'delete' } },
      { path: 'c.txt', kind: { type: 'update', move_path: 'd.txt' }, diff: '@@\n-x\n+y' },
    ]);
    expect(text).toBe(
      [
        '*** Begin Patch',
        '*** Add File: a.txt',
        'one',
        '*** Delete File: b.txt',
        '*** Update File: c.txt',
        '*** Move to: d.txt',
        '@@\n-x\n+y',
        '*** End Patch',
      ].join('\n'),
    );
  });

  it('is empty without usable changes', () => {
    expect(patchFromChanges('x')).toBe('');
    expect(patchFromChanges([{ kind: {} }])).toBe('');
  });
});

describe('approvalRequestOf', () => {
  it('builds a command card with its folder and the offered decisions', () => {
    const request = approvalRequestOf({
      requestId: 7,
      threadId: 't',
      method: COMMAND_APPROVAL,
      payload: { command: 'ls', cwd: '/p', availableDecisions: ['accept', 'bogus', 'cancel'] },
      patch: undefined,
    });
    expect(request).toEqual({ requestId: 7, threadId: 't', kind: 'command', command: 'ls', cwd: '/p', decisions: ['accept', 'cancel'] });
  });

  it('builds a file card with the stored patch and the folder it wants to write to', () => {
    const request = approvalRequestOf({ requestId: 'r', threadId: 't', method: FILE_APPROVAL, payload: { grantRoot: '/w' }, patch: 'P' });
    expect(request.kind).toBe('fileChange');
    expect(request.patch).toBe('P');
    expect(request.reason).toContain('/w');
  });
});

describe('small checks', () => {
  it('recognizes the guardian thread', () => {
    expect(isGuardianThread({ threadSource: 'guardian_review' })).toBe(true);
    expect(isGuardianThread({ source: { subAgent: { other: 'guardian' } } })).toBe(true);
    expect(isGuardianThread({ source: {} })).toBe(false);
    expect(isGuardianThread(undefined)).toBe(false);
  });

  it('only a plain command without network context is shown', () => {
    expect(isPlainCommand({})).toBe(true);
    expect(isPlainCommand({ kind: 'writeStdin' })).toBe(false);
    expect(isPlainCommand({ networkApprovalContext: {} })).toBe(false);
  });

  it('decisionsOf needs a list', () => {
    expect(decisionsOf('x')).toBeUndefined();
    expect(decisionsOf(['decline', 1])).toEqual(['decline']);
  });
});
