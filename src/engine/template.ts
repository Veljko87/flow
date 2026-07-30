/**
 * Placeholder resolver — semantics ported from the production Apps Script system:
 *
 * 1. `{{key}}`            — resolved against all sources merged in priority order.
 * 2. `{{NAMESPACE:key}}`  — resolved against one named source only. Namespace
 *                           matching is case-insensitive; a source label may list
 *                           aliases separated by `/`, `,` or `|` ("МЕТА / META").
 * 3. Keys may contain spaces, Cyrillic — any characters except `}`.
 * 4. Values may themselves contain placeholders: multi-pass resolution, max 3
 *    passes, stopping early when a pass changes nothing.
 * 5. Merge priority: later sources override earlier ones (META → doc-specific).
 * 6. Unresolved placeholders render as visible `[NOT FOUND: ns:key]` chips —
 *    never as silent empty strings.
 * 7. `{{image:id}}` / `{{image:HEIGHT:id}}` — images from an Image Library.
 * 8. `{{table:id}}` / `{{Табела:id}}` — formatted table from a table source,
 *    with optional column subset + relabel: `{{table:id:Col,Other=Label}}`.
 *    Footer rows (label prefix «укупно/total/…») render bold with a top border;
 *    numeric cells format to 2 decimals.
 */

import type { ComputedValue, ImageAsset, TableValue } from './types';

export type ResolveSource = {
  /** Label for `{{NAMESPACE:key}}` lookups; may contain `/`-separated aliases. */
  namespace?: string;
  /** Display label for provenance badges (defaults to namespace). */
  label?: string;
  /** Raw key → value; values may contain further placeholders. */
  entries: Record<string, string>;
};

export type ResolveOptions = {
  images?: Record<string, ImageAsset>;
  tables?: { aliases: string[]; table: TableValue }[];
};

export type TableColumnPlan = { index: number; label: string };

export type TemplateSegment =
  | { kind: 'text'; text: string }
  | { kind: 'missing'; ref: string; namespace?: string; key: string }
  | { kind: 'image'; ref: string; name: string; height?: number; asset: ImageAsset }
  | { kind: 'table'; ref: string; name: string; table: TableValue; columns: TableColumnPlan[] };

export type ResolveResult = {
  segments: TemplateSegment[];
  /** ref → source label that supplied the winning value (resolved refs only). */
  provenance: Record<string, string>;
};

export const PLACEHOLDER_RE = /\{\{([^}]+)\}\}/g;
export const MAX_RESOLVE_PASSES = 3;

const IMAGE_NS = new Set(['image', 'слика']);
const TABLE_NS = new Set(['table', 'табела', 'tabela']);
const FOOTER_PREFIXES = ['укупно', 'ukupno', 'total', 'сума', 'suma', 'σ', '∑'];

export function splitAliases(label: string): string[] {
  return label
    .split(/[,/|]/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== '');
}

function parseRef(raw: string): { namespace?: string; key: string; ref: string } {
  const trimmed = raw.trim();
  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    const namespace = trimmed.slice(0, colon).trim();
    const key = trimmed.slice(colon + 1).trim();
    if (namespace !== '' && key !== '') return { namespace, key, ref: `${namespace}:${key}` };
  }
  return { key: trimmed, ref: trimmed };
}

function isBlockNamespace(namespace: string | undefined): boolean {
  if (namespace === undefined) return false;
  const ns = namespace.toLowerCase();
  return IMAGE_NS.has(ns) || TABLE_NS.has(ns);
}

type Hit = { value: string; label: string };

type LookupTables = {
  merged: Record<string, Hit>;
  namespaced: Map<string, Record<string, Hit>>;
};

function buildLookup(sources: readonly ResolveSource[]): LookupTables {
  const merged: Record<string, Hit> = {};
  const namespaced = new Map<string, Record<string, Hit>>();
  for (const source of sources) {
    const aliases = source.namespace ? splitAliases(source.namespace) : [];
    const label = source.label ?? source.namespace ?? 'input';
    for (const [rawKey, value] of Object.entries(source.entries)) {
      const key = rawKey.trim();
      if (key === '') continue;
      merged[key] = { value, label };
      for (const alias of aliases) {
        const bucket = namespaced.get(alias) ?? {};
        bucket[key] = { value, label };
        namespaced.set(alias, bucket);
      }
    }
  }
  return { merged, namespaced };
}

function lookup(tables: LookupTables, namespace: string | undefined, key: string): Hit | undefined {
  if (namespace !== undefined) {
    const bucket = tables.namespaced.get(namespace.toLowerCase());
    return bucket !== undefined && Object.prototype.hasOwnProperty.call(bucket, key)
      ? bucket[key]
      : undefined;
  }
  return Object.prototype.hasOwnProperty.call(tables.merged, key) ? tables.merged[key] : undefined;
}

/** Parse `id` or `id:Col,Other=Label` into identifier + column plan builder. */
function parseTableKey(key: string): { id: string; colspec?: string } {
  const colon = key.indexOf(':');
  if (colon > 0) return { id: key.slice(0, colon).trim(), colspec: key.slice(colon + 1).trim() };
  return { id: key.trim() };
}

function planColumns(table: TableValue, colspec: string | undefined): TableColumnPlan[] {
  const all = table.columns.map((c, index) => ({ index, label: c.name }));
  if (!colspec) return all;
  const plan: TableColumnPlan[] = [];
  for (const part of colspec.split(',')) {
    const eq = part.indexOf('=');
    const name = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase();
    const label = eq >= 0 ? part.slice(eq + 1).trim() : undefined;
    const found = table.columns.findIndex((c) => c.name.trim().toLowerCase() === name);
    if (found >= 0) plan.push({ index: found, label: label ?? table.columns[found].name });
  }
  return plan.length > 0 ? plan : all;
}

function parseImageKey(key: string): { name: string; height?: number } {
  const match = /^(\d+)\s*:\s*(.+)$/.exec(key);
  if (match) return { name: match[2].trim(), height: Number(match[1]) };
  return { name: key.trim() };
}

/**
 * Resolve a template against prioritized sources. Returns segments (text,
 * missing chips, images, tables) plus provenance for source badges.
 */
export function resolveTemplateDetailed(
  template: string,
  sources: readonly ResolveSource[],
  options: ResolveOptions = {},
  maxPasses: number = MAX_RESOLVE_PASSES,
): ResolveResult {
  const tables = buildLookup(sources);
  const provenance: Record<string, string> = {};

  let text = template;
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    text = text.replace(PLACEHOLDER_RE, (whole, rawRef: string) => {
      const { namespace, key, ref } = parseRef(rawRef);
      if (key === '' || isBlockNamespace(namespace)) return whole;
      const hit = lookup(tables, namespace, key);
      if (hit === undefined || hit.value === whole) return whole;
      changed = true;
      if (!(ref in provenance)) provenance[ref] = hit.label;
      return hit.value;
    });
    if (!changed) break;
  }

  const tableSources = options.tables ?? [];
  const findTable = (id: string): { aliases: string[]; table: TableValue } | undefined => {
    const wanted = id.trim().toLowerCase();
    return tableSources.find((t) => t.aliases.includes(wanted));
  };

  const segments: TemplateSegment[] = [];
  let last = 0;
  PLACEHOLDER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PLACEHOLDER_RE.exec(text)) !== null) {
    const { namespace, key, ref } = parseRef(match[1]);
    if (key === '') continue; // `{{ }}` is literal text, not a placeholder
    const pushText = () => {
      if (match !== null && match.index > last) {
        segments.push({ kind: 'text', text: text.slice(last, match.index) });
      }
    };
    const ns = namespace?.toLowerCase();

    if (ns !== undefined && IMAGE_NS.has(ns)) {
      const { name, height } = parseImageKey(key);
      const asset = options.images?.[name];
      pushText();
      if (asset && asset.src !== '') {
        segments.push({ kind: 'image', ref, name, height, asset });
        provenance[ref] = 'images';
      } else {
        segments.push({ kind: 'missing', ref, namespace, key });
      }
    } else if (ns !== undefined && TABLE_NS.has(ns)) {
      const { id, colspec } = parseTableKey(key);
      const found = findTable(id);
      pushText();
      if (found) {
        segments.push({
          kind: 'table',
          ref,
          name: id,
          table: found.table,
          columns: planColumns(found.table, colspec),
        });
        provenance[ref] = id;
      } else {
        segments.push({ kind: 'missing', ref, namespace, key });
      }
    } else {
      pushText();
      segments.push({ kind: 'missing', ref, namespace, key });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return { segments, provenance };
}

export function resolveTemplate(
  template: string,
  sources: readonly ResolveSource[],
  options: ResolveOptions = {},
  maxPasses: number = MAX_RESOLVE_PASSES,
): TemplateSegment[] {
  return resolveTemplateDetailed(template, sources, options, maxPasses).segments;
}

/** Flatten segments to plain text (missing → `[NOT FOUND: ref]`); used by exports. */
export function resolveToText(segments: readonly TemplateSegment[]): string {
  return segments
    .map((seg) => {
      switch (seg.kind) {
        case 'text':
          return seg.text;
        case 'missing':
          return `[NOT FOUND: ${seg.ref}]`;
        default:
          return `{{${seg.ref}}}`;
      }
    })
    .join('');
}

/**
 * Partial resolution for Template nodes: resolved values are substituted,
 * everything unresolved (and every image/table block) is emitted back as a
 * `{{ref}}` placeholder so a downstream Document can finish the job.
 */
export function resolveToTemplateText(segments: readonly TemplateSegment[]): string {
  return segments
    .map((seg) => (seg.kind === 'text' ? seg.text : `{{${seg.ref}}}`))
    .join('');
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** True for summary rows detected by first-cell label prefix (Укупно, Total…). */
export function isFooterRow(row: readonly (string | number)[]): boolean {
  const first = String(row[0] ?? '').trim().toLowerCase();
  return FOOTER_PREFIXES.some((p) => first.startsWith(p));
}

/** Format a table cell: numeric values render with exactly 2 decimals. */
export function formatCell(cell: string | number): { text: string; numeric: boolean } {
  if (typeof cell === 'number') return { text: cell.toFixed(2), numeric: true };
  const trimmed = cell.trim();
  if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return { text: Number(trimmed).toFixed(2), numeric: true };
  }
  return { text: cell, numeric: false };
}

function renderTableHtml(seg: Extract<TemplateSegment, { kind: 'table' }>): string {
  const head = seg.columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const body = seg.table.rows
    .map((row) => {
      const cells = seg.columns
        .map((c) => {
          const { text, numeric } = formatCell(row[c.index] ?? '');
          return `<td${numeric ? ' class="num"' : ''}>${escapeHtml(text)}</td>`;
        })
        .join('');
      return `<tr${isFooterRow(row) ? ' class="doc-footer"' : ''}>${cells}</tr>`;
    })
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * Rich-text sentinels for the full-page editor's inline/block formatting
 * (bold/italic/underline, alignment, lists, manual page breaks). These live
 * in the Unicode Private Use Area, so they can never occur in ordinary text
 * — a user typing or importing data can't accidentally produce one, and
 * `escapeHtml` never touches them (it only escapes `&<>"`). That's what lets
 * `expandRichMarkers` turn them into real tags AFTER escaping: every
 * character that came from a resolved value stays safely escaped, while the
 * editor's own formatting still renders. See `nodes/DocumentNode/richEditor.ts`
 * for the DOM <-> sentinel-text conversion.
 */
export const RICH_MARK = {
  boldOpen: '',
  boldClose: '',
  italicOpen: '',
  italicClose: '',
  underlineOpen: '',
  underlineClose: '',
  alignCenter: '',
  alignRight: '',
  bulletItem: '',
  numberItem: '',
  pageBreak: '',
} as const;

const SENTINEL_RE = /[-]/;

function expandInlineMarks(line: string): string {
  return line
    .split(RICH_MARK.boldOpen)
    .join('<b>')
    .split(RICH_MARK.boldClose)
    .join('</b>')
    .split(RICH_MARK.italicOpen)
    .join('<i>')
    .split(RICH_MARK.italicClose)
    .join('</i>')
    .split(RICH_MARK.underlineOpen)
    .join('<u>')
    .split(RICH_MARK.underlineClose)
    .join('</u>');
}

const BLOCK_MARKS: string[] = [
  RICH_MARK.pageBreak,
  RICH_MARK.bulletItem,
  RICH_MARK.numberItem,
  RICH_MARK.alignCenter,
  RICH_MARK.alignRight,
];

/**
 * Block sentinels are only recognized via `line.startsWith(mark)`, but the
 * DOM serializer that produces this text can't always guarantee one landed
 * at the start of a line (e.g. a list immediately follows inline text with
 * no `\n` between them). Force a line break before any block mark that
 * doesn't already have one, so detection below never misses it.
 */
export function normalizeBlockBoundaries(text: string): string {
  let out = '';
  for (const ch of text) {
    if (BLOCK_MARKS.includes(ch) && out.length > 0 && !out.endsWith('\n')) out += '\n';
    out += ch;
  }
  return out;
}

/**
 * Expand rich-text sentinel markers into real HTML tags. Call this AFTER
 * `escapeHtml` — never before. A no-op (and zero risk) for any template that
 * doesn't use the full-page editor's formatting.
 */
export function expandRichMarkers(escapedText: string): string {
  if (!SENTINEL_RE.test(escapedText)) return escapedText;
  const lines = normalizeBlockBoundaries(escapedText).split('\n');
  const out: string[] = [];
  let listMode: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (listMode) out.push(listMode === 'ul' ? '</ul>' : '</ol>');
    listMode = null;
  };
  for (const line of lines) {
    if (line.startsWith(RICH_MARK.pageBreak)) {
      closeList();
      out.push('<div class="page-break"></div>');
      continue;
    }
    if (line.startsWith(RICH_MARK.bulletItem)) {
      if (listMode !== 'ul') {
        closeList();
        out.push('<ul>');
        listMode = 'ul';
      }
      out.push(`<li>${expandInlineMarks(line.slice(1))}</li>`);
      continue;
    }
    if (line.startsWith(RICH_MARK.numberItem)) {
      if (listMode !== 'ol') {
        closeList();
        out.push('<ol>');
        listMode = 'ol';
      }
      out.push(`<li>${expandInlineMarks(line.slice(1))}</li>`);
      continue;
    }
    closeList();
    if (line.startsWith(RICH_MARK.alignCenter)) {
      out.push(`<div style="text-align:center">${expandInlineMarks(line.slice(1))}</div>`);
    } else if (line.startsWith(RICH_MARK.alignRight)) {
      out.push(`<div style="text-align:right">${expandInlineMarks(line.slice(1))}</div>`);
    } else {
      out.push(expandInlineMarks(line));
    }
  }
  closeList();
  return out.join('\n');
}

/** Render segments to HTML; unresolved placeholders become visible amber chips. */
export function renderTemplateHtml(segments: readonly TemplateSegment[]): string {
  return segments
    .map((seg) => {
      switch (seg.kind) {
        case 'text':
          return expandRichMarkers(escapeHtml(seg.text));
        case 'missing':
          return `<span class="chip-missing">[NOT FOUND: ${escapeHtml(seg.ref)}]</span>`;
        case 'image': {
          const height = seg.height !== undefined ? ` style="height:${seg.height}px"` : '';
          return `<img src="${escapeHtml(seg.asset.src)}" alt="${escapeHtml(seg.name)}"${height} />`;
        }
        case 'table':
          return renderTableHtml(seg);
      }
    })
    .join('');
}

/** Every `{{ref}}` token currently present in a template, lowercased for comparison. */
function extractPlaceholderRefs(template: string): Set<string> {
  const refs = new Set<string>();
  PLACEHOLDER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PLACEHOLDER_RE.exec(template)) !== null) {
    const ref = match[1].trim();
    if (ref !== '') refs.add(ref.toLowerCase());
  }
  return refs;
}

/**
 * The single placeholder a connected source's pill inserts on click — the
 * whole-table block for tables, the first registered name for images,
 * otherwise the source's own name.
 */
export function sourcePrimaryRef(name: string, value: ComputedValue): string {
  if (value.type === 'table') {
    const alias = (name.split(/[,/|]/)[0] ?? name).trim();
    return `Табела:${alias}`;
  }
  if (value.type === 'image') {
    const first = Object.keys(value.value)[0];
    return first ? `image:${first}` : 'image:name';
  }
  return name.trim();
}

/** True if any placeholder derivable from this source already appears in the template. */
export function isSourceReferenced(name: string, value: ComputedValue, template: string): boolean {
  const present = extractPlaceholderRefs(template);
  if (value.type === 'table') {
    const alias = (name.split(/[,/|]/)[0] ?? name).trim().toLowerCase();
    if (present.has(`table:${alias}`) || present.has(`табела:${alias}`) || present.has(`tabela:${alias}`)) {
      return true;
    }
    return value.value.rows.some((row) => {
      const key = String(row[0] ?? '').trim().toLowerCase();
      return key !== '' && present.has(`${alias}:${key}`);
    });
  }
  if (value.type === 'image') {
    // Strip the optional `{{image:HEIGHT:name}}` height prefix before comparing.
    const referencedNames = new Set<string>();
    for (const ref of present) {
      const colon = ref.indexOf(':');
      if (colon <= 0) continue;
      const ns = ref.slice(0, colon);
      if (ns !== 'image' && ns !== 'слика') continue;
      const key = ref.slice(colon + 1);
      const heightMatch = /^\d+\s*:\s*(.+)$/.exec(key);
      referencedNames.add((heightMatch ? heightMatch[1] : key).trim());
    }
    return Object.keys(value.value).some((imgName) => referencedNames.has(imgName.toLowerCase()));
  }
  return present.has(name.trim().toLowerCase());
}
