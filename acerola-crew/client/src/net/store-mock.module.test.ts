// The ?mock=1 backend: message refusal rules, ids and permission answers.
import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types.type';
import { MockOffice } from './store-mock.module';

const agent = (patch: Partial<AgentInfo>): AgentInfo =>
  ({ id: 'ana', canMessage: true, kind: 'main', status: 'working', ...patch }) as AgentInfo;
const ignore = () => undefined;

describe('MockOffice', () => {
  it('refuses messages to unknown agents and to agents that take none', () => {
    const office = new MockOffice();
    expect(office.send(undefined, 'oi', ignore)).toHaveProperty('error');
    expect(office.send(agent({ canMessage: false }), 'oi', ignore)).toHaveProperty('error');
    expect(office.send(agent({ kind: 'sub' as AgentInfo['kind'] }), 'oi', ignore)).toHaveProperty('error');
    expect(office.send(agent({ status: 'offline' }), 'oi', ignore)).toHaveProperty('error');
  });

  it('queues a message and reports it by id (as a copy)', () => {
    const office = new MockOffice();
    const sent = office.send(agent({}), 'oi', ignore);
    if (!('message' in sent)) throw new Error('expected a message');
    expect(sent.message.status).toBe('queued');
    const status = office.status(sent.message.id);
    expect(status).toEqual(sent.message);
    expect(status).not.toBe(office.status(sent.message.id));
    expect(office.status('unknown')).toBeNull();
  });

  it('numbers ids increasingly and is not running before start()', () => {
    const office = new MockOffice();
    expect(office.nextSequence()).toBe(1);
    expect(office.nextSequence()).toBe(2);
    expect(office.running).toBe(false);
  });
});
