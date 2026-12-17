// The office state in the browser: receives snapshots/feed/notices from the server via SSE (or from the local simulator when
// the URL has ?mock=1) and notifies subscribers.
// Alternative source (the timelapse, ui/timelapse.ts): pushReplay() publishes reconstructed snapshots while the SSE stays
// connected underneath. Stream: store-stream.module.ts; simulator: store-mock.module.ts; server calls: store-api.module.ts.
import type { AppearanceParts } from '../../../shared/appearance/appearance.module';
import type {
  Activity,
  AgentInfo,
  FeedItem,
  Notice,
  OfficeSnapshot,
  OutboxMessage,
  PermissionDecision,
  PermissionRequestInfo,
  RoomInfo,
  SessionCommand,
} from '../../../shared/types.type';
import { setEngines } from '../../../shared/engines.module';
import { tr } from '../../../shared/i18n.module';
import { appendLimited, classifyFeed, replaceUpdated } from './feed-merge.util';
import {
  fetchAgentHistory,
  fetchMessageStatus,
  fetchPermission,
  fetchProjectFiles,
  fetchSessionCommands,
  postAttachment,
  postDemoEnabled,
  postMessage,
  postPermissionDecision,
  requestCharacter,
} from './store-api.module';
import type { ConnectionState, EventSourceLike, StoreEvents, StoreOptions } from './store-events.type';
import { MockOffice } from './store-mock.module';
import { createMockMessages, serverMessages, type MessageBackend } from './store-messages.module';
import { ReplayTracker } from './store-replay.module';
import { StreamConnection } from './store-stream.module';
import { pageBuild } from './page-build.util';
import { TypedEmitter } from './typed-emitter.util';

export type { ConnectionState, EventSourceLike, StoreEvents, StoreOptions } from './store-events.type';
export { pageBuild } from './page-build.util';
export { mockOptionsFrom } from './store-mock.module';
export { RECONNECT_BASE_MS, RECONNECT_MAX_MS, reconnectDelay } from './store-reconnect.util';

/** How many feed items the page keeps (the oldest are dropped). */
const FEED_LIMIT = 200;

/** The office as the browser sees it: current snapshot, feed, connection state and the actions the UI can ask for. */
export class OfficeStore {
  snapshot: OfficeSnapshot | null = null;
  /** Global feed, from the oldest to the newest. */
  feed: FeedItem[] = [];
  connection: ConnectionState = 'connecting';
  readonly mock: boolean;
  /** Build of this page (see pageBuild); exposed for tests. */
  pageBuildId: string | undefined = pageBuild();

  private readonly emitter = new TypedEmitter<StoreEvents>();
  private agentIndex = new Map<string, AgentInfo>();
  private roomIndex = new Map<string, RoomInfo>();
  private readonly search: string;
  private readonly stream: StreamConnection;
  private readonly mockOffice = new MockOffice();
  private readonly messages: MessageBackend;
  /** Switched off on purpose (disconnect()): connect() starts again. */
  private stopped = true;
  private readonly replayTracker = new ReplayTracker();
  private updateAnnounced = false;

  constructor(options: StoreOptions = {}) {
    this.mock = !!options.mock;
    this.search = options.search ?? (typeof location !== 'undefined' ? location.search : '');
    this.messages = this.mock
      ? createMockMessages({
          office: this.mockOffice,
          agent: (id) => this.agent(id),
          applySnapshot: (snapshot) => this.applySnapshot(snapshot),
        })
      : serverMessages;
    const openStream = options.eventSource ?? ((url: string) => new EventSource(url));
    this.stream = new StreamConnection(openStream, {
      connection: (state) => this.setConnection(state),
      snapshot: (snapshot) => this.applySnapshot(snapshot),
      feed: (items) => this.applyFeed(items),
      notice: (notice) => this.emit('notice', notice),
    });
  }

  /** Subscribes to an event. Returns the function that unsubscribes. */
  on<Name extends keyof StoreEvents>(event: Name, subscriber: (value: StoreEvents[Name]) => void): () => void {
    return this.emitter.on(event, subscriber);
  }

  /** Starts receiving data (the server stream, or the simulator in mock mode). Does nothing if already started. */
  connect(): void {
    if (!this.stopped) return;
    this.stopped = false;
    if (this.mock) this.startMock();
    else this.stream.start();
  }

  /** Stops receiving data and does not reconnect by itself. */
  disconnect(): void {
    this.stopped = true;
    this.stream.stop();
    this.mockOffice.stop();
  }

  /** Reconnects right away ("Try now" button), without waiting for the next interval. */
  reconnectNow(): void {
    if (this.mock) return;
    this.stream.restart();
    this.stopped = false;
  }

  /** When the next automatic reconnection attempt happens (epoch ms), or null. */
  get nextRetryAt(): number | null {
    return this.stream.nextRetryAt;
  }

  /** The agent with this id, if the current snapshot has it. */
  agent(id: string): AgentInfo | undefined {
    return this.agentIndex.get(id);
  }

  /** The room with this id, if the current snapshot has it. */
  room(id: string): RoomInfo | undefined {
    return this.roomIndex.get(id);
  }

  /** The agents currently in a room. */
  agentsInRoom(roomId: string): AgentInfo[] {
    return (this.snapshot?.agents ?? []).filter((agent) => agent.roomId === roomId);
  }

  /** Long history of an agent (server). In mock mode and during the timelapse it returns `recent`. */
  async agentHistory(id: string): Promise<Activity[]> {
    if (this.mock || this.replayTracker.active) return this.agent(id)?.recent ?? [];
    return (await fetchAgentHistory(id)) ?? this.agent(id)?.recent ?? [];
  }

  /** Switches the demonstration agents on/off on the server. */
  async setDemo(enabled: boolean): Promise<boolean> {
    if (this.mock) return true;
    return postDemoEnabled(enabled);
  }

  /** Snapshots come from an alternative source (the timelapse), not from the SSE. */
  get replaying(): boolean {
    return this.replayTracker.active;
  }

  /** Last live snapshot (during the timelapse, `snapshot` is the reconstructed one). */
  get liveSnapshot(): OfficeSnapshot | null {
    return this.replayTracker.active ? this.replayTracker.liveSnapshot : this.snapshot;
  }

  /** Publishes a snapshot from the alternative source; the first one turns replay mode on (the live one is kept). */
  pushReplay(snapshot: OfficeSnapshot): void {
    this.replayTracker.begin(this.snapshot);
    this.setSnapshot(snapshot);
  }

  /** Turns the alternative source off and goes back to the last live snapshot. */
  stopReplay(): void {
    const resume = this.replayTracker.end();
    if (resume) this.setSnapshot(resume);
    else if (resume === null) this.clearSnapshot();
  }

  /**
   * Detail of a permission request (with its arguments: command, diff...). Demo requests already come complete in the
   * snapshot; real ones come from GET /api/permissions/:id (only with local access).
   */
  async permissionDetail(agentId: string, id: string): Promise<PermissionRequestInfo | undefined> {
    const inline = this.agent(agentId)?.permission;
    if (inline?.id === id && inline.input !== undefined) return inline;
    if (this.mock) return inline?.id === id ? inline : undefined;
    return fetchPermission(id);
  }

  /** Answers a permission request through the office: undefined on success, or the server's error message (already answered...). */
  async decidePermission(id: string, decision: PermissionDecision): Promise<string | undefined> {
    if (!this.mock) return postPermissionDecision(id, decision);
    const snapshot = this.mockOffice.decidePermission(id, decision);
    if (!snapshot) return tr('Este pedido já foi respondido.');
    this.applySnapshot(snapshot);
    return undefined;
  }

  /** Saves the project's character (PUT /api/agents/:id/character): undefined on success, or the error message (name in use...). */
  async saveCharacter(id: string, body: { name: string; seed: number; parts: AppearanceParts }): Promise<string | undefined> {
    return this.characterRequest(id, 'PUT', body);
  }

  /** "Back to the draw": deletes the project's character (DELETE /api/agents/:id/character). */
  async resetCharacter(id: string): Promise<string | undefined> {
    return this.characterRequest(id, 'DELETE', {});
  }

  private async characterRequest(id: string, method: 'PUT' | 'DELETE', body: object): Promise<string | undefined> {
    if (this.mock || this.replayTracker.active) return tr('Editar o personagem só funciona com o escritório ao vivo.');
    return requestCharacter(id, method, body);
  }

  /** Sends a message to an agent: the created message (status `queued`) or the server's error. Without a connection: throws. */
  async sendMessage(
    agentId: string,
    text: string,
    attachments: readonly string[] = [],
  ): Promise<{ message: OutboxMessage } | { error: string }> {
    return this.messages.send(agentId, text, attachments);
  }

  /** Slash commands of the agent's session, for the message box menu (empty when the session has not sent them). */
  async sessionCommands(agentId: string): Promise<SessionCommand[]> {
    return this.messages.commands(agentId);
  }

  /** Uploads an attachment for the next message (`data` is the file in base64): its id, or the reason for the refusal. */
  async uploadMessageAttachment(name: string, type: string, data: string): Promise<{ id: string } | { error: string }> {
    return this.messages.upload({ name, type, data });
  }

  /** Files of the agent's project matching `query`, to mention with `@` in the message box. Without a connection: throws. */
  async projectFiles(agentId: string, query: string): Promise<string[]> {
    return this.messages.files(agentId, query);
  }

  /** Status of a message. null = the server does not know it (404). Without a connection: throws. */
  async messageStatus(id: string): Promise<OutboxMessage | null> {
    return this.messages.status(id);
  }

  private emit<Name extends keyof StoreEvents>(event: Name, value: StoreEvents[Name]): void {
    this.emitter.emit(event, value);
  }

  private setConnection(state: ConnectionState): void {
    if (this.connection === state) return;
    this.connection = state;
    this.emit('connection', state);
  }

  private applySnapshot(snapshot: OfficeSnapshot): void {
    const replaying = this.replayTracker.active;
    const current = replaying ? this.replayTracker.liveSnapshot : this.snapshot;
    if (current && snapshot.rev < current.rev && snapshot.meta.startedAt === current.meta.startedAt) return;
    if (replaying) this.replayTracker.keep(snapshot);
    else this.setSnapshot(snapshot);
    this.checkBuild(snapshot.meta.build);
  }

  private clearSnapshot(): void {
    this.snapshot = null;
    this.agentIndex = new Map();
    this.roomIndex = new Map();
  }

  private setSnapshot(snapshot: OfficeSnapshot): void {
    setEngines(snapshot.engines);
    this.snapshot = snapshot;
    this.agentIndex = new Map(snapshot.agents.map((agent) => [agent.id, agent]));
    this.roomIndex = new Map(snapshot.rooms.map((room) => [room.id, room]));
    this.emit('snapshot', snapshot);
  }

  /** Announces (once) that the server started serving another build of the client. */
  private checkBuild(serverBuild: string | undefined): void {
    if (this.updateAnnounced || this.mock || !serverBuild) return;
    const current = this.pageBuildId;
    if (!current || current === serverBuild) return;
    this.updateAnnounced = true;
    this.emit('update', { build: serverBuild, current });
  }

  private applyFeed(items: FeedItem[]): void {
    if (!items.length) return;
    const { fresh, updated } = classifyFeed(this.feed, items);
    if (updated.length) {
      this.feed = replaceUpdated(this.feed, updated);
      this.emit('feedUpdate', updated);
    }
    if (!fresh.length) return;
    this.feed = appendLimited(this.feed, fresh, FEED_LIMIT);
    this.emit('feed', fresh);
  }

  private startMock(): void {
    if (this.mockOffice.running) return;
    this.setConnection('mock');
    this.mockOffice.start(this.search, {
      snapshot: (snapshot) => this.applySnapshot(snapshot),
      feed: (items) => this.applyFeed(items),
      notice: (notice: Notice) => this.emit('notice', notice),
    });
  }
}
