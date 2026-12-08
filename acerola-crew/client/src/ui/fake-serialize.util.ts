// Stable text form of a fake DOM tree, used to record and compare what the UI components build.
import { FakeText, type FakeElement, type FakeNode } from './fake-element.util';

const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (text: string): string => escapeText(text).replace(/"/g, '&quot;');

/** Attributes of the element in a stable order (sorted names, sorted classes, sorted style). */
function serializeAttrs(node: FakeElement): string {
  const pairs = new Map(node.attrs);
  if (pairs.has('class')) pairs.set('class', pairs.get('class')!.split(/\s+/).filter(Boolean).sort().join(' '));
  if (node.style.props.size) {
    const declarations = [...node.style.props].map(([name, value]) => `${name}:${value}`);
    pairs.set('style', declarations.sort().join(';'));
  }
  if (node.disabled) pairs.set('disabled', '');
  return [...pairs]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
    .join('');
}

/** Stable text form of a node: attributes sorted, children in order, form values included. */
export function serialize(node: FakeNode): string {
  if (node instanceof FakeText) return escapeText(node.data);
  const inner = node.rawHtml ?? node.children.map((child) => serialize(child)).join('');
  if (node.tagName === '#fragment') return inner;
  const value = node.value ? ` value="${escapeAttr(node.value)}"` : '';
  return `<${node.tagName}${serializeAttrs(node)}${value}>${inner}</${node.tagName}>`;
}
