// SYNTHETIC constructors of the formats seen in the live validation with Codex 0.160.1 (T18): encrypted multi-agent message
// (token in the Fernet format), the envelope "Message Type: NEW_TASK…" that the child receives, and the command ended at
// the end of the turn. Only the shape follows what was observed; names, tasks and tokens are invented (nothing comes from
// real conversations).
import { RolloutFixtures } from './codex-fixtures.module';

const toIsoTime = (time: number) => new Date(time).toISOString();

/** Synthetic encrypted text in the format of a Fernet token (`gAAAAA` + base64 url-safe, long). */
export function fernet(seed = 'sintetico'): string {
  return `gAAAAAB${Buffer.from(`crew-teste-${seed}-`.repeat(12)).toString('base64url')}`;
}

/** spawn_agent of 0.160.1: the message comes encrypted; only the task_name and the type stay readable. */
export function spawnEncrypted(callId: string, taskName: string, time: number, agentType = 'explorer'): string {
  return RolloutFixtures.functionCall(
    callId,
    'spawn_agent',
    { task_name: taskName, agent_type: agentType, fork_turns: 'all', message: fernet(callId) },
    time,
    'collaboration',
  );
}

/** send_message of 0.160.1 with the encrypted message. */
export function sendEncrypted(callId: string, target: string, time: number): string {
  return RolloutFixtures.functionCall(callId, 'send_message', { target, message: fernet(callId) }, time, 'collaboration');
}

/**
 * agent_message with the 0.160.1 envelope (written in the rollout of the receiver): the header in a text block and the
 * content in a separate `encrypted_content` block; `payload` in clear only if the version sends it that way.
 */
export function envelope(options: { recipient: string; sender: string; type?: string; payload?: string; at: number }): string {
  const text = `Message Type: ${options.type ?? 'NEW_TASK'}\nTask name: ${options.recipient}\nSender: ${options.sender}\nPayload:\n${options.payload ?? ''}`;
  return JSON.stringify({
    timestamp: toIsoTime(options.at),
    type: 'response_item',
    payload: {
      type: 'agent_message',
      id: 'amsg_sintetico',
      author: options.sender,
      recipient: options.recipient,
      content: [
        { type: 'input_text', text },
        { type: 'encrypted_content', encrypted_content: fernet(options.recipient) },
      ],
    },
  });
}
