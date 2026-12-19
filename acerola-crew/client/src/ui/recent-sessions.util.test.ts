import { describe, expect, it } from 'vitest';
import { parseRecentSessions } from './recent-sessions.util';

const valid = {
  account: '.claude',
  sessionId: 's1',
  lastAt: 10,
  projectDir: '-p',
  size: 5,
  open: true,
  agentId: 'ag',
  project: '/p',
  title: 'T',
  firstAt: 1,
  provider: 'codex',
};

describe('parseRecentSessions', () => {
  it('rejects anything that is not a list of sessions', () => {
    expect(parseRecentSessions(null)).toEqual([]);
    expect(parseRecentSessions({ sessions: 'x' })).toEqual([]);
    expect(
      parseRecentSessions({
        sessions: [null, 'x', {}, { account: ' ', sessionId: 's', lastAt: 1 }, { account: 'a', sessionId: 's', lastAt: Infinity }],
      }),
    ).toEqual([]);
  });

  it('keeps the optional fields that are present and valid', () => {
    expect(parseRecentSessions({ sessions: [valid] })).toEqual([valid]);
  });

  it('defaults the missing numbers and drops the agent id of a closed session', () => {
    const [session] = parseRecentSessions({ sessions: [{ account: 'a', sessionId: 's', lastAt: 1, agentId: 'ag', provider: 'claude' }] });
    expect(session).toEqual({ account: 'a', sessionId: 's', lastAt: 1, projectDir: '', size: 0, open: false });
  });

  it('sorts newest first', () => {
    const list = parseRecentSessions({
      sessions: [
        { ...valid, sessionId: 'old', lastAt: 1 },
        { ...valid, sessionId: 'new', lastAt: 9 },
      ],
    });
    expect(list.map((session) => session.sessionId)).toEqual(['new', 'old']);
  });
});
