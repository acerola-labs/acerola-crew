// English translations (later additions (deliveries, dictation, spawn, remote access, Crew World), part 2 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of later additions (deliveries, dictation, spawn, remote access, Crew World) (part 2 of 4), keyed by the original PT text. */
export const EN_EXTRA_2: Readonly<Record<string, string>> = {
  // client/src/ui/world/settings-world.ts

  // client/src/ui/world/world-model.ts

  // client/src/ui/world/ (Phase 2: the "your building" card, "see what was sent", theme and top-bar chip)
  '1 agente': '1 agent',

  // Crew World, Phase 3: the World scene (stream, commands, notices and the return to the world)
  // client/src/world/city (the Crew World city) and client/src/ui/world/scene-switch.ts
  'Esperando o dono': 'Waiting for the owner',
  visitante: 'visitor',
  Visitante: 'Visitor',

  // Crew World Phase 5 (light social)
  // shared/world/social-labels.ts
  // server/world/social.ts
  // client/src/ui/world/away-summary.ts
  // client/src/ui/world/blocked.ts
  // client/src/ui/world/settings-world.ts
  // client/src/ui/world/world-model.ts
  // client/src/world/city/notice.ts
  // client/src/world/city/greetings.ts
  // client/src/world/city/fireworks.ts
  // client/src/world/city/teleport.ts
  // client/src/world/city/social.ts
  // client/src/world/visit-social.ts

  // client/src/ui/project-city.ts
  '{0}º: {1}, {2} em {3}, {4}': '#{0}: {1}, {2} in {3}, {4}',
  Compactações: 'Compactions',
  filtrado: 'filtered',
  '{0} em {1}': '{0} in {1}',
  '{0} d {1} h': '{0} d {1} h',
  '{0} d': '{0} d',
  '{0}d{1}h': '{0}d{1}h',
  '{0}d': '{0}d',
  'Copiar comando para retomar': 'Copy resume command',
  'Comando para retomar a sessão': 'Command to resume the session',
  'Salas comuns': 'Common rooms',
  Completas: 'Full',
  Compactas: 'Compact',
  'Compactas: só a recepção e um lounge com copa, sem banheiros, deixando mais espaço para as salas de projeto. A página recarrega.':
    'Compact: only the reception and a lounge with kitchenette, no restrooms, leaving more space for project rooms. The page will reload.',
  ' com {0}': ' with {0}',
  // translations recovered from the merged PRs
  '{0} e {1}': '{0} and {1}',
  '🚚 {0} foi para {1}': '🚚 {0} moved to {1}',
  'Sessão {0}: transcript mudou de pasta; seguindo em {1}.': 'Session {0}: transcript moved; following it at {1}.',
  '🏢 {0} precisa de você em {1}': '🏢 {0} needs you in {1}',
  '🏢 {0} precisam de você: {1}{2}': '🏢 {0} need you: {1}{2}',
  ' e mais {0}': ' and {0} more',
  'ninguém precisa de você': 'nobody needs you',
  '1 precisa de você': '1 needs you',
  '{0} precisam de você': '{0} need you',
  'Crew {0} em {1}': 'Crew {0} at {1}',
  '{0} · {1} trabalhando · {2}': '{0} · {1} working · {2}',
  ' · dá para responder pelo escritório': ' · you can reply from the office',
  'O Crew não respondeu em {0}. Para subir: npm run docker:up na pasta do Crew.':
    'Crew did not respond at {0}. To start it: npm run docker:up in the Crew folder.',
  'O Crew em {0} está numa versão sem a rota do mod. Para atualizar: git pull e npm run docker:up na pasta do Crew.':
    'Crew at {0} is running a version without the mod endpoint. To update: git pull and npm run docker:up in the Crew folder.',
  'Resumo do Crew: quantos agentes, quem trabalha e quem precisa de você': 'Crew summary: agent counts, who is working and who needs you',

  // keys of the PR
  Favoritas: 'Favorites',
  'Favoritar sessão': 'Favorite session',
  'Tirar dos favoritos': 'Remove from favorites',

  // keys of the PR

  // keys of the PR
  'Agente {0} ainda não tinha conversa: abrindo uma sessão nova na mesma pasta.':
    'Agent {0} had no conversation yet: opening a new session in the same folder.',
  'não foi possível enviar: {0}': "couldn't send: {0}",

  // keys of the PR

  // keys of the PR
  '⚠️ {0}: {1}% da sessão de 5 h usados (reinicia {2})': '⚠️ {0}: {1}% of the 5 h session used (resets {2})',
  '⚠️ {0}: {1}% da semana usados (reinicia {2})': '⚠️ {0}: {1}% of the week used (resets {2})',
  '🚨 {0}: perto do limite, {1}% da sessão de 5 h usados (reinicia {2})':
    '🚨 {0}: near the limit, {1}% of the 5 h session used (resets {2})',
  '🚨 {0}: perto do limite, {1}% da semana usados (reinicia {2})': '🚨 {0}: near the limit, {1}% of the week used (resets {2})',
  'Avisos de limite de uso': 'Usage limit alerts',
  'Avisa uma vez quando uma janela de 5 h ou da semana chega a 80% e a 95% (por conta, até reiniciar).':
    'Warns once when a 5 h or weekly window reaches 80% and 95% (per account, until it resets).',

  // keys of the PR
  '/{0} abre um painel no terminal da sessão, que o escritório não mostra: rode esse comando no Claude Code':
    "/{0} opens a panel in the session's terminal, which the office does not show: run this command in Claude Code",
  '/{0} sem argumento abre um painel no terminal da sessão, que o escritório não mostra: mande com o argumento (ex.: /model opus) ou rode no Claude Code':
    "/{0} with no argument opens a panel in the session's terminal, which the office does not show: send it with the argument (e.g. /model opus) or run it in Claude Code",
  'Comandos de barra': 'Slash commands',
  'só no terminal': 'terminal only',
  'Abre um painel no terminal da sessão, que o escritório não mostra':
    "Opens a panel in the session's terminal, which the office does not show",
  'Arquivos do projeto': 'Project files',
  'o computador não listou a pasta': 'the computer did not list the folder',
  'o computador não gravou os anexos': 'the computer did not save the attachments',
  'pasta do projeto não encontrada': 'project folder not found',
  'no máximo {0} anexos por mensagem': 'at most {0} attachments per message',
  'não deu para gravar os anexos: {0}': 'could not save the attachments: {0}',
  'Anexo enviado pelo Crew:': 'Attachment sent through Crew:',
  'Anexos enviados pelo Crew:': 'Attachments sent through Crew:',
  'No máximo {0} anexos por mensagem.': 'At most {0} attachments per message.',
  'Cole ou arraste imagens e arquivos para anexar.': 'Paste or drag images and files to attach.',

  // keys of the PR
  'CREW_OPENCODE_URL recusada: não é uma URL. OpenCode desligado.': 'CREW_OPENCODE_URL refused: not a URL. OpenCode is off.',
  'CREW_OPENCODE_URL recusada: use http:// ou https://. OpenCode desligado.':
    'CREW_OPENCODE_URL refused: use http:// or https://. OpenCode is off.',
  'CREW_OPENCODE_URL recusada: só a origem (http://127.0.0.1:4096), sem usuário, caminho nem parâmetros. OpenCode desligado.':
    'CREW_OPENCODE_URL refused: origin only (http://127.0.0.1:4096), no user, path or query. OpenCode is off.',
  'erro de leitura': 'read error',
  'CREW_OPENCODE_PASSWORD_FILE não pôde ser lido ({0}). OpenCode desligado.':
    'CREW_OPENCODE_PASSWORD_FILE could not be read ({0}). OpenCode is off.',
  '   OpenCode: ligado em {0} ({1}).': '   OpenCode: on at {0} ({1}).',
  'com senha': 'with password',
  'sem senha': 'no password',
  'resposta sem corpo': 'response without body',
  'evento grande demais': 'event too large',
  'Agente principal (OpenCode)': 'Main agent (OpenCode)',
  'Subagente (OpenCode)': 'Subagent (OpenCode)',
  'o servidor fechou a conexão de eventos': 'the server closed the event connection',
  'OpenCode ({0}): conectado (versão {1}).': 'OpenCode ({0}): connected (version {1}).',
  'OpenCode ({0}): sem resposta ({1}). Tentando de novo.': 'OpenCode ({0}): no response ({1}). Trying again.',
  'OpenCode: falha na varredura: {0}': 'OpenCode: scan failed: {0}',
  'senha recusada ({0})': 'password refused ({0})',
  'sem dados por muito tempo': 'no data for a long time',

  // keys of the PR

  // new keys of the integration
  'Aprovar pelo escritório no `codex` do terminal (ligado ao daemon, o servidor em segundo plano da CLI), com o Crew no modo Node e o terminal do Crew ligado: o pedido aparece aqui e no terminal ao mesmo tempo, sem prazo, e vale a primeira resposta, daqui ou de lá. Há “Aprovar nesta sessão” (quando o Codex oferece), e recusar não pede motivo.':
    "Approve from the office in terminal `codex` (connected to the daemon, the CLI's background server), with Crew in Node mode and Crew's terminal on: the request shows up here and in the terminal at the same time, with no deadline, and the first answer wins, from here or from there. There is “Approve for this session” (when Codex offers it), and denying doesn't ask for a reason.",
  'Aprovar pelo escritório nos demais casos (app, VS Code, CLI fora do daemon ou Crew no Docker), pelo hook: o pedido espera aqui por até 25 s (o padrão) e depois segue no terminal; recusar pede um motivo, e não há “não perguntar de novo”. Em nenhum dos dois há “interromper”.':
    "Approve from the office in the other cases (app, VS Code, CLI outside the daemon, or Crew in Docker), through the hook: the request waits here for up to 25 s (the default) and then continues in the terminal; denying asks for a reason, and there is no “don't ask again”. Neither path has “interrupt”.",
  'Mensagens: entram na fila da sessão e viram o próximo prompt quando o Codex terminar o que está fazendo (até ~10 s). Com o Crew no Docker, deixe `npm run codex:bridge` rodando; no modo Node funciona sozinho.':
    "Messages: they join the session queue and become the next prompt when Codex finishes what it's doing (up to ~10 s). With Crew in Docker, keep `npm run codex:bridge` running; in Node mode it works on its own.",
  'Uso: vem dos arquivos de sessão do Codex, sem instalar nada, e só se renova enquanto alguma sessão roda (por isso o cartão mostra a idade, ex.: “há 12 min”). O cartão mostra só os medidores que o plano tem (num plano só semanal, só a semana). “sem cota” quer dizer sem cota nem créditos para usar agora.':
    "Usage: it comes from Codex's session files, with nothing to install, and it only refreshes while a session is running (that's why the card shows the age, e.g. “12 min ago”). The card shows only the meters the plan has (on a weekly-only plan, only the week). “no quota” means no quota and no credits to use right now.",
  'No topo, cada conta mostra o uso das janelas do plano. O ↻ indica quando cada limite reinicia (contagem regressiva se faltar menos de um dia). Verde abaixo de 50%, âmbar até 80% e vermelho a partir daí.':
    "At the top, each account shows usage for the plan's windows. ↻ shows when each limit resets (a countdown if less than a day is left). Green below 50%, amber up to 80%, and red from there.",
  'Vale quem responder primeiro: aqui ou no terminal': 'Whoever answers first wins: here or in the terminal',
  'Aprovar agora e não perguntar de novo por pedidos iguais nesta sessão do Codex':
    "Approve now and don't ask again for the same requests in this Codex session",
  '✕ Recusar': '✕ Deny',
  'Aprovar só este pedido': 'Approve only this request',
  'Recusar: o Codex não roda isto e segue o turno': "Deny: Codex doesn't run this and continues the turn",
  'Aprovado nesta sessão': 'Approved for this session',
  'Para ver o Codex ao vivo: `npm run codex:install` e aprove os hooks em `/hooks` no Codex. Eles também trazem para cá as aprovações do app, do VS Code e da CLI fora do daemon; o `codex` do terminal ligado ao daemon aprova por aqui sem eles, com o Crew no modo Node e o terminal do Crew ligado (no Docker, vale o hook).':
    "To see Codex live: `npm run codex:install` and approve the hooks in `/hooks` in Codex. They also bring here the approvals from the app, VS Code and the CLI outside the daemon; terminal `codex` connected to the daemon is approved here without them, with Crew in Node mode and Crew's terminal on (in Docker, the hook applies).",
  'Janela de {0}': 'Window of {0}',
  'Concluiu com erro em {0}': 'Finished with an error in {0}',
  'Concluiu com erro': 'Finished with an error',
  Interrompido: 'Interrupted',
  'aprovar uma edição': 'approve an edit',
  'Aprovado no Crew (nesta sessão)': 'Approved in Crew (for this session)',
  'no Docker o daemon do Codex (no host) não é alcançável': "in Docker the Codex daemon (on the host) can't be reached",
  'eventos do Codex só são aceitos pelo próprio computador (http://localhost ou http://127.0.0.1; no Docker, com a prova da chave do hook)':
    'Codex events are only accepted from this computer (http://localhost or http://127.0.0.1; in Docker, with the hook key proof)',
  'Codex: sem a chave do hook (CREW_CODEX_HOOK_KEY); os eventos do hook do Codex vão ser recusados no container. Rode o npm run docker:up de novo.':
    'Codex: no hook key (CREW_CODEX_HOOK_KEY); Codex hook events will be refused in the container. Run npm run docker:up again.',
};
