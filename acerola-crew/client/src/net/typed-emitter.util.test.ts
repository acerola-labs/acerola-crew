// The typed event emitter: subscribe, unsubscribe and isolation of failing subscribers.
import { describe, expect, it, vi } from 'vitest';
import { TypedEmitter } from './typed-emitter.util';

interface Events {
  ping: number;
  pong: string;
}

describe('TypedEmitter', () => {
  it('delivers payloads to the subscribers of that event only', () => {
    const emitter = new TypedEmitter<Events>();
    const pings: number[] = [];
    const pongs: string[] = [];
    emitter.on('ping', (value) => pings.push(value));
    emitter.on('pong', (value) => pongs.push(value));
    emitter.emit('ping', 1);
    expect(pings).toEqual([1]);
    expect(pongs).toEqual([]);
  });

  it('stops delivering after the returned function is called', () => {
    const emitter = new TypedEmitter<Events>();
    const seen: number[] = [];
    const off = emitter.on('ping', (value) => seen.push(value));
    emitter.emit('ping', 1);
    off();
    emitter.emit('ping', 2);
    expect(seen).toEqual([1]);
  });

  it('keeps delivering to the others when a subscriber throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const emitter = new TypedEmitter<Events>();
    const seen: number[] = [];
    emitter.on('ping', () => {
      throw new Error('boom');
    });
    emitter.on('ping', (value) => seen.push(value));
    expect(() => emitter.emit('ping', 7)).not.toThrow();
    expect(seen).toEqual([7]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('emitting without subscribers does nothing', () => {
    expect(() => new TypedEmitter<Events>().emit('pong', 'x')).not.toThrow();
  });
});
