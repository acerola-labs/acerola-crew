import { describe, expect, it } from 'vitest';
import { connectionLabel, connectionTitle, waitingCounterTitle } from './topbar-text.util';

describe('connectionLabel', () => {
  it('names each state; while connecting it says reconnecting once the page has been connected', () => {
    expect(connectionLabel('open', false)).toBe('Conectado');
    expect(connectionLabel('mock', false)).toBe('Simulação');
    expect(connectionLabel('closed', true)).toBe('Desconectado');
    expect(connectionLabel('connecting', false)).toBe('Conectando…');
    expect(connectionLabel('connecting', true)).toBe('Reconectando…');
  });
});

describe('connectionTitle', () => {
  it('has a text for every state; closed and connecting share the "no connection" one', () => {
    expect(connectionTitle('open')).toMatch(/tempo real/);
    expect(connectionTitle('mock')).toMatch(/simulados/);
    expect(connectionTitle('closed')).toBe(connectionTitle('connecting'));
  });
});

describe('waitingCounterTitle', () => {
  it('only the click hint without answerable requests', () => {
    expect(waitingCounterTitle(0)).toMatch(/Clique para ir até o primeiro\.$/);
  });

  it('counts the requests that can be answered from the office, in singular and plural', () => {
    expect(waitingCounterTitle(1)).toMatch(
      /1 pedido \(permissão ou pergunta\) dá para responder por aqui: clique para ir até ele \(P\)\.$/,
    );
    expect(waitingCounterTitle(3)).toMatch(
      /3 pedidos \(permissões ou perguntas\) dão para responder por aqui: clique para ir até cada um \(P\)\.$/,
    );
  });
});
