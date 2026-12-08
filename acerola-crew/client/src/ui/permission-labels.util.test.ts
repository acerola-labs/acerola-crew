import { describe, expect, it } from 'vitest';
import { cardTitle, denyTitle, queueLine, techSummary, terminalTitle, whatLine, type LabelContext } from './permission-labels.util';
import { decisionDoneLabel } from './permission-model.module';

const request = { icon: '💻', text: 'Listando', subagent: undefined, questions: undefined, queued: undefined, createdAt: 0, expiresAt: 1 };
const context = (patch: Partial<LabelContext> = {}): LabelContext => ({ request, ask: false, codex: false, parallel: false, ...patch });

describe('permission labels', () => {
  it('summarizes the request with its subagent', () => {
    expect(techSummary(request)).toBe('💻 Listando');
    expect(techSummary({ ...request, subagent: 'Rex' })).toBe('💻 Listando · subagente Rex');
    expect(whatLine(context({ ask: true }))).toBe('Aqui ou no terminal: vale a primeira resposta');
  });

  it('titles the card by the number of questions', () => {
    const questions = [{}, {}] as never;
    expect(cardTitle(context())).toBe('Pede permissão');
    expect(cardTitle(context({ ask: true, request: { ...request, questions: [{}] as never } }))).toBe('Pergunta para você');
    expect(cardTitle(context({ ask: true, request: { ...request, questions } }))).toBe('Perguntas para você');
  });

  it('picks the deny tooltip by kind of request', () => {
    expect(denyTitle(context({ parallel: true, codex: true }))).toBe('Recusar: o Codex não roda isto e segue o turno');
    expect(denyTitle(context({ ask: true }))).toContain('Não responder');
    expect(denyTitle(context({ codex: true }))).toBe('Recusar com um motivo (o Codex pede um)');
    expect(denyTitle(context())).toBe('');
  });

  it('words the queue line and the terminal tooltip', () => {
    expect(queueLine(undefined)).toBe('');
    expect(queueLine(1)).toBe('+1 pedido deste agente na fila');
    expect(queueLine(3)).toBe('+3 pedidos deste agente na fila');
    expect(terminalTitle(true)).toContain('Codex');
    expect(terminalTitle(false)).toContain('deixa este pedido de lado');
  });

  it('labels each decision', () => {
    expect(decisionDoneLabel({ behavior: 'allow' })).toBe('Aprovado');
    expect(decisionDoneLabel({ behavior: 'allow', forSession: true })).toBe('Aprovado nesta sessão');
    expect(decisionDoneLabel({ behavior: 'deny' })).toBe('Recusado');
    expect(decisionDoneLabel({ behavior: 'terminal' })).toBe('Devolvido ao terminal');
  });
});
