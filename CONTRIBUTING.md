# Como contribuir

Este projeto segue o padrão Acerola, o mesmo de todos os repositórios Acerola. As regras completas
estão nas skills em `.claude/skills/`.

## Preparar a máquina

1. Node 22.12 ou mais novo e [lefthook](https://github.com/evilmartians/lefthook)
   (`scoop install lefthook`, `winget install evilmartians.lefthook` ou `npm i -g lefthook`).
2. Na raiz: `node scripts/git/setup-git.mjs`. Grava o Git-Flow, o template de commit e instala os hooks.
3. [Docker](https://docs.docker.com/get-started/get-docker/): o app precisa do Postgres 19 (e, para a marca e os ícones, do Garage).
   Na raiz, `docker compose -f acerola-crew/.config/docker/compose.yml -f acerola-crew/.config/docker/compose.dev.yml up -d postgres garage garage-init`.
4. O app fica em `acerola-crew/`: `cd acerola-crew && npm install`. Para rodar, `npm run dev`. Como configurar o banco e o Garage está
   no [README](README.md#como-rodar).

## Fluxo

- Trabalhe sempre numa worktree, com branch `feature/<nome>` ou `bugfix/<nome>` a partir da `develop`:
  `git worktree add .worktree/<nome> -b feature/<nome> origin/develop` (a pasta `.worktree/` fica no projeto e é ignorada pelo git).
- A `main` e a `develop` são travadas. Tudo entra por pull request para a `develop`.
- Commit `[tipo](local): Mensagem`, um local por commit. Tipos: `feat`, `fix`, `refactor`, `test`,
  `docs`, `style`, `perf`, `build`, `ci`, `chore`, `merge`. Locais em `acerola.config.json`.
- Depois do merge, apague a worktree e a branch (`git worktree remove`, `git branch -d`).

## Banco de dados

- Todo banco, schema, tabela e coluna tem `COMMENT ON`, em inglês, como o resto do que o usuário não vê. O teste
  `server/db/database.test.ts` reprova o que ficar sem.
- Migração: mude o esquema em `server/db/schema/`, rode `npx drizzle-kit generate --name <o_que_muda>` e **acrescente os `COMMENT`** no
  `.sql` gerado (o Drizzle não os escreve). As migrações rodam sozinhas no boot do servidor.
- Os repositórios (`server/db/repositories/`) são a única parte que fala com o Drizzle; o resto do app usa as interfaces de
  armazenamento (`NamesStorage`, `DayStatsStorage`, `TimelineStorage`, `ObjectStore`...), com uma versão em memória para os testes.

## Antes do PR

Dentro de `acerola-crew/`:

```bash
npm run typecheck
npm test
npm run i18n:check
npm run build
```

Os testes de banco só rodam com `CREW_TEST_DATABASE_URL=postgres://crew:crew@127.0.0.1:5432/postgres` (cada arquivo cria e apaga um
banco só dele) e os do S3 com `CREW_TEST_S3_ENDPOINT`, `CREW_TEST_S3_ACCESS_KEY` e `CREW_TEST_S3_SECRET_KEY` (o Garage do compose de
desenvolvimento). Sem essas variáveis eles ficam pulados; o CI roda os de banco, não os do S3. **Rode a suíte também sem elas**, como o
CI faz no job `verificar`: um teste que só passa com o ambiente configurado esconde o caminho de quem não o tem.

## Licença

O código novo sai sob a MPL-2.0. O código vindo do Habblaud segue a licença MIT original, no
arquivo [LICENSE](LICENSE). A base veio do [Habblaud](https://github.com/marmottajr/habblaud), de
Márcio Junior.
