// Drag and drop of the sidebar: dragging a room header reorders the rooms; dragging the row of a main agent reorders the agents
// of the same room. The order is saved in the browser (roomorder.util.ts, agentorder.util.ts).
import type { UiContext } from '../context.type';
import { moveAgent } from '../agentorder.util';
import { moveRoom } from '../roomorder.util';
import type { AgentNode } from '../model.module';

const DROP_MARKS = ['is-drop-before', 'is-drop-after'];

/** What a draggable header does at each step of a drag. */
interface ReorderSteps {
  /** CSS selector of the headers that may carry a drop mark (to clear them all). */
  header: string;
  /** The drag started: remembers it and returns the text carried by the drag. */
  start(): string;
  /** The drag ended (dropped or cancelled). */
  end(): void;
  /** Whether the dragged item may be dropped on this header. */
  canDrop(): boolean;
  /** Dropped on this header, before or after its middle. */
  drop(after: boolean): void;
}

/** Whether the pointer is in the lower half of the header. */
function isInLowerHalf(head: HTMLElement, event: DragEvent): boolean {
  const box = head.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2;
}

/** Wires the five drag events of a header to the steps of a reorder. */
function wireReorder(head: HTMLElement, root: HTMLElement, steps: ReorderSteps): void {
  head.draggable = true;
  const clearMarks = () => {
    for (const marked of root.querySelectorAll(`${steps.header}.is-drop-before, ${steps.header}.is-drop-after`))
      marked.classList.remove(...DROP_MARKS);
  };
  head.addEventListener('dragstart', (event) => {
    const payload = steps.start();
    head.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', payload);
    }
  });
  head.addEventListener('dragend', () => {
    steps.end();
    head.classList.remove('is-dragging');
    clearMarks();
  });
  head.addEventListener('dragover', (event) => {
    if (!steps.canDrop()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearMarks();
    head.classList.add(isInLowerHalf(head, event) ? 'is-drop-after' : 'is-drop-before');
  });
  head.addEventListener('dragleave', () => head.classList.remove(...DROP_MARKS));
  head.addEventListener('drop', (event) => {
    clearMarks();
    if (!steps.canDrop()) return;
    event.preventDefault();
    steps.drop(isInLowerHalf(head, event));
  });
}

/** The drag-and-drop state of the sidebar and the wiring of the room headers and agent rows. */
export class SidebarReorder {
  /** Agents of each room in the order shown (for drag and drop). */
  private shown = new Map<string, AgentNode[]>();
  private dragging: { id: string; room: string } | null = null;
  /** Room being dragged (to reorder the rooms) and the order shown now. */
  private draggingRoom: string | null = null;
  private shownRooms: string[] = [];

  constructor(
    private ctx: UiContext,
    private root: () => HTMLElement,
  ) {}

  /** Records the order of the rooms as drawn. */
  setShownRooms(roomIds: string[]): void {
    this.shownRooms = roomIds;
  }

  /** Records the order of the agents of a room as drawn. */
  setShownAgents(roomId: string, nodes: AgentNode[]): void {
    this.shown.set(roomId, nodes);
  }

  /** Dragging the header of a room reorders the rooms of the list. */
  wireRoom(head: HTMLElement, roomId: string): void {
    wireReorder(head, this.root(), {
      header: '.ui-room__head',
      start: () => {
        this.draggingRoom = roomId;
        return roomId;
      },
      end: () => {
        this.draggingRoom = null;
      },
      canDrop: () => !!this.draggingRoom && this.draggingRoom !== roomId,
      drop: (after) => {
        if (moveRoom(this.shownRooms, this.draggingRoom!, roomId, after)) this.ctx.invalidate();
      },
    });
  }

  /** Dragging the row of a main agent reorders the agents of the same room. */
  wireAgent(head: HTMLElement): void {
    const agentId = () => head.dataset.id ?? '';
    const roomId = () => head.dataset.room ?? '';
    wireReorder(head, this.root(), {
      header: '.ui-node__head',
      start: () => {
        this.dragging = { id: agentId(), room: roomId() };
        return agentId();
      },
      end: () => {
        this.dragging = null;
      },
      canDrop: () => !!this.dragging && this.dragging.room === roomId() && this.dragging.id !== agentId(),
      drop: (after) => {
        const { room, id } = this.dragging!;
        const shown = this.shown.get(room) ?? [];
        if (
          moveAgent(
            room,
            shown,
            (node) => node.agent.id,
            (node) => node.agent.sessionId,
            id,
            agentId(),
            after,
          )
        )
          this.ctx.invalidate();
      },
    });
  }
}
