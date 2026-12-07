// A minimal typed event emitter: subscribers by event name, with a failing subscriber never breaking the others.

/** Emits events of a fixed map (name -> payload) to subscribers; a throwing subscriber is logged and skipped. */
export class TypedEmitter<Events extends object> {
  private subscribers: { [Name in keyof Events]?: Set<(value: Events[Name]) => void> } = {};

  /** Subscribes to an event. Returns the function that unsubscribes. */
  on<Name extends keyof Events>(event: Name, subscriber: (value: Events[Name]) => void): () => void {
    const set = (this.subscribers[event] ??= new Set());
    set.add(subscriber);
    return () => void set.delete(subscriber);
  }

  /** Delivers the payload to every subscriber of the event. */
  emit<Name extends keyof Events>(event: Name, value: Events[Name]): void {
    this.subscribers[event]?.forEach((subscriber) => {
      try {
        subscriber(value);
      } catch (error) {
        console.error(`[store] listener of "${String(event)}" failed`, error);
      }
    });
  }
}
