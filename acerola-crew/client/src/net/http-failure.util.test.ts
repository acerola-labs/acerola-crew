// The messages shown when a call to the server fails.
import { describe, expect, it } from 'vitest';
import { failureMessage, JSON_HEADERS } from './http-failure.util';

describe('failureMessage', () => {
  it('uses the server own error text', async () => {
    expect(await failureMessage(new Response(JSON.stringify({ error: 'nome em uso' }), { status: 409 }))).toBe('nome em uso');
  });

  it('falls back to the status when the body is not JSON or has no error text', async () => {
    expect(await failureMessage(new Response('<html>', { status: 502 }))).toBe('erro 502');
    expect(await failureMessage(new Response('{"error":3}', { status: 500 }))).toBe('erro 500');
  });

  it('writes are sent as JSON', () => {
    expect(JSON_HEADERS['Content-Type']).toBe('application/json');
  });
});
