export type ValueType = 'string' | 'number' | 'table' | 'image' | 'html' | 'context';

export type TableValue = {
  columns: { name: string; type: 'string' | 'number' }[];
  rows: (string | number)[][];
};

/** A named image registered in an Image Library node. */
export type ImageAsset = {
  /** Data URL; empty string when the blob must be re-uploaded after import. */
  src: string;
  /** Natural pixel dimensions, captured at upload time. */
  w: number;
  h: number;
};

export type ComputedValue =
  | { type: 'string'; value: string }
  | { type: 'number'; value: number }
  | { type: 'table'; value: TableValue }
  | { type: 'image'; value: Record<string, ImageAsset> }
  | { type: 'html'; value: string }
  | { type: 'context'; value: string };

/** All outputs of a single node, keyed by output handle id. */
export type NodeOutputs = Record<string, ComputedValue>;

/** Per-type handle colors — resolved from theme CSS variables. */
export const TYPE_COLORS: Record<ValueType, string> = {
  string: 'var(--handle-string)',
  number: 'var(--handle-number)',
  table: 'var(--handle-table)',
  image: 'var(--handle-image)',
  html: 'var(--handle-html)',
  context: 'var(--handle-context)',
};

export function displayValue(v: ComputedValue | undefined): string {
  if (!v) return '—';
  switch (v.type) {
    case 'number':
      return String(Number(v.value.toFixed(4)));
    case 'table':
      return `table ${v.value.rows.length}×${v.value.columns.length}`;
    case 'image':
      return `${Object.keys(v.value).length} image(s)`;
    default:
      return String(v.value);
  }
}
