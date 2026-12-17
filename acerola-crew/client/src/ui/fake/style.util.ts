// Small pieces of the fake DOM used by the regression nets of the UI components: the style declaration and the class
// list of an element.

/** Anything with an attribute map (the fake element). */
export interface HasAttributes {
  readonly attrs: Map<string, string>;
}

/** Style declaration that remembers every property written; plain property writes (`style.left = ...`) are kept too. */
export class FakeStyle {
  readonly props = new Map<string, string>();

  constructor() {
    return new Proxy(this, {
      get: (self, name: string) => (name in self ? Reflect.get(self, name) : (self.props.get(name) ?? '')),
      set: (self, name: string, value: string) => {
        self.props.set(name, String(value));
        return true;
      },
    });
  }

  setProperty(name: string, value: string): void {
    this.props.set(name, String(value));
  }

  getPropertyValue(name: string): string {
    return this.props.get(name) ?? '';
  }

  removeProperty(name: string): void {
    this.props.delete(name);
  }
}

/** Class list that keeps the tokens in insertion order and writes them back to the class attribute. */
export class FakeClassList {
  constructor(private readonly owner: HasAttributes) {}

  private tokens(): string[] {
    return (this.owner.attrs.get('class') ?? '').split(/\s+/).filter(Boolean);
  }

  private write(tokens: string[]): void {
    this.owner.attrs.set('class', tokens.join(' '));
  }

  add(...names: string[]): void {
    const tokens = this.tokens();
    for (const name of names) if (!tokens.includes(name)) tokens.push(name);
    this.write(tokens);
  }

  remove(...names: string[]): void {
    this.write(this.tokens().filter((token) => !names.includes(token)));
  }

  contains(name: string): boolean {
    return this.tokens().includes(name);
  }

  toggle(name: string, force?: boolean): boolean {
    const wanted = force ?? !this.contains(name);
    if (wanted) this.add(name);
    else this.remove(name);
    return wanted;
  }
}
