// Tests of the CI reading of the GitHub events: JSON, text of gh and the exit code.
import { describe, expect, it } from 'vitest';
import type { GitHubCall } from './call.type';
import { ciEvent, ciFromExit, ciFromJson, ciFromText, exitCodeOf } from './ci.util';

describe('ciFromJson', () => {
  it('reads a finished run', () => {
    expect(ciFromJson({ conclusion: 'success', status: 'completed', head_branch: 'main', name: 'CI' })).toEqual({
      result: 'passed',
      branch: 'main',
      workflow: 'CI',
    });
  });

  it('reads a running run as pending', () => {
    expect(ciFromJson({ status: 'in_progress' })).toBe('pending');
  });

  it('fails when a check failed', () => {
    expect(ciFromJson([{ name: 'lint', state: 'fail' }])).toEqual({ result: 'failed', workflow: 'lint' });
  });

  it('reads the combined status of a commit', () => {
    expect(ciFromJson({ state: 'success', statuses: [] })).toEqual({ result: 'passed' });
  });
});

describe('ciFromText', () => {
  it('reads the header of gh run watch', () => {
    expect(ciFromText('✓ main CI · 123', ['run_watch'])).toEqual({ result: 'passed', branch: 'main', workflow: 'CI' });
  });

  it('reads the summary of gh pr checks', () => {
    expect(ciFromText('All checks were successful', ['pr_checks'])).toEqual({ result: 'passed' });
  });
});

describe('exit code', () => {
  const call: GitHubCall = { tool: 'Bash', ops: ['pr_checks'], ciExit: true };

  it('reads the exit code of an error result', () => {
    expect(exitCodeOf('Exit code 8\nboom')).toBe(8);
  });

  it('treats 8 as pending for gh pr checks and a signal as unknown', () => {
    expect(ciFromExit(call, 8)).toBeUndefined();
    expect(ciFromExit(call, 130)).toBeUndefined();
    expect(ciFromExit(call, 1)).toEqual({ result: 'failed' });
  });

  it('builds the event with the PR number of the checks', () => {
    expect(ciEvent({ ...call, number: 7 }, { result: 'failed' })).toEqual({ kind: 'ci_failed', number: 7 });
  });
});
