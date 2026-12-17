# Acerola Crew — regras do projeto

O escritório virtual dos seus agentes de código: servidor Node (`acerola-crew/server/`), página no
navegador (`acerola-crew/client/`) e código comum (`acerola-crew/shared/`). Cada projeto vira uma sala
e cada agente (Claude Code, Codex, OpenCode) um personagem em pixel art. A base veio do Habblaud, de
Márcio Junior (MIT); a limpeza e a reorganização em curso estão no `PLANO.md` local.

## Regra core: mensagem de tag 🔒

Vale para toda tag deste repositório, sem exceção e sem desvio.

- A mensagem é **exatamente** `Versão X.Y.Z: <o que muda, numa frase>`, em português, para quem usa:
  `git tag -a v1.4.2 -m "Versão 1.4.2: cards clicáveis e o logo de cada app"`.
- `X.Y.Z` é o número da tag, e nada entre ele e os dois pontos.
- Nunca `[tipo](local): …`: esse formato é do commit de merge (`[merge](local): Versão X.Y.Z`), não
  da tag.

## Regra core: fluxo git 🔒

Vale para todo commit, branch, push e PR deste repositório, sem exceção e sem desvio.

- **Worktree sempre**: nada é salvo na pasta principal do projeto. Todo trabalho nasce em
  `git worktree add .worktree/<nome> -b feature/<nome> origin/develop` (só dentro de `.worktree/`, que o `.gitignore` ignora; nunca em `../`).
- **100% via PR**: `main` e `develop` não recebem commit, merge nem push direto. Tudo entra por
  pull request com base `develop`; título no mesmo formato do commit, `[tipo](local): Mensagem`.
- **Depois do merge**: apague a worktree e a branch (`git worktree remove`, `git branch -d`).
- **Imposto por código**: `scripts/git/branch-guard.sh` e `scripts/git/commit-msg.mjs`, pelo
  lefthook, bloqueiam o que fugir disso. Nunca use `--no-verify`: se bloquear, corrija a causa.

## Padrão Acerola — REGRA OBRIGATÓRIA

Antes de mexer, carregue a skill certa e siga-a:

| Vai mexer em | Skill |
|---|---|
| tela, componente, cor, fonte, ícone, peça de marca | `acerola-design` |
| estrutura de pasta, camada, módulo, licença, projeto novo | `acerola-project` |
| qualquer arquivo `.ts`: nome, tamanho, `switch`, documentação, refatoração | `acerola-quality` |
| commit, branch, PR, issue, workflow, release | `acerola-git` |

- Commit `[tipo](local): Mensagem`; locais em `acerola.config.json` (`commit.scopes`).
- **Só três branches vivas: `main`, `develop` e a de trabalho.** Juntou, apaga (local e remota).
  Outra branch só fica se quem administra pedir de forma específica.
- **Tudo que o usuário não vê é em inglês** (pastas, arquivos, identificadores, logs e comentários
  de código). Código novo já nasce assim; o herdado está em "Desvios do padrão".
- **Qualidade de código**: `node scripts/quality/check-quality.mjs` precisa passar (hook do Claude, `pre-commit` do lefthook, CI): sem
  `switch`, sem `index.ts`, arquivo `<nome>.<tipo>.ts` (`component`, `module`, `util`, `data`, `type`, `config`, `service`), limites de
  tamanho e complexidade, tudo que é exportado documentado, **pasta no lugar de prefixo** (3 ou mais módulos com o mesmo prefixo viram uma
  pasta por contexto, sem `index.ts`). Vale em todo o TypeScript (`quality.scan`).
  Exceção só com `quality-allow: <motivo>`. Formato: `npm run format` (Prettier).
- **Cor só por token**: `node scripts/design/check-design.mjs` precisa passar (hook do Claude,
  `pre-commit` do lefthook). Exceção só com `design-allow: <motivo>` na linha.
- Licença MPL-2.0 para o que é nosso; o que veio do Habblaud segue a MIT original.

## Deste projeto

- O app mora em `acerola-crew/` (um pacote npm: `npm run typecheck`, `npm test`, `npm run build`).
  O Docker, em `acerola-crew/.config/docker/` (`dockerfile` e `compose.yml`, em minúsculo).
- `.claude/` guarda tudo do Claude Code: `settings.json` (hooks de design), `skills/`
  e `plugins/` (os três plugins do produto e o marketplace, em `.claude/.claude-plugin/`).
- `scripts/` da raiz é o padrão (`git/`, `design/`); os scripts do app ficam em `acerola-crew/scripts/`
  (`build/`, `install/`, `i18n/`, `release/`).
- Banco: PostgreSQL 19 com Drizzle, em `acerola-crew/server/db/`; os dados ficam em `data/` (ignorada pelo git). Todo banco, schema, tabela e
  coluna tem `COMMENT ON` em inglês (o teste `server/db/database.test.ts` reprova o que ficar sem). Migração: `npx drizzle-kit generate` e
  acrescente os `COMMENT` no `.sql` gerado. Teste de banco: `CREW_TEST_DATABASE_URL` (veja `compose.dev.yml`).
- Tudo é local: o app não deve falar com a internet (a cidade online do Habblaud, o World, foi removida).

## Desvios do padrão

- **Idioma do código**: comentários, mensagens de log e parte das pastas e dos nomes herdados do Habblaud
  estão em português. O que for tocado ou criado passa a inglês; a conversão do resto é gradual.
- **i18n**: o app usa `tr('texto em PT')` (a chave é o próprio texto), com as traduções em
  `acerola-crew/shared/locales/`, e não o Paraglide com chaves aninhadas. Por isso o check de i18n do
  padrão não está no `lefthook.yml`. A troca depende da escolha de framework do cliente.
- **Design**: a arte em pixel art (`client/src/art/`, `client/src/world/`) usa cores próprias: é a identidade do app, não interface, e fica em `design.exempt`. A interface usa os tokens do padrão (`ui/theme/tokens.css`, tema escuro); as poucas cores literais que sobram em `.ts` (tema do xterm, canvas, ícones em pixel) estão marcadas com `design-allow: <motivo>` na linha. Fontes do padrão, servidas pelo próprio app: DM Sans na interface e Titan One só no letreiro da marca; a Pixelify Sans fica só na arte em pixel.
- **Indentação**: 2 espaços (herdada), não tab; o `.editorconfig` segue o código.
- **Qualidade**: o guarda de TypeScript vigia todo o código (`quality.scan` em `acerola.config.json`: `client/src`, `server`, `shared`, `scripts` e
  `.claude/plugins`); arquivos `.mjs` não entram. As entradas de nome fixo (`server/main.ts` e os hooks dos plugins) ficam isentas só da regra de
  sufixo (`quality.suffixExempt`). Não há ESLint: o guarda cobre as regras que importam aqui e o `tsc` (`strict`) o resto. `npm run verify`
  (no app) roda o que o CI roda.
- **Estrutura**: `client/`, `server/` e `shared/` em vez das camadas do padrão; a reorganização por camadas
  vem depois, junto com a escolha de linguagem do servidor e do framework do cliente.
- **Licença**: o código vindo do Habblaud é MIT (copyright de Márcio Junior, no `LICENSE`); o novo é MPL-2.0.
