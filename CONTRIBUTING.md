# Como contribuir

Este projeto segue o padrão Acerola, o mesmo de todos os repositórios Acerola. As regras completas
estão nas skills em `.claude/skills/`.

## Preparar a máquina

1. Node 22.12 ou mais novo e [lefthook](https://github.com/evilmartians/lefthook)
   (`scoop install lefthook`, `winget install evilmartians.lefthook` ou `npm i -g lefthook`).
2. Na raiz: `node scripts/git/setup-git.mjs`. Grava o Git-Flow, o template de commit e instala os hooks.
3. O app fica em `acerola-crew/`: `cd acerola-crew && npm install`. Para rodar, `npm run dev`.

## Fluxo

- Trabalhe sempre numa worktree, com branch `feature/<nome>` ou `bugfix/<nome>` a partir da `develop`:
  `git worktree add .worktree/<nome> -b feature/<nome> origin/develop` (a pasta `.worktree/` fica no projeto e é ignorada pelo git).
- A `main` e a `develop` são travadas. Tudo entra por pull request para a `develop`.
- Commit `[tipo](local): Mensagem`, um local por commit. Tipos: `feat`, `fix`, `refactor`, `test`,
  `docs`, `style`, `perf`, `build`, `ci`, `chore`, `merge`. Locais em `acerola.config.json`.
- Depois do merge, apague a worktree e a branch (`git worktree remove`, `git branch -d`).

## Antes do PR

Dentro de `acerola-crew/`:

```bash
npm run typecheck
npm test
npm run build
```

## Licença

O código novo sai sob a MPL-2.0. O código vindo do Habblaud segue a licença MIT original, no
arquivo [LICENSE](LICENSE). A base veio do [Habblaud](https://github.com/marmottajr/habblaud), de
Márcio Junior.
