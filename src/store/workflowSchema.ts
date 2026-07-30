import { z } from 'zod';
import type { Edge } from '@xyflow/react';
import { PLACEHOLDER_RE, splitAliases } from '../engine/template';
import { getPackIds, packsUsedIn } from '../function-packs';
import type { FluxNode } from '../nodes/types';

/**
 * Portable workflow format (.fluxdoc): schema-versioned JSON, Zod-validated on
 * import, forward-compatible (unknown extra fields pass through). Never embeds
 * API keys; image blobs are stored by reference (src stripped — re-upload).
 */
export const FLUXDOC_VERSION = 1;

const position = z.object({ x: z.number(), y: z.number() });
const dataRow = z.object({ id: z.string(), key: z.string(), value: z.string() });
const imageEntry = z.looseObject({
  id: z.string(),
  name: z.string(),
  src: z.string(),
  w: z.number(),
  h: z.number(),
});

const nodeBase = {
  id: z.string(),
  position,
  // Layout extras (group frames need these; harmless elsewhere).
  width: z.number().optional(),
  height: z.number().optional(),
  zIndex: z.number().optional(),
};

const nodeSchema = z.discriminatedUnion('type', [
  z.object({
    ...nodeBase,
    type: z.literal('data'),
    data: z.looseObject({ namespace: z.string(), rows: z.array(dataRow) }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('input'),
    data: z.looseObject({
      varName: z.string(),
      control: z.enum(['text', 'number', 'slider']),
      textValue: z.string(),
      numberValue: z.number(),
      min: z.number(),
      max: z.number(),
      step: z.number(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('formula'),
    data: z.looseObject({ varName: z.string(), expression: z.string() }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('date'),
    data: z.looseObject({
      varName: z.string(),
      offset: z.number(),
      unit: z.enum(['days', 'months']),
      format: z.string(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('combiner'),
    data: z.looseObject({
      varName: z.string(),
      separator: z.string(),
      order: z.array(z.string()),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('document'),
    data: z.looseObject({
      name: z.string(),
      template: z.string(),
      order: z.array(z.string()),
      filename: z.string(),
      orientation: z.enum(['portrait', 'landscape']),
      margins: z.object({
        top: z.number(),
        right: z.number(),
        bottom: z.number(),
        left: z.number(),
      }),
      fontFamily: z.string(),
      fontSize: z.number(),
      pageNumbering: z.boolean(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('template'),
    data: z.looseObject({
      varName: z.string(),
      template: z.string(),
      order: z.array(z.string()),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('imageLibrary'),
    data: z.looseObject({ images: z.array(imageEntry), mode: z.enum(['single', 'multi']) }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('table'),
    data: z.looseObject({
      namespace: z.string(),
      table: z.object({
        columns: z.array(z.object({ name: z.string(), type: z.enum(['string', 'number']) })),
        rows: z.array(z.array(z.union([z.string(), z.number()]))),
      }),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('chart'),
    data: z.looseObject({
      chartType: z.enum(['bar', 'line', 'pie', 'area']),
      xCol: z.string(),
      yCol: z.string(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('api'),
    data: z.looseObject({
      varName: z.string(),
      url: z.string(),
      path: z.string(),
      runMode: z.enum(['auto', 'manual']),
      lastHash: z.string(),
      cachedJson: z.string().nullable(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('file'),
    data: z.looseObject({
      fileName: z.string(),
      fileSize: z.number(),
      text: z.string().nullable(),
      parsedTable: z
        .object({
          columns: z.array(z.object({ name: z.string(), type: z.enum(['string', 'number']) })),
          rows: z.array(z.array(z.union([z.string(), z.number()]))),
        })
        .nullable(),
      pageCount: z.number().nullable(),
      interpretation: z.enum(['context', 'table']),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('weblink'),
    data: z.looseObject({
      url: z.string(),
      runMode: z.enum(['auto', 'manual']),
      lastHash: z.string(),
      title: z.string(),
      domain: z.string(),
      cachedText: z.string().nullable(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('contextCombiner'),
    data: z.looseObject({ varName: z.string(), order: z.array(z.string()) }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('instruction'),
    data: z.looseObject({
      varName: z.string(),
      prompt: z.string(),
      model: z.enum(['claude-sonnet-5', 'claude-haiku-4-5', 'claude-opus-4-8']),
      temperature: z.number().min(0).max(1),
      maxTokens: z.number(),
      runMode: z.enum(['auto', 'manual']),
      lastHash: z.string(),
      cachedText: z.string().nullable(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('translator'),
    data: z.looseObject({
      varName: z.string(),
      targetLang: z.string(),
      model: z.enum(['claude-sonnet-5', 'claude-haiku-4-5', 'claude-opus-4-8']),
      temperature: z.number().min(0).max(1),
      maxTokens: z.number(),
      runMode: z.enum(['auto', 'manual']),
      lastHash: z.string(),
      cachedText: z.string().nullable(),
    }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('group'),
    data: z.looseObject({ label: z.string(), collapsed: z.boolean(), memberIds: z.array(z.string()) }),
  }),
  z.object({
    ...nodeBase,
    type: z.literal('note'),
    data: z.looseObject({ title: z.string(), text: z.string() }),
  }),
]);

const edgeSchema = z.looseObject({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().nullish(),
  targetHandle: z.string().nullish(),
});

export const workflowFileSchema = z.looseObject({
  fluxdoc: z.literal(true),
  version: z.number().int().min(1),
  name: z.string(),
  description: z.string().optional(),
  functionPacks: z.array(z.string()).default([]),
  /** Which fields the user must fill after import — the workflow self-documents. */
  requiredInputs: z.array(z.looseObject({ namespace: z.string(), key: z.string() })).default([]),
  graph: z.object({ nodes: z.array(nodeSchema), edges: z.array(edgeSchema) }),
});

export type WorkflowFile = z.infer<typeof workflowFileSchema>;

/** Scan document/template placeholders for namespaced refs into Data-node namespaces. */
function deriveRequiredInputs(nodes: readonly FluxNode[]): { namespace: string; key: string }[] {
  const aliasToLabel = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== 'data') continue;
    const label = node.data.namespace.trim();
    for (const alias of splitAliases(node.data.namespace)) aliasToLabel.set(alias, label);
  }
  const found = new Map<string, { namespace: string; key: string }>();
  for (const node of nodes) {
    if (node.type !== 'document' && node.type !== 'template') continue;
    PLACEHOLDER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PLACEHOLDER_RE.exec(node.data.template)) !== null) {
      const raw = match[1].trim();
      const colon = raw.indexOf(':');
      if (colon <= 0) continue;
      const ns = raw.slice(0, colon).trim();
      const key = raw.slice(colon + 1).trim();
      const label = aliasToLabel.get(ns.toLowerCase());
      if (label !== undefined && key !== '') found.set(`${label}::${key}`, { namespace: label, key });
    }
  }
  return [...found.values()];
}

/** Serialize the graph into a portable .fluxdoc file (image blobs by reference). */
export function serializeWorkflow(
  name: string,
  nodes: readonly FluxNode[],
  edges: readonly Edge[],
): WorkflowFile {
  const cleanNodes = nodes.map((node) => {
    // Never embed blobs or fetched data: images/files by reference, caches dropped.
    const data =
      node.type === 'imageLibrary'
        ? { ...node.data, images: node.data.images.map((img) => ({ ...img, src: '' })) }
        : node.type === 'api'
          ? { ...node.data, cachedJson: null, lastHash: '' }
          : node.type === 'file'
            ? { ...node.data, text: null, parsedTable: null, pageCount: null }
            : node.type === 'weblink'
              ? { ...node.data, cachedText: null, lastHash: '', title: '', domain: '' }
              : node.type === 'instruction' || node.type === 'translator'
                ? { ...node.data, cachedText: null, lastHash: '' }
                : node.data;
    return {
      id: node.id,
      type: node.type,
      position: { x: node.position.x, y: node.position.y },
      ...(node.width !== undefined ? { width: node.width } : {}),
      ...(node.height !== undefined ? { height: node.height } : {}),
      ...(node.zIndex !== undefined ? { zIndex: node.zIndex } : {}),
      data,
    };
  });
  const cleanEdges = edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
  }));
  const expressions = nodes.flatMap((n) => (n.type === 'formula' ? [n.data.expression] : []));
  return workflowFileSchema.parse({
    fluxdoc: true,
    version: FLUXDOC_VERSION,
    name,
    functionPacks: packsUsedIn(expressions),
    requiredInputs: deriveRequiredInputs(nodes),
    graph: { nodes: cleanNodes, edges: cleanEdges },
  });
}

export type DeserializedWorkflow = {
  file: WorkflowFile;
  nodes: FluxNode[];
  edges: Edge[];
  missingPacks: string[];
};

/** Validate + rebuild a graph from a parsed .fluxdoc JSON value. */
export function deserializeWorkflow(json: unknown): DeserializedWorkflow {
  const parsed = workflowFileSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Not a valid .fluxdoc file — ${issues}`);
  }
  const file = parsed.data;
  const nodes = file.graph.nodes.map(
    (n) =>
      ({
        id: n.id,
        type: n.type,
        position: n.position,
        ...(n.width !== undefined ? { width: n.width } : {}),
        ...(n.height !== undefined ? { height: n.height } : {}),
        ...(n.zIndex !== undefined ? { zIndex: n.zIndex } : {}),
        data: n.data,
      }) as FluxNode,
  );
  const edges: Edge[] = file.graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? undefined,
    targetHandle: e.targetHandle ?? undefined,
  }));
  const registered = getPackIds();
  const missingPacks = file.functionPacks.filter((p) => !registered.includes(p));
  return { file, nodes, edges, missingPacks };
}
