// Protocol types of the deliveries: what an agent handed over at the end of a request. Pure code: no Node or DOM APIs.
import type { AgentInfo, Provider } from './agent.type';

/** Kind of a delivery attachment, to pick the viewer. */
export type DeliveryAttachmentKind = 'image' | 'pdf' | 'video' | 'page' | 'text' | 'file';

/** A file the agent delivered (SendUserFile, link in the answer) or a screen captured at the end of the work. */
export interface DeliveryAttachment {
  /** Opaque id for GET /api/deliveries/file/:id (never the path). */
  id: string;
  name: string;
  kind: DeliveryAttachmentKind;
  /** Caption from the agent (SendUserFile) or "Captured screen" (in PT). */
  caption?: string;
  /** Screenshot that came inside the conversation (not a file on the computer). */
  capture?: boolean;
}

/**
 * A delivery: the end of a request in which the agent worked (used tools) and answered. Built from the transcript
 * (server/deliveries/deliveries.ts), the way a business analyst would receive it: headline, summary, request and attachments.
 */
export interface DeliveryInfo {
  /** "<account>:<session>:<request entry>". */
  id: string;
  account: string;
  provider?: Provider;
  sessionId: string;
  /** Agent still in the office (for the avatar and the "open terminal"). */
  agentId?: string;
  /** Name of the agent (the office one) or the session title. */
  agentName?: string;
  /** Appearance of the agent, kept while it was in the office: the avatar stays after it leaves. */
  appearance?: Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'parts'>;
  project?: string;
  /** What was asked (one line). */
  request: string;
  /** First sentence of the answer, without markdown. */
  headline: string;
  /** Plain-language paragraph (the last one of the answer), when there is one. */
  summary?: string;
  /** The whole answer (markdown). */
  text: string;
  startedAt: number;
  finishedAt: number;
  /** Tools used and files changed in the request. */
  tools: number;
  edited: number;
  attachments: DeliveryAttachment[];
}

/** Response of the deliveries listing. */
export interface DeliveriesResponse {
  deliveries: DeliveryInfo[];
}
