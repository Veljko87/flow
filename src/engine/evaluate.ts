import type { DocumentNodeData, FluxNode } from '../nodes/types';
import { evaluateFormula, sanitizeVarName } from './formula';
import { formatDate, offsetDate } from './dateUtils';
import {
  renderTemplateHtml,
  resolveTemplate,
  resolveTemplateDetailed,
  resolveToTemplateText,
  splitAliases,
} from './template';
import type { ResolveOptions, ResolveResult, ResolveSource } from './template';
import { displayValue } from './types';
import type { ComputedValue, ImageAsset, NodeOutputs, TableValue } from './types';
import { getFunctionScope } from '../function-packs';
import { combineContext } from './context';

/** One resolved incoming connection for a node being evaluated. */
export type NodeInput = {
  edgeId: string;
  /** Raw source name — a data-row key, var name, or namespace label. May contain spaces/Cyrillic. */
  name: string;
  targetHandle: string;
  value: ComputedValue;
};

/** The subset of NodeInput the document resolver needs (shared with the preview UI). */
export type DocumentInput = Pick<NodeInput, 'edgeId' | 'name' | 'value' | 'targetHandle'>;

/** Infer a scalar ComputedValue from raw user text (numeric-looking → number). */
export function inferScalar(raw: string): ComputedValue {
  const trimmed = raw.trim();
  if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return { type: 'number', value: Number(trimmed) };
  }
  return { type: 'string', value: raw };
}

function toText(v: ComputedValue): string {
  switch (v.type) {
    case 'number':
    case 'table':
      return displayValue(v);
    default:
      return String(v.value);
  }
}

function tableToEntries(table: TableValue): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const row of table.rows) {
    const key = String(row[0] ?? '').trim();
    if (key === '') continue;
    entries[key] = String(row[1] ?? '');
  }
  return entries;
}

/**
 * Turn a document's inputs into prioritized ResolveSources. Order follows the
 * node's user-reorderable `order` list (edge ids); later sources override
 * earlier ones. Table-typed inputs (Data-node bundles) become namespaced
 * sources; scalars become single-entry sources.
 */
export function buildDocumentSources(
  inputs: readonly DocumentInput[],
  order: readonly string[],
): ResolveSource[] {
  const index = new Map(order.map((edgeId, i) => [edgeId, i]));
  const sorted = [...inputs].sort(
    (a, b) =>
      (index.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
      (index.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
  );
  const sources: ResolveSource[] = [];
  for (const input of sorted) {
    if (input.value.type === 'image') continue; // image libraries feed ResolveOptions
    if (input.value.type === 'table') {
      sources.push({
        namespace: input.name,
        label: input.name,
        entries: tableToEntries(input.value.value),
      });
    } else {
      const key = input.name.trim() === '' ? 'value' : input.name.trim();
      sources.push({ label: key, entries: { [key]: toText(input.value) } });
    }
  }
  return sources;
}

/** Collect image maps and table sources for `{{image:…}}` / `{{table:…}}` blocks. */
export function buildResolveOptions(inputs: readonly DocumentInput[]): ResolveOptions {
  const images: Record<string, ImageAsset> = {};
  const tables: { aliases: string[]; table: TableValue }[] = [];
  for (const input of inputs) {
    if (input.value.type === 'image') {
      Object.assign(images, input.value.value);
    } else if (input.value.type === 'table') {
      const aliases = [...new Set([...splitAliases(input.name), input.name.trim().toLowerCase()])];
      tables.push({ aliases, table: input.value.value });
    }
  }
  return { images, tables };
}

/**
 * Shared document render pipeline (evaluation, preview inspector, exports):
 * sources in priority order + image/table options + detailed resolution.
 */
export function computeDocumentRender(
  inputs: readonly DocumentInput[],
  data: Pick<DocumentNodeData, 'template' | 'order'>,
): ResolveResult & { sources: ResolveSource[]; options: ResolveOptions } {
  const sources = buildDocumentSources(inputs, data.order);
  const options = buildResolveOptions(inputs);
  return { sources, options, ...resolveTemplateDetailed(data.template, sources, options) };
}

/**
 * Pure, synchronous evaluation of a single node given its resolved inputs.
 * Throws with a user-readable message on failure; the store surfaces it inline.
 */
export function evaluateNode(
  node: FluxNode,
  inputs: readonly NodeInput[],
  now: Date = new Date(),
): NodeOutputs {
  switch (node.type) {
    case 'data': {
      const out: NodeOutputs = {};
      const bundleRows: string[][] = [];
      for (const row of node.data.rows) {
        const key = row.key.trim();
        if (key === '') continue;
        out[row.id] = inferScalar(row.value);
        bundleRows.push([key, row.value]);
      }
      // Whole-node bundle: lets a Document consume this node as a namespace source.
      out.src = {
        type: 'table',
        value: {
          columns: [
            { name: 'key', type: 'string' },
            { name: 'value', type: 'string' },
          ],
          rows: bundleRows,
        },
      };
      return out;
    }
    case 'input': {
      if (node.data.control === 'text') {
        return { out: { type: 'string', value: node.data.textValue } };
      }
      return { out: { type: 'number', value: node.data.numberValue } };
    }
    case 'formula': {
      if (node.data.expression.trim() === '') return {};
      const vars: Record<string, number | string> = {};
      for (const input of inputs) {
        if (input.value.type === 'number' || input.value.type === 'string') {
          vars[sanitizeVarName(input.name)] = input.value.value;
        }
      }
      const result = evaluateFormula(node.data.expression, vars, getFunctionScope());
      return {
        out:
          typeof result === 'number'
            ? { type: 'number', value: result }
            : { type: 'string', value: result },
      };
    }
    case 'date': {
      const d = offsetDate(now, node.data.offset, node.data.unit);
      return { out: { type: 'string', value: formatDate(d, node.data.format) } };
    }
    case 'combiner': {
      const orderIndex = new Map(node.data.order.map((edgeId, i) => [edgeId, i]));
      const sorted = [...inputs].sort(
        (a, b) =>
          (orderIndex.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
          (orderIndex.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
      );
      const value = sorted.map((input) => toText(input.value)).join(node.data.separator);
      return { out: { type: 'string', value } };
    }
    case 'document': {
      const { segments } = computeDocumentRender(inputs, node.data);
      return { out: { type: 'html', value: renderTemplateHtml(segments) } };
    }
    case 'template': {
      const sources = buildDocumentSources(inputs, node.data.order);
      const segments = resolveTemplate(node.data.template, sources);
      return { out: { type: 'string', value: resolveToTemplateText(segments) } };
    }
    case 'imageLibrary': {
      const map: Record<string, ImageAsset> = {};
      for (const image of node.data.images) {
        const name = image.name.trim();
        if (name === '') continue;
        map[name] = { src: image.src, w: image.w, h: image.h };
      }
      return { out: { type: 'image', value: map } };
    }
    case 'table': {
      // A connected source (e.g. a Data node's key/value bundle) drives the
      // table live; otherwise fall back to the manually-edited grid.
      const upstream = inputs.find(
        (i): i is NodeInput & { value: { type: 'table'; value: TableValue } } =>
          i.targetHandle === 'in' && i.value.type === 'table',
      );
      return { out: { type: 'table', value: upstream ? upstream.value.value : node.data.table } };
    }
    case 'file': {
      if (node.data.text === null) return {}; // nothing uploaded yet
      if (node.data.interpretation === 'table' && node.data.parsedTable !== null) {
        return { out: { type: 'table', value: node.data.parsedTable } };
      }
      return { out: { type: 'context', value: node.data.text } };
    }
    case 'weblink': {
      if (node.data.cachedText === null) return {};
      return { out: { type: 'context', value: node.data.cachedText } };
    }
    case 'instruction':
    case 'translator': {
      // Async: the LLM runner streams into transient state, then persists here.
      if (node.data.cachedText === null) return {};
      return { out: { type: 'string', value: node.data.cachedText } };
    }
    case 'group':
      return {}; // visual container — batch execution lives in the store
    case 'note':
      return { out: { type: 'string', value: node.data.text } };
    case 'contextCombiner': {
      const orderIndex = new Map(node.data.order.map((edgeId, i) => [edgeId, i]));
      const sorted = [...inputs].sort(
        (a, b) =>
          (orderIndex.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
          (orderIndex.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
      );
      const sources = sorted.flatMap((input) =>
        input.value.type === 'context' || input.value.type === 'string'
          ? [{ label: input.name, text: String(input.value.value) }]
          : [],
      );
      return { out: { type: 'context', value: combineContext(sources).text } };
    }
    case 'chart':
      return {}; // terminal visual node
    case 'api': {
      // Async: the runner stores the last successful fetch in node data
      // (stale-while-revalidate + skip-if-cached survive reloads).
      if (node.data.cachedJson === null) return {};
      const parsed: unknown = JSON.parse(node.data.cachedJson);
      if (typeof parsed === 'number' && Number.isFinite(parsed)) {
        return { out: { type: 'number', value: parsed } };
      }
      if (typeof parsed === 'string') return { out: { type: 'string', value: parsed } };
      return { out: { type: 'string', value: JSON.stringify(parsed) } };
    }
    default:
      throw new Error('Unknown node type');
  }
}
