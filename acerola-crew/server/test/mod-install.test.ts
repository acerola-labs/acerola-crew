// Instalador do mod (scripts/mod-install.ts): funções puras e o comando inteiro contra um CLI FALSO do Claude
// Code, com HOME e contas FALSOS em pastas temporárias (nunca chama o `claude` de verdade nem toca em ~/.claude*).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  accountEnv,
  cliMessage,
  cliSteps,
  describeStatus,
  MESSAGES_PLUGIN,
  MOD_PLUGIN,
  parseArgs,
  parseJsonOutput,
  parseMarketplaceList,
  parsePluginList,
  parseVersion,
  PERMISSIONS_PLUGIN,
  planInstall,
  planUninstall,
  run,
  verifyInstall,
  versionAtLeast,
  type AccountState,
  type ClaudeResult,
  type ClaudeRunner,
  type HealthInfo,
  type PluginInfo,
  type RunOptions,
} from '../../scripts/install/mod-install.module';
import { tempDir } from './fixtures.module';

const ROOT = '/repo/crew';
const same = (a: string, b: string) => a === b;
const plugin = (id: string, extra: Partial<PluginInfo> = {}): PluginInfo => ({
  id,
  version: '0.2.0',
  scope: 'user',
  enabled: true,
  errors: [],
  ...extra,
});
const stateOf = (plugins: PluginInfo[] = [], path: string | null = ROOT): AccountState => ({
  marketplace: path ? { name: 'crew', source: 'directory', path } : undefined,
  plugins,
});
const argsOf = (plan: ReturnType<typeof planInstall>) => cliSteps(plan).map((s) => s.args.join(' '));

// Saídas reais do `claude plugin list --json` e `claude plugin marketplace list --json` (Claude Code 2.1.293),
// copiadas de um CLAUDE_CONFIG_DIR temporário com um marketplace de brinquedo.
const REAL_PLUGIN_LIST = `[
  {
    "id": "crew@crew",
    "version": "0.2.0",
    "scope": "user",
    "enabled": true,
    "installPath": "/tmp/t/cfg/plugins/cache/crew/crew/0.2.0",
    "readFromFolder": "/tmp/t/mkt/mod/crew",
    "folderVersion": "0.3.0",
    "installedAt": "2026-10-08T10:36:58.924Z",
    "lastUpdated": "2026-10-08T10:36:58.924Z",
    "projectEnabled": false
  },
  {
    "id": "crew-permissoes@crew",
    "version": "0.2.0",
    "scope": "user",
    "enabled": false,
    "installPath": "/tmp/t/cfg/plugins/cache/crew/crew-permissoes/0.2.0",
    "errors": ["Marketplace crew failed to load: cache-miss"],
    "errorDetails": [{ "type": "marketplace-load-failed", "marketplace": "crew" }],
    "projectEnabled": false
  }
]`;
const REAL_MARKETPLACE_LIST = `[
  {
    "name": "crew",
    "source": "directory",
    "path": "/tmp/t/mkt",
    "installLocation": "/tmp/t/mkt"
  }
]`;

describe('mod-install.ts (funções puras)', () => {
  it('versão do Claude Code: lê "2.1.293 (Claude Code)" e compara com o mínimo', () => {
    expect(parseVersion('2.1.293 (Claude Code)')).toEqual([2, 1, 293]);
    expect(parseVersion('Claude Code')).toBeUndefined();
    expect(versionAtLeast('2.1.293', '2.1.287')).toBe(true);
    expect(versionAtLeast('2.1.287', '2.1.287')).toBe(true);
    expect(versionAtLeast('2.1.286', '2.1.287')).toBe(false);
    expect(versionAtLeast('2.0.999', '2.1.287')).toBe(false);
    expect(versionAtLeast('2.2.0', '2.1.287')).toBe(true);
    expect(versionAtLeast('3.0.0', '2.1.287')).toBe(true);
    expect(versionAtLeast('x', '2.1.287')).toBe(false);
  });

  it('JSON da saída do CLI, com tolerância a avisos antes e à linha de resultado no fim', () => {
    expect(parseJsonOutput('[1, 2]\n')).toEqual([1, 2]);
    expect(parseJsonOutput('Aviso: algo\n[\n  {"id": "a"}\n]')).toEqual([{ id: 'a' }]);
    expect(parseJsonOutput('Installing…\n{"command":"install","outcome":"ok"}')).toEqual({ command: 'install', outcome: 'ok' });
    expect(parseJsonOutput('\x1b[32m[]\x1b[0m')).toEqual([]);
    expect(parseJsonOutput('nada aqui')).toBeUndefined();
    expect(parseJsonOutput('')).toBeUndefined();
  });

  it('lista de plugins e de marketplaces no formato real do CLI', () => {
    expect(parsePluginList(REAL_PLUGIN_LIST)).toEqual([
      {
        id: MOD_PLUGIN,
        version: '0.2.0',
        scope: 'user',
        enabled: true,
        readFromFolder: '/tmp/t/mkt/mod/crew',
        folderVersion: '0.3.0',
        errors: [],
      },
      {
        id: PERMISSIONS_PLUGIN,
        version: '0.2.0',
        scope: 'user',
        enabled: false,
        readFromFolder: undefined,
        folderVersion: undefined,
        errors: ['Marketplace crew failed to load: cache-miss'],
      },
    ]);
    // `--available` devolve um objeto; itens sem id são ignorados; lixo = undefined (não "nada instalado").
    expect(parsePluginList(JSON.stringify({ installed: [{ id: 'x@y' }, { version: '1' }], available: [] }))).toEqual([
      { id: 'x@y', version: undefined, scope: undefined, enabled: true, readFromFolder: undefined, folderVersion: undefined, errors: [] },
    ]);
    expect(parsePluginList('[]')).toEqual([]);
    expect(parsePluginList('No plugins installed.')).toBeUndefined();
    expect(parseMarketplaceList(REAL_MARKETPLACE_LIST)).toEqual([{ name: 'crew', source: 'directory', path: '/tmp/t/mkt' }]);
    expect(parseMarketplaceList('[{"name":"oficial","source":"github","repo":"a/b","installLocation":"/x"}]')).toEqual([
      { name: 'oficial', source: 'github' },
    ]);
    expect(parseMarketplaceList('{}')).toBeUndefined();
  });

  it('ambiente por conta: a padrão roda sem CLAUDE_CONFIG_DIR (mesmo herdado); as outras, com a pasta delas', () => {
    const env = { PATH: '/bin', CLAUDE_CONFIG_DIR: '/h/.claude-conta2' };
    expect(accountEnv(env, '/h/.claude', '/h')).toEqual({ PATH: '/bin' });
    expect(accountEnv(env, '/h/.claude-conta2', '/h')).toEqual({ PATH: '/bin', CLAUDE_CONFIG_DIR: '/h/.claude-conta2' });
    expect(accountEnv({ PATH: '/bin' }, '/h/.claude-x', '/h')).toEqual({ PATH: '/bin', CLAUDE_CONFIG_DIR: '/h/.claude-x' });
    expect(env.CLAUDE_CONFIG_DIR).toBe('/h/.claude-conta2');
  });

  it('install: do zero adiciona o marketplace e os três plugins (escopo user); --sem-permissoes e --sem-mensagens deixam o seu de fora', () => {
    const base = { root: ROOT, version: '0.2.0', sameDir: same };
    const all = planInstall(stateOf([], null), { ...base, permissions: true, messages: true });
    expect(argsOf(all)).toEqual([
      `plugin marketplace add ${ROOT}`,
      `plugin install ${MOD_PLUGIN} --scope user`,
      `plugin install ${PERMISSIONS_PLUGIN} --scope user`,
      `plugin install ${MESSAGES_PLUGIN} --scope user`,
    ]);
    expect(all.plugins).toEqual([MOD_PLUGIN, PERMISSIONS_PLUGIN, MESSAGES_PLUGIN]);
    expect(cliSteps(all)[3].message).toBe('crew-mensagens: instalado');
    const solo = planInstall(stateOf([], null), { ...base, permissions: false, messages: false });
    expect(argsOf(solo)).toEqual([`plugin marketplace add ${ROOT}`, `plugin install ${MOD_PLUGIN} --scope user`]);
    expect(solo.notes).toEqual([]);
    expect(argsOf(planInstall(stateOf([], null), { ...base, permissions: true, messages: false })).slice(1)).toEqual([
      `plugin install ${MOD_PLUGIN} --scope user`,
      `plugin install ${PERMISSIONS_PLUGIN} --scope user`,
    ]);
    expect(argsOf(planInstall(stateOf([], null), { ...base, permissions: false, messages: true })).slice(1)).toEqual([
      `plugin install ${MOD_PLUGIN} --scope user`,
      `plugin install ${MESSAGES_PLUGIN} --scope user`,
    ]);
  });

  it('install: já instalado relê o catálogo e nada mais; desligado religa; versão diferente atualiza; faltando, instala', () => {
    const base = { root: ROOT, version: '0.2.0', permissions: true, messages: true, sameDir: same };
    const ok = planInstall(stateOf([plugin(MOD_PLUGIN), plugin(PERMISSIONS_PLUGIN), plugin(MESSAGES_PLUGIN)]), base);
    expect(argsOf(ok)).toEqual(['plugin marketplace update crew']);
    expect(ok.items.filter((i) => 'unchanged' in i)).toEqual([
      { unchanged: 'crew: já instalado na versão 0.2.0' },
      { unchanged: 'crew-permissoes: já instalado na versão 0.2.0' },
      { unchanged: 'crew-mensagens: já instalado na versão 0.2.0' },
    ]);
    // Quem instalou antes do plugin de mensagens: o mod:install de sempre o acrescenta.
    const mixed = planInstall(stateOf([plugin(MOD_PLUGIN, { enabled: false }), plugin(PERMISSIONS_PLUGIN, { version: '0.1.0' })]), base);
    expect(argsOf(mixed)).toEqual([
      'plugin marketplace update crew',
      `plugin enable ${MOD_PLUGIN} --scope user`,
      `plugin update ${PERMISSIONS_PLUGIN} --scope user`,
      `plugin install ${MESSAGES_PLUGIN} --scope user`,
    ]);
    expect(cliSteps(mixed)[2].message).toBe('crew-permissoes: atualizado de 0.1.0 para 0.2.0');
    // Instalado só no escopo de um projeto: o do usuário ainda falta.
    expect(argsOf(planInstall(stateOf([plugin(MOD_PLUGIN, { scope: 'project' })]), { ...base, permissions: false }))).toContain(
      `plugin install ${MOD_PLUGIN} --scope user`,
    );
  });

  it('install: marketplace de outra pasta passa a apontar para esta; --sem-permissoes e --sem-mensagens mantêm (e atualizam) o que já estava', () => {
    const moved = planInstall(stateOf([plugin(MOD_PLUGIN)], '/antigo/crew'), {
      root: ROOT,
      version: '0.2.0',
      permissions: false,
      messages: false,
      sameDir: same,
    });
    expect(argsOf(moved)).toEqual([`plugin marketplace add ${ROOT}`]);
    expect(cliSteps(moved)[0].message).toContain('antes: /antigo/crew');
    const keep = planInstall(stateOf([plugin(MOD_PLUGIN, { version: '0.3.0' }), plugin(PERMISSIONS_PLUGIN)]), {
      root: ROOT,
      version: '0.3.0',
      permissions: false,
      messages: false,
      sameDir: same,
    });
    expect(argsOf(keep)).toEqual(['plugin marketplace update crew', `plugin update ${PERMISSIONS_PLUGIN} --scope user`]);
    expect(keep.plugins).toEqual([MOD_PLUGIN, PERMISSIONS_PLUGIN]);
    expect(keep.notes[0]).toMatch(/continua.*claude plugin uninstall crew-permissoes@crew/);
    const keepMsg = planInstall(stateOf([plugin(MOD_PLUGIN, { version: '0.3.0' }), plugin(MESSAGES_PLUGIN)]), {
      root: ROOT,
      version: '0.3.0',
      permissions: true,
      messages: false,
      sameDir: same,
    });
    expect(argsOf(keepMsg)).toEqual([
      'plugin marketplace update crew',
      `plugin install ${PERMISSIONS_PLUGIN} --scope user`,
      `plugin update ${MESSAGES_PLUGIN} --scope user`,
    ]);
    expect(keepMsg.plugins).toEqual([MOD_PLUGIN, PERMISSIONS_PLUGIN, MESSAGES_PLUGIN]);
    expect(keepMsg.notes).toEqual([
      'crew-mensagens já estava instalado e continua (--sem-mensagens não o remove; para tirar: claude plugin uninstall crew-mensagens@crew)',
    ]);
  });

  it('uninstall: tira só o que existe, na ordem plugins → marketplace', () => {
    expect(argsOf(planUninstall(stateOf([plugin(MOD_PLUGIN), plugin(PERMISSIONS_PLUGIN), plugin(MESSAGES_PLUGIN)])))).toEqual([
      `plugin uninstall ${MOD_PLUGIN} --scope user`,
      `plugin uninstall ${PERMISSIONS_PLUGIN} --scope user`,
      `plugin uninstall ${MESSAGES_PLUGIN} --scope user`,
      'plugin marketplace remove crew',
    ]);
    const none = planUninstall(stateOf([], null));
    expect(cliSteps(none)).toEqual([]);
    expect(none.items).toHaveLength(4);
  });

  it('conferência depois de instalar, mensagem de falha do CLI e status', () => {
    const after = stateOf([plugin(MOD_PLUGIN, { version: '0.1.0' }), plugin(PERMISSIONS_PLUGIN, { enabled: false, errors: ['boom'] })]);
    expect(verifyInstall(after, [MOD_PLUGIN, PERMISSIONS_PLUGIN, 'outro@crew'], '0.2.0')).toEqual([
      'crew: o Claude Code registra a versão 0.1.0, não a 0.2.0 (o manifesto em mod/ está com outra versão?)',
      `crew-permissoes: instalado, mas desligado (claude plugin enable ${PERMISSIONS_PLUGIN})`,
      'crew-permissoes: boom',
      'outro: não aparece instalado na lista do Claude Code',
    ]);
    expect(cliMessage({ code: 1, stdout: 'Installing…\n', stderr: '\x1b[31m✘ Failed to install plugin "x": not found\x1b[0m\n' })).toBe(
      'Installing… · Failed to install plugin "x": not found',
    );
    expect(cliMessage({ code: null, stdout: '', stderr: '', error: 'sem claude' })).toBe('sem claude');
    expect(cliMessage({ code: 2, stdout: '', stderr: '' })).toBe('saiu com código 2');

    const lines = describeStatus(
      stateOf([plugin(MOD_PLUGIN, { version: '0.1.0', folderVersion: '0.2.0', readFromFolder: '/h/x' })]),
      { disableAllHooks: true },
      { root: ROOT, version: '0.2.0', home: '/h', sameDir: same },
    );
    expect(lines).toEqual([
      'marketplace crew: esta pasta',
      'crew: instalado, ligado, versão 0.1.0 (esta pasta: 0.2.0; npm run mod:install atualiza), carrega 0.2.0 de ~/x',
      'crew-permissoes: não instalado',
      'crew-mensagens: não instalado',
      '! disableAllHooks está ligado no settings.json desta conta: nenhum mod (nem hook) roda',
    ]);
  });

  it('parseArgs', () => {
    expect(parseArgs(['install'])).toEqual({
      command: 'install',
      dryRun: false,
      permissions: true,
      messages: true,
      accounts: [],
      claudeCmd: undefined,
    });
    expect(parseArgs(['install', '--sem-mensagens'])).toMatchObject({ permissions: true, messages: false });
    expect(
      parseArgs([
        'install',
        '--sem-permissoes',
        '--sem-mensagens',
        '--conta',
        '~/.claude-conta2',
        '--conta',
        '/x',
        '--dry-run',
        '--claude',
        '/opt/claude',
      ]),
    ).toEqual({
      command: 'install',
      dryRun: true,
      permissions: false,
      messages: false,
      accounts: ['~/.claude-conta2', '/x'],
      claudeCmd: '/opt/claude',
    });
    expect(parseArgs(['-h'])).toBe('help');
    expect(() => parseArgs([])).toThrow(/install, uninstall ou status/);
    expect(() => parseArgs(['install', '--conta'])).toThrow(/--conta/);
    expect(() => parseArgs(['install', '--xyz'])).toThrow(/opção desconhecida/);
  });
});

// ---------------------------------------------------------------------------------------------
// CLI falso: guarda marketplace e plugins por CLAUDE_CONFIG_DIR, como o de verdade
// ---------------------------------------------------------------------------------------------

interface FakeAccount {
  /** Marketplaces por nome → pasta. */
  marketplaces: Map<string, string>;
  plugins: Map<string, { version: string; enabled: boolean }>;
}

class FakeClaude {
  version = '2.1.293 (Claude Code)';
  /** Versão dos manifestos em mod/ (o que install/update registram). */
  folderVersion = '0.2.0';
  missing = false;
  fail?: (args: string[]) => boolean;
  calls: Array<{ args: string[]; configDir: string }> = [];
  accounts = new Map<string, FakeAccount>();

  constructor(private home: string) {}

  account(configDir: string): FakeAccount {
    let a = this.accounts.get(configDir);
    if (!a) this.accounts.set(configDir, (a = { marketplaces: new Map(), plugins: new Map() }));
    return a;
  }

  get mutating(): string[] {
    return this.calls.filter((c) => !c.args.includes('--json') && c.args[0] !== '--version').map((c) => c.args.join(' '));
  }

  runner: ClaudeRunner = (args, env): ClaudeResult => {
    const configDir = env.CLAUDE_CONFIG_DIR ?? join(this.home, '.claude');
    this.calls.push({ args, configDir });
    if (this.missing) return { code: null, stdout: '', stderr: '', error: 'o comando "claude" não foi encontrado no PATH' };
    if (this.fail?.(args)) return { code: 1, stdout: '', stderr: '✘ Failed: boom\n' };
    const ok = (stdout = 'ok\n'): ClaudeResult => ({ code: 0, stdout, stderr: '' });
    const no = (stderr: string): ClaudeResult => ({ code: 1, stdout: '', stderr });
    const a = this.account(configDir);
    const cmd = args.join(' ');
    if (cmd === '--version') return ok(`${this.version}\n`);
    if (cmd === 'plugin marketplace list --json') {
      return ok(JSON.stringify([...a.marketplaces].map(([name, path]) => ({ name, source: 'directory', path, installLocation: path }))));
    }
    if (cmd === 'plugin list --json') {
      return ok(
        JSON.stringify(
          [...a.plugins].map(([id, p]) => ({
            id,
            version: p.version,
            scope: 'user',
            enabled: p.enabled,
            installPath: '/cache',
            readFromFolder: `${a.marketplaces.get(id.split('@')[1])}/mod`,
            folderVersion: this.folderVersion,
          })),
        ),
      );
    }
    const [, sub, third, fourth] = args;
    if (sub === 'marketplace') {
      if (third === 'add') {
        // Como o de verdade: o nome vem do manifesto da pasta (o mesmo nome só troca a origem).
        let name: string | undefined;
        try {
          name = (JSON.parse(readFileSync(join(fourth, '.claude-plugin', 'marketplace.json'), 'utf8')) as { name?: string }).name;
        } catch {
          name = undefined;
        }
        if (!name) return no(`✘ No marketplace.json in ${fourth}\n`);
        a.marketplaces.set(name, fourth);
        return ok(`✔ Successfully added marketplace: ${name}\n`);
      }
      if (!a.marketplaces.has(fourth)) return no(`✘ Marketplace '${fourth}' not found\n`);
      if (third === 'update') return ok();
      if (third === 'remove') {
        // Tirar o marketplace leva junto os plugins que vieram dele.
        a.marketplaces.delete(fourth);
        for (const id of [...a.plugins.keys()]) if (id.endsWith(`@${fourth}`)) a.plugins.delete(id);
        return ok();
      }
    }
    if (sub === 'install') {
      if (!a.marketplaces.has(third.split('@')[1])) return no(`✘ Plugin "${third}" not found in any marketplace\n`);
      a.plugins.set(third, { version: this.folderVersion, enabled: true });
      return ok();
    }
    const p = a.plugins.get(third);
    if (!p) return no(`✘ Plugin "${third}" not found in installed plugins\n`);
    if (sub === 'enable') p.enabled = true;
    else if (sub === 'update') p.version = this.folderVersion;
    else if (sub === 'uninstall') a.plugins.delete(third);
    else return no(`comando desconhecido: ${cmd}`);
    return ok();
  };
}

describe('mod-install.ts (CLI falso, HOME falso)', () => {
  let tmp: ReturnType<typeof tempDir>;
  let home: string;
  let root: string;
  let usageDir: string;
  let out: string[];
  let fake: FakeClaude;
  const original = {
    model: 'opus',
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say pronto' }] }] },
  };

  beforeEach(() => {
    tmp = tempDir();
    home = join(tmp.dir, 'home');
    root = join(tmp.dir, 'crew');
    usageDir = join(tmp.dir, 'usage');
    out = [];
    fake = new FakeClaude(home);
    mkdirSync(join(home, '.claude', 'projects'), { recursive: true });
    mkdirSync(join(home, '.claude-conta2', 'sessions'), { recursive: true });
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), '{"name":"crew","plugins":[]}');
    writeFileSync(join(home, '.claude', 'settings.json'), `${JSON.stringify(original, null, 2)}\n`);
  });
  afterEach(() => tmp.cleanup());

  // CLAUDE_CONFIG_DIR herdado, como quando o comando roda de dentro de uma sessão da conta 2.
  const exec = (command: RunOptions['command'], extra: Partial<RunOptions> = {}, health?: HealthInfo, env: NodeJS.ProcessEnv = {}) =>
    run(
      { command, dryRun: false, permissions: true, messages: true, accounts: [], ...extra },
      {
        env: { HOME: home, PATH: '/usr/bin', CREW_USAGE_DIR: usageDir, CLAUDE_CONFIG_DIR: join(home, '.claude-conta2'), ...env },
        home,
        now: new Date(2026, 9, 8, 9, 30, 0),
        root,
        version: '0.2.0',
        claude: fake.runner,
        out: (l) => out.push(l),
        // Nunca consulta a porta de verdade.
        health: async () => health,
      },
    );
  const read = (acc: string) => JSON.parse(readFileSync(join(home, acc, 'settings.json'), 'utf8'));
  const installed = (acc: string) => Object.fromEntries(fake.account(join(home, acc)).plugins);

  it('install: as duas contas, cada uma com a sua pasta; de novo = nada a fazer', async () => {
    expect(await exec('install')).toBe(0);
    for (const acc of ['.claude', '.claude-conta2']) {
      expect(Object.fromEntries(fake.account(join(home, acc)).marketplaces)).toEqual({ crew: root });
      expect(installed(acc)).toEqual({
        [MOD_PLUGIN]: { version: '0.2.0', enabled: true },
        [PERMISSIONS_PLUGIN]: { version: '0.2.0', enabled: true },
        [MESSAGES_PLUGIN]: { version: '0.2.0', enabled: true },
      });
    }
    // A conta padrão nunca recebe o CLAUDE_CONFIG_DIR herdado da outra.
    expect(fake.accounts.size).toBe(2);
    expect(fake.calls.filter((c) => c.args[1] === 'install' && c.args[2] === MOD_PLUGIN).map((c) => c.configDir)).toEqual([
      join(home, '.claude'),
      join(home, '.claude-conta2'),
    ]);
    // O instalador não mexe no settings.json (quem registra os plugins é o Claude Code).
    expect(read('.claude')).toEqual(original);
    expect(existsSync(join(home, '.claude-conta2', 'settings.json'))).toBe(false);
    expect(existsSync(usageDir)).toBe(true);
    const text = out.join('\n');
    expect(text).toContain('/reload-plugins');

    out = [];
    fake.calls = [];
    expect(await exec('install')).toBe(0);
    expect(fake.mutating).toEqual(['plugin marketplace update crew', 'plugin marketplace update crew']);
    expect(out.join('\n')).toContain('crew: já instalado na versão 0.2.0');
  });

  it('--sem-permissoes e --sem-mensagens: só o mod; --conta limita a uma conta', async () => {
    expect(await exec('install', { permissions: false, messages: false, accounts: [join(home, '.claude')] })).toBe(0);
    expect(installed('.claude')).toEqual({ [MOD_PLUGIN]: { version: '0.2.0', enabled: true } });
    expect(fake.calls.filter((c) => c.args[0] === 'plugin' && c.configDir === join(home, '.claude-conta2'))).toEqual([]);
    expect(read('.claude')).toEqual(original);
    await expect(exec('install', { accounts: [join(home, 'nao-existe')] })).rejects.toThrow(/pasta não encontrada/);
  });

  it('Claude Code antigo: explica o que atualizar e não mexe em nada', async () => {
    fake.version = '2.1.286 (Claude Code)';
    expect(await exec('install')).toBe(1);
    const text = out.join('\n');
    expect(text).toContain('precisa do Claude Code 2.1.287 ou mais novo, e este é o 2.1.286');
    expect(text).toContain('claude update');
    expect(fake.mutating).toEqual([]);
    expect(read('.claude')).toEqual(original);
    expect(existsSync(usageDir)).toBe(false);
  });

  it('sem o claude no PATH, ou sem o marketplace nesta pasta: erro claro, nada alterado', async () => {
    fake.missing = true;
    expect(await exec('install')).toBe(1);
    expect(out.join('\n')).toContain('não foi encontrado no PATH');
    fake.missing = false;
    out = [];
    fake.calls = [];
    rmSync(join(root, '.claude-plugin', 'marketplace.json'));
    expect(await exec('install')).toBe(1);
    expect(out.join('\n')).toContain(join('.claude-plugin', 'marketplace.json'));
    expect(fake.calls).toEqual([]);
    expect(read('.claude')).toEqual(original);
  });

  it('--dry-run: só consulta (listas), não instala, não grava nem cria a pasta do uso', async () => {
    expect(await exec('install', { dryRun: true })).toBe(0);
    expect(fake.mutating).toEqual([]);
    expect(read('.claude')).toEqual(original);
    expect(existsSync(usageDir)).toBe(false);
    const text = out.join('\n');
    expect(text).toContain(`~ marketplace crew: adicionado (esta pasta) (simulação: claude plugin marketplace add ${root})`);
  });

  it('falha do CLI: a conta para ali e sai com erro', async () => {
    fake.fail = (args) => args[1] === 'install' && args[2] === MOD_PLUGIN;
    expect(await exec('install', { accounts: [join(home, '.claude')] })).toBe(1);
    const text = out.join('\n');
    expect(text).toContain('✗ crew: falhou (Failed: boom)');
    expect(fake.mutating).toEqual([`plugin marketplace add ${root}`, `plugin install ${MOD_PLUGIN} --scope user`]);
    expect(read('.claude')).toEqual(original);
    expect(text).not.toContain('Pronto.');
  });

  it('status e uninstall', async () => {
    await exec('install', { permissions: false });
    writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify(original));
    mkdirSync(usageDir, { recursive: true });
    writeFileSync(join(usageDir, '.claude.json'), JSON.stringify({ fetchedAt: new Date(2026, 9, 8, 9, 25, 0).getTime(), source: 'mod' }));
    out = [];
    expect(await exec('status')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Claude Code 2.1.293 · Crew 0.2.0');
    expect(text).toMatch(
      /• \.claude \(~\/\.claude\)\n {4}marketplace crew: esta pasta\n {4}crew: instalado, ligado, versão 0.2.0\n {4}crew-permissoes: não instalado\n {4}crew-mensagens: instalado, ligado, versão 0.2.0\n/,
    );
    expect(text).toContain('último uso capturado há 5 min (pelo mod)');
    expect(text).toContain('Crew em http://127.0.0.1:4747: fora do ar');
    expect(text).not.toContain('Mensagens pelo escritório');
    out = [];
    await exec('status', {}, { permissions: true, messages: true });
    expect(out.join('\n')).toContain('Crew em http://127.0.0.1:4747: no ar e respondendo pedidos de permissão');
    expect(out.join('\n')).toContain('Mensagens pelo escritório: ligadas (chegam às sessões abertas com o plugin crew-mensagens).');
    out = [];
    await exec('status', {}, { permissions: true, messages: false });
    expect(out.at(-1)).toBe('Mensagens pelo escritório: desligadas no Crew (porta exposta na rede, CREW_TERMINAL=0 ou CREW_MENSAGENS=0).');
    // Um Crew de antes das mensagens (sem o campo no /api/health): nada sobre elas.
    out = [];
    await exec('status', {}, { permissions: true });
    expect(out.join('\n')).not.toContain('Mensagens pelo escritório');
    const installs = [
      `plugin marketplace add ${root}`,
      `plugin install ${MOD_PLUGIN} --scope user`,
      `plugin install ${MESSAGES_PLUGIN} --scope user`,
    ];
    expect(fake.mutating).toEqual([...installs, ...installs]);

    out = [];
    fake.calls = [];
    expect(await exec('uninstall')).toBe(0);
    const removes = [
      `plugin uninstall ${MOD_PLUGIN} --scope user`,
      `plugin uninstall ${MESSAGES_PLUGIN} --scope user`,
      'plugin marketplace remove crew',
    ];
    expect(fake.mutating).toEqual([...removes, ...removes]);
    expect(installed('.claude')).toEqual({});
    expect(fake.account(join(home, '.claude')).marketplaces.size).toBe(0);
    // O desinstalador não mexe no settings.json.
    expect(read('.claude')).toEqual(original);
    out = [];
    expect(await exec('uninstall')).toBe(0);
    expect(out.join('\n')).toContain('= marketplace crew: não estava adicionado');
  });
});
