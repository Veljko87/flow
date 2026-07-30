import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { addEdge, applyEdgeChanges, applyNodeChanges } from '@xyflow/react';
import type { Connection, Edge, EdgeChange, NodeChange, XYPosition } from '@xyflow/react';
import { affectedSubgraph, topoSort, wouldCreateCycle } from '../engine/graph';
import { evaluateNode } from '../engine/evaluate';
import type { DocumentInput, NodeInput } from '../engine/evaluate';
import { displayValue } from '../engine/types';
import type { ComputedValue, NodeOutputs, ValueType } from '../engine/types';
import { createNode, INPUT_HANDLES, NODE_TITLES } from '../nodes/types';
import type { FluxNode, FluxNodeDataPatch, FluxNodeType } from '../nodes/types';
import { isMultiPortNode, MULTI_PORT_ACCEPTS, newPortId, normalizePorts } from '../engine/ports';
import { withNodeDefaults } from '../engine/nodeDefaults';
import { GROUP_HEADER, GROUP_PAD, nodesInGroup, refitGroupBounds } from '../engine/batch';
import { toast } from './useToastStore';
import { initialEdges, initialNodes } from './initialGraph';
import { cancelScheduledApiRun, scheduleApiRun, scheduleWeblinkRun } from './apiRunner';
import { cancelScheduledLlmRun, scheduleLlmRun } from './llmRunner';

export type AsyncStatus = 'idle' | 'pending' | 'streaming' | 'done' | 'error';

export type BatchState = {
  total: number;
  done: number;
  errors: number;
  running: boolean;
  memberIds: string[];
};

export type AlignMode = 'left' | 'right' | 'centerH' | 'top' | 'bottom' | 'middleV';

function nodeSize(node: FluxNode): { w: number; h: number } {
  return {
    w: node.measured?.width ?? node.width ?? 240,
    h: node.measured?.height ?? node.height ?? 120,
  };
}

type PositionChange = Extract<NodeChange<FluxNode>, { type: 'position' }>;
function isPositionChange(c: NodeChange<FluxNode>): c is PositionChange {
  return c.type === 'position';
}

/** Snapshot of graph topology for undo/redo — content edits (updateNodeData) are exempt. */
type HistorySnapshot = { nodes: FluxNode[]; edges: Edge[] };
const HISTORY_LIMIT = 50;
/** Guards a whole drag gesture down to a single undo snapshot (not one per pixel). */
let dragSnapshotTaken = false;

type FlowState = {
  nodes: FluxNode[];
  edges: Edge[];
  /** Derived: computed outputs per node, keyed by output handle id. */
  outputs: Record<string, NodeOutputs>;
  /** Derived: per-node evaluation error messages. */
  errors: Record<string, string>;
  /** Edges currently animating a propagation pulse. */
  pulsingEdges: Record<string, true>;
  /** Async node lifecycle (API / LLM nodes). */
  statuses: Record<string, AsyncStatus>;
  /** Async fetch errors — separate from sync eval errors so recompute keeps them. */
  asyncErrors: Record<string, string>;
  setAsyncState: (id: string, status: AsyncStatus, error?: string) => void;
  /** Live LLM stream buffers (transient; null clears). */
  streams: Record<string, string>;
  setStream: (id: string, text: string | null) => void;
  /** Batch execution progress (Run group / Run all), keyed by group id or __all__. */
  batches: Record<string, BatchState>;
  setBatch: (key: string, state: BatchState | null) => void;
  /** Hide/show member nodes when a group collapses. */
  setNodesHidden: (ids: string[], hidden: boolean) => void;
  /** Collapsed view-mode per node (ephemeral UI state — not persisted to .fluxdoc). */
  collapsedIds: Record<string, true>;
  toggleCollapse: (id: string) => void;
  /** Undo/redo history over canvas topology (add/move/delete/connect/group ops). */
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  undo: () => void;
  redo: () => void;
  /** Add an empty, not-yet-connected port to a multi-port node ("Add input"). */
  addPort: (nodeId: string) => void;
  /** Remove a port — only allowed while it has no connected edge. */
  removePort: (nodeId: string, portId: string) => void;
  /** Programmatic resize (e.g. an Image Library node fitting its image's aspect ratio) — content-driven, not a user gesture, so it doesn't push undo history. */
  resizeNode: (id: string, dims: { width?: number; height?: number }) => void;
  onNodesChange: (changes: NodeChange<FluxNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<Edge>[]) => void;
  onConnect: (connection: Connection) => void;
  addNode: (type: FluxNodeType, position: XYPosition) => void;
  updateNodeData: (id: string, patch: FluxNodeDataPatch) => void;
  /** Remove all edges leaving a specific source handle (e.g. a deleted data row). */
  removeEdgesForHandle: (nodeId: string, handleId: string) => void;
  /** Replace the whole canvas (workflow load / preset / import) and recompute. */
  loadGraph: (nodes: FluxNode[], edges: Edge[]) => void;
  clearGraph: () => void;
  /** Append a built graph (AI Architect) and recompute the new nodes. */
  addGraph: (nodes: FluxNode[], edges: Edge[]) => void;
  /** Multi-select actions (floating selection menu). */
  alignSelection: (mode: AlignMode) => void;
  duplicateSelection: () => void;
  /** Frame the current multi-selection as a new group with the given name (blank rejected). */
  groupSelection: (name: string) => void;
  /** Right-click "Remove from group" — node stays at its position, just excluded. */
  removeFromGroup: (nodeId: string, groupId: string) => void;
  /** Recompute the given nodes and everything downstream, in topological order. */
  recompute: (changedIds: string[]) => void;
};

/**
 * The raw name a downstream node sees for a given source node + handle:
 * a data-row key, a var name, or (for the Data bundle handle) the namespace
 * label. May contain spaces/Cyrillic — formulas sanitize it themselves.
 */
export function sourceName(source: FluxNode, handleId: string): string {
  switch (source.type) {
    case 'data': {
      if (handleId === 'src') return source.data.namespace.trim() || 'DATA';
      const key = source.data.rows.find((r) => r.id === handleId)?.key.trim();
      return key || 'value';
    }
    case 'document':
      return 'document';
    case 'imageLibrary':
      return 'images';
    case 'table':
      return source.data.namespace.trim() || 'TABLE';
    case 'chart':
      return 'chart';
    case 'file':
      return source.data.fileName.trim() || 'file';
    case 'weblink':
      return source.data.domain.trim() || source.data.title.trim() || 'weblink';
    case 'group':
      return source.data.label.trim() || 'group';
    case 'note':
      return source.data.title.trim() || 'note';
    case 'input':
    case 'formula':
    case 'date':
    case 'combiner':
    case 'template':
    case 'api':
    case 'contextCombiner':
    case 'instruction':
    case 'translator':
      return source.data.varName.trim() || source.type;
    default:
      return 'value';
  }
}

function collectInputs(
  nodeId: string,
  nodes: readonly FluxNode[],
  edges: readonly Edge[],
  outputs: Record<string, NodeOutputs>,
): NodeInput[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inputs: NodeInput[] = [];
  for (const edge of edges) {
    if (edge.target !== nodeId) continue;
    const source = byId.get(edge.source);
    if (!source) continue;
    const handleId = edge.sourceHandle ?? 'out';
    const value = outputs[edge.source]?.[handleId];
    if (!value) continue;
    inputs.push({
      edgeId: edge.id,
      name: sourceName(source, handleId),
      targetHandle: edge.targetHandle ?? 'in',
      value,
    });
  }
  return inputs;
}

export const useFlowStore = create<FlowState>()(
  persist(
    (set, get) => {
      /** Snapshot current topology onto `past` before a canvas-structural mutation. */
      const pushHistory = () => {
        const { nodes, edges, past } = get();
        const snapshot: HistorySnapshot = { nodes, edges };
        const trimmed = past.length >= HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT + 1) : past;
        set({ past: [...trimmed, snapshot], future: [] });
      };

      return {
  nodes: initialNodes,
  edges: initialEdges,
  outputs: {},
  errors: {},
  pulsingEdges: {},
  statuses: {},
  asyncErrors: {},
  collapsedIds: {},
  past: [],
  future: [],

  toggleCollapse(id) {
    set((s) => {
      const collapsedIds = { ...s.collapsedIds };
      if (collapsedIds[id]) delete collapsedIds[id];
      else collapsedIds[id] = true;
      return { collapsedIds };
    });
  },

  undo() {
    const { past } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const current: HistorySnapshot = { nodes: get().nodes, edges: get().edges };
    set((s) => ({
      nodes: previous.nodes,
      edges: previous.edges,
      past: past.slice(0, -1),
      future: [...s.future, current],
    }));
    get().recompute(previous.nodes.map((n) => n.id));
  },

  redo() {
    const { future } = get();
    if (future.length === 0) return;
    const next = future[future.length - 1];
    const current: HistorySnapshot = { nodes: get().nodes, edges: get().edges };
    set((s) => ({
      nodes: next.nodes,
      edges: next.edges,
      future: future.slice(0, -1),
      past: [...s.past, current],
    }));
    get().recompute(next.nodes.map((n) => n.id));
  },

  addPort(nodeId) {
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === nodeId && isMultiPortNode(n)
          ? ({ ...n, data: { ...n.data, ports: [...n.data.ports, newPortId()] } } as FluxNode)
          : n,
      ),
    }));
  },

  removePort(nodeId, portId) {
    const stillConnected = get().edges.some((e) => e.target === nodeId && e.targetHandle === portId);
    if (stillConnected) {
      toast.info('Disconnect the wire before removing this port.');
      return;
    }
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === nodeId && isMultiPortNode(n)
          ? ({ ...n, data: { ...n.data, ports: n.data.ports.filter((p) => p !== portId) } } as FluxNode)
          : n,
      ),
    }));
  },

  resizeNode(id, dims) {
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === id ? ({ ...n, ...dims } as FluxNode) : n)),
    }));
  },

  setAsyncState(id, status, error) {
    set((s) => {
      const asyncErrors = { ...s.asyncErrors };
      if (error === undefined) delete asyncErrors[id];
      else asyncErrors[id] = error;
      return { statuses: { ...s.statuses, [id]: status }, asyncErrors };
    });
  },

  streams: {},
  setStream(id, text) {
    set((s) => {
      const streams = { ...s.streams };
      if (text === null) delete streams[id];
      else streams[id] = text;
      return { streams };
    });
  },

  batches: {},
  setBatch(key, state) {
    set((s) => {
      const batches = { ...s.batches };
      if (state === null) delete batches[key];
      else batches[key] = state;
      return { batches };
    });
  },

  setNodesHidden(ids, hidden) {
    const wanted = new Set(ids);
    set((s) => ({
      nodes: s.nodes.map((n) => (wanted.has(n.id) ? ({ ...n, hidden } as FluxNode) : n)),
    }));
  },

  onNodesChange(changes) {
    const removedIds = changes.flatMap((c) => (c.type === 'remove' ? [c.id] : []));
    const dragStarting = changes.some((c) => c.type === 'position' && c.dragging === true);
    const dragEnding = changes.some((c) => c.type === 'position' && c.dragging === false);
    if (removedIds.length > 0 || (dragStarting && !dragSnapshotTaken)) {
      pushHistory();
      if (dragStarting) dragSnapshotTaken = true;
    }
    if (dragEnding) dragSnapshotTaken = false;

    const nodesBefore = get().nodes;
    const positionChangedIds = new Set(
      changes.filter(isPositionChange).filter((c) => c.position).map((c) => c.id),
    );
    // A dragged group cascades its own position delta onto its current
    // members in the same tick — the frame drags its contents with it.
    const groupDeltas = new Map<string, { dx: number; dy: number }>();
    for (const c of changes) {
      if (c.type !== 'position' || !c.position) continue;
      const before = nodesBefore.find((n) => n.id === c.id);
      if (before?.type !== 'group') continue;
      groupDeltas.set(c.id, { dx: c.position.x - before.position.x, dy: c.position.y - before.position.y });
    }

    set((s) => {
      let nodes = applyNodeChanges(changes, s.nodes);
      if (groupDeltas.size > 0) {
        nodes = nodes.map((n) => {
          if (positionChangedIds.has(n.id)) return n; // already moved by its own change entry
          for (const [groupId, delta] of groupDeltas) {
            const group = nodesBefore.find((g) => g.id === groupId);
            if (group?.type === 'group' && group.data.memberIds.includes(n.id)) {
              return { ...n, position: { x: n.position.x + delta.dx, y: n.position.y + delta.dy } } as FluxNode;
            }
          }
          return n;
        });
      }
      return { nodes };
    });

    if (dragEnding) {
      // A member dragged on its own (not as part of a group cascade) may
      // have entered or left a group's bounds — recompute membership, then
      // tightly refit every group's frame to its current members.
      const endedIds = changes
        .filter(isPositionChange)
        .filter((c) => c.dragging === false)
        .map((c) => c.id)
        .filter((id) => nodesBefore.find((n) => n.id === id)?.type !== 'group');
      if (endedIds.length > 0) {
        set((s) => {
          let nodes = s.nodes;
          for (const endedId of endedIds) {
            const groupIds = nodes.filter((n) => n.type === 'group').map((n) => n.id);
            const containingGroupId = groupIds.find((gid) => {
              const g = nodes.find((n) => n.id === gid);
              return g?.type === 'group' && nodesInGroup(g, nodes).includes(endedId);
            });
            nodes = nodes.map((n) => {
              if (n.type !== 'group') return n;
              const wasMember = n.data.memberIds.includes(endedId);
              const shouldBeMember = n.id === containingGroupId;
              if (wasMember === shouldBeMember) return n;
              const memberIds = shouldBeMember
                ? [...n.data.memberIds, endedId]
                : n.data.memberIds.filter((id) => id !== endedId);
              return { ...n, data: { ...n.data, memberIds } } as FluxNode;
            });
          }
          nodes = nodes.map((n) => {
            if (n.type !== 'group') return n;
            const fallback = { position: n.position, width: n.width ?? 460, height: n.height ?? 340 };
            const fit = refitGroupBounds(n.data.memberIds, nodes, fallback);
            return { ...n, position: fit.position, width: fit.width, height: fit.height } as FluxNode;
          });
          return { nodes };
        });
      }
    }

    if (removedIds.length > 0) {
      set((s) => {
        const outputs = { ...s.outputs };
        const errors = { ...s.errors };
        for (const id of removedIds) {
          delete outputs[id];
          delete errors[id];
        }
        const nodes = s.nodes.map((n) =>
          n.type === 'group' && n.data.memberIds.some((id) => removedIds.includes(id))
            ? ({ ...n, data: { ...n.data, memberIds: n.data.memberIds.filter((id) => !removedIds.includes(id)) } } as FluxNode)
            : n,
        );
        return { outputs, errors, nodes };
      });
    }
  },

  onEdgesChange(changes) {
    const removedIds = changes.flatMap((c) => (c.type === 'remove' ? [c.id] : []));
    const removedEdges = get().edges.filter((e) => removedIds.includes(e.id));
    if (removedIds.length > 0) pushHistory();
    set((s) => ({ edges: applyEdgeChanges(changes, s.edges) }));
    if (removedEdges.length === 0) return;
    // Ports whose edge just disappeared are freed (no phantom empty dots);
    // ports the user pre-added via "Add input" but hasn't wired are untouched.
    const doomedPortsByNode = new Map<string, Set<string>>();
    for (const edge of removedEdges) {
      if (!edge.targetHandle) continue;
      const set = doomedPortsByNode.get(edge.target) ?? new Set<string>();
      set.add(edge.targetHandle);
      doomedPortsByNode.set(edge.target, set);
    }
    // Keep combiner/document priority order in sync with existing edges.
    set((s) => ({
      nodes: s.nodes.map((n) => {
        const doomedPorts = doomedPortsByNode.get(n.id);
        let prunedPorts: string[] | null = null;
        if (doomedPorts && isMultiPortNode(n)) {
          prunedPorts = n.data.ports.filter((p) => !doomedPorts.has(p));
        }
        if (
          n.type !== 'combiner' &&
          n.type !== 'document' &&
          n.type !== 'template' &&
          n.type !== 'contextCombiner'
        ) {
          return prunedPorts && n.type === 'formula'
            ? ({ ...n, data: { ...n.data, ports: prunedPorts } } as FluxNode)
            : n;
        }
        const pruned = n.data.order.filter((edgeId) => !removedIds.includes(edgeId));
        if (pruned.length === n.data.order.length && !prunedPorts) return n;
        return {
          ...n,
          data: { ...n.data, order: pruned, ...(prunedPorts ? { ports: prunedPorts } : {}) },
        } as FluxNode;
      }),
    }));
    const targets = [...new Set(removedEdges.map((e) => e.target))].filter((id) =>
      get().nodes.some((n) => n.id === id),
    );
    if (targets.length > 0) get().recompute(targets);
  },

  onConnect(connection) {
    const { nodes, edges, outputs } = get();
    const { source, target } = connection;
    const sourceNode = nodes.find((n) => n.id === source);
    const targetNode = nodes.find((n) => n.id === target);
    if (!sourceNode?.type || !targetNode?.type) return;
    const sourceHandle = connection.sourceHandle ?? 'out';
    const targetHandle = connection.targetHandle ?? 'in';

    if (source === target) {
      toast.error('Connection rejected: a node cannot feed itself.');
      return;
    }
    if (
      edges.some(
        (e) =>
          e.source === source &&
          (e.sourceHandle ?? 'out') === sourceHandle &&
          e.target === target &&
          (e.targetHandle ?? 'in') === targetHandle,
      )
    ) {
      toast.info('These handles are already connected.');
      return;
    }

    let accepts: ValueType[];
    if (isMultiPortNode(targetNode)) {
      if (!targetNode.data.ports.includes(targetHandle)) {
        toast.error('Click "Add input" on the node first, then connect to the new port.');
        return;
      }
      accepts = MULTI_PORT_ACCEPTS[targetNode.type];
    } else {
      const handleSpec = INPUT_HANDLES[targetNode.type].find((h) => h.id === targetHandle);
      if (!handleSpec) {
        toast.error(`${NODE_TITLES[targetNode.type]} node has no input handle to connect to.`);
        return;
      }
      accepts = handleSpec.accepts;
    }
    const sourceValue = outputs[source]?.[sourceHandle];
    if (sourceValue && !accepts.includes(sourceValue.type)) {
      toast.error(
        `Type mismatch: ${sourceValue.type} output can't feed a ${NODE_TITLES[targetNode.type]} input (accepts ${accepts.join(' | ')}).`,
      );
      return;
    }
    if (wouldCreateCycle(edges, source, target)) {
      toast.error(
        'Connection rejected: it would create a cycle. FluxDoc graphs must stay acyclic so values can propagate.',
      );
      return;
    }

    pushHistory();
    const nextEdges = addEdge({ ...connection, sourceHandle, targetHandle }, edges);
    const newEdge = nextEdges.find((e) => !edges.some((prev) => prev.id === e.id));
    set({ edges: nextEdges });
    const ORDERED_TARGETS = ['combiner', 'document', 'template', 'contextCombiner'];
    if (ORDERED_TARGETS.includes(targetNode.type) && newEdge) {
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === target &&
          (n.type === 'combiner' ||
            n.type === 'document' ||
            n.type === 'template' ||
            n.type === 'contextCombiner')
            ? ({ ...n, data: { ...n.data, order: [...n.data.order, newEdge.id] } } as FluxNode)
            : n,
        ),
      }));
    }
    get().recompute([target]);
  },

  addNode(type, position) {
    pushHistory();
    const node = createNode(type, position);
    set((s) => ({ nodes: [...s.nodes, node] }));
    get().recompute([node.id]);
  },

  updateNodeData(id, patch) {
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id ? ({ ...n, data: { ...n.data, ...patch } } as FluxNode) : n,
      ),
    }));
    get().recompute([id]);
  },

  removeEdgesForHandle(nodeId, handleId) {
    const doomed = get().edges.filter(
      (e) => e.source === nodeId && (e.sourceHandle ?? 'out') === handleId,
    );
    if (doomed.length > 0) {
      get().onEdgesChange(doomed.map((e) => ({ type: 'remove' as const, id: e.id })));
    }
  },

  loadGraph(nodes, edges) {
    pushHistory();
    const normalized = normalizePorts(withNodeDefaults(nodes), edges);
    set({ nodes: normalized.nodes, edges: normalized.edges, outputs: {}, errors: {}, pulsingEdges: {} });
    get().recompute(normalized.nodes.map((n) => n.id));
  },

  clearGraph() {
    pushHistory();
    set({ nodes: [], edges: [], outputs: {}, errors: {}, pulsingEdges: {} });
  },

  addGraph(newNodes, newEdges) {
    pushHistory();
    const normalized = normalizePorts(
      withNodeDefaults([...get().nodes, ...newNodes]),
      [...get().edges, ...newEdges],
    );
    const arrivedIds = new Set(newNodes.map((n) => n.id));
    set(() => ({
      // deselect current, select the arrivals so they're easy to move
      nodes: normalized.nodes.map((n) =>
        arrivedIds.has(n.id) ? ({ ...n, selected: true } as FluxNode) : ({ ...n, selected: false } as FluxNode),
      ),
      edges: normalized.edges,
    }));
    get().recompute(newNodes.map((n) => n.id));
  },

  alignSelection(mode) {
    const selected = get().nodes.filter((n) => n.selected === true);
    if (selected.length < 2) return;
    pushHistory();
    const rights = selected.map((n) => n.position.x + nodeSize(n).w);
    const bottoms = selected.map((n) => n.position.y + nodeSize(n).h);
    const minX = Math.min(...selected.map((n) => n.position.x));
    const maxRight = Math.max(...rights);
    const minY = Math.min(...selected.map((n) => n.position.y));
    const maxBottom = Math.max(...bottoms);
    const centerX = (minX + maxRight) / 2;
    const centerY = (minY + maxBottom) / 2;
    const wanted = new Set(selected.map((n) => n.id));
    set((s) => ({
      nodes: s.nodes.map((n) => {
        if (!wanted.has(n.id)) return n;
        const { w, h } = nodeSize(n);
        const position = { ...n.position };
        if (mode === 'left') position.x = minX;
        else if (mode === 'right') position.x = maxRight - w;
        else if (mode === 'centerH') position.x = centerX - w / 2;
        else if (mode === 'top') position.y = minY;
        else if (mode === 'bottom') position.y = maxBottom - h;
        else position.y = centerY - h / 2;
        return { ...n, position } as FluxNode;
      }),
    }));
  },

  duplicateSelection() {
    const selected = get().nodes.filter((n) => n.selected === true);
    if (selected.length === 0) return;
    pushHistory();
    const idMap = new Map<string, string>();
    const clones = selected.map((n) => {
      const cloneId = `${n.type ?? 'node'}-${Math.random().toString(36).slice(2, 9)}`;
      idMap.set(n.id, cloneId);
      return {
        ...n,
        id: cloneId,
        position: { x: n.position.x + 36, y: n.position.y + 36 },
        selected: true,
        data: JSON.parse(JSON.stringify(n.data)) as FluxNode['data'],
      } as FluxNode;
    });
    const clonedEdges: Edge[] = get()
      .edges.filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e) => ({
        ...e,
        id: `dup-${Math.random().toString(36).slice(2, 9)}`,
        source: idMap.get(e.source) as string,
        target: idMap.get(e.target) as string,
      }));
    const merged = normalizePorts(
      withNodeDefaults([
        ...get().nodes.map((n) => (n.selected ? ({ ...n, selected: false } as FluxNode) : n)),
        ...clones,
      ]),
      [...get().edges, ...clonedEdges],
    );
    set({ nodes: merged.nodes, edges: merged.edges });
    get().recompute(clones.map((n) => n.id));
  },

  groupSelection(name) {
    const selected = get().nodes.filter((n) => n.selected === true && n.type !== 'group');
    if (selected.length === 0) return;
    const label = name.trim();
    if (label === '') return;
    pushHistory();
    const pad = GROUP_PAD;
    const minX = Math.min(...selected.map((n) => n.position.x));
    const minY = Math.min(...selected.map((n) => n.position.y));
    const maxRight = Math.max(...selected.map((n) => n.position.x + nodeSize(n).w));
    const maxBottom = Math.max(...selected.map((n) => n.position.y + nodeSize(n).h));
    const group: FluxNode = {
      id: `group-${Math.random().toString(36).slice(2, 9)}`,
      type: 'group',
      position: { x: minX - pad, y: minY - pad - GROUP_HEADER },
      width: maxRight - minX + pad * 2,
      height: maxBottom - minY + pad * 2 + GROUP_HEADER,
      zIndex: -10,
      data: { label, collapsed: false, memberIds: selected.map((n) => n.id) },
    };
    set((s) => ({ nodes: [...s.nodes, group] }));
  },

  removeFromGroup(nodeId, groupId) {
    pushHistory();
    set((s) => {
      const nodes = s.nodes.map((n) => {
        if (n.id !== groupId || n.type !== 'group') return n;
        return { ...n, data: { ...n.data, memberIds: n.data.memberIds.filter((id) => id !== nodeId) } } as FluxNode;
      });
      const group = nodes.find((n) => n.id === groupId);
      if (group?.type !== 'group') return { nodes };
      const fallback = { position: group.position, width: group.width ?? 460, height: group.height ?? 340 };
      const fit = refitGroupBounds(group.data.memberIds, nodes, fallback);
      return {
        nodes: nodes.map((n) =>
          n.id === groupId ? ({ ...n, position: fit.position, width: fit.width, height: fit.height } as FluxNode) : n,
        ),
      };
    });
  },

  recompute(changedIds) {
    const { nodes, edges } = get();
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const affected = affectedSubgraph(
      edges,
      changedIds.filter((id) => nodeById.has(id)),
    );
    if (affected.size === 0) return;
    let order: string[];
    try {
      order = topoSort(affected, edges);
    } catch {
      toast.error('Cycle detected in the graph — recompute aborted.');
      return;
    }
    const outputs = { ...get().outputs };
    const errors = { ...get().errors };
    for (const id of order) {
      const node = nodeById.get(id);
      if (!node) continue;
      try {
        outputs[id] = evaluateNode(node, collectInputs(id, nodes, edges, outputs));
        delete errors[id];
      } catch (err) {
        outputs[id] = {};
        errors[id] = err instanceof Error ? err.message : String(err);
      }
    }
    const pulsing: Record<string, true> = {};
    for (const e of edges) {
      if (affected.has(e.source) && affected.has(e.target)) pulsing[e.id] = true;
    }
    set({ outputs, errors, pulsingEdges: pulsing });
    if (Object.keys(pulsing).length > 0) {
      setTimeout(() => set({ pulsingEdges: {} }), 650);
    }
    // Auto-mode async nodes re-run (debounced, skip-if-cached) when affected;
    // switching to Manual cancels any pending debounce.
    for (const id of order) {
      const node = nodeById.get(id);
      if (node?.type === 'api') {
        if (node.data.runMode === 'auto') scheduleApiRun(id);
        else cancelScheduledApiRun(id);
      } else if (node?.type === 'weblink') {
        if (node.data.runMode === 'auto') scheduleWeblinkRun(id);
        else cancelScheduledApiRun(id);
      } else if (node?.type === 'instruction' || node?.type === 'translator') {
        if (node.data.runMode === 'auto') scheduleLlmRun(id);
        else cancelScheduledLlmRun(id);
      }
    }
  },
      };
    },
    {
      name: 'fluxdoc-canvas',
      partialize: (s) => ({ nodes: s.nodes, edges: s.edges }),
    },
  ),
);

// Normalize once at boot — covers the hand-authored seed graph and any
// rehydrated localStorage graph, both for ports (fully derived from node
// type + edges) and for data fields a batch added after that graph was last
// saved (localStorage rehydration isn't Zod-validated like .fluxdoc import
// is, so a missing required field would otherwise crash the first render).
{
  const initial = useFlowStore.getState();
  const normalized = normalizePorts(withNodeDefaults(initial.nodes), initial.edges);
  useFlowStore.setState({ nodes: normalized.nodes, edges: normalized.edges });
  useFlowStore.getState().recompute(normalized.nodes.map((n) => n.id));
}

/** Map of incoming raw name → display string for a node (formula var chips). */
export function useIncomingValues(nodeId: string): Record<string, string> {
  return useFlowStore(
    useShallow((s) => {
      const map: Record<string, string> = {};
      for (const edge of s.edges) {
        if (edge.target !== nodeId) continue;
        const source = s.nodes.find((n) => n.id === edge.source);
        if (!source) continue;
        const value = s.outputs[edge.source]?.[edge.sourceHandle ?? 'out'];
        if (!value) continue;
        map[sourceName(source, edge.sourceHandle ?? 'out')] = displayValue(value);
      }
      return map;
    }),
  );
}

/** Non-reactive snapshot of a document/template node's inputs (for exports). */
export function getDocumentInputs(nodeId: string): DocumentInput[] {
  const s = useFlowStore.getState();
  const inputs: DocumentInput[] = [];
  for (const edge of s.edges) {
    if (edge.target !== nodeId) continue;
    const source = s.nodes.find((n) => n.id === edge.source);
    const value = source ? s.outputs[edge.source]?.[edge.sourceHandle ?? 'out'] : undefined;
    if (!source || !value) continue;
    inputs.push({
      edgeId: edge.id,
      name: sourceName(source, edge.sourceHandle ?? 'out'),
      targetHandle: edge.targetHandle ?? 'in',
      value,
    });
  }
  return inputs;
}

/**
 * Ordered raw inputs for a Document node (JSON-encoded internally so
 * useShallow can detect real changes). Feed to buildDocumentSources.
 */
export function useDocumentInputs(nodeId: string): DocumentInput[] {
  const encoded = useFlowStore(
    useShallow((s) =>
      s.edges
        .filter((e) => e.target === nodeId)
        .map((e) => {
          const source = s.nodes.find((n) => n.id === e.source);
          const value = source ? s.outputs[e.source]?.[e.sourceHandle ?? 'out'] : undefined;
          if (!source || !value) return null;
          return JSON.stringify({
            edgeId: e.id,
            name: sourceName(source, e.sourceHandle ?? 'out'),
            targetHandle: e.targetHandle ?? 'in',
            value,
          });
        })
        .filter((entry): entry is string => entry !== null),
    ),
  );
  return useMemo(() => encoded.map((entry) => JSON.parse(entry) as DocumentInput), [encoded]);
}

export function useNodeOutput(nodeId: string): ComputedValue | undefined {
  return useFlowStore((s) => s.outputs[nodeId]?.out);
}

export function useNodeError(nodeId: string): string | undefined {
  return useFlowStore((s) => s.errors[nodeId]);
}
