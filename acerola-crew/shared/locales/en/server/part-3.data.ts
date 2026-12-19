// English translations (server and scripts, part 3 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of server and scripts (part 3 of 4), keyed by the original PT text. */
export const EN_SERVER_3: Readonly<Record<string, string>> = {
  'instalado ({0} eventos)': 'installed ({0} events)',
  'atualizado em {0}': 'updated in {0}',
  'não estava instalado': "wasn't installed",
  'hooks do Crew removidos': 'Crew hooks removed',
  '--conta precisa do nome da pasta da conta (ex.: .codex).': '--conta needs the account folder name (e.g. .codex).',
  '--espera precisa de um número de segundos entre {0} e {1}.': '--espera needs a number of seconds between {0} and {1}.',
  '--node precisa do caminho absoluto de um Node 22+ (ex.: /opt/homebrew/bin/node).':
    '--node needs the absolute path to a Node 22+ (e.g. /opt/homebrew/bin/node).',
  'diga o que fazer: install, uninstall ou status.\n\n{0}': 'specify what to do: install, uninstall or status.\n\n{0}',
  '! {0}: é uma pasta do Claude Code, não do Codex; fica de fora.': "! {0}: it's a Claude Code folder, not a Codex one; skipped.",
  'Nenhuma pasta do Codex com o nome {0} (pastas encontradas: {1}).': 'No Codex folder named {0} (folders found: {1}).',
  nenhuma: 'none',
  'Nenhuma pasta do Codex encontrada (~/.codex ou CODEX_HOME). Use CREW_CODEX_DIRS se ela estiver em outro lugar.':
    "No Codex folder found (~/.codex or CODEX_HOME). Use CREW_CODEX_DIRS if it's somewhere else.",
  'nenhum Node': 'no Node',
  '• {0}: não instalado': '• {0}: not installed',
  ' (esse arquivo não existe mais: os hooks falham e nada chega ao escritório)':
    ' (that file no longer exists: the hooks fail and nothing reaches the office)',
  '! {0}: os hooks apontam para {1}{2}; rode npm run codex:install para atualizar':
    '! {0}: the hooks point to {1}{2}; run npm run codex:install to update',
  '! {0}: diferente do esperado em {1}; rode npm run codex:install para atualizar':
    '! {0}: not as expected in {1}; run npm run codex:install to update',
  '! {0}: faltando em {1}; rode npm run codex:install': '! {0}: missing in {1}; run npm run codex:install',
  '• {0}: instalado em {1} de {2} eventos': '• {0}: installed on {1} of {2} events',
  '~ {0}: {1} (simulação: nada gravado)': '~ {0}: {1} (dry run: nothing written)',
  ' · backup em {0}': ' · backup in {0}',
  '    Hooks de outros apps que vinham depois dos do Crew ({0}) mudaram de posição:':
    "    Hooks from other apps that came after Crew's ({0}) changed position:",
  '    o Codex vai pedir para aprová-los de novo em /hooks.': '    Codex will ask you to approve them again in /hooks.',
  '✗ {0}: não consegui gravar ({1})': "✗ {0}: couldn't write ({1})",
  '~ configuração do hook ({0}): porta {1}, espera {2} s (simulação: nada gravado)':
    '~ hook config ({0}): port {1}, wait {2} s (dry run: nothing written)',
  '✓ configuração do hook gravada em {0} (porta {1}, espera {2} s)': '✓ hook config written to {0} (port {1}, wait {2} s)',
  '= configuração do hook ({0}): porta {1}, espera {2} s': '= hook config ({0}): port {1}, wait {2} s',
  '✗ não consegui gravar {0} ({1}): o hook usa a porta {2} e espera {3} s':
    "✗ couldn't write {0} ({1}): the hook uses port {2} and waits {3} s",
  'Configuração do hook ({0}): porta {1}, espera {2} s.': 'Hook config ({0}): port {1}, wait {2} s.',
  'Configuração do hook ({0}): não existe (o hook usa CREW_PORT ou a porta {1} e espera {2} s).':
    'Hook config ({0}): missing (the hook uses CREW_PORT or port {1} and waits {2} s).',
  'Crew em http://127.0.0.1:{0}: fora do ar (com ele parado, os hooks saem na hora e o Codex segue normal).':
    "Crew at http://127.0.0.1:{0}: down (while it's stopped, the hooks exit right away and Codex works as usual).",
  'recebendo os eventos do Codex': 'receiving Codex events',
  'no ar, mas sem a fonte do Codex (os eventos são ignorados)': 'up, but without the Codex source (events are ignored)',
  'aprovar pelo escritório ligado (com alguma página aberta)': 'office approvals on (with a page open)',
  'aprovar pelo escritório desligado (porta exposta na rede ou CREW_TERMINAL=0)':
    'office approvals off (port exposed on the network or CREW_TERMINAL=0)',
  'Crew em http://127.0.0.1:{0}: {1}; {2}.': 'Crew at http://127.0.0.1:{0}: {1}; {2}.',
  'Confiança: o Codex só roda um hook novo ou alterado depois que você o aprova; confira em /hooks dentro do Codex.':
    'Trust: Codex only runs a new or changed hook after you approve it; check /hooks inside Codex.',
  '! {0}: o Crew está lá com outra espera; rode npm run codex:install sem --conta para alinhar.':
    '! {0}: Crew is there with a different wait; run npm run codex:install without --conta to align.',
  'Pronto. Falta um passo: abra o Codex e aprove os hooks do Crew em /hooks (o Codex só roda hook novo':
    'Done. One step left: open Codex and approve the Crew hooks in /hooks (Codex only runs a new',
  'ou alterado depois que você aprova). Com o Crew aberto no navegador, as sessões do Codex aparecem no':
    'or changed hook after you approve it). With Crew open in the browser, Codex sessions show up in the',
  'escritório e os pedidos de aprovação esperam sua resposta lá por até {0} s antes de irem para o terminal.':
    'office and approval requests wait for your answer there for up to {0} s before going to the terminal.',
  'Para desfazer: npm run codex:uninstall': 'To undo: npm run codex:uninstall',
  'A configuração em ~/.crew/codex-hook.json fica (só o hook a lê).':
    'The config in ~/.crew/codex-hook.json stays (only the hook reads it).',
  '[codex] Erro: {0}': '[codex] Error: {0}',
  '[codex] Erro inesperado: {0}': '[codex] Unexpected error: {0}',

  // scripts/docker-up.ts
  'código {0}': 'code {0}',

  // scripts/hooks-install.ts

  // scripts/mod-install.ts
  'o comando "{0}" não foi encontrado no PATH': 'the "{0}" command wasn\'t found in PATH',
  '"{0} {1}" não terminou em {2} s': '"{0} {1}" didn\'t finish within {2} s',
  'marketplace {0}: adicionado (esta pasta)': 'marketplace {0}: added (this folder)',
  'marketplace {0}: catálogo relido desta pasta': 'marketplace {0}: catalog reloaded from this folder',
  'marketplace {0}: passou a apontar para esta pasta (antes: {1})': 'marketplace {0}: now points to this folder (before: {1})',
  'outra origem': 'another source',
  '{0}: instalado': '{0}: installed',
  '{0}: religado (estava desligado)': '{0}: re-enabled (was disabled)',
  '{0}: atualizado de {1} para {2}': '{0}: updated from {1} to {2}',
  '{0}: já instalado na versão {1}': '{0}: already installed at version {1}',
  '{0} já estava instalado e continua ({1} não o remove; para tirar: claude plugin uninstall {2})':
    "{0} was already installed and stays ({1} doesn't remove it; to remove it: claude plugin uninstall {2})",
  '{0}: removido': '{0}: removed',
  '{0}: não estava instalado': "{0}: wasn't installed",
  'marketplace {0}: removido': 'marketplace {0}: removed',
  'marketplace {0}: não estava adicionado': "marketplace {0}: wasn't added",
  '{0}: não aparece instalado na lista do Claude Code': "{0}: doesn't show as installed in the Claude Code list",
  '{0}: instalado, mas desligado (claude plugin enable {1})': '{0}: installed, but disabled (claude plugin enable {1})',
  '{0}: o Claude Code registra a versão {1}, não a {2} (o manifesto em mod/ está com outra versão?)':
    '{0}: Claude Code records version {1}, not {2} (does the manifest in mod/ have a different version?)',
  'saiu com código {0}': 'exited with code {0}',
  'marketplace {0}: não adicionado': 'marketplace {0}: not added',
  'marketplace {0}: esta pasta': 'marketplace {0}: this folder',
  'marketplace {0}: outra origem ({1}); npm run mod:install aponta para esta pasta':
    'marketplace {0}: another source ({1}); npm run mod:install points it to this folder',
  '{0}: não instalado': '{0}: not installed',
  'instalado{0}': 'installed{0}',
  ' (escopo {0})': ' (scope {0})',
  ligado: 'enabled',
  'versão {0}{1}': 'version {0}{1}',
  'carrega {0} de {1}': 'loads {0} from {1}',
  '! disableAllHooks está ligado no settings.json desta conta: nenhum mod (nem hook) roda':
    "! disableAllHooks is on in this account's settings.json: no mod (or hook) runs",
  '--conta precisa da pasta da conta (ex.: --conta ~/.claude-conta2).': '--conta needs the account folder (e.g. --conta ~/.claude-conta2).',
  '--claude precisa de um comando ou caminho.': '--claude needs a command or path.',
  'package.json sem "version" em {0}': 'package.json without "version" in {0}',
  'não consegui listar os marketplaces ({0})': "couldn't list the marketplaces ({0})",
  'não entendi a lista de marketplaces do Claude Code': "couldn't parse Claude Code's marketplace list",
  'não consegui listar os plugins ({0})': "couldn't list the plugins ({0})",
  'não entendi a lista de plugins do Claude Code': "couldn't parse Claude Code's plugin list",
  '--conta {0}: pasta não encontrada.': '--conta {0}: folder not found.',
  'último uso capturado há {0} ({1})': 'last usage captured {0} ago ({1})',
  'pelo mod': 'via the mod',
  'nenhum uso capturado ainda (chega depois da próxima resposta numa sessão aberta desta conta)':
    'no usage captured yet (it arrives after the next reply in an open session of this account)',
  'Nenhuma conta do Claude Code encontrada (~/.claude* com projects/ ou sessions/). Use --conta <pasta> ou CREW_CLAUDE_DIRS.':
    'No Claude Code account found (~/.claude* with projects/ or sessions/). Use --conta <folder> or CREW_CLAUDE_DIRS.',
  'Não achei {0}: esta pasta não tem o mod (versão antiga do Crew? rode git pull).':
    "{0} not found: this folder doesn't have the mod (old Crew version? run git pull).",
  'Não consegui rodar o Claude Code: {0}.': "Couldn't run Claude Code: {0}.",
  'Instale o Claude Code (https://code.claude.com) ou diga onde ele está: npm run mod:<comando> -- --claude <caminho>':
    'Install Claude Code (https://code.claude.com) or say where it is: npm run mod:<command> -- --claude <path>',
  '! Não entendi a versão do Claude Code ("{0}"); sigo assim mesmo.':
    '! Couldn\'t parse the Claude Code version ("{0}"); continuing anyway.',
  'O mod precisa do Claude Code {0} ou mais novo, e este é o {1}.': 'The mod requires Claude Code {0} or newer, and this one is {1}.',
  'Claude Code {0}{1} · Crew {2} em {3}': 'Claude Code {0}{1} · Crew {2} in {3}',
  '(versão desconhecida)': '(unknown version)',
  ' — o mod precisa do {0}+': ' — the mod requires {0}+',
  '✓ pasta do uso criada: {0}': '✓ usage folder created: {0}',
  '! não consegui criar {0} ({1}); o uso ao vivo não vai ser gravado': "! couldn't create {0} ({1}); live usage won't be recorded",
  '    ✗ settings.json: {0}': '    ✗ settings.json: {0}',
  '  ~ {0} (simulação: claude {1})': '  ~ {0} (dry run: claude {1})',
  '  ✗ {0}: falhou ({1})': '  ✗ {0}: failed ({1})',
  '  ! disableAllHooks está ligado no settings.json desta conta: o mod não roda até você desligar':
    "  ! disableAllHooks is on in this account's settings.json: the mod won't run until you turn it off",
  'Pronto. Sessões novas do Claude Code já carregam o mod; nas que já estão abertas, rode /reload-plugins (ou':
    'Done. New Claude Code sessions already load the mod; in sessions already open, run /reload-plugins (or',
  'reabra a sessão). O uso de 5h/semanal chega ao Crew depois da próxima resposta de cada sessão.':
    "reopen the session). The 5h/weekly usage reaches Crew after each session's next reply.",
  'Para conferir: npm run mod:status · Para desfazer: npm run mod:uninstall':
    'To check: npm run mod:status · To undo: npm run mod:uninstall',
  'Pronto. Sessões já abertas continuam com o mod até /reload-plugins (ou até reabrir a sessão).':
    'Done. Sessions already open keep the mod until /reload-plugins (or until the session is reopened).',
  'Crew em http://127.0.0.1:{0}': 'Crew at http://127.0.0.1:{0}',
  '{0}: fora do ar (o mod segue gravando o uso; os pedidos de permissão ficam só no terminal).':
    '{0}: down (the mod keeps recording usage; permission requests stay in the terminal only).',
  '{0}: no ar e respondendo pedidos de permissão (com alguma página aberta).':
    '{0}: up and handling permission requests (with a page open).',
  '{0}: no ar, mas responder pelo escritório está desligado (porta exposta na rede ou CREW_TERMINAL=0).':
    '{0}: up, but answering from the office is off (port exposed on the network or CREW_TERMINAL=0).',
  'Mensagens pelo escritório: ligadas (chegam às sessões abertas com o plugin {0}).':
    'Messages from the office: on (they reach open sessions with the {0} plugin).',
  'Mensagens pelo escritório: desligadas no Crew (porta exposta na rede, CREW_TERMINAL=0 ou CREW_MENSAGENS=0).':
    'Messages from the office: off in Crew (port exposed on the network, CREW_TERMINAL=0 or CREW_MENSAGENS=0).',
  '[mod] Erro: {0}': '[mod] Error: {0}',
  '[mod] Erro inesperado: {0}': '[mod] Unexpected error: {0}',
};
