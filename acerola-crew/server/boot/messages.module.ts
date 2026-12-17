// Boot of the messages from the office (crew-mensagens plugin): they enter the session as if you had typed them, so they follow the
// same lock. To Codex they go through `codex queue` (messages/codex.ts): outside Docker the server runs the command itself
// (CREW_CODEX_BIN or `codex` from the PATH); in Docker, the host helper (npm run codex:bridge).
import type { AccountsService } from '../accounts/service.module';
import type { FileFetcher } from '../deliveries/fetcher.module';
import { createCodexQueueRunner } from '../messages/codex.module';
import { MessageRegistry } from '../messages/registry.module';
import type { Office } from '../model/office.module';
import { AttachmentStore, attachmentsRoot, pruneAttachments, writeAttachments } from '../spawn/attachments.module';

/** What the message registry needs from the rest of the server. */
export interface MessagesInput {
  office: Office;
  accounts: AccountsService;
  inDocker: boolean;
  /** The `codex` executable found on this computer (outside Docker). */
  codexBin: string | undefined;
  /** Where the delivered files are read; in Docker it also writes the message attachments through the host helper. */
  deliveryFiles: FileFetcher | undefined;
  /** Where the attachments of a message are remembered; absent = no attachments. */
  messageFiles: AttachmentStore | undefined;
}

/** Writes the attachments to the computer of the session: the host helper in Docker, this server otherwise. */
function attachmentWriter(inDocker: boolean, deliveryFiles: FileFetcher | undefined): NonNullable<MessageAttachments>['write'] {
  if (inDocker) return (id, files) => deliveryFiles!.write(id, files);
  return async (id, files) => {
    const root = attachmentsRoot();
    pruneAttachments(root);
    return writeAttachments(root, id, files);
  };
}

type MessageAttachments = ConstructorParameters<typeof MessageRegistry>[0]['attachments'];

/** The registry of the messages to the agents. */
export function createMessageRegistry({
  office,
  accounts,
  inDocker,
  codexBin,
  deliveryFiles,
  messageFiles,
}: MessagesInput): MessageRegistry {
  return new MessageRegistry({
    office,
    attachments: messageFiles ? { store: messageFiles, write: attachmentWriter(inDocker, deliveryFiles) } : undefined,
    demoAgent: (id) => office.demoAgent(id),
    demoDeliver: (id, text) => office.deliverDemoMessage(id, text),
    codex: {
      run: codexBin ? createCodexQueueRunner(codexBin) : undefined,
      homeOf: (account) => accounts.entriesOf('codex').find((entry) => entry.id === account)?.detected.configDir,
    },
  });
}
