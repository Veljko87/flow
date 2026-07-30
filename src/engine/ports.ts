import type { Edge } from '@xyflow/react';
import type { FluxNode, FluxNodeType } from '../nodes/types';
import type { ComputedValue, ValueType } from './types';

/**
 * Node types that take a variable number of upstream connections. These used
 * to share a single "in" handle (many edges converging on one dot); the port
 * rework gives each connection its own distinct, labeled port instead.
 */
export const MULTI_PORT_TYPES = [
  'formula',
  'combiner',
  'document',
  'template',
  'contextCombiner',
] as const;

export type MultiPortNodeType = (typeof MULTI_PORT_TYPES)[number];

export function isMultiPortType(type: FluxNodeType | undefined): type is MultiPortNodeType {
  return type !== undefined && (MULTI_PORT_TYPES as readonly string[]).includes(type);
}

/** Same check, narrowed against the whole node so `node.data.ports` type-checks. */
export type MultiPortFluxNode = Extract<FluxNode, { type: MultiPortNodeType }>;
export function isMultiPortNode(node: FluxNode): node is MultiPortFluxNode {
  return isMultiPortType(node.type);
}

/** Accepted value types per multi-port node type (same sets as before the rework). */
export const MULTI_PORT_ACCEPTS: Record<MultiPortNodeType, ValueType[]> = {
  formula: ['number', 'string'],
  combiner: ['string', 'number'],
  document: ['string', 'number', 'html', 'table', 'image'],
  template: ['string', 'number', 'html', 'table'],
  contextCombiner: ['context', 'string'],
};

const PORT_PREFIX = 'port-';

export function newPortId(): string {
  return `${PORT_PREFIX}${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Ports as they actually exist at runtime — defensively normalized, since a
 * graph persisted before the port rework (or hand-authored) may be missing
 * the field entirely, have it `undefined`, or hold something non-array.
 */
function existingPorts(node: FluxNode): string[] {
  const raw = (node.data as { ports?: unknown }).ports;
  return Array.isArray(raw) ? (raw as string[]) : [];
}

/**
 * Ensure every multi-port node's `ports` array has exactly one distinct port
 * id per edge currently targeting it, rewriting each edge's `targetHandle` to
 * match. Idempotent — re-running on an already-normalized graph is a no-op.
 *
 * Runs at every graph-load boundary (initial boot/rehydration, loadGraph,
 * addGraph) so hand-authored seed graphs, presets, AI-Architect specs, and
 * graphs persisted before the port rework shipped — all of which may lack a
 * `ports` array or connect through one shared "in" handle — end up with one
 * dedicated port per connection, exactly like interactively-wired graphs.
 */
export function normalizePorts(
  nodes: readonly FluxNode[],
  edges: readonly Edge[],
): { nodes: FluxNode[]; edges: Edge[] } {
  let changed = false;
  const nextEdges = edges.map((e) => ({ ...e }));

  const nextNodes = nodes.map((n) => {
    if (!isMultiPortType(n.type)) return n;
    const priorPorts = existingPorts(n);
    const targeting = nextEdges.filter((e) => e.target === n.id);
    const usedIds = new Set<string>();
    const ports: string[] = [];
    let nodeChanged = false;

    for (const edge of targeting) {
      let portId = edge.targetHandle ?? '';
      // A previously-generated port id is already unique per edge — reuse
      // it. Anything else (legacy "in", empty, or a collision) gets fresh id.
      if (portId === '' || !portId.startsWith(PORT_PREFIX) || usedIds.has(portId)) {
        portId = newPortId();
        edge.targetHandle = portId;
        changed = true;
        nodeChanged = true;
      }
      usedIds.add(portId);
      ports.push(portId);
    }

    // Preserve unconnected ports the user pre-added via "Add input" but
    // hasn't wired yet — they have no edge, so the loop above never sees them.
    for (const existing of priorPorts) {
      if (!usedIds.has(existing) && !targeting.some((e) => e.targetHandle === existing)) {
        ports.push(existing);
      }
    }

    if (!nodeChanged && ports.length === priorPorts.length) return n;
    changed = true;
    return { ...n, data: { ...n.data, ports } } as FluxNode;
  });

  return changed ? { nodes: nextNodes, edges: nextEdges } : { nodes: [...nodes], edges: [...edges] };
}

export type PortRow = {
  portId: string;
  connected: boolean;
  edgeId?: string;
  name?: string;
  valueType?: ValueType;
};

/** Pair each declared port with its connected input (if any), in port order. */
export function buildPortRows(
  ports: readonly string[],
  inputs: readonly { edgeId: string; targetHandle: string; name: string; value: ComputedValue }[],
): PortRow[] {
  return ports.map((portId) => {
    const input = inputs.find((i) => i.targetHandle === portId);
    return input
      ? { portId, connected: true, edgeId: input.edgeId, name: input.name, valueType: input.value.type }
      : { portId, connected: false };
  });
}
