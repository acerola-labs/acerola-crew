// Types of the small markdown renderer: the block and inline tokens produced by the tokenizers.

/** An inline token inside a block (plain text, code, emphasis or a link). */
export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'link'; text: string; href: string };

/** One item of a list block. */
export interface MdListItem {
  /** Nesting level (0 = first level). */
  depth: number;
  /** Original marker: "-", "*", "+" or "1.", "2)"... */
  marker: string;
  ordered: boolean;
  text: string;
}

/** Horizontal alignment of a table column (null = none given). */
export type MdAlign = 'left' | 'center' | 'right' | null;

/** A block-level token. */
export type MdBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'list'; ordered: boolean; items: MdListItem[] }
  | { type: 'quote'; text: string }
  | { type: 'table'; align: MdAlign[]; head: string[] | null; rows: string[][] }
  | { type: 'rule' };
