// @vitest-environment jsdom
/**
 * Batch A acceptance mechanics against the real store:
 *  - undo/redo covers canvas topology (add/delete/connect) but NOT content edits
 *  - a drag gesture (many position deltas) coalesces into exactly one undo step
 *  - addPort/removePort, including the "reject removal while connected" guard
 *  - onConnect rejects a target handle that isn't a declared port
 *  - toggleCollapse flips per-node collapsed state
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useFlowStore } from '../store/useFlowStore';
import type { FluxNode } from '../nodes/types';

function reset(nodes: FluxNode[] = [], edges: FluxFlowEdge[] = []) {
  useFlowStore.getState().loadGraph(nodes, edges);
  // loadGraph itself pushes one history entry — clear it so each test starts clean.
  useFlowStore.setState({ past: [], future: [] });
}

type FluxFlowEdge = { id: string; source: string; target: string; sourceHandle?: string; targetHandle?: string };

const dateNode = (id: string, x = 0): FluxNode => ({
  id,
  type: 'date',
  position: { x, y: 0 },
  width: 224,
  height: 220,
  data: { varName: 'date', offset: 0, unit: 'days', format: 'YYYY-MM-DD' },
});

const formulaNode = (id: string, ports: string[] = [], x = 300): FluxNode => ({
  id,
  type: 'formula',
  position: { x, y: 0 },
  width: 248,
  height: 270,
  data: { varName: 'result', expression: '1', ports },
});

beforeEach(() => {
  reset();
});

describe('undo/redo', () => {
  it('undoes and redoes addNode', () => {
    useFlowStore.getState().addNode('date', { x: 10, y: 10 });
    expect(useFlowStore.getState().nodes).toHaveLength(1);

    useFlowStore.getState().undo();
    expect(useFlowStore.getState().nodes).toHaveLength(0);

    useFlowStore.getState().redo();
    expect(useFlowStore.getState().nodes).toHaveLength(1);
  });

  it('undoes a node deletion but leaves content edits (updateNodeData) alone', () => {
    reset([dateNode('d1')]);
    useFlowStore.setState({ past: [], future: [] });

    // Content edit — must NOT be undoable via canvas history.
    useFlowStore.getState().updateNodeData('d1', { offset: 5 });
    expect(useFlowStore.getState().past).toHaveLength(0);

    // Delete — must be undoable.
    useFlowStore.getState().onNodesChange([{ type: 'remove', id: 'd1' }]);
    expect(useFlowStore.getState().nodes).toHaveLength(0);

    useFlowStore.getState().undo();
    const restored = useFlowStore.getState().nodes.find((n) => n.id === 'd1');
    // The restored node carries the content edit made before deletion — undo
    // rewinds topology (the delete), not the unrelated data edit.
    expect(restored?.type === 'date' && restored.data.offset).toBe(5);
  });

  it('coalesces an entire drag gesture into exactly one undo step', () => {
    reset([dateNode('d1')]);
    useFlowStore.setState({ past: [], future: [] });

    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'd1', position: { x: 5, y: 0 }, dragging: true },
    ]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'd1', position: { x: 15, y: 0 }, dragging: true },
    ]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'd1', position: { x: 25, y: 0 }, dragging: true },
    ]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'd1', position: { x: 25, y: 0 }, dragging: false },
    ]);

    expect(useFlowStore.getState().past).toHaveLength(1);
    expect(useFlowStore.getState().nodes[0].position.x).toBe(25);

    useFlowStore.getState().undo();
    expect(useFlowStore.getState().nodes[0].position.x).toBe(0);
  });

  it('undoes a connect (onConnect)', () => {
    reset([dateNode('d1'), formulaNode('f1', ['port-a'])]);
    useFlowStore.setState({ past: [], future: [] });

    useFlowStore.getState().onConnect({
      source: 'd1',
      sourceHandle: 'out',
      target: 'f1',
      targetHandle: 'port-a',
    });
    expect(useFlowStore.getState().edges).toHaveLength(1);

    useFlowStore.getState().undo();
    expect(useFlowStore.getState().edges).toHaveLength(0);
  });

  it('redo stack clears once a new action branches off from a past undo', () => {
    useFlowStore.getState().addNode('date', { x: 0, y: 0 });
    useFlowStore.getState().undo();
    expect(useFlowStore.getState().future).toHaveLength(1);

    useFlowStore.getState().addNode('date', { x: 0, y: 0 });
    expect(useFlowStore.getState().future).toHaveLength(0);
  });
});

describe('addPort / removePort', () => {
  it('adds an unconnected port, and removes it again', () => {
    reset([formulaNode('f1')]);
    useFlowStore.getState().addPort('f1');
    let node = useFlowStore.getState().nodes.find((n) => n.id === 'f1');
    expect(node?.type === 'formula' && node.data.ports).toHaveLength(1);

    const portId = node?.type === 'formula' ? node.data.ports[0] : '';
    useFlowStore.getState().removePort('f1', portId);
    node = useFlowStore.getState().nodes.find((n) => n.id === 'f1');
    expect(node?.type === 'formula' && node.data.ports).toHaveLength(0);
  });

  it('refuses to remove a port that still has a connected edge', () => {
    reset(
      [dateNode('d1'), formulaNode('f1', ['port-a'])],
      [{ id: 'e1', source: 'd1', sourceHandle: 'out', target: 'f1', targetHandle: 'port-a' }],
    );
    useFlowStore.getState().removePort('f1', 'port-a');
    const node = useFlowStore.getState().nodes.find((n) => n.id === 'f1');
    expect(node?.type === 'formula' && node.data.ports).toEqual(['port-a']);
  });
});

describe('onConnect port validation', () => {
  it('rejects a connection to a handle that is not a declared port', () => {
    reset([dateNode('d1'), formulaNode('f1', [])]); // no ports declared yet
    useFlowStore.getState().onConnect({
      source: 'd1',
      sourceHandle: 'out',
      target: 'f1',
      targetHandle: 'port-nonexistent',
    });
    expect(useFlowStore.getState().edges).toHaveLength(0);
  });

  it('accepts a connection once "Add input" created the target port', () => {
    reset([dateNode('d1'), formulaNode('f1', [])]);
    useFlowStore.getState().addPort('f1');
    const node = useFlowStore.getState().nodes.find((n) => n.id === 'f1');
    const portId = node?.type === 'formula' ? node.data.ports[0] : '';

    useFlowStore.getState().onConnect({
      source: 'd1',
      sourceHandle: 'out',
      target: 'f1',
      targetHandle: portId,
    });
    expect(useFlowStore.getState().edges).toHaveLength(1);
  });
});

describe('toggleCollapse', () => {
  it('flips collapsed state per node id', () => {
    reset([dateNode('d1')]);
    expect(useFlowStore.getState().collapsedIds['d1']).toBeUndefined();
    useFlowStore.getState().toggleCollapse('d1');
    expect(useFlowStore.getState().collapsedIds['d1']).toBe(true);
    useFlowStore.getState().toggleCollapse('d1');
    expect(useFlowStore.getState().collapsedIds['d1']).toBeUndefined();
  });
});
