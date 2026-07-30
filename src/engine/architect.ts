import { z } from 'zod';
import type { Edge } from '@xyflow/react';
import { wouldCreateCycle } from './graph';
import { createNode, INPUT_HANDLES, uid } from '../nodes/types';
import type { FluxNode, FluxNodeType } from '../nodes/types';

/**
 * AI Architect: Zod-validated JSON graph spec → instantiated nodes/edges.
 * All-or-nothing — any invalid node, edge, handle, or cycle rejects the whole
 * spec and nothing is created (per spec: "invalid spec → error, nothing partial").
 */

const SPAWNABLE: [FluxNodeType, ...FluxNodeType[]] = [
  'data', 'input', 'formula', 'date', 'combiner', 'document', 'template',
  'table', 'chart', 'api', 'contextCombiner', 'instruction', 'translator', 'group',
];

export const graphSpecSchema = z.object({
  title: z.string().optional(),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1),
        type: z.enum(SPAWNABLE),
        x: z.number(),
        y: z.number(),
        config: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .min(1),
  edges: z.array(
    z.object({
      source: z.string(),
      sourceHandle: z.string().nullish(),
      target: z.string(),
      targetHandle: z.string().nullish(),
    }),
  ),
});

export type GraphSpec = z.infer<typeof graphSpecSchema>;

/**
 * Merge LLM-provided config onto the node's defaults, key by key, only when
 * the key exists in the default data and the primitive type matches — the
 * model can fill fields but never invent them.
 */
function mergeConfig(node: FluxNode, config: Record<string, unknown> | undefined): FluxNode {
  if (!config) return node;
  const data: Record<string, unknown> = { ...(node.data as Record<string, unknown>) };
  for (const [key, value] of Object.entries(config)) {
    if (!(key in data)) continue;
    const current = data[key];
    const sameKind =
      (typeof current === typeof value && !Array.isArray(current) === !Array.isArray(value)) ||
      current === null;
    if (sameKind) data[key] = value;
  }
  return { ...node, data } as FluxNode;
}

export type BuiltGraph = { nodes: FluxNode[]; edges: Edge[]; title?: string };

/** Validate + build; throws with a readable message on any problem. */
export function buildGraphFromSpec(raw: unknown): BuiltGraph {
  const parsed = graphSpecSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid graph spec — ${issue.path.join('.')}: ${issue.message}`);
  }
  const spec = parsed.data;

  const idMap = new Map<string, string>();
  const nodes: FluxNode[] = [];
  for (const specNode of spec.nodes) {
    if (idMap.has(specNode.id)) throw new Error(`Invalid graph spec — duplicate node id "${specNode.id}".`);
    const node = mergeConfig(
      createNode(specNode.type, { x: specNode.x, y: specNode.y }),
      specNode.config,
    );
    idMap.set(specNode.id, node.id);
    nodes.push(node);
  }
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const edges: Edge[] = [];
  for (const specEdge of spec.edges) {
    const source = idMap.get(specEdge.source);
    const target = idMap.get(specEdge.target);
    if (!source || !target) {
      throw new Error(
        `Invalid graph spec — edge references unknown node "${!source ? specEdge.source : specEdge.target}".`,
      );
    }
    const targetNode = nodeById.get(target);
    const targetHandle = specEdge.targetHandle ?? 'in';
    const handleOk =
      targetNode?.type !== undefined &&
      INPUT_HANDLES[targetNode.type].some((h) => h.id === targetHandle);
    if (!handleOk) {
      throw new Error(
        `Invalid graph spec — node type "${targetNode?.type ?? '?'}" has no input handle "${targetHandle}".`,
      );
    }
    if (wouldCreateCycle(edges, source, target)) {
      throw new Error('Invalid graph spec — the graph contains a cycle.');
    }
    // Data-node source handles: remap spec row ids to the actual created rows by index/key.
    let sourceHandle = specEdge.sourceHandle ?? 'out';
    const sourceNode = nodeById.get(source);
    if (sourceNode?.type === 'data' && sourceHandle !== 'src') {
      const wanted = sourceHandle;
      const row =
        sourceNode.data.rows.find((r) => r.id === wanted) ??
        sourceNode.data.rows.find((r) => r.key === wanted);
      if (!row) {
        throw new Error(`Invalid graph spec — data node has no row "${wanted}".`);
      }
      sourceHandle = row.id;
    }
    edges.push({ id: `arch-${uid()}`, source, sourceHandle, target, targetHandle });
  }

  return { nodes, edges, title: spec.title };
}

/** Shift a built graph so it lands to the right of the existing canvas content. */
export function offsetGraph(graph: BuiltGraph, existing: readonly FluxNode[]): BuiltGraph {
  if (existing.length === 0) return graph;
  const maxX = Math.max(...existing.map((n) => n.position.x + (n.measured?.width ?? n.width ?? 300)));
  const minSpecX = Math.min(...graph.nodes.map((n) => n.position.x));
  const dx = maxX + 160 - minSpecX;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, position: { x: n.position.x + dx, y: n.position.y } }) as FluxNode),
  };
}
