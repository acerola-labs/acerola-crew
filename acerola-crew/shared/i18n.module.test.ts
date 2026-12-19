import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, intlLocale, normalizeLocale, serverLocale, setLocale, tr } from './i18n.module';
import { EN } from './locales/en/en.data';

const placeholders = (s: string) => new Set(s.match(/\{\w+\}/g) ?? []);

describe('i18n', () => {
  afterEach(() => setLocale('pt-BR'));

  it('os testes rodam em PT, qualquer que seja o idioma da máquina', () => {
    expect(getLocale()).toBe('pt-BR');
  });

  it('reconhece os formatos de idioma do navegador e do sistema', () => {
    expect(normalizeLocale('en_GB.UTF-8')).toBe('en');
    expect(normalizeLocale('pt')).toBe('pt-BR');
    expect(normalizeLocale('pt_PT')).toBe('pt-BR');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('de-DE')).toBeUndefined();
    expect(normalizeLocale('es_AR.UTF-8')).toBeUndefined();
    expect(normalizeLocale('fr-CA')).toBeUndefined();
    expect(normalizeLocale('')).toBeUndefined();
    expect(normalizeLocale(null)).toBeUndefined();
  });

  it('em PT devolve o próprio texto, com as lacunas preenchidas', () => {
    expect(tr('Lendo {0}', ['app.ts'])).toBe('Lendo app.ts');
    expect(tr('Texto que ninguém traduziu')).toBe('Texto que ninguém traduziu');
  });

  it('em inglês traduz e usa o formato de data do idioma', () => {
    setLocale('en');
    expect(tr('Lendo {0}', ['app.ts'])).toBe('Reading app.ts');
    expect(tr('Texto que ninguém traduziu')).toBe('Texto que ninguém traduziu');
    expect(intlLocale()).toBe('en-US');
  });

  it('lacunas sem argumento ficam como estão (as nomeadas são preenchidas por quem chama)', () => {
    expect(tr('Ganhei de {a} a {b}! 🏆')).toBe('Ganhei de {a} a {b}! 🏆');
    expect(tr('{0} e {1}', ['um'])).toBe('um e {1}');
  });

  it('servidor: CREW_LANG vale para qualquer idioma; do sistema, o inglês não conta', () => {
    expect(serverLocale({ CREW_LANG: 'en' }, 'pt-BR')).toBe('en');
    expect(serverLocale({ CREW_LANG: 'en-GB', LANG: 'pt_BR.UTF-8' })).toBe('en');
    // Mac com LANG em inglês e o container sem LANG (Intl en-US): o escritório fica em português.
    expect(serverLocale({ LANG: 'en_US.UTF-8' }, 'en-US')).toBe('pt-BR');
    expect(serverLocale({}, 'en-US')).toBe('pt-BR');
    expect(serverLocale({ LANG: 'en_US.UTF-8' }, 'pt-BR')).toBe('pt-BR');
  });

  it('nenhuma tradução fica vazia nem perde ou inventa lacunas', () => {
    for (const [lang, dict] of Object.entries({ en: EN })) {
      for (const [pt, t] of Object.entries(dict)) {
        expect(t.trim(), `${lang}: ${pt}`).not.toBe('');
        const original = placeholders(pt);
        for (const p of placeholders(t)) expect(original.has(p), `${lang}: ${pt} -> ${t}`).toBe(true);
        for (const p of original) expect(placeholders(t).has(p), `${lang}: ${pt} -> ${t}`).toBe(true);
      }
    }
  });
});
