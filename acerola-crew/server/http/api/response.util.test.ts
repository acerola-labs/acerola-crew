import { describe, expect, it } from 'vitest';
import { HttpError, isLoopbackAddress, submitErrorStatus } from './response.util';

describe('submitErrorStatus', () => {
  it('maps the refusals of a submission to their HTTP status', () => {
    expect(submitErrorStatus('invalid')).toBe(400);
    expect(submitErrorStatus('too-many')).toBe(429);
    expect(submitErrorStatus('busy')).toBe(409);
  });
});

describe('isLoopbackAddress', () => {
  it('accepts the loopback forms and refuses the rest', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.0.2')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });
});

describe('HttpError', () => {
  it('carries the status and the message', () => {
    const error = new HttpError(404, 'nope');
    expect(error.status).toBe(404);
    expect(error.message).toBe('nope');
  });
});
