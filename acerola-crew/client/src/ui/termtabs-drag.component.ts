// Drag and drop of the tabs of the terminal window: dragging a tab over another marks where it would land.

/** A reorder the user asked for: put `from` before (or, with `after`, behind) `to`. */
export interface TabMove {
  from: string;
  to: string;
  after: boolean;
}

/** Class marks of the drop position. */
const DROP_BEFORE = 'is-drop-before';
const DROP_AFTER = 'is-drop-after';

/** Makes the tabs of a container draggable. */
export class TabDragger {
  /** Tab being dragged (agent id). */
  private dragging: string | null = null;

  constructor(
    private container: HTMLElement,
    private onMove: (move: TabMove) => void,
  ) {}

  /** Wires the drag events of one tab (identified by its `data-id`). */
  wire(tab: HTMLElement): void {
    tab.addEventListener('dragstart', (event) => this.onDragStart(tab, event));
    tab.addEventListener('dragend', () => this.onDragEnd(tab));
    tab.addEventListener('dragover', (event) => this.onDragOver(tab, event));
    tab.addEventListener('dragleave', () => tab.classList.remove(DROP_BEFORE, DROP_AFTER));
    tab.addEventListener('drop', (event) => this.onDrop(tab, event));
  }

  private onDragStart(tab: HTMLElement, event: DragEvent): void {
    this.dragging = tab.dataset.id ?? null;
    tab.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', this.dragging ?? '');
    }
  }

  private onDragEnd(tab: HTMLElement): void {
    this.dragging = null;
    tab.classList.remove('is-dragging');
    this.clearMarks();
  }

  private onDragOver(tab: HTMLElement, event: DragEvent): void {
    if (!this.dragging || this.dragging === tab.dataset.id) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const after = this.isAfter(tab, event.clientX);
    this.clearMarks();
    tab.classList.add(after ? DROP_AFTER : DROP_BEFORE);
  }

  private onDrop(tab: HTMLElement, event: DragEvent): void {
    event.preventDefault();
    const from = this.dragging;
    const target = tab.dataset.id;
    this.clearMarks();
    if (!from || !target || from === target) return;
    this.onMove({ from, to: target, after: this.isAfter(tab, event.clientX) });
  }

  /** Whether the pointer is on the right half of the tab. */
  private isAfter(tab: HTMLElement, x: number): boolean {
    const box = tab.getBoundingClientRect();
    return x > box.left + box.width / 2;
  }

  private clearMarks(): void {
    for (const tab of this.container.querySelectorAll(`.${DROP_BEFORE}, .${DROP_AFTER}`)) tab.classList.remove(DROP_BEFORE, DROP_AFTER);
  }
}
