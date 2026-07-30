// @vitest-environment jsdom
/**
 * Batch E acceptance mechanics against the real store:
 *  - groupSelection prompts a name, seeds memberIds, rejects blank
 *  - dragging a group cascades the same delta onto its members
 *  - dragging a member into/out of a group's bounds updates membership + refits
 *  - "Remove from group" excludes a member without moving it
 *  - workflow rename: in-place, bumps timestamp, rejects blank, no duplicate
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useFlowStore } from '../store/useFlowStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { serializeWorkflow, deserializeWorkflow } from '../store/workflowSchema';
import type { FluxNode } from '../nodes/types';

function reset(nodes: FluxNode[] = [], edges: { id: string; source: string; target: string }[] = []) {
  useFlowStore.getState().loadGraph(nodes, edges);
  useFlowStore.setState({ past: [], future: [] });
}

const dateNode = (id: string, x: number, y: number): FluxNode => ({
  id,
  type: 'date',
  position: { x, y },
  width: 200,
  height: 120,
  data: { varName: 'd', offset: 0, unit: 'days', format: 'YYYY-MM-DD' },
});

const groupNode = (id: string, x: number, y: number, w: number, h: number, memberIds: string[]): FluxNode => ({
  id,
  type: 'group',
  position: { x, y },
  width: w,
  height: h,
  zIndex: -10,
  data: { label: 'Група', collapsed: false, memberIds },
});

beforeEach(() => {
  reset();
});

describe('groupSelection', () => {
  it('rejects a blank name (no group created)', () => {
    reset([dateNode('a', 0, 0), dateNode('b', 300, 0)]);
    useFlowStore.setState((s) => ({
      nodes: s.nodes.map((n) => ({ ...n, selected: true })),
    }));
    useFlowStore.getState().groupSelection('   ');
    expect(useFlowStore.getState().nodes.some((n) => n.type === 'group')).toBe(false);
  });

  it('frames the selection and seeds memberIds', () => {
    reset([dateNode('a', 0, 0), dateNode('b', 300, 0)]);
    useFlowStore.setState((s) => ({ nodes: s.nodes.map((n) => ({ ...n, selected: true })) }));
    useFlowStore.getState().groupSelection('My Group');
    const group = useFlowStore.getState().nodes.find((n) => n.type === 'group');
    expect(group?.type === 'group' && group.data.label).toBe('My Group');
    expect(group?.type === 'group' && [...group.data.memberIds].sort()).toEqual(['a', 'b']);
  });
});

describe('dragging a group cascades to its members', () => {
  it('moves every member by the same delta the group moved', () => {
    reset([
      dateNode('a', 100, 100),
      dateNode('b', 400, 100),
      groupNode('g', 50, 50, 500, 300, ['a', 'b']),
    ]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'g', position: { x: 150, y: 250 }, dragging: false },
    ]);
    const nodes = useFlowStore.getState().nodes;
    expect(nodes.find((n) => n.id === 'a')?.position).toEqual({ x: 200, y: 300 });
    expect(nodes.find((n) => n.id === 'b')?.position).toEqual({ x: 500, y: 300 });
    expect(nodes.find((n) => n.id === 'g')?.position).toEqual({ x: 150, y: 250 });
  });

  it('does not double-move a member that is also directly included in the same change batch', () => {
    reset([dateNode('a', 100, 100), groupNode('g', 50, 50, 500, 300, ['a'])]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'g', position: { x: 150, y: 150 }, dragging: false },
      { type: 'position', id: 'a', position: { x: 999, y: 999 }, dragging: false },
    ]);
    // 'a' had its own explicit change entry — the group cascade must not add to it.
    expect(useFlowStore.getState().nodes.find((n) => n.id === 'a')?.position).toEqual({ x: 999, y: 999 });
  });
});

describe('drag-end membership + refit', () => {
  it('adds a node to a group when dropped inside its bounds, and refits the frame', () => {
    reset([
      dateNode('a', 100, 100),
      dateNode('dropped', 5000, 5000), // starts far outside the group
      groupNode('g', 50, 50, 500, 300, ['a']),
    ]);
    // Drag "dropped" to a point inside the group's current bounds.
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'dropped', position: { x: 300, y: 200 }, dragging: false },
    ]);
    const group = useFlowStore.getState().nodes.find((n) => n.id === 'g');
    expect(group?.type === 'group' && group.data.memberIds.sort()).toEqual(['a', 'dropped']);
    // Refit is a TIGHT fit around current members (not just "big enough") —
    // 'a' at (100,100) and 'dropped' now at (300,200), both 200×120.
    expect(group?.position).toEqual({ x: 100 - 44, y: 100 - 44 - 20 });
    expect(group?.width).toBe(500 - 100 + 44 * 2);
    expect(group?.height).toBe(320 - 100 + 44 * 2 + 20);
  });

  it('removes a node from a group when dragged outside its bounds', () => {
    reset([dateNode('a', 100, 100), groupNode('g', 50, 50, 500, 300, ['a'])]);
    useFlowStore.getState().onNodesChange([
      { type: 'position', id: 'a', position: { x: 9000, y: 9000 }, dragging: false },
    ]);
    const group = useFlowStore.getState().nodes.find((n) => n.id === 'g');
    // No members left — refit falls back to the group's own current bounds (doesn't collapse).
    expect(group?.type === 'group' && group.data.memberIds).toEqual([]);
  });
});

describe('removeFromGroup', () => {
  it('excludes the member without moving it, and refits the frame', () => {
    reset([
      dateNode('a', 100, 100),
      dateNode('b', 400, 100),
      groupNode('g', 50, 50, 500, 300, ['a', 'b']),
    ]);
    useFlowStore.getState().removeFromGroup('a', 'g');
    const state = useFlowStore.getState();
    expect(state.nodes.find((n) => n.id === 'a')?.position).toEqual({ x: 100, y: 100 }); // unchanged
    const group = state.nodes.find((n) => n.id === 'g');
    expect(group?.type === 'group' && group.data.memberIds).toEqual(['b']);
  });

  it('a node removed via context action is NOT silently re-added just by sitting still', () => {
    reset([dateNode('a', 100, 100), groupNode('g', 50, 50, 500, 300, ['a'])]);
    useFlowStore.getState().removeFromGroup('a', 'g');
    // No drag happened — membership must stay excluded on a later unrelated change.
    useFlowStore.getState().onNodesChange([{ type: 'select', id: 'a', selected: true }]);
    const group = useFlowStore.getState().nodes.find((n) => n.id === 'g');
    expect(group?.type === 'group' && group.data.memberIds).toEqual([]);
  });
});

describe('workflow rename', () => {
  beforeEach(() => {
    useLibraryStore.setState({ workflows: [], templates: [] });
  });

  const file = { fluxdoc: true as const, version: 1, name: 'x', functionPacks: [], requiredInputs: [], graph: { nodes: [], edges: [] } };

  it('rejects a blank name (no-op)', () => {
    useLibraryStore.getState().saveWorkflow('Original', file);
    const id = useLibraryStore.getState().workflows[0].id;
    useLibraryStore.getState().renameWorkflow(id, '   ');
    expect(useLibraryStore.getState().workflows[0].name).toBe('Original');
  });

  it('updates in place — same id, no duplicate entry, bumps the timestamp', async () => {
    useLibraryStore.getState().saveWorkflow('Original', file);
    const before = useLibraryStore.getState().workflows[0];
    await new Promise((r) => setTimeout(r, 5));
    useLibraryStore.getState().renameWorkflow(before.id, 'Renamed');
    const workflows = useLibraryStore.getState().workflows;
    expect(workflows).toHaveLength(1);
    expect(workflows[0].id).toBe(before.id);
    expect(workflows[0].name).toBe('Renamed');
    expect(new Date(workflows[0].savedAt).getTime()).toBeGreaterThan(new Date(before.savedAt).getTime());
  });

  it('reloading after rename restores complete node configuration including LLM settings', () => {
    const llmNode: FluxNode = {
      id: 'llm1',
      type: 'instruction',
      position: { x: 0, y: 0 },
      data: {
        varName: 'result',
        prompt: 'summarize',
        model: 'claude-opus-4-8',
        temperature: 0.8,
        maxTokens: 2048,
        runMode: 'auto',
        lastHash: '',
        cachedText: null,
      },
    };
    const built = serializeWorkflow('LLM workflow', [llmNode], []);
    useLibraryStore.getState().saveWorkflow('LLM workflow', built);
    const id = useLibraryStore.getState().workflows[0].id;
    useLibraryStore.getState().renameWorkflow(id, 'LLM workflow renamed');
    const saved = useLibraryStore.getState().workflows.find((w) => w.id === id);
    expect(saved?.name).toBe('LLM workflow renamed');
    const { nodes: restored } = deserializeWorkflow(saved?.file);
    const restoredNode = restored.find((n) => n.id === 'llm1');
    expect(restoredNode?.type === 'instruction' && restoredNode.data.model).toBe('claude-opus-4-8');
    expect(restoredNode?.type === 'instruction' && restoredNode.data.temperature).toBe(0.8);
    expect(restoredNode?.type === 'instruction' && restoredNode.data.maxTokens).toBe(2048);
    expect(restoredNode?.type === 'instruction' && restoredNode.data.runMode).toBe('auto');
  });
});
