import { describe, expect, it } from 'vitest';
import { MemoryRoomAliasStorage, parseAliasesFile, RoomAliases } from './room-aliases.module';

const ASSETS = String.raw`C:\Users\x\.crew\assets`;
const DASH = String.raw`C:\repos\dash`;

describe('RoomAliases', () => {
  it('padrão, apelido por pasta (barras e maiúsculas tanto faz), vazio volta ao padrão e persiste', async () => {
    const storage = new MemoryRoomAliasStorage();
    const a = new RoomAliases(storage);
    a.setDefault(ASSETS, 'Arquiteto');
    expect(a.get('c:/users/x/.crew/assets/')).toBe('Arquiteto');
    expect(a.set(DASH, '  Painel   do  Dash ')).toBe('Painel do Dash');
    expect(a.set(ASSETS, 'Oficina')).toBe('Oficina');
    await a.flush();
    const b = new RoomAliases(storage);
    await b.load();
    expect(b.get('c:/repos/dash')).toBe('Painel do Dash');
    b.setDefault(ASSETS, 'Arquiteto');
    expect(b.set(ASSETS, '')).toBe('Arquiteto');
    await b.flush();
    expect(storage.data.has('c:/users/x/.crew/assets')).toBe(false);
    expect(b.get('/outro')).toBeUndefined();
  });

  it('as gravações saem na ordem em que o usuário as fez', async () => {
    const storage = new MemoryRoomAliasStorage();
    const a = new RoomAliases(storage);
    a.set(DASH, 'Um');
    a.set(DASH, 'Dois');
    a.set(DASH, '');
    a.set(DASH, 'Quatro');
    await a.flush();
    expect(storage.data.get('c:/repos/dash')).toBe('Quatro');
  });

  it('rooms.json antigo: lê os apelidos e descarta o que não presta', () => {
    const aliases = parseAliasesFile(
      JSON.stringify({ version: 1, aliases: { [DASH]: ' Painel ', '/x': 5, '/y': '   ', '/longo': 'a'.repeat(60) } }),
    );
    expect([...aliases.keys()].sort()).toEqual(['/longo', 'c:/repos/dash']);
    expect(aliases.get('c:/repos/dash')).toBe('Painel');
    expect(aliases.get('/longo')).toHaveLength(40);
    expect(() => parseAliasesFile('{')).toThrow();
  });
});
