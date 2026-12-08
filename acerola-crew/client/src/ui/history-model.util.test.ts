import { describe, expect, it } from 'vitest';
import { historyFootText, historyStateText } from './history-model.util';

describe('historyStateText', () => {
  const base = { state: 'ready' as const, error: '', total: 5, shownCount: 5, query: '' };

  it('says nothing when the list has something to show', () => {
    expect(historyStateText(base)).toBe('');
  });

  it('shows the error (or the generic one) in the error state', () => {
    expect(historyStateText({ ...base, state: 'error', error: 'Sem rede' })).toBe('Sem rede');
    expect(historyStateText({ ...base, state: 'error' })).toBe('Não foi possível carregar o histórico.');
  });

  it('says it is loading while idle or loading', () => {
    expect(historyStateText({ ...base, state: 'loading' })).toBe('Carregando as sessões…');
    expect(historyStateText({ ...base, state: 'idle' })).toBe('Carregando as sessões…');
  });

  it('tells an empty history from a search that found nothing', () => {
    expect(historyStateText({ ...base, total: 0, shownCount: 0 })).toBe('Nenhuma sessão nos últimos 7 dias.');
    expect(historyStateText({ ...base, shownCount: 0, query: 'xyz' })).toBe('Nenhuma sessão encontrada para “xyz”.');
  });
});

describe('historyFootText', () => {
  it('is empty without sessions, the total without a search and "n of total" with one', () => {
    expect(historyFootText({ total: 0, shownCount: 0, query: '' })).toBe('');
    expect(historyFootText({ total: 1, shownCount: 1, query: '' })).toBe('1 sessão');
    expect(historyFootText({ total: 12, shownCount: 12, query: '' })).toBe('12 sessões');
    expect(historyFootText({ total: 12, shownCount: 3, query: 'a' })).toBe('3 de 12 sessões');
  });
});
