import { afterEach, describe, expect, it } from 'vitest';
import { accountChipLabel, showsProviderTag } from '../client/src/ui/provider.module';
import { DEFAULT_ENGINES, engine, engineName, setEngines } from './engines.module';

afterEach(() => setEngines(undefined));

describe('engines', () => {
  it('uses the built-in names until a snapshot says otherwise', () => {
    expect(DEFAULT_ENGINES.map((e) => e.id)).toEqual(['claude', 'codex', 'opencode']);
    expect(engineName('claude')).toBe('Claude Code');
    expect(engineName('codex')).toBe('Codex');
    expect(engineName('opencode')).toBe('OpenCode');
  });

  it('shows the name and color the user chose, and an engine the list leaves out keeps its own', () => {
    setEngines([{ id: 'codex', name: 'Codex CLI', color: '#112233' }]);
    expect(engine('codex')).toEqual({ id: 'codex', name: 'Codex CLI', color: '#112233' });
    expect(engineName('claude')).toBe('Claude Code');
  });

  it('goes back to the built-in names when a snapshot has no list (an older server)', () => {
    setEngines([{ id: 'codex', name: 'Codex CLI', color: '#112233' }]);
    setEngines(undefined);
    expect(engineName('codex')).toBe('Codex');
  });

  it('the labels follow the name: the tag hides when the account name already says it, and the chip label uses it', () => {
    setEngines([{ id: 'codex', name: 'Agente X', color: '#112233' }]);
    expect(showsProviderTag('codex', 'Conta do trabalho')).toBe(true);
    expect(showsProviderTag('codex', 'meu agente x pessoal')).toBe(false);
    expect(accountChipLabel({ name: 'Conta', plan: 'Team', provider: 'codex' }, '', 'codex')).toBe('Conta · Agente X · plano Team');
    expect(showsProviderTag('claude', 'qualquer')).toBe(false);
  });
});
