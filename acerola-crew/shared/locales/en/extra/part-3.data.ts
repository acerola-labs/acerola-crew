// English translations (later additions (deliveries, dictation, spawn, remote access, Crew World), part 3 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of later additions (deliveries, dictation, spawn, remote access, Crew World) (part 3 of 4), keyed by the original PT text. */
export const EN_EXTRA_3: Readonly<Record<string, string>> = {
  'Codex: não consegui ler nem criar {0} (precisa ter 32 bytes; apague para recriar); as chamadas do hook do Codex só valem pelo loopback.':
    "Codex: couldn't read or create {0} (it must be 32 bytes; delete it to recreate); Codex hook calls only count over loopback.",
  'pedidos do hook do Codex só são aceitos pelo próprio computador (no Docker, com a prova da chave do hook)':
    'Codex hook requests are only accepted from this computer (in Docker, with the hook key proof)',
  'sugestão de regra desconhecida (ou "nesta sessão") para este pedido': 'unknown rule suggestion (or "for this session") for this request',
  'o Codex não aceita esta resposta pelo Crew (interromper, "sempre permitir" ou uma decisão que o pedido não oferece): aprove, recuse ou responda no terminal':
    'Codex doesn\'t accept this answer through Crew (interrupt, "always allow", or a decision the request doesn\'t offer): approve, deny, or answer in the terminal',
  'o canal com o Codex não está disponível agora: responda no terminal':
    "the channel to Codex isn't available right now: answer in the terminal",
  'Pedidos de permissão: resultado de decisão sem tratamento na rota ({0}).':
    'Permission requests: unhandled decision result on the route ({0}).',
  'Recusado no Crew (e interrompido)': 'Denied in Crew (and interrupted)',
  'Pedidos de permissão: o canal paralelo falhou ao repassar a decisão ({0}).':
    'Permission requests: the parallel channel failed to forward the decision ({0}).',
  'Terminal {0}: o Claude Code é o processo {1} (aberto por um intermediário).':
    'Terminal {0}: Claude Code is process {1} (opened by an intermediary).',
  'fechada pelo Crew': 'closed by Crew',
  'falha ao tratar mensagem do app-server ({0})': 'failed to handle an app-server message ({0})',
  'initialize recusado ({0})': 'initialize refused ({0})',
  'sem conexão com o app-server': 'no connection to the app-server',
  'pede para escrever em {0}': 'asks to write to {0}',
  'conexão encerrada: {0}': 'connection closed: {0}',
  'sem resposta para {0} em {1} ms': 'no reply for {0} in {1} ms',
  'erro do app-server': 'app-server error',
  'Codex: sem o binário do Codex (codex no PATH ou CREW_CODEX_BIN): os pedidos do codex no terminal ficam só com o hook.':
    'Codex: no Codex binary (codex in PATH or CREW_CODEX_BIN): requests from codex in the terminal stay with the hook only.',
  'a conta saiu da lista': 'the account left the list',
  'Codex: falha no relógio do canal paralelo ({0}).': 'Codex: parallel channel clock failed ({0}).',
  'Codex ({0}): não consegui abrir o proxy do app-server ({1}).': "Codex ({0}): couldn't open the app-server proxy ({1}).",
  'sem handshake em {0} s': 'no handshake in {0} s',
  'o proxy do app-server saiu': 'the app-server proxy exited',
  'Codex ({0}): ligado ao daemon do app-server; os pedidos de aprovação do codex no terminal também podem ser respondidos pelo escritório.':
    'Codex ({0}): connected to the app-server daemon; approval requests from codex in the terminal can also be answered from the office.',
  'Codex ({0}): uma thread assinada ficou {1} min com o turno aberto e sem nenhum evento (o terminal fechou?); o Crew a soltou, e os pedidos dela voltam ao hook ({2}).':
    'Codex ({0}): a subscribed thread stayed {1} min with the turn open and no events (did the terminal close?); Crew released it, and its requests go back to the hook ({2}).',
  'Codex ({0}): o thread/loaded/list falhou ({1}); tento de novo em {2} s. Até lá, só as threads que começarem agora entram no canal paralelo.':
    'Codex ({0}): thread/loaded/list failed ({1}); trying again in {2} s. Until then, only threads that start now join the parallel channel.',
  'Codex: falha no canal paralelo ({0}).': 'Codex: parallel channel failed ({0}).',
  'Codex ({0}): o thread/resume de uma thread falhou ({1}); os pedidos dela seguem com o hook e tento de novo a cada {2} s.':
    'Codex ({0}): thread/resume for a thread failed ({1}); its requests stay with the hook and I try again every {2} s.',
  'Codex ({0}): pedido de aprovação sem nenhuma decisão que o escritório saiba dar (aprovar, aprovar nesta sessão ou recusar); fica só com o terminal.':
    'Codex ({0}): approval request with no decision the office knows how to give (approve, approve for this session, or deny); it stays in the terminal only.',
  'frame WebSocket grande demais ({0} bytes)': 'WebSocket frame too large ({0} bytes)',
  'handshake recusado: {0}': 'handshake refused: {0}',
  'handshake com Sec-WebSocket-Accept errado': 'handshake with the wrong Sec-WebSocket-Accept',
  'handshake sem Sec-WebSocket-Accept': 'handshake without Sec-WebSocket-Accept',
  'resposta do handshake grande demais': 'handshake response too large',
  'o proxy do app-server fechou a saída': 'the app-server proxy closed the output',
  'o app-server fechou a conexão ({0}: {1})': 'the app-server closed the connection ({0}: {1})',
  'o app-server fechou a conexão ({0})': 'the app-server closed the connection ({0})',
  'frame de dados no meio de uma mensagem fragmentada': 'data frame in the middle of a fragmented message',
  'continuação sem mensagem começada': 'continuation without a started message',
  'mensagem WebSocket grande demais': 'WebSocket message too large',
  'opcode WebSocket desconhecido ({0})': 'unknown WebSocket opcode ({0})',
  'Histórico do Codex: session_index.jsonl ilegível ({0}).': 'Codex history: session_index.jsonl unreadable ({0}).',
  'Codex: session_index.jsonl ilegível ({0}); o título fica na primeira instrução.':
    'Codex: session_index.jsonl unreadable ({0}); the title stays on the first instruction.',
  'Esperando um pouco': 'Waiting a bit',
  'Mensagem para o agente principal': 'Message for the main agent',
  'Mensagem para o agente pai': 'Message for the parent agent',
  'Mensagem entre agentes': 'Message between agents',
  'Delegando ao subagente {0}': 'Delegating to subagent {0}',
  'Esperando você responder': 'Waiting for you to answer',
  'Gerando imagem': 'Generating an image',
  'Rodando script': 'Running a script',
  'Codex: o aviso de turno ao canal paralelo falhou ({0}).': 'Codex: the turn notice to the parallel channel failed ({0}).',
  '(mensagem cifrada)': '(encrypted message)',
  'sessão {0}': 'session {0}',
  '1 caractere': '1 character',
  '{0} caracteres': '{0} characters',
  'mensagem cifrada': 'encrypted message',
  'Uso: npm run codex:<install|uninstall|status> [-- opções]\n\n  install     acrescenta os hooks do Crew no hooks.json de cada pasta do Codex (faz backup antes)\n  uninstall   tira os hooks do Crew de cada pasta (os outros hooks ficam)\n  status      mostra se os hooks estão lá e se o Crew está respondendo\n\nOpções:\n  --dry-run        mostra o que mudaria, sem gravar nada\n  --conta <id>     só a pasta desta conta (o nome da pasta, ex.: .codex)\n  --port <n>       porta do Crew (padrão: CREW_PORT ou {0})\n  --espera <s>     quanto o Codex espera sua resposta no Crew antes de pedir a aprovação no terminal\n                   (padrão: {1} s; entre {2} e {3})\n  --node <caminho> o Node {4}+ que roda os hooks (padrão: o `node` que o Codex acha, se for {5}+: o do shell\n                   de login no macOS/Linux, o do PATH no Windows; senão o primeiro {6}+ entre /opt/homebrew/bin,\n                   /usr/local/bin e o deste comando; no Windows, o deste comando, na forma do PowerShell)\n  -h, --help       mostra esta ajuda\n\nPastas: CREW_CODEX_DIRS (lista separada por vírgula) ou CODEX_HOME e as pastas ~/.codex* do Codex.\nDepois de instalar, abra o Codex e aprove os hooks do Crew em /hooks.':
    "Usage: npm run codex:<install|uninstall|status> [-- options]\n\n  install     adds Crew's hooks to hooks.json in each Codex folder (backs up first)\n  uninstall   removes Crew's hooks from each folder (other hooks stay)\n  status      shows whether the hooks are there and whether Crew is responding\n\nOptions:\n  --dry-run        shows what would change, without writing anything\n  --conta <id>     only this account's folder (the folder name, e.g. .codex)\n  --port <n>       Crew port (default: CREW_PORT or {0})\n  --espera <s>     how long Codex waits for your answer in Crew before asking for approval in the terminal\n                   (default: {1} s; between {2} and {3})\n  --node <path>    the Node {4}+ that runs the hooks (default: the `node` Codex finds, if it is {5}+: the login\n                   shell's on macOS/Linux, PATH's on Windows; otherwise the first {6}+ among /opt/homebrew/bin,\n                   /usr/local/bin and this command's; on Windows, this command's, as \"<node>\" \"<hook>\" without &)\n  -h, --help       shows this help\n\nFolders: CREW_CODEX_DIRS (comma-separated list) or CODEX_HOME and Codex's ~/.codex* folders.\nAfter installing, open Codex and approve Crew's hooks in /hooks.",
  'cópias repetidas tiradas em {0}': 'duplicate copies removed in {0}',
  'mais de uma cópia do hook do Crew em {0} (ele roda uma vez por cópia).':
    'more than one copy of the Crew hook in {0} (it runs once per copy).',
  '    Tirar a repetida mudaria a posição do hook de outro app nesse evento (e o Codex pediria para aprová-lo de novo':
    "    Removing the duplicate would change another app's hook position for that event (and Codex would ask you to approve it again",
  '    em /hooks), por isso ela fica; se quiser, tire-a à mão no hooks.json.':
    '    in /hooks), so it stays; if you want, remove it by hand in hooks.json.',
  'O `node` do PATH (o que o Codex roda nos hooks, pelo PowerShell ou pelo cmd)':
    'The `node` on PATH (the one Codex runs in the hooks, through PowerShell or cmd)',
  'O shell de login (onde o Codex roda os hooks)': 'The login shell (where Codex runs the hooks)',
  'é o Node {0}': 'is Node {0}',
  'não existe ou não respondeu': "doesn't exist or didn't answer",
  'tem {0}': 'has {0}',
  '! {0} {1}; o hook precisa do {2}+. No Windows o comando continua node "<hook>" (o & "<node>" não roda no cmd). Ponha um Node {3}+ no PATH e rode de novo. Enquanto isso, o hook vai usar {4} ({5}).':
    '! {0} {1}; the hook needs {2}+. On Windows the command stays node "<hook>" (the & "<node>" form doesn\'t run in cmd). Put a Node {3}+ on PATH and run again. Meanwhile the hook will use {4} ({5}).',
  'i {0} {1}; o hook precisa do {2}+ e vai usar {3} ({4}).': 'i {0} {1}; the hook needs {2}+ and will use {3} ({4}).',
  '! {0} {1} e não achei um Node {2}+: os hooks podem falhar. Use --node <caminho de um Node {3}+>.':
    "! {0} {1} and I didn't find a Node {2}+: the hooks may fail. Use --node <path to a Node {3}+>.",
  'i --node no Windows: o comando fica "<node>" "<hook>", sem &. O PowerShell não roda um caminho entre aspas no começo; para node "<hook>", ponha um Node {0}+ no PATH.':
    'i --node on Windows: the command is "<node>" "<hook>", without &. PowerShell doesn\'t run a quoted path at the start; for node "<hook>", put a Node {0}+ on PATH.',
  ' tem $, crase ou %: no Windows, o PowerShell e o cmd trocam esses caracteres dentro das aspas e o hook falharia sem aviso.':
    ' has $, a backtick or %: on Windows, PowerShell and cmd expand those characters inside quotes and the hook would fail without warning.',
  '{0} O caminho do hook ({1}){2} Ponha o Crew numa pasta sem eles e rode de novo.':
    '{0} The hook path ({1}){2} Put Crew in a folder without them and run again.',
  '{0} O caminho do Node ({1}){2} Use um Node {3}+ numa pasta sem eles (--node <caminho>).':
    '{0} The Node path ({1}){2} Use a Node {3}+ in a folder without them (--node <path>).',
  '✗ Instalação recusada: nada foi gravado.': '✗ Install refused: nothing was written.',
  '! {0}: mais de uma cópia do hook do Crew em {1}; rode npm run codex:install para tirar as repetidas':
    '! {0}: more than one copy of the Crew hook in {1}; run npm run codex:install to remove the duplicates',
  'O comando dos hooks mudou (antes: {0}; agora: {1}): o Codex trata hook com':
    "The hooks' command changed (before: {0}; now: {1}): Codex treats a hook with a",
  'comando novo como alterado e só volta a rodá-lo depois que você aprovar de novo em /hooks.':
    'new command as changed and only runs it again after you approve it once more in /hooks.',
  '(Hooks novos ou alterados, a aprovar em /hooks: {0}.)': '(New or changed hooks, to approve in /hooks: {0}.)',

  'Crew v{0}. Clique para ver detalhes.': 'Crew v{0}. Click for details.',
  'ligado (precisa do mod: npm run mod:install)': 'on (needs the mod: npm run mod:install)',
  ' (esta pasta: {0}; npm run mod:install atualiza)': ' (this folder: {0}; npm run mod:install updates it)',
  'Atualize o Claude Code (claude update) e rode de novo.': 'Update Claude Code (claude update) and run it again.',
  'Uso: npm run mod:<install|uninstall|status> [-- opções]\n\n  install     instala o mod do Crew no Claude Code de cada conta (marketplace desta pasta + plugins)\n  uninstall   tira os plugins e o marketplace do Crew de cada conta\n  status      mostra, por conta, o marketplace, os plugins (e versões)\n\nOpções:\n  --sem-permissoes   não instala o plugin de responder permissões pelo escritório\n  --sem-mensagens    não instala o plugin de mandar mensagens pelo escritório (um já instalado continua)\n  --conta <pasta>    só esta conta (ex.: --conta ~/.claude-conta2); pode repetir\n  --dry-run          mostra o que faria, sem instalar nem gravar nada\n  --claude <cmd>     comando do Claude Code (padrão: claude, do PATH)\n  -h, --help         mostra esta ajuda\n\nPrecisa do Claude Code {0} ou mais novo.\n\nContas: as mesmas do servidor (~/.claude* com projects/ ou sessions/, CLAUDE_CONFIG_DIR ou\nCREW_CLAUDE_DIRS). Uso capturado em CREW_USAGE_DIR (padrão ~/.crew/usage).':
    "Usage: npm run mod:<install|uninstall|status> [-- options]\n\n  install     installs the Crew mod in each account's Claude Code (this folder's marketplace + plugins)\n  uninstall   removes Crew's plugins and marketplace from each account\n  status      shows, per account, the marketplace and the plugins (and versions)\n\nOptions:\n  --sem-permissoes   does not install the plugin that answers permissions from the office\n  --sem-mensagens    does not install the plugin that sends messages from the office (one already installed stays)\n  --conta <folder>   only this account (e.g. --conta ~/.claude-conta2); can be repeated\n  --dry-run          shows what it would do, without installing or writing anything\n  --claude <cmd>     Claude Code command (default: claude, from the PATH)\n  -h, --help         shows this help\n\nNeeds Claude Code {0} or newer.\n\nAccounts: the same as the server's (~/.claude* with projects/ or sessions/, CLAUDE_CONFIG_DIR or\nCREW_CLAUDE_DIRS). Usage captured in CREW_USAGE_DIR (default ~/.crew/usage).",
  'Nome da conta': 'Account name',
  'Enter salva · Esc cancela · vazio volta ao nome detectado': 'Enter saves · Esc cancels · empty goes back to the detected name',
  'Conta renomeada para {0}.': 'Account renamed to {0}.',
  'A conta voltou ao nome detectado.': 'The account is back to its detected name.',
  'O nome e a cor de cada ferramenta nos cartões, nas etiquetas e no histórico.':
    'The name and color of each tool on the cards, the tags and the history.',
  'Nome da ferramenta': 'Tool name',
  'Cor da ferramenta': 'Tool color',
  Ferramentas: 'Tools',
  'Só dá para editar abrindo o Crew pelo próprio computador.': 'You can only edit this by opening Crew on this computer.',
  'Ferramenta atualizada: {0}.': 'Tool updated: {0}.',
  'renomear contas desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'renaming accounts is off: it only works with Crew reachable only from this computer',
  'renomear contas só pelo próprio computador (http://localhost)': 'accounts can only be renamed from this computer (http://localhost)',
  'conta não encontrada': 'account not found',
  'editar engines desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'editing tools is off: it only works with Crew reachable only from this computer',
  'editar engines só pelo próprio computador (http://localhost)': 'tools can only be edited from this computer (http://localhost)',
  'esperado {id, name?, color?}': 'expected {id, name?, color?}',
  'valor inválido: nome de 1 a 24 caracteres e cor #rrggbb': 'invalid value: a name of 1 to 24 characters and a #rrggbb color',
  'engine não encontrada': 'tool not found',
  'Estilo aplicado: {0}.': 'Style applied: {0}.',
  'Estilos salvos': 'Saved styles',
  'Nome do estilo': 'Style name',
  'Salvar estilo': 'Save style',
  'Usar o estilo {0}': 'Use the style {0}',
  'Apagar o estilo {0}': 'Delete the style {0}',
  'Dê um nome ao estilo.': 'Give the style a name.',
  'Estilo salvo: {0}.': 'Style saved: {0}.',
  'Estilo apagado: {0}.': 'Style deleted: {0}.',
  'estilos desligados': 'styles are off',
  'estilos desligados: só funcionam com o Crew acessível apenas pelo próprio computador':
    'styles are off: they only work with Crew reachable only from this computer',
  'os estilos só são editados pelo próprio computador (http://localhost)':
    'styles can only be edited from this computer (http://localhost)',
  'estilo não encontrado': 'style not found',
  'limite de estilos salvos atingido: apague algum': 'saved styles limit reached: delete one',
  'estilo inválido: nome de 1 a 24 caracteres, corpo, seed e peças do editor':
    "invalid style: a name of 1 to 24 characters, a body, a seed and the editor's parts",
  'não foi possível ler a linha do tempo': 'could not read the timeline',
  '   Linha do tempo (timelapse): gravando no banco.': '   Timeline (timelapse): recording to the database.',
  'busca desligada': 'search is off',
  'imagem grande demais (máximo {0} KB)': 'image too big (at most {0} KB)',
  'Ícone da ferramenta': 'Tool icon',
  'Enviar ícone (PNG)': 'Upload icon (PNG)',
  'Voltar ao ícone de fábrica': 'Back to the default icon',
  'Ícone atualizado: {0}.': 'Icon updated: {0}.',
  'A ferramenta voltou ao ícone de fábrica.': 'The tool is back to its default icon.',
  'armazenamento de arquivos desligado': 'file storage is off',
};
