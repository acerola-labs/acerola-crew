<h1 align="center">Acerola Crew</h1>

<p align="center">
  O escritório virtual dos seus agentes de código.<br />
  Cada projeto vira uma sala, e cada agente vira um personagem em pixel art que mostra,
  em tempo real, o que está fazendo.
</p>

> **Em construção.** Este repositório é o ponto de partida do app e ainda está no código original.

---

## Como rodar

O Crew guarda tudo num **PostgreSQL 19** e os arquivos (a marca e o ícone das engines) num **Garage**, um armazenamento com API
S3. Os dois sobem juntos com o app, em Docker, e os dados ficam na pasta `data/` do repositório (ignorada pelo git):
`data/postgres` e `data/garage`.

### Com Docker

```bash
docker compose -f acerola-crew/.config/docker/compose.yml up --build -d
```

Abra http://localhost:4747. Na primeira vez o app espera o banco, aplica as migrações e o `garage-init` cria o bucket; nas
seguintes só sobe. O container não enxerga o seu computador: para ele mostrar as sessões do Claude Code e do Codex, monte as
pastas delas **somente leitura** num `compose.override.yml` (veja o cabeçalho do `compose.yml`).

Para mudar algo, crie um `.env` ao lado do `compose.yml` (`acerola-crew/.config/docker/.env`):

| Variável | Para quê | Padrão |
|---|---|---|
| `CREW_PORT`, `CREW_BIND` | porta e interface; `CREW_BIND=0.0.0.0` libera a rede local (e desliga o terminal e o que age sobre as sessões) | `4747`, `127.0.0.1` |
| `CREW_DATA_HOST_DIR` | onde ficam `postgres/` e `garage/` no seu computador | `data/` na raiz do repositório |
| `CREW_DB_PASSWORD` | senha do Postgres (só a rede interna do compose o alcança) | `crew` |
| `CREW_S3_ACCESS_KEY`, `CREW_S3_SECRET_KEY`, `CREW_S3_RPC_SECRET` | chave do app no Garage (`GK` + 24 hex), segredo dela e segredo do RPC (64 hex cada) | valores padrão no `compose.yml` |

**Troque as senhas e as chaves antes de expor o Garage ou o Postgres a qualquer coisa além do compose.** A lista completa das
variáveis do app está em [`acerola-crew/server/README.md`](acerola-crew/server/README.md#variáveis-de-ambiente).

### Para desenvolver

```bash
docker compose -f acerola-crew/.config/docker/compose.yml -f acerola-crew/.config/docker/compose.dev.yml up -d postgres garage garage-init
cd acerola-crew && npm install && npm run dev
```

O `compose.dev.yml` publica o Postgres em `127.0.0.1:5432` e o S3 em `127.0.0.1:3900`. O `npm run dev` usa o Postgres sem nada
a configurar; para usar o Garage, exporte `CREW_S3_ENDPOINT=http://127.0.0.1:3900` com `CREW_S3_ACCESS_KEY` e `CREW_S3_SECRET_KEY` (os
valores padrão estão no `compose.yml`). Sem eles o app roda do mesmo jeito, só sem a marca e o ícone customizados.

### Quem já usava uma versão anterior

Os arquivos de antes (`names.json`, `rooms.json`, `stats/`, `timeline/` e `brand/`) são importados sozinhos no primeiro boot, da
pasta `data/app` e do `~/.crew`, e renomeados para `.imported` (ficam como cópia; pode apagar depois de conferir).

### Backup e restauração

```bash
# banco (o container se chama crew-postgres)
docker exec crew-postgres pg_dump -U crew -Fc crew > crew-$(date +%F).dump

# restaurar: pare o app antes (docker compose ... stop crew)
docker exec -i crew-postgres pg_restore -U crew -d crew --clean --if-exists --no-owner < crew-2026-12-07.dump
```

Os arquivos do Garage ficam em `data/garage`: pare o compose e copie a pasta (ou use qualquer cliente S3 contra o bucket `crew`).

## Agradecimentos

<p align="center">
  <a href="https://github.com/marmottajr/habblaud"><b>Habblaud</b></a>
  <br />
  criado por <a href="https://github.com/marmottajr"><b>Márcio Junior</b></a>
</p>

O Acerola Crew existe porque o **Habblaud** existe. A ideia de transformar o trabalho dos agentes em um
escritório vivo, os personagens, a simulação e toda a base de código vêm do trabalho do Márcio, que
construiu tudo isso e o publicou abertamente. Sem isso, este projeto não teria por onde começar.

**Obrigado, Márcio.** Se você curte a ideia, passe no repositório original e deixe uma estrela:
[marmottajr/habblaud](https://github.com/marmottajr/habblaud).

### O que veio de lá

- O código da versão **1.0.6** (commit [`70a4216`](https://github.com/marmottajr/habblaud/commit/70a4216)),
  importado em um único commit, no qual o Márcio consta como coautor.
- O histórico completo, com cada contribuição, continua no repositório do Habblaud.

### Licença

O código original é distribuído sob a **licença MIT**, com o copyright de Márcio Junior, e o texto
completo está em [`LICENSE`](LICENSE). Ele acompanha tudo o que veio do Habblaud e não pode ser removido.
