import { afterEach, describe, expect, it } from 'vitest';
import { access, fallbackAccess, loadAccess, onAccessChange, setAccess } from './access.module';

afterEach(() => setAccess(null));

describe('access', () => {
  it('sem resposta do servidor: a regra antiga (só o próprio computador age)', async () => {
    expect(fallbackAccess('localhost')).toMatchObject({ local: true, permissions: true });
    expect(fallbackAccess('crew.localhost').permissions).toBe(true);
    expect(fallbackAccess('192.168.1.10')).toMatchObject({ local: false, permissions: false, messages: false });
    // O Novo agente é opt-in no servidor: sem resposta, nunca aparece.
    expect(fallbackAccess('localhost').spawn).toBe(false);
    const failing = (() => Promise.reject(new Error('rede'))) as unknown as typeof fetch;
    expect((await loadAccess(failing)).local).toBe(false);
  });
  it('com resposta: vale o que o servidor disse', async () => {
    const body = { local: true, permissions: true, messages: false, terminal: false, spawn: false };
    const ok = (() => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))) as unknown as typeof fetch;
    expect(await loadAccess(ok)).toEqual(body);
    expect(access().permissions).toBe(true);
  });
  it('reler o acesso avisa só quando muda (terminal liberado com a página aberta)', async () => {
    const base = { local: true, permissions: true, messages: true, terminal: false, spawn: true };
    const reply = (b: object) => (() => Promise.resolve(new Response(JSON.stringify(b), { status: 200 }))) as unknown as typeof fetch;
    let calls = 0;
    const off = onAccessChange(() => calls++);
    await loadAccess(reply(base));
    await loadAccess(reply(base));
    expect(calls).toBe(1);
    await loadAccess(reply({ ...base, terminal: true }));
    expect(calls).toBe(2);
    expect(access().terminal).toBe(true);
    off();
    await loadAccess(reply(base));
    expect(calls).toBe(2);
  });
  it('resposta torta é ignorada', async () => {
    const bad = (() => Promise.resolve(new Response('{"local":"sim"}', { status: 200 }))) as unknown as typeof fetch;
    expect((await loadAccess(bad)).permissions).toBe(false);
  });
});
