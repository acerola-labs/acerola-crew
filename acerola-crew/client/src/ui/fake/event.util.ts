// Fake events of the regression nets of the UI components: plain objects with the fields the handlers read.

/** A fake event: just the fields the handlers of the UI read. */
export interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget: unknown;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [field: string]: unknown;
}

/** Event handler as the fake elements store it. */
export type FakeHandler = (event: FakeEvent) => void;

/** A registered handler and whether it runs only once. */
export interface Listener {
  handler: FakeHandler;
  once: boolean;
}

/** Builds an event with the given fields. */
export function makeEvent(type: string, fields: Record<string, unknown> = {}): FakeEvent & Event {
  const event = {
    type,
    target: null,
    currentTarget: null,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    stopPropagation() {
      event.propagationStopped = true;
    },
    ...fields,
  } as FakeEvent & Event;
  return event;
}
