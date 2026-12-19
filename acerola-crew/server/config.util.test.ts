// Configuração da fonte do OpenCode (parseOpenCodeConfig): ligada só com a URL, senha por arquivo ou variável.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { findRoot, loadConfig, parseOpenCodeConfig } from './config.util';

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function passwordFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'crew-oc-'));
  dirs.push(dir);
  const file = join(dir, 'server-password');
  writeFileSync(file, content);
  return file;
}

describe('parseOpenCodeConfig', () => {
  it('fica desligada sem CREW_OPENCODE_URL (e sem aviso)', () => {
    expect(parseOpenCodeConfig({})).toEqual({});
    expect(parseOpenCodeConfig({ CREW_OPENCODE_URL: '   ' })).toEqual({});
  });

  it('liga com a origem da URL, sem barra no fim', () => {
    expect(parseOpenCodeConfig({ CREW_OPENCODE_URL: 'http://127.0.0.1:4096/' })).toEqual({ config: { url: 'http://127.0.0.1:4096' } });
  });

  it('lê a senha do arquivo (sem espaços nas pontas)', () => {
    const file = passwordFile('segredo-de-teste\n');
    const r = parseOpenCodeConfig({ CREW_OPENCODE_URL: 'http://127.0.0.1:4096', CREW_OPENCODE_PASSWORD_FILE: file });
    expect(r).toEqual({ config: { url: 'http://127.0.0.1:4096', password: 'segredo-de-teste' } });
  });

  it('usa a variável quando não há arquivo, e o arquivo tem prioridade sobre ela', () => {
    const base = { CREW_OPENCODE_URL: 'http://127.0.0.1:4096' };
    expect(parseOpenCodeConfig({ ...base, CREW_OPENCODE_PASSWORD: ' pela-variavel ' })).toEqual({
      config: { url: 'http://127.0.0.1:4096', password: 'pela-variavel' },
    });
    const file = passwordFile('pelo-arquivo');
    expect(
      parseOpenCodeConfig({ ...base, CREW_OPENCODE_PASSWORD: 'pela-variavel', CREW_OPENCODE_PASSWORD_FILE: file }).config?.password,
    ).toBe('pelo-arquivo');
  });

  it('sem senha (servidor sem basic auth) a configuração não tem password', () => {
    expect(parseOpenCodeConfig({ CREW_OPENCODE_URL: 'http://127.0.0.1:4096', CREW_OPENCODE_PASSWORD: '  ' })).toEqual({
      config: { url: 'http://127.0.0.1:4096' },
    });
  });

  it('arquivo de senha ilegível desliga a fonte, com aviso que não mostra a senha', () => {
    const r = parseOpenCodeConfig({
      CREW_OPENCODE_URL: 'http://127.0.0.1:4096',
      CREW_OPENCODE_PASSWORD_FILE: join(tmpdir(), 'crew-nao-existe', 'senha'),
    });
    expect(r.config).toBeUndefined();
    expect(r.warning).toContain('CREW_OPENCODE_PASSWORD_FILE');
  });

  it('recusa URL que não é só a origem (ou não é http)', () => {
    for (const url of [
      'não é url',
      'ftp://127.0.0.1:4096',
      'http://127.0.0.1:4096/api',
      'http://127.0.0.1:4096?x=1',
      'http://user:pw@127.0.0.1:4096',
    ]) {
      const r = parseOpenCodeConfig({ CREW_OPENCODE_URL: url });
      expect(r.config, url).toBeUndefined();
      expect(r.warning, url).toContain('CREW_OPENCODE_URL recusada');
    }
  });
});

describe('findRoot', () => {
  const pkg = (dir: string, name: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3' }));
  };

  it('finds the project from the source folder and from the compiled bundle (dist/server)', () => {
    const root = mkdtempSync(join(tmpdir(), 'crew-root-'));
    dirs.push(root);
    pkg(root, 'acerola-crew');
    mkdirSync(join(root, 'dist', 'server'), { recursive: true });
    mkdirSync(join(root, 'server'), { recursive: true });
    expect(findRoot(join(root, 'server'))).toBe(root);
    // The compiled server lives two levels down; the fallback ('..') would stop at dist/ and the page would not be served.
    expect(findRoot(join(root, 'dist', 'server'))).toBe(root);
  });

  it('still knows the package by the name it had before the rename', () => {
    const root = mkdtempSync(join(tmpdir(), 'crew-root-'));
    dirs.push(root);
    pkg(root, 'crew');
    mkdirSync(join(root, 'dist', 'server'), { recursive: true });
    expect(findRoot(join(root, 'dist', 'server'))).toBe(root);
  });

  it('finds this very repository from here: the name in package.json is one the code looks for', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    expect(findRoot(here)).toBe(resolve(here, '..'));
    expect(JSON.parse(readFileSync(join(resolve(here, '..'), 'package.json'), 'utf8')).name).toMatch(/^(acerola-)?crew$/);
  });
});

describe('where the app keeps its files', () => {
  it('outside Docker: <repo>/data/app, with ~/.crew still read for files from earlier versions', () => {
    const c = loadConfig({ HOME: '/home/ana', CREW_IN_DOCKER: '0' }, []);
    expect(c.dataDir).toBe(resolve(c.rootDir, '..', 'data', 'app'));
    expect(c.legacyDirs).toEqual([join('/home/ana', '.crew')]);
  });

  it('in Docker: /data, and no home to look in', () => {
    const c = loadConfig({ HOME: '/root', CREW_IN_DOCKER: '1' }, []);
    expect(c.dataDir).toBe(resolve('/data'));
    expect(c.legacyDirs).toEqual([]);
  });

  it('CREW_DATA_DIR wins', () => {
    expect(loadConfig({ HOME: '/home/ana', CREW_IN_DOCKER: '0', CREW_DATA_DIR: '/srv/crew' }, []).dataDir).toBe(resolve('/srv/crew'));
  });
});
