// Deadlines, limits and failure reasons of the message registry.
import { MESSAGE_MAX } from '../../../shared/messages.module';
import { tr } from '../../../shared/i18n.module';

/** A session that asked for the inbox within this time receives messages (canMessage). */
export const PRESENCE_MS = 10_000;
/** A queued message the session did not fetch within this time: fails. */
export const QUEUED_TIMEOUT_MS = 60_000;
/** A fetched message the session did not confirm within this time: fails. */
export const SENT_TIMEOUT_MS = 30_000;
/** A resolved message (delivered or not) is kept this long for GET /api/messages/:id and then disappears. */
export const KEEP_MS = 10 * 60_000;
/** Simulated delivery of a message to a demo agent. */
export const DEMO_DELIVERY_MS = 1_000;
/** Maximum length of a message text, in characters. */
export const MAX_TEXT = MESSAGE_MAX;
/** Messages not yet resolved per agent (the next one gets 429). */
export const MAX_OPEN = 5;
/** Messages delivered to the plugin per round. */
export const INBOX_BATCH = 5;
/** Slash commands kept per session, and the size of the name and description of each one. */
export const COMMANDS_MAX = 500;
/** Maximum length of a slash command name. */
export const COMMAND_NAME_MAX = 100;
/** Maximum length of a slash command description. */
export const COMMAND_DESCRIPTION_MAX = 200;
/** Maximum length of an error text kept from a confirmation. */
export const ERROR_MAX = 300;
/** Maximum length of an id in a request body. */
export const ID_MAX = 300;
/** Maximum number of results read from one confirmation. */
export const ACK_MAX = 50;

/** Failure reason: the session never fetched the message. */
export const ERR_NOT_FETCHED = tr('a sessão não buscou a mensagem: o plugin crew-mensagens está instalado e a sessão aberta?');
/** Failure reason: the session fetched the message but did not confirm delivery. */
export const ERR_NOT_CONFIRMED = tr('a sessão não confirmou a entrega');
/** Failure reason: the agent left the office. */
export const ERR_GONE = tr('o agente saiu do escritório');
/** Failure reason: the session refused the message. */
export const ERR_REFUSED = tr('a sessão não aceitou a mensagem');
/** Failure reason: the agent's conversation changed before delivery. */
export const ERR_SESSION_CHANGED = tr('a conversa do agente mudou (/clear ou /resume) antes da entrega');
/** Failure reason: there is no way to deliver to Codex right now. */
export const ERR_CODEX_UNAVAILABLE = tr(
  'não há como entregar ao Codex agora: rode o Crew fora do Docker com o `codex` no PATH (ou CREW_CODEX_BIN) ou, no Docker, deixe o npm run codex:bridge rodando no Mac',
);
/** Failure reason: the Codex helper never fetched the message. */
export const ERR_CODEX_NOT_FETCHED = tr('o auxiliar do Codex não buscou a mensagem: o npm run codex:bridge está rodando no Mac?');
/** Failure reason: Codex took too long with the earlier messages to this agent. */
export const ERR_CODEX_SLOW = tr('o Codex demorou demais com as mensagens anteriores a este agente');
/** Failure reason: the Codex helper did not confirm delivery. */
export const ERR_CODEX_NOT_CONFIRMED = tr('o auxiliar do Codex não confirmou a entrega');
/** Failure reason: the agent's Codex account folder is unknown. */
export const ERR_CODEX_HOME = tr('a pasta da conta do Codex deste agente é desconhecida');
/** Failure reason: `codex queue` refused the message. */
export const ERR_CODEX_REFUSED = tr('o codex queue não aceitou a mensagem');
