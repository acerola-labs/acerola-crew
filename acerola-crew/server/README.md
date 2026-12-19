# Servidor do Crew

Node puro (sem dependências de runtime). Observa as sessões **abertas** do Claude Code em todas as
contas da máquina, mantém o modelo do escritório e transmite tudo via SSE.

```
npm run dev      # servidor + Vite (middleware, HMR) em http://127.0.0.1:4747
npm run build && npm start   # produção: serve dist/client
```

## Fontes de dados (somente leitura)

| O quê | Onde |
| --- | --- |
| Sessões abertas e status (ocupado/ocioso/esperando) | `<config>/sessions/<pid>.json` (+ PID vivo, fora do Docker) |
| Atividades, tarefas, título, números | `<config>/projects/<cwd>/<sessionId>.jsonl` (lê o último ~1 MB no boot; o começo em segundo plano) |
| Subagentes (inclusive de workflows) | `<config>/projects/<cwd>/<sessionId>/subagents/**/agent-*.jsonl` + `.meta.json` |
| Conta (e-mail, organização) e cache de uso | `~/.claude.json` (conta padrão) ou `<config>/.claude.json` — só esses campos |
| Uso ao vivo (5h e semanal) | `~/.crew/usage/<conta>.json`, gravado pelo mod do Crew (`npm run mod:install`) |
| Atalho da conta (`c`, `d`...) | linhas `alias x='... claude ...'` de `~/.zshrc`, `~/.bashrc`, `~/.zprofile`, `~/.bash_profile` |

**Forks** (subagentes que herdam o contexto do pai): o transcript começa com uma linha `fork-context-ref`, a
cópia da chamada `Agent` do pai (mesmo `tool_use` id do `.meta.json`) e o resultado dela ("Fork started…") junto
com a instrução do fork. O parser ignora essa cópia — senão o resultado herdado parece o fim do subagente e o fork
nunca entra no escritório — e usa o texto depois de `</fork-boilerplate>` como o pedido dele.

## Esperando o shell

O status `shell` (ver `shared/types.ts`) é o agente que terminou o turno com comando(s) rodando em segundo
plano. Vem do registro (`"status": "shell"`, Claude Code 2.1.292+, que não conta monitores); em versões que
não gravam `shell`, registro `idle` + Bash em segundo plano sem notificação há menos de 12 h vira `shell`.

`sources/shells.ts` rastreia, por sessão (principal e subagentes), os `ShellJob` publicados em `AgentInfo.shells`:
Bash com `run_in_background` (o id passa a ser o `backgroundTaskId` do tool_result), Bash em primeiro plano ainda
sem resultado (`background: false`; some do lugar enquanto a sessão espera aprovação) e `Monitor` (`kind: 'monitor'`).
Término: `<task-notification>` (linha `queue-operation`/`enqueue`, mensagem user ou anexo) casando `task-id` ou
`tool-use-id`; `TaskStop`/`KillShell`/`KillBash`; fim de turno/interrupção (primeiro plano); `/clear` ou sessão
encerrada; jobs anteriores ao processo atual (sessão retomada) ou com mais de 24 h. O fim de um shell em segundo
plano vira a atividade `tool: 'ShellDone'` (`error` = falhou/interrompido; o mundo comemora ou lamenta) e um aviso;
enquanto o status é `shell`, o balão é "⏳ Esperando o shell: <rótulo>" (`tool: 'ShellWait'`).

## GitHub no escritório

`sources/github.ts` acha eventos do GitHub nos transcripts, sem token e sem rede (funciona no Docker): o parser guarda as
chamadas que interessam (Bash com `git push`/`gh pr create|merge|checks`/`gh run watch|view`/`gh release create`, já sem
heredocs e com os encadeamentos separados, e ferramentas de servidores MCP do GitHub) e lê o resultado delas:

- **fonte preferida:** `toolUseResult.gitOperation`, gravado pelo próprio Claude Code (`{pr: {number, url, action:
  'created'|'merged'}, push: {branch}}`);
- **saída do comando:** URL `…/pull/<n>` do `gh pr create`; `gh pr merge` sem erro nem sinal de falha (e sem `--auto`);
  linhas `abc..def  main -> main` / `* [new branch]` depois de `To <remoto>`; cabeçalho `✓|X <branch> <workflow> · <id>`
  ou `completed with '<conclusão>'` de `gh run watch|view`, `--json`/`--jq` com a conclusão, `gh pr checks` (tabs, resumo
  ou `--json`; pendente não conta); URL `…/releases/tag/<tag>` do `gh release create` (rascunho não conta); JSON do MCP;
- **código de saída:** `gh run watch --exit-status` ou `gh pr checks` como último comando, sem pipe (senão o código é de
  outro programa) — em primeiro plano ("Exit code N") ou em segundo plano (resumo da `<task-notification>`). ≥ 128
  (morto) e 8 (`gh pr checks` pendente) não contam.

Comando com erro, bloqueado ou interrompido não gera evento (só o CI vermelho usa o erro). O sinal `github` vira
`Office.githubEvent`: atividade `tool: 'GitHub'` (`shared/github.ts`) e, só ao vivo (nunca na carga inicial nem para
linhas com mais de 2 min), aviso e efeito na sala, publicado em `RoomInfo.effect` (`{kind: 'party'|'alarm', text, at,
until, agentId}`): festa (PR aberto/mergeado, release) por 12 s; alarme (CI vermelho) até um CI verde na sala (que vira
festa) ou 10 min. Push só avisa. O mesmo CI visto de novo em 2 min não repete o aviso.

## API

| Rota | Descrição |
| --- | --- |
| `GET /api/stream` | SSE: eventos `snapshot`, `feed`, `notice` (ver `shared/types.ts`); ping a cada 15 s |
| `GET /api/snapshot` | `OfficeSnapshot` atual |
| `GET /api/agents/:id` | `AgentDetail` (histórico de até 200 atividades) |
| `GET /api/agents/:id/terminal` | SSE do terminal: eventos `init` e `append` (`TerminalMessage`); só com bind local (ver abaixo) |
| `PUT /api/agents/:id/character` | personagem do projeto: `{name, seed, parts}` (ver abaixo); `200 {ok}`, `400`, `404` (não é o principal de uma sessão aberta), `409` (nome em uso); só com acesso local |
| `DELETE /api/agents/:id/character` | "Voltar ao sorteio": apaga o personagem da sala; `200 {ok}` ou `404`; só com acesso local |
| `GET /api/sessions/recent` | `RecentSessionsResponse`: sessões dos últimos 7 dias de todas as contas (até 150); mesma trava do terminal |
| `GET /api/sessions/:conta/:sessionId/terminal` | SSE da conversa de uma sessão do histórico (mesmo protocolo do terminal); mesma trava |
| `GET /api/stats?day=AAAA-MM-DD&tz=<IANA>&source=real\|demo` | `DayStatsResponse` do "Meu dia" (ver abaixo); padrões: hoje, fuso do servidor, demo se ligado e o dia é hoje |
| `PUT /api/brand/logo\|signage {data}` | troca a logo (ícone, favicons e ícones do app) ou a placa da recepção por um PNG (`data` em base64, até 1 MB, até 4096 px de lado); `DELETE` volta ao padrão. Exige acesso local; 404 com o armazenamento de arquivos desligado |
| `GET /api/engines/:id/icon` | o ícone que você enviou para a engine (PNG, `ETag` pelo hash; 404 sem ícone). Sem trava: é uma imagem que a página mostra |
| `PUT /api/engines/:id/icon {data}`, `DELETE /api/engines/:id/icon` | envia (PNG em base64, até 256 KB) ou tira o ícone da engine; devolve a engine, que passa a ter `icon` no snapshot. Exige acesso local |
| `GET /api/search?q=<texto>&limit=<1-50>` | busca de texto completo no que você nomeou (salas e a pasta delas, personagens, nomes de agentes, estilos salvos e contas): `{hits:[{kind, id, label, detail, rank}]}`, do mais para o menos relevante. Português, sem diferenciar acento nem maiúscula, com prefixo ("proj" acha "projetos") e todos os termos exigidos; texto sem letra nem número devolve `{hits:[]}`. Vale com qualquer bind (os mesmos nomes e pastas do snapshot) |
| `GET /api/styles`, `POST /api/styles {name, look, seed, parts}`, `DELETE /api/styles/:id` | estilos de personagem salvos no editor (`app.character_styles`): `{styles:[{id, name, look, seed, parts}]}`; escrever exige acesso local e `Content-Type: application/json` (também no DELETE); 400 para estilo inválido, 409 no limite de 60, 404 para id desconhecido |
| `POST /api/accounts/rename {id, name}` | nome que você escolhe para a conta (até 40 caracteres; vazio volta ao nome detectado); devolve `{name}`; mesma trava do terminal (acesso local); 404 se a conta não existe. Grava em `app.accounts` |
| `POST /api/engines/update {id, name?, color?}` | nome (1 a 24 caracteres) e/ou cor (`#rrggbb`) de uma engine (`claude`, `codex`, `opencode`); devolve a engine; mesma trava; 400 para valor inválido, 404 para engine desconhecida. Grava em `app.engines`; as engines vão em `engines` no snapshot |
| `GET /api/stats/days?tz=<IANA>` | `StatsDaysResponse`: dias com dados reais (e do demo, se ligado), mais recente primeiro |
| `GET /api/timeline/days` | `{recording, days:[{day, bytes, from, to}]}`: dias gravados para o timelapse, do mais recente ao mais antigo |
| `GET /api/timeline/:dia` | os registros do dia (`AAAA-MM-DD`) em JSONL (`application/x-ndjson`, gzip se aceito); 400 para dia inválido, 404 sem gravação |
| `GET /api/health` | `{ok, version, demo, docker, terminal, permissions, messages, sources, accounts:[{id, usageStatus}]}` |
| `POST /api/demo` | `{enabled: boolean}` liga/desliga agentes simulados (misturados aos reais) |
| `GET /api/mod/summary?account=&session=` | `ModSummary` para o mod do Claude Code: `{version, agents, working, waiting:[{id, name, room, account, waitingFor, since, answerable}]}`, sem o demo e sem a sessão de quem pergunta (ver abaixo) |
| `POST /api/permissions` | (hook) registra um pedido de permissão: `201 {id, expiresAt}` ou `200 {skip}`; só com bind local (ver abaixo) |
| `GET /api/permissions/:id/wait` | (hook) long-poll de até 25 s (`?timeout=` em segundos): `{status: 'pending' \| 'decided' \| 'released', ...}` |
| `GET /api/permissions/:id` | (página) detalhe do pedido com os argumentos (`PermissionRequestInfo` com `input`) |
| `POST /api/permissions/:id/decision` | (página) `PermissionDecision`: `{behavior: 'allow' \| 'deny' \| 'terminal' \| 'answer', message?, interrupt?, suggestion?, answers?}` |
| `POST /api/messages` | (página) `{agentId, text}`: manda uma mensagem a um agente principal; `201 OutboxMessage`; só com bind local (ver abaixo) |
| `GET /api/messages/:id` | (página) situação da mensagem (`OutboxMessage`: `queued` \| `sent` \| `delivered` \| `failed`) |
| `POST /api/mod/inbox` | (plugin `crew-mensagens`) `{session, account?}`: marca a presença da sessão e entrega `{messages: InboxMessage[]}` |
| `POST /api/mod/inbox/ack` | (plugin) `{session, results: [{id, ok, error?}]}`: confirma cada mensagem entregue (ou a falha) |

O snapshot (SSE e `GET /api/snapshot`) leva só as últimas 8 atividades de cada agente em `recent`; o histórico
de até 200 (inclusive o começo de transcripts longos, lido em segundo plano) vem de `GET /api/agents/:id`.

Borda (`http/guard.ts`, vale para API, estáticos e Vite): `Host` precisa ser `localhost`/`*.localhost`, um IP
ou um nome de `CREW_ALLOWED_HOSTS` (contra DNS rebinding) → senão 403; `POST` em `/api/*` exige
`Content-Type: application/json` (415) e `Origin` da mesma origem ou local (403), contra CSRF. Respostas JSON
saem com `nosniff` e `Cross-Origin-Resource-Policy: same-origin`, sem CORS.

## Release

O app não consulta a internet atrás de versão nova.

Cada versão tem a sua seção no `CHANGELOG.md`; um teste falha se a versão do `package.json` não tiver seção, e o
`npm run release` (`scripts/release/release.util.ts`) cria a tag e a release com o texto dela como notas.

## Terminal

`GET /api/agents/:id/terminal` (`http/terminal.ts`) transmite a conversa da sessão — prompts, respostas,
ferramentas e resultados, como o Claude Code mostra — montada do transcript por `sources/terminal.ts`, com
segredos mascarados e textos truncados. Ao conectar (e a cada reconexão) vem um `init` com as últimas 500
entradas dos ~4 MB finais do transcript (`truncated: true` se ficou conversa de fora); depois, polling de 400 ms
manda `append` com as entradas novas. Transcript truncado/substituído ou trocado (`/clear` no mesmo processo) =
`init` de novo; arquivo sumido = continua tentando. Agentes do demo não têm transcript: a conversa fictícia sai
de `shared/demo/terminal.ts` (atualizada a cada 500 ms). Ping a cada 15 s, no máximo 8 terminais ao mesmo tempo,
cliente com mais de 8 MB acumulados é desconectado. O que se digita no rodapé do terminal vai como mensagem (ver
[Mensagens pelo escritório](#mensagens-pelo-escritório)); o stream continua só de leitura.

O recurso só existe com **bind local** (`config.ts`, `terminalOffReason`), já que mostra a conversa inteira:

- Node: `CREW_HOST` loopback (127.0.0.0/8, `::1`, `localhost`); `0.0.0.0`, `::` ou IP de rede desligam;
- Docker: o processo sempre escuta em `0.0.0.0` dentro do container, então vale a porta publicada no host,
  `CREW_BIND` (o `compose.yml` repassa o mesmo valor ao container): loopback liga; ausente, vazia ou
  qualquer outra desliga;
- `CREW_TERMINAL=0` desliga sempre; nenhuma variável liga o terminal com a porta exposta.

Além disso, cada requisição precisa de `Host` local (`localhost`, `*.localhost`, 127.x ou `[::1]`): IPs da rede e
nomes de `CREW_ALLOWED_HOSTS` (proxies, túneis) recebem 403. O estado sai em `meta.terminal` do snapshot e em
`terminal` no `/api/health`. Erros antes do stream respondem JSON `{error}`: 403 (desligado ou acesso que não é
local), 404 (agente ou transcript desconhecido), 405 (método que não é `GET`), 429 (terminais demais) e 500
(transcript ilegível).

## Linha do tempo (timelapse)

`history/timeline.ts` grava o escritório para o timelapse do cliente no Postgres, na tabela `history.timeline_frames` (uma
linha por registro: dia local do servidor, instante, tipo, tamanho e o JSON). Formato e reconstrução em `shared/timeline.ts`;
um registro por linha (a rota entrega o dia como linhas JSON):

- `{"t":"k", at, v, every, boot?, rooms, agents, accounts}`: **keyframe**, o estado completo. Abre cada arquivo, se
  repete a cada 5 min (`every`) e marca o boot do servidor;
- `{"t":"d", at, rooms?, agents?, accounts?}`: **delta**, só o que mudou (`[id, objeto | null]` para salas e contas;
  `[id, campos alterados | null]` para agentes, com `null` = campo ou agente que saiu);
- `{"t":"end", at, reason?}`: o servidor parou (`SIGTERM`/`SIGINT`) ou o dia chegou ao limite (`reason: "limit"`).

Entra cada snapshot novo do `Hub` (`hub.onSnapshot`, ou seja, cada commit do `Office` com mudança), com throttle de
1 s e só quando muda algo que o player desenha. Por agente: id, kind, parentId, sala, nome, look, papel, conta,
status (com `statusSince`), waitingFor, atividade (`kind`, `icon`, `text`, `at`, `tool`, `error`), semente,
background, título e shells resumidos (sem o comando); agentes, salas e contas do modo demonstração (`demo:`) levam
`demo: true`. Contas sem e-mail, organização nem pasta. Nada de transcript: é a mesma exposição do `/api/snapshot`,
por isso as rotas valem com qualquer bind.

- **Limites:** acima de 20 MB no dia (soma da coluna `bytes`), delta a cada 15 s e keyframe a cada 15 min; acima de 30 MB, para até a virada.
- **Retenção:** os últimos 7 dias (contando hoje); os dias anteriores são apagados ao virar o dia.
- **Gravação:** os registros saem em lote, na ordem. **Falhas do banco** nunca derrubam o servidor: um aviso no log, nova tentativa em 1 min, recomeçando com keyframe (o lote que falhou se perde, como se perdia o disco).
- **Importação:** os `timeline/AAAA-MM-DD.jsonl` de versões anteriores entram uma vez no banco e viram `.imported`; um dia que o banco já tem não é importado de novo.
- **Lacunas:** sem nenhum registro por mais de ~1,5× `every` (ou depois de um `end`), o player mostra "sem dados".
- `CREW_TIMELINE=0` desliga a gravação (as rotas continuam servindo os dias gravados).

O dia na URL só é aceito como `AAAA-MM-DD` de uma data válida (nada de `..`, barras codificadas ou bytes nulos chega ao banco).

## Arquivos (Garage, S3)

Os arquivos que o Crew guarda são poucos: a **marca customizada** (`logo` e `signage`) e o **ícone de cada engine**. Os bytes ficam
num bucket de um armazenamento com API S3 (no Docker, o **Garage**; qualquer S3 serve) e a tabela `storage.files` registra cada
um (chave, finalidade, tipo, tamanho e SHA-256); `app.engines.icon_file_id` aponta para o ícone. O código fala com a interface
`ObjectStore` (`storage/object-store.ts`), nunca com o SDK, e com o `FileStore` (`storage/file-store.ts`), que mantém objeto e linha
em sintonia (o objeto vai primeiro: sobrar um objeto sem linha é inofensivo, linha sem objeto não).

- **Opcional.** Sem `CREW_S3_ENDPOINT` (ou com o armazenamento fora do ar no boot) o app sobe do mesmo jeito: a marca é a padrão, a pasta
  `brand/` da pasta de dados continua valendo, e a tela não oferece enviar ícone (`meta.files` ausente no snapshot). Configuração pela
  metade (só o endereço, ou só as chaves) vira um aviso no log.
- **Marca:** o PNG do bucket fica em memória depois do boot e vale para o ícone, os favicons e os ícones do app, com `ETag` pelo hash
  do conteúdo. Ordem: bucket, depois `<pasta de dados>/brand/*.png`, depois a marca do Crew. No primeiro boot com o armazenamento
  ligado, os PNG de `brand/` são movidos para o bucket e renomeados para `.imported`.
- **Docker:** o compose sobe o `garage` (nó único, dados em `data/garage`) e o `garage-init`, que roda uma vez e é idempotente (dá papel
  ao nó, importa a chave do app e cria o bucket); o app só sobe depois dele terminar. Em desenvolvimento,
  `docker compose -f .config/docker/compose.yml -f .config/docker/compose.dev.yml up -d postgres garage garage-init` publica o S3 em
  `127.0.0.1:3900`; para o `npm run dev` usar o Garage, exporte `CREW_S3_*` (os valores padrão estão no `compose.yml`).
- **Segredos:** a chave e o segredo do app e o segredo do RPC do Garage têm valores padrão no `compose.yml`, bons para quem só alcança a
  rede interna do compose, como a senha padrão do Postgres. Troque-os no `.env` (`CREW_S3_ACCESS_KEY` no formato `GK` + 24 hex,
  `CREW_S3_SECRET_KEY` e `CREW_S3_RPC_SECRET` com 64 hex) quando algo mais alcançar o Garage.
- **Teste real:** `server/storage/s3.test.ts` roda contra um S3 de verdade quando `CREW_TEST_S3_ENDPOINT`, `CREW_TEST_S3_ACCESS_KEY` e
  `CREW_TEST_S3_SECRET_KEY` estão definidas (o CI não sobe o Garage: ele precisa do `garage-init`).

## Meu dia (estatísticas do dia)

`history/daystats.ts` amostra o snapshot do escritório a cada 1 s e passa os agentes ao rastreador puro de
`shared/daystats.ts`, que integra, por agente, o tempo desde a amostra anterior no status em que ele estava
(`working`, `waiting`, `shell`, `idle`; `done` e `offline` não contam), partindo o intervalo em `statusSince`.
Intervalos de mais de 2 min entre amostras (servidor parado, computador dormindo) não contam. Esperas por você são
episódios de `waiting` contínuo (os de menos de 3 s ficam de fora do ranking); "tempo de relógio com alguém
esperando" une os intervalos de todos os agentes.

- **Contagens:** `AgentStats` é cumulativo por agente, então conta o que passa do maior valor já visto (releitura de
  transcript regravado não conta de novo). Agente que já existia (boot, `/resume`) vira linha de base nos primeiros
  20 s (90 s no boot, enquanto o começo dos transcripts longos é lido em segundo plano); subagente que nasce durante a
  observação e sessão nova (ou `/clear`) contam do zero. Salto impossível numa amostra (mais de 60 ferramentas ou 5 M
  de tokens) é tratado como releitura. Custo que aparece num agente antigo é o total da sessão: só vira referência.
  Prompts saem das atividades `prompt` posteriores ao início do servidor; tarefas, do que sobe no nº de concluídas.
  Agente que some e volta mantém a linha de base por 6 h.
- **Baldes de 1 hora alinhados em UTC** (por sala, por conta e quem esteve presente: sessões e subagentes), guardados
  por dia de arquivo no fuso do servidor. O dia pedido é montado na consulta, no fuso `tz` do navegador: no Docker
  (UTC) o dia do painel continua começando à meia-noite do usuário.
- **Armazenamento:** Postgres, schema `history`: `day_stats` (um por dia), `day_stats_hours` (uma linha por hora, com o tempo de
  cada estado e as contagens), `day_stats_parts` (o mesmo por sala e por conta), `day_stats_presence` (quem esteve presente),
  `day_stats_labels` (nomes de salas e contas naquele dia) e `day_stats_waits` (as esperas por você). Cada dia é gravado inteiro
  (as linhas antigas dele são trocadas numa transação) a cada 30 s, se mudou, e ao encerrar; no boot carrega todos os dias
  guardados, apaga os de mais de 30 dias (de novo a cada virada do dia) e indexa as horas com dados. Os `stats/AAAA-MM-DD.json`
  de versões anteriores são importados uma vez e renomeados para `.imported`; banco fora do ar só gera aviso no log e o
  dia continua na memória até gravar.
- **Demo:** agentes com id `demo:` nunca entram nos dados reais. Com o demo ligado há um balde separado, só em
  memória, semeado com um histórico fictício de ontem até agora (`shared/demo/daystats.ts`) e alimentado ao vivo.
- **Exposição:** só números agregados e nomes de projeto, conta e agente (o mesmo que o `/api/snapshot`), então a rota
  não tem a trava de bind local do terminal. Erros: 400 (`day` fora do formato `AAAA-MM-DD`, data inexistente, dia no
  futuro, parâmetro repetido, `tz` ou `source` inválidos), 404 (sem dados, fora da retenção ou demo desligado), 405.

Estáticos (`http/static.ts`): `/bundle/*` (saída do Vite com hash, `build.assetsDir`) com cache `immutable` de
1 ano; o resto (`index.html`, `client/public` em `/assets/*`) com `no-cache` + `ETag`/`Last-Modified` (304).

## Histórico de sessões

`sources/history.ts` lista, sob demanda, os transcripts de primeiro nível `<config>/projects/*/<sessionId>.jsonl` de
cada conta (nome com formato de UUID; subagentes ficam de fora) modificados nos últimos 7 dias, os 150 mais recentes.
De cada arquivo lê só os primeiros 64 KB (projeto = `cwd` da primeira linha que o traz, primeira atividade, o primeiro
prompt) e os últimos 64 KB (título e última atividade; sem nenhuma linha de título ali, procura nos últimos 512 KB),
com leitura assíncrona e um cache por caminho válido enquanto mtime e tamanho não mudam. O título segue o do agente
(`custom-title`/`custom-title.json` > `agent-name` > `ai-title` > `last-prompt`) e, sem nenhum, é o primeiro prompt.
Sessão aberta (agente principal da conta e do `sessionId` no escritório) sai com `open: true` e `agentId`; uma
encerrada sem nenhuma linha com horário é omitida. A lista sai da atividade mais recente para a mais antiga.

`GET /api/sessions/:conta/:sessionId/terminal` (`http/sessions.ts`) usa o mesmo leitor do terminal do agente
(`TerminalStreams.attachSession`: `init` com as últimas 500 entradas dos ~4 MB finais, depois `append`, com polling de
2 s para o caso de a sessão ser retomada) e conta no limite de 8 terminais. Validação: a conta precisa ser uma das
conhecidas (404), o id precisa ter formato de UUID (400) e o arquivo, com links resolvidos (`realpath`), precisa ficar
dentro da pasta `projects/` da conta (404); segmentos que não decodificam respondem 400. As duas rotas exigem a mesma
trava do terminal (recurso ligado e `Host` local, senão 403) e só aceitam `GET` (a lista, também `HEAD`; senão 405).
## Responder pelo escritório

O hook `PermissionRequest` do Claude Code (`.claude/plugins/crew-permissoes/hooks/permission-hook.mjs`, com
`matcher: "*"`, pelo plugin `crew-permissoes` no Claude Code 2.1.287+) roda **junto** com o diálogo de permissão do terminal: vale o que
responder primeiro. Em subagentes em segundo plano o Claude Code roda o hook antes e só mostra o diálogo depois que
ele sai. O hook manda o pedido (`session_id`, `agent_id`/`agent_type`, `cwd`, `tool_name`, `tool_input` com textos
cortados, `permission_suggestions` e o próprio `timeout_ms`) e espera; com `decided` imprime
`hookSpecificOutput.decision` (`allow`, com `updatedPermissions` = a sugestão original escolhida, ou `deny` com
`message`/`interrupt`); com `released`, erro ou tempo esgotado sai sem imprimir nada (vale o terminal).

Perguntas (`AskUserQuestion`) passam pelo mesmo caminho. O pedido leva `questions` (mascaradas e cortadas, com a
posição original de cada pergunta e opção em `index`; vão também no snapshot) e a página responde com
`{behavior: 'answer', answers: [{question, options?, other?}]}`, por posição. O registro confere contra o formato
original guardado (cada pergunta uma vez; sem `multiSelect`, uma opção ou o texto livre; `other` até 2.000
caracteres) e entrega `{status: 'decided', behavior: 'answer', answers}`; o hook troca as posições pelos textos
originais do stdin e imprime `allow` com `updatedInput` = a entrada original mais `answers` (`{pergunta: "Rótulo A,
Rótulo B, texto livre"}`, como a documentação dos hooks manda responder o `AskUserQuestion`). `allow` simples numa
pergunta é recusado (400); `deny` vale. Pergunta que o escritório não consegue mostrar inteira (mais de 4, ou
nenhuma válida) não é desviada (`unsupported-tool`).

`permissions/registry.ts` (`PermissionRegistry`):

- só aceita o pedido com alguma página conectada por `Host` local (`Hub.localSize`) e com a sessão conhecida
  (principal pelo `session_id`; subagente por `<session_id>:<agent_id>`, ou o principal com `subagent` = tipo);
  senão `{skip: 'no-viewers' | 'unknown-session' | 'unsupported-tool' | 'too-many'}` (máx. 32 abertos), ou
  `{skip: 'parallel'}` para o hook do Codex numa thread atendida pelo canal paralelo (ver [Codex](#codex));
- publica o pedido mais antigo de cada agente em `AgentInfo.permission` (sem `input`, que só sai pelo detalhe;
  `queued` = quantos esperam depois) e põe o agente como `waiting`; atividade `PermissionRequest` no feed e aviso
  "pede permissão" (dedupe do "precisa de você"); aprovar/recusar viram atividades também;
- libera o hook (`released`) quando: `terminal` na página, tempo limite do hook + 5 s (`expired`), nenhum hook
  esperando por 8 s (`orphan`), agente que saiu (`gone`) ou resposta no próprio terminal (`answered`): o Claude Code
  não encerra o hook quando você responde lá, então o registro acha a chamada no fim do transcript
  (`permissions/transcript.ts`: nome + assinatura dos argumentos, a mais recente sem resultado) e espera o
  `tool_result` dela; sem a chamada, um principal que esteve `waiting` no registro de sessões e saiu dele há 3 s;
- decisões não buscadas ficam guardadas por 30 s; pedidos do demo (`demo:perm-…`) vão para o simulador.

As rotas (`permissions/http.ts`) seguem a trava do terminal: sem `ServerConfig.terminal` → 403 em
todas; `Host` que não é local → 403. O guard já exige JSON e `Origin` local nos `POST`. Erros: 400 (corpo, sugestão
ou resposta inválidos), 404 (pedido desconhecido, já entregue ou expirado), 405, 409 (já respondido).

## Mensagens pelo escritório

A página manda texto a um agente principal (`POST /api/messages`, pela gaveta do agente ou pelo rodapé do terminal) e
o plugin `crew-mensagens` da sessão o busca (`POST /api/mod/inbox`, a cada 2 s) e o entrega com
`$.prompt.submit({ text, asUser: true })`: o modelo lê como se você tivesse digitado. Depois confirma
(`POST /api/mod/inbox/ack`). Detalhes do plugin em [`mod/README.md`](../mod/README.md).

`messages/registry.ts` (`MessageRegistry`):

- **presença:** cada pergunta do plugin marca a sessão (o principal com aquele `sessionId`, e a `account` igual se
  vier); vista há até 10 s, o agente sai no snapshot com `canMessage: true`. O snapshot só muda quando a presença muda;
- **fila:** até 5 mensagens em aberto por agente (429) e 20.000 caracteres por mensagem; o texto vai como foi digitado,
  nunca aparece nas respostas para a página nem no log, e é descartado quando a mensagem se resolve;
- **estados:** `queued` → `sent` (o plugin buscou) → `delivered` ou `failed`. `queued` sem ser buscada em 60 s, `sent`
  sem confirmação em 30 s ou agente que saiu = `failed`, com o motivo. `delivered` = entrou na sessão ou na fila dela
  (com o agente ocupado, entra quando ele terminar o turno). Resolvidas ficam 10 min para o `GET`;
- entregue: atividade ✉️ "Mensagem pelo Crew" no agente (o detalhe mascarado e cortado); agentes do demo recebem
  mensagens fictícias, entregues em ~1 s, sem sessão real.

As rotas (`messages/http.ts`) seguem a trava do terminal e mais uma chave: `ServerConfig.messages` = terminal ligado e
`CREW_MENSAGENS` não desligado (`0`, `false`, `off`, `no`). Desligado ou `Host` que não é local → 403 em todas.
Erros de `POST /api/messages`: 400 (corpo inválido, texto vazio ou longo demais), 404 (agente desconhecido), 409 (o
agente não recebe: subagente, saiu ou sessão sem o plugin conectado) e 429. O estado sai em `meta.messages` do
snapshot e em `messages` no `/api/health`.

Qualquer processo local consegue chamar essas rotas (como as de permissão): ligar as mensagens é aceitar que um
programa da própria máquina possa digitar nas sessões que têm o plugin.

## Personagem do projeto

`PUT /api/agents/:id/character` (`http/app.ts`, regras em `Office.setCharacter`) escolhe o nome e a aparência do agente
principal `:id` e grava como o personagem da sala dele (o cwd normalizado), no Postgres (tabela `app.characters`, ligada a
`app.rooms`): nome, `look`, `seed`, `parts` (JSON versionado por `parts_version`), dono (`owner_session`) e último uso.

O corpo tem três campos:

- `name`: de 1 a 24 caracteres, em NFC, com os espaços repetidos juntados e sem caracteres de controle;
- `seed`: inteiro de 0 a 4294967295;
- `parts`: peças de `shared/appearance.ts`, com os estilos dos enums e as cores em `#rrggbb`. O cliente aplica as peças
  por cima de `appearanceFromSeed(seed, {look})`.

Regras:

- Quando um principal chega a uma sala que tem personagem, e o nome está livre, ele nasce com `name`, `look`, `seed`,
  `parts` e `custom: true`. Quem está saindo não conta, porque costuma ser a mesma sessão reaberta. Se o nome não
  estiver livre, vale o sorteio de sempre.
- O personagem tem dono (`owner`, o `sessionId` de quem o recebeu ou salvou por último; o `/clear` passa o dono para a
  sessão nova): uma sessão que não é a dona e já tem nome guardado mantém o dela, para que um reinício do Crew
  não troque identidades nem mude o personagem de uma sessão no meio dela.
- Os nomes escolhidos ficam reservados: o sorteio não os entrega, sem diferenciar maiúsculas. O `PUT` responde `409`
  para o nome de alguém presente (inclusive do demo) ou o de outra sala.
- O `/clear` mantém o personagem e não grava o nome escolhido como o nome sorteado da sessão nova.
- O `DELETE` apaga o personagem da sala, e o agente volta ao nome sorteado da sessão e à seed do id.
- Trava: a mesma do terminal (bind local e `Host` local). Sem ela, `403`. Subagente, demo ou agente desconhecido dão
  `404`.
- Personagem sem uso há 60 dias some, como os nomes.

## Codex

Fontes de agentes (`sources/source.ts`): `SourceSet` junta a do Claude Code (`ClaudeWatcher`) e, quando há pastas do
Codex, a do Codex (`sources/codex/`); o histórico idem (`HistorySet`). Agentes, contas, fontes e sessões do histórico
do Codex levam `provider: 'codex'` (ausente = Claude Code). Ids: `<conta>:<threadId>`, `sessionId` = threadId.

- **Contas** (`sources/codex/accounts.ts`): `CREW_CODEX_DIRS` (substitui) ou `CODEX_HOME` e `~/.codex*` com cara
  de Codex (`isCodexHome`: `thread-writer-locks/`, `archived_sessions/`, `config.toml`, `auth.json` ou
  `sessions/AAAA/`, sem `projects/`, que só o Claude Code cria). Uma pasta do Codex nunca vira conta do Claude Code.
  `auth.json` e `config.toml` nunca são lidos; o plano vem de `rate_limits.plan_type`.
- **Sessões abertas** (`sources/codex/files.ts`, `locks.ts`, `source-presence.ts`): `thread-writer-locks/<threadId>.lock`
  existindo há 3 s (os locks rápidos de manutenção ficam de fora). A trava é só **sondada**, nunca adquirida (se o
  Crew a segurasse quando o Codex retoma a thread, o Codex falharia): no Windows, ler 1 byte dá `EBUSY` = segura;
  no Linux, uma linha `FLOCK WRITE` do `/proc/locks` com o dispositivo:inode do arquivo (lido uma vez por ciclo); no
  macOS, no Docker, no Linux sem `/proc/locks` e numa pasta de travas noutro kernel ou na rede (9p do WSL2, NFS,
  CIFS/SMB, FUSE, virtiofs, vboxsf, pelo `statfs`), só a existência. Segura = aberta, sem prazo (um comando longo
  passa horas sem escrever); solta com sinal de vida nos últimos 60 s (o rollout cresceu ou chegou um hook: a sessão
  que caiu logo depois de escrever leva até ~65 s para sair) vale como a da existência; solta sem sinal ou sumida =
  principal encerrado depois de 5 s, subagente depois de 1,5 s (o que ainda não concluiu e não está ocioso espera
  120 s, porque volta com o mesmo id num `followup_task`). Só no modo da existência (e na solta com sinal de vida):
  lock e rollout parados há 12 h (pela última linha), sem evento de hook = lock de crash; sem a trava segura,
  `working` sem escrita nem hook por 30 min = `idle`, no principal e no subagente (uma linha nova do turno ainda
  aberto volta a `working`, ou a `waiting` com pergunta aberta). Lock sem rollout = sessão aberta e vazia: o lock não
  diz a pasta, então o principal só entra quando o rollout (criado no 1º prompt) ou um hook disser o cwd. Sem a pasta
  de locks: escrita no rollout nos últimos 30 min. Evento de hook segura a presença por 60 s. O mtime nunca decide a
  presença: só escolhe o que abrir.
- **Rollout** (`sources/codex/rollout.ts` e os `rollout-*.ts`, `reader.ts`): `sessions/AAAA/MM/DD/rollout-*-<threadId>.jsonl` (a pasta é a
  data de criação; sessão retomada continua no arquivo antigo; um thread revertido tem mais de um arquivo e vale o de
  última linha mais recente, com o mtime só desempatando) e `archived_sessions/`, lidos com `FileTail`. Ao abrir:
  a 1ª linha (`session_meta`) e `scanBackward`, do fim para o começo em blocos de 1 MB, até a fronteira de turno mais
  recente (um turno do Codex passa de vários MB, e uma janela fixa do fim mostraria "ocioso" no meio do trabalho;
  a leitura é síncrona, então tem teto de 8 MB, e uma linha acima de 8 MB é pulada como no tail); o tail continua de
  onde a varredura parou, e o começo anterior vai em segundo plano, em stream (números, título e linha do tempo
  longa; se a varredura bateu no teto sem achar a fronteira, o turno sai do começo). Formatos "paginated" (padrão) e "legacy"; `.zst` é ignorado com aviso. Status por
  `task_started`/`task_complete`/`turn_aborted`; atividades por `item_completed` (`CommandExecution` como o Bash,
  `FileChange`, `McpToolCall`, mensagens e raciocínio). Só o 1º `session_meta` vale, e num subagente com fork as
  linhas herdadas do pai (`ordinal < subagent_history_start_ordinal`) ficam de fora. Segredos mascarados antes de
  qualquer corte (`maskedCut`, em `shared/activity.ts`, o mesmo do lado do Claude: mascara até 16 KiB, cortando no
  último espaço, e só então trunca). Tokens sem somar o cache de novo (no Codex ele já está dentro da entrada); sem
  custo.
  - Comando (`command.ts`): o de dentro do invólucro do shell (`sh -lc`, `pwsh`/`powershell -Command`, `cmd /c`), com
    o `parsed_cmd` do `CommandExecution` quando vem; os eventos do GitHub saem desse comando.
  - Tratamento próprio: `request_user_input` sem output = esperando você, com o resumo das perguntas (o output ou o fim
    do turno encerram; com duas abertas, responder uma não tira a espera); `tools.update_plan` no JS do `exec` do code
    mode vira as tarefas (o literal é lido, nunca executado); `SubAgentActivity` do multiagente v2 conta o filho, e a
    tarefa do `spawn_agent` vira o título dele; extensões (`web.search`, `web::run`, `clock.sleep`, `image_gen`) viram
    atividades. Mensagem cifrada do multiagente (token Fernet, `gAAAAA…`, como no 0.160.1) nunca aparece: o título
    cai no `task_name`, a atividade vira "Delegando ao subagente <tarefa>" e o terminal mostra "(mensagem cifrada)"; do
    envelope "Message Type: …" do filho vale o `Payload` em claro ou o `Task name`. `CommandExecution` com código -1
    depois do fim do turno (comando encerrado pelo Codex) é ignorado.
  - Título do principal: o nome da thread no `session_index.jsonl` (o mesmo leitor do histórico, relido quando o tamanho
    muda), senão a primeira instrução.
  - Uso do plano por `token_count.rate_limits`: `windows` = os medidores que o plano tem, na ordem `primary`/
    `secondary`, um por duração, mais `fiveHour`/`sevenDay` para as janelas de 300 e 10080 min (formatos antigos
    valem; `primary` nulo com `rate_limit_reached_type` = `noQuota`), empurrado com `accounts.setUsage`. Conta sem
    sessão aberta relê os 8 rollouts mais recentes (inclusive os arquivados) a cada 60 s e fica com o uso de linha mais
    nova; o mtime só escolhe os arquivos a abrir.
  - Subagentes = threads com `source.subagent.thread_spawn.parent_thread_id`; um neto cujo pai já entregou fica ligado
    ao principal da árvore; threads internos (guardian, review, compact, memory) ficam de fora.
  - Comando que continua rodando depois do turno (`shells.ts`: "Process running with session ID N" no unified exec,
    "Script running with cell ID N" no code mode) deixa o agente em `shell` até o fim (`write_stdin`, `wait` ou o
    `CommandExecution` com `process_id`), no máximo 30 min depois do fim do turno do dono.
- **Terminal** (`sources/codex/terminal.ts`; o parser é escolhido por agente, `SourceSet.parserFor`): no paginated, a
  conversa sai dos `item_completed`, e dos `response_item` só as chamadas de ferramenta e as saídas: a chamada vira a
  entrada na hora (comando em andamento), e a saída e o `item_completed` do mesmo `call_id` completam a mesma entrada
  (o primeiro que chega vence).
- **Histórico** (`sources/codex/history.ts`): abre os rollouts pela pasta do dia ou pelo UUIDv7 do nome dentro da
  janela, pelo tamanho diferente do da listagem anterior (conversa antiga retomada) ou pela thread aberta no
  escritório; o mtime só faz abrir, nunca decide quem entra. A 1ª linha classifica (subagentes e threads internos
  ficam de fora) antes do corte em 150, que vale só para as principais; entra quem teve atividade nos últimos 7 dias,
  pelo `timestamp` das linhas do fim (cache pelo tamanho). Título: o nome da thread no `session_index.jsonl` (a última
  linha de cada id vence), senão a primeira instrução.
- **Eventos dos hooks** (`POST /api/codex/events`, `codex/http.ts`; o hook é `mod/crew-codex/hook.mjs`): só com
  `Host` local e a guarda `verifyHookCall`: pelo loopback vale; no Docker, onde o hook chega pela porta publicada com
  o endereço do gateway, só com o nonce (`x-crew-nonce`, até 60 s, uma vez só) e a prova HMAC da chave local do
  hook (`x-crew-proof`); fora do Docker, conexão de fora do loopback = 403, com ou sem prova. Com uma prova válida,
  a resposta leva a prova do servidor para o mesmo nonce. Vão para `CodexLive.applyHookEvent` da fonte: casam por
  conta (pela pasta `codexHome`) e `agent_id ?? session_id` (no Codex, `session_id` é o thread RAIZ). SessionStart faz
  o agente aparecer, UserPromptSubmit/PreToolUse = trabalhando (com a atividade de agora), PermissionRequest =
  esperando ("aprovar um comando"), Stop = ocioso, SessionEnd fecha.
- **Chave do hook** (`codex/key.ts`): 32 bytes em `~/.crew/codex-hook.key`, fora do `CODEX_HOME`. Fora do Docker o
  servidor a cria se faltar (com o Codex no escritório); no Docker, o `docker:up` a cria no host e a monta somente
  leitura em `/keys/codex-hook.key` (`CREW_CODEX_HOOK_KEY`). Um arquivo com outro tamanho nunca é sobrescrito.
  Modo 0600, aplicado também a uma chave que já existe (uma 0644 antiga é corrigida). No Docker Engine em Linux, com o
  uid do host diferente do `node` do container (1000), o `docker:up` a deixa em 0640 e põe o grupo dela no container
  (`group_add`): sem isso, o `node` não lê a chave e todo evento do hook leva 403. Só com um grupo privado (nenhum outro
  membro em `/etc/group` nem outro usuário com ele como primário em `/etc/passwd`); senão a chave fica 0600 e o
  `docker:up` avisa.
  Limite da prova do servidor: ela amarra só o nonce (não o status nem o corpo da resposta), então não protege contra
  um impostor na porta que repasse a chamada do hook a uma segunda instância do Crew com a mesma chave (dev ou
  teste com o mesmo `HOME`).
- **Aprovar pelo hook** (`permissions/*`, `permissions/codex.ts`): o mesmo `POST /api/permissions` com
  `provider: 'codex'`, `account` e `codexHome`; sem sugestões, sem perguntas, sem a busca no transcript; `interrupt` ou
  `suggestion` num pedido do Codex = 400. O registro e a espera de um pedido do Codex passam pela mesma guarda
  `verifyHookCall` (as do hook do Claude nunca), e o hook só aceita uma decisão que venha com a prova do servidor. Ele
  espera até `permissionTimeoutS` de `~/.crew/codex-hook.json` (padrão 25 s) e imprime só `allow` ou `deny`
  (+`message`). O Codex só mostra a aprovação no terminal depois que o hook termina. Passado o prazo do pedido
  (`expiresAt`), o cartão desliga os botões e uma decisão num pedido do Codex dá 404, sem gravar "Aprovado no
  Crew".
- **Canal paralelo** (`sources/codex/appserver/`: `ws.ts`, `rpc.ts`, `client.ts`, `service.ts`): para o `codex` no
  terminal ligado ao daemon do app-server. Por conta, pré-filtro pela pasta `<CODEX_HOME>/app-server-control/` (o
  socket AF_UNIX não aparece para o Node no Windows; a pasta sim), confirmação por `codex app-server daemon version`
  (código 0) e só então o `codex app-server proxy` (bytes entre o stdio e o socket), sem shell, com o `CODEX_HOME` da
  conta no ambiente; nunca inicia nem configura o daemon, nada é escrito no `CODEX_HOME`. Sobre ele, WebSocket e
  JSON-RPC: assina só as threads que o daemon já tem carregadas (`thread/loaded/list` na descoberta e `thread/started`
  das que outro cliente carrega; o `thread/resume` é sem overrides e nunca vai a uma thread descarregada, porque faria
  o daemon carregá-la) e repassa os pedidos de aprovação de comando e de arquivo ao registro (`registerParallel`, modo
  `'parallel'`; um pedido de rede, com `networkApprovalContext`, e um `kind: "writeStdin"` nunca viram cartão e ficam
  só no terminal, e `kind` ausente vale `"command"`): sem prazo, sem página aberta, com as `decisions` que o Codex
  oferece (ausentes = as quatro; sem `accept`, `acceptForSession` nem `decline`, como só `cancel` = nenhum cartão,
  vale o terminal, com uma linha no log; o escritório nunca manda `cancel`); o comando do cartão é o de dentro do
  invólucro do shell
  (`unwrapCommand`); vale a 1ª resposta, do escritório ou do terminal, e o `serverRequest/resolved` fecha o cartão. A
  decisão do escritório vai ao app-server (503 com o canal fora); recusar não leva motivo; "nesta sessão" =
  `acceptForSession`. Numa thread assinada, o hook recebe `{skip: 'parallel'}`. Assinada, a thread fica carregada no
  daemon com a trava de escritor presa, então a fonte avisa o turno de cada uma (`onTurn` → `setTurnOpen`): 60 s
  depois de o turno fechar (`UNSUBSCRIBE_AFTER_MS`) o serviço a desassina (`thread/unsubscribe`; os cartões dela
  fecham e os pedidos novos voltam ao hook) e a assina de novo quando um turno abre, se ela ainda estiver carregada.
  Com o turno aberto e nenhum evento da thread (notificação ou pedido do app-server, turno reaberto) por 30 min
  (`STALE_RELEASE_MS`: o TUI fechou no meio do turno, por exemplo esperando uma aprovação), também a desassina e avisa
  no log; a presença não serve de sinal, porque a assinatura mantém a trava presa. O prazo não distingue o TUI fechado
  do usuário longe: com o TUI aberto, um cartão sem resposta por 30 min fecha (a aprovação fica no terminal) e um
  comando longo sem eventos também passa do prazo; o resto do turno vai pelo hook, e a thread volta ao canal no
  próximo turno ou numa reconexão (que recomeça a contagem). No boot, e quando outro cliente carrega de novo uma
  thread de turno fechado (`thread/started`), ela é assinada de novo e solta 60 s depois; uma reconexão ao mesmo
  daemon não reassina a que já passou dos 60 s. O daemon só descarrega a thread depois de ela ficar ociosa e sem
  inscritos, num prazo do próprio Codex (`thread_unload_delay_secs`: cerca de 1 a 2 min no teste com o 0.160.1; o
  código do Codex prevê até 30 min), e é aí que a trava some e o TUI fechado sai do escritório: no pior caso, 60 s
  mais o prazo do Codex, contados de novo a cada reinício do Crew ou nova carga da thread.
  Sem daemon, confere de novo a cada 30 s; um `thread/loaded/list` que falha com a conexão de pé avisa uma vez e lista
  de novo em 30 s; um `thread/resume` com erro avisa uma vez por conta e thread e é tentado de novo a cada 30 s. A
  conexão que não fica pronta em 15 s (`HANDSHAKE_TIMEOUT_MS`) cai, e ela ou um handshake/`initialize` recusado deixa
  "não ficou pronto" no log. Pronta, um batimento (`thread/loaded/list` com `{limit: 1}`, só leitura) a cada 15 s
  (`HEARTBEAT_MS`) sem resposta em 10 s (`HEARTBEAT_TIMEOUT_MS`) derruba a conexão ("caiu (o daemon não responde)") e
  encerra o proxy filho: um daemon travado por mais que o prazo conta como morto. Na queda, os cartões daquela conexão
  fecham, a thread volta ao hook e a reconexão espera de 1 a 30 s. Liga só fora do Docker (o container não alcança o
  socket do host), com a trava do terminal e o Codex ligado; `CREW_CODEX_APPSERVER` com valor falso desliga.
  Binário: `CREW_CODEX_BIN` ou o `codex` do PATH, o mesmo das mensagens (no Windows, só um `codex.exe`: com o Codex
  instalado só pelo npm, que põe no PATH só os atalhos `codex.cmd`/`codex.ps1`, aponte `CREW_CODEX_BIN` para o
  executável nativo).
- **Mensagens** (`messages/*`, `messages/codex.ts`): para agentes do Codex, `codex queue --thread=<id> --message=<texto>`
  com `CODEX_HOME` = pasta da conta (no host). Fora do Docker o servidor roda o comando (`CREW_CODEX_BIN` ou `codex`
  do PATH); no Docker, o auxiliar do host (`npm run codex:bridge`) busca em `POST /api/codex/bridge/poll` e confirma em
  `/ack` (mesma trava das mensagens). `canMessage` = há entregador (binário achado, ou auxiliar visto há até 10 s).
  Retorno 0 = entrou na fila da sessão (`delivered`); o Codex consome a fila a cada ~10 s, quando a sessão fica ociosa.

## OpenCode

Ligado só com `CREW_OPENCODE_URL`. A fonte (`sources/opencode/`, `provider: 'opencode'`) é só leitura: `GET /api/info`, `/api/session`, `/api/session/active`, `/api/session/:id` e o SSE `GET /api/event`, com basic auth `opencode:<senha>` quando há senha (`CREW_OPENCODE_PASSWORD_FILE` vence `CREW_OPENCODE_PASSWORD`). Nada é escrito no servidor.

- **Boot**: `beginBoot`/`endBoot` em volta de `/api/session/active` e das sessões recentes (as mais novas primeiro; paradas há mais de 30 min ficam de fora). Sessão rodando que não veio na lista é buscada pelo id.
- **Ao vivo**: o SSE alimenta `session.created`/`deleted`/`renamed`, `session.execution.*`, `session.step.*` (tokens), `session.tool.*` e `session.text.ended`. Evento de sessão desconhecida dispara `GET /api/session/:id`.
- **Sessões** viram agentes principais na sala do `location.directory`. `parentID` (ou `metadata.ocgo.thread`) faz o subagente sair do principal; se `thread` for o id de uma sessão do Claude Code que já está no escritório, o subagente fica sob ela (decidido na entrada). Subagente que termina manda o 📦.
- **Queda**: a primeira falha avisa uma vez; os agentes saem depois de 15 s sem servidor e voltam com ele. A espera de reconexão cresce de 1 s a 30 s; stream mudo por 120 s conta como queda.
- `transcriptPathOf` é `undefined` (não há transcrição no disco). O terminal fica para a próxima etapa.

## Variáveis de ambiente

| Variável | Padrão | Uso |
| --- | --- | --- |
| `CREW_PORT` | `4747` | porta HTTP |
| `CREW_HOST` | `127.0.0.1` | interface (o Docker usa `0.0.0.0`); fora do loopback, o terminal (e as permissões e mensagens) fica desligado |
| `CREW_BIND` | — (Compose: `127.0.0.1`) | só Docker: interface do host onde a porta é publicada, repassada ao container; só loopback liga o terminal |
| `CREW_TERMINAL` | — | `0` desliga o terminal, as permissões e as mensagens pelo escritório (não liga com a porta exposta) |
| `CREW_CODEX` | ligado | `0` desliga a fonte do Codex |
| `CREW_CODEX_DIRS` | — | pastas do Codex separadas por vírgula; substitui a detecção (`CODEX_HOME` e `~/.codex*`) |
| `CREW_CODEX_BIN` | `codex` do PATH | binário do Codex para o `codex queue` (modo Node e `npm run codex:bridge`) |
| `CREW_OPENCODE_URL` | — | origem do `opencode serve` (por exemplo `http://127.0.0.1:4096`); sem ela o OpenCode fica desligado. Só a origem: sem usuário, caminho nem parâmetros |
| `CREW_OPENCODE_PASSWORD_FILE` | — | arquivo com a senha do servidor (basic auth, usuário `opencode`); vence `CREW_OPENCODE_PASSWORD` |
| `CREW_OPENCODE_PASSWORD` | — | senha do servidor, quando não há arquivo |
| `CREW_CODEX_BIN` | `codex` do PATH (no Windows, `codex.exe`) | binário do Codex para o `codex queue` (modo Node e `npm run codex:bridge`) e para o canal paralelo (`codex app-server daemon version` e `proxy`) |
| `CREW_CODEX_APPSERVER` | ligado | canal paralelo de aprovação do Codex; qualquer valor não vazio que não seja `1`, `true`, `yes`, `sim` ou `on` desliga (vazio vale como ausente). Desligado também no Docker, sem a trava do terminal ou com `CREW_CODEX=0` |
| `CREW_CODEX_HOOK_KEY` | — (Docker: `/keys/codex-hook.key`) | só Docker: caminho da chave do hook do Codex montada pelo `docker:up` (precisa terminar em `codex-hook.key`); fora do Docker vale `~/.crew/codex-hook.key`, criada se faltar |
| `CREW_MENSAGENS` | ligado (com o terminal) | `0`, `false`, `off` ou `no` desligam só as mensagens pelo escritório |
| `CREW_CLAUDE_DIRS` | — | config dirs separados por vírgula; substitui a detecção (`~/.claude*` com `projects/` ou `sessions/` + `CLAUDE_CONFIG_DIR`) |
| `CREW_DATA_DIR` | `<repo>/data/app` (Docker: `/data`) | pasta de arquivos do Crew: hoje só a marca customizada (`brand/logo.png`, `brand/signage.png`) e, no primeiro boot depois de atualizar, os JSON de versões anteriores (`names.json`, `rooms.json`, `stats/`, `timeline/`), que são importados para o banco e renomeados para `.imported`. Fora do Docker, o `~/.crew` (onde essas versões gravavam) também é lido na importação. O resto (nomes, estatísticas, linha do tempo) fica no Postgres |
| `CREW_DATABASE_URL` | `postgres://crew:crew@127.0.0.1:5432/crew` | Postgres 19 onde ficam nomes, personagens, salas, contas e engines; o servidor não sobe sem ele e aplica as migrações no boot. Um `names.json` ou `rooms.json` antigo na `CREW_DATA_DIR` é importado uma vez e renomeado para `.imported` |
| `CREW_S3_ENDPOINT`, `CREW_S3_ACCESS_KEY`, `CREW_S3_SECRET_KEY` | — (Docker: o Garage do compose) | armazenamento de arquivos com API S3 (a marca e o ícone das engines); os três juntos ligam, sem eles o recurso fica desligado (veja "Arquivos") |
| `CREW_S3_BUCKET`, `CREW_S3_REGION` | `crew`, `garage` | bucket e região do armazenamento de arquivos |
| `CREW_S3_RPC_SECRET` | valor padrão no `compose.yml` | só Docker: segredo do RPC do Garage (64 hex); troque no `.env` quando algo mais alcançar o Garage |
| `CREW_TIMELINE` | ligado | `0` desliga a gravação da linha do tempo do timelapse |
| `CREW_LANG` | idioma do sistema (`LC_ALL`/`LANG`/Intl) | idioma dos textos montados pelo servidor: `pt-BR` ou `fr` (shared/i18n.ts) |
| `CREW_DEMO` | desligado | `1` liga o modo demonstração ao iniciar |
| `CREW_IN_DOCKER` | auto (`/.dockerenv`) | `1` = não confere PIDs (são do host) |
| `CREW_ACCOUNTS` | — | JSON com metadados das contas vindos do host (Docker): `[{id, configDir, mountDir, short, name, email, organization, plan, color, cachedUsage}]`, casados por `id`, `mountDir` ou `configDir` |
| `CREW_USAGE_DIR` | `~/.crew/usage` (Docker: `/usage`) | pasta do uso capturado pelo mod do Claude Code, relida a cada 5 s |
| `CREW_ALLOWED_HOSTS` | — | nomes extras aceitos no `Host`/`Origin` (vírgula); `localhost`, `*.localhost` e IPs sempre valem |

No hook de permissão (ambiente do Claude Code; os argumentos `--port`/`--timeout` gravados pelo instalador têm
preferência): `CREW_PORT` (porta do Crew, padrão `4747`), `CREW_PERMISSION_TIMEOUT` (segundos de espera
pela resposta no Crew, padrão `300`, entre 5 e 1800) e `CREW_HOOK_DEBUG=1` (conta no stderr o que fez).

## Uso do plano (5h e semanal)

Duas fontes, ambas arquivos locais (nada de credenciais nem chamadas de rede); vale a de números mais recentes
(`fetchedAt`):

- `statusline` (**recomendada**, `accounts/statusline.ts`): no Claude Code 2.1.287+ o mod do Crew recebe o uso do
  plano (`rate_limits`: `five_hour`/`seven_day`, `used_percentage` e `resets_at`) e grava só esses números em
  `~/.crew/usage/<conta>.json` (casado com a conta pelo `configDir`; senão pelo `accountId`);
- `cache`: o `cachedUsageUtilization` que o próprio Claude Code grava ao rodar `/usage`, relido a cada 60 s.

Sem nenhuma das duas, a conta fica `disabled` ("sem dados de uso"). Números com mais de 30 min aparecem como
`stale`. Uma janela cujo reinício já passou desde a coleta é omitida (a interface mostra "—") até chegarem
números novos — nunca um 0% inventado.

## Mod do Claude Code

O repositório é também um marketplace de plugins do Claude Code (`.claude-plugin/marketplace.json`, detalhes em
[`mod/README.md`](../mod/README.md)). Do lado do servidor, o mod `crew` usa duas coisas:

- **o arquivo de uso:** em cada `session.start` e `session.measure` ele grava `<CREW_USAGE_DIR>/<conta>.json`
  no formato do tap (`{accountId, configDir, fetchedAt, five_hour, seven_day}`, `resets_at` em segundos, a partir de
  `$.session.usage().rateLimits`) mais `source: "mod"`, que o leitor ignora: para o servidor continua sendo a fonte
  `statusline`. O mod escreve com `$.fs.write`, que não é atômico; por isso `StatuslineUsageReader` ignora uma
  leitura vazia ou pela metade, fica com o último registro bom daquele arquivo e o relê no ciclo seguinte;
- **`GET /api/mod/summary`** (`modSummary` em `http/app.ts`), perguntado a cada 5 s por sessão que desenha (30 s com
  o Crew fora do ar) e pelo comando `/crew`: só contagens e quem espera, montado do snapshot atual. Ficam de
  fora os agentes do demo (que vivem só no snapshot, não no `Office`), quem já encerrou ou entregou e, com
  `?session=` (e `?account=`, se vier), a sessão de quem pergunta: o principal com esse `sessionId` e os subagentes
  dela (o `sessionId` deles é o da sessão que os disparou; por garantia, também quem tem um ancestral dela).
  `answerable` = há pedido de permissão para responder pelo escritório (`AgentInfo.permission`). Sem parâmetros,
  nada é excluído (é o que o `/crew` usa, para os números baterem com a tela). Só `GET`/`HEAD` (senão 405).

## Estrutura

- `config.ts`, `log.ts`, `index.ts` — configuração, logs curtos (nunca conteúdo de conversas) e entrada.
- `accounts/` — detecção de contas (`detect.ts`), uso (`usage.ts`), arquivos do mod (`statusline.ts`), serviço (`service.ts`).
- `sources/` — registro de sessões, leitura incremental (`tail.ts`), parser de transcripts (atividades em `transcript.ts`; conversa do terminal em `terminal.ts`; eventos do GitHub em `github.ts`), subagentes, o histórico de sessões (`history.ts`) e o orquestrador (`watcher.ts`).
- `sources/codex/` — fonte do Codex: contas (`accounts.ts`), arquivos (`files.ts`), sondagem das travas (`locks.ts`), varredura reversa (`reader.ts`), parser do rollout (`rollout.ts`, com a máscara em `rollout-mask.ts`, `session_meta` e uso em `rollout-meta.ts`, estado e helpers de texto em `rollout-state.ts`, descrição das ferramentas em `rollout-tools.ts` e leitura de valores em `rollout-util.ts`), comando de dentro do shell (`command.ts`), comandos em segundo plano (`shells.ts`), terminal (`terminal.ts`), histórico (`history.ts`), a fonte (`source.ts`, com tipos em `source-types.ts`, presença em `source-presence.ts`, eventos dos hooks em `source-hooks.ts`, uso do plano em `source-usage.ts`, jobs de shell em `source-shells.ts`, árvore de subagentes em `source-tree.ts`, começo do rollout em `source-scan.ts` e o fs.watch em `source-watch.ts`) e o canal paralelo (`appserver/`: WebSocket em `ws.ts`, JSON-RPC em `rpc.ts`, cliente do app-server em `client.ts` e o serviço por conta em `service.ts`).
- `codex/` — eventos dos hooks do Codex e a guarda deles (`http.ts`) e a chave local do hook (`key.ts`).
- `model/` — escritório (`office.ts`), salas/slots (`rooms.ts`), nomes persistidos (`names.ts`).
- `http/` — proteções de borda (`guard.ts`), rotas (`app.ts`), SSE (`sse.ts`), terminal (`terminal.ts`) e o histórico dele (`sessions.ts`), timelapse (`timeline.ts`), Meu dia (`stats.ts`), estáticos (`static.ts`).
- `history/` — gravador da linha do tempo do timelapse (`timeline.ts`) e as estatísticas do Meu dia: amostragem, persistência e retenção (`daystats.ts`; o acumulador puro fica em `shared/daystats.ts`).
- `permissions/` — responder pelo escritório (permissões e perguntas): registro dos pedidos (`registry.ts`, com a validação e as regras de decisão em `registry-parse.ts`), rotas (`http.ts`) e a busca da chamada no transcript (`transcript.ts`).
- `messages/` — mensagens pelo escritório: fila, presença das sessões e prazos (`registry.ts`) e rotas (`http.ts`).

Testes: `npx vitest run server shared` (fixtures sintéticas em `server/test/fixtures.ts`; os scripts do host —
hook de permissão (rodado como processo contra um servidor de teste) e instaladores — são testados em `server/test/` com HOME e config dirs falsos).
