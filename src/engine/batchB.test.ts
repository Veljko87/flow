// @vitest-environment jsdom
/**
 * Batch B acceptance mechanics:
 *  - tool store (active tool, edge style) + edge style persistence
 *  - Note node registration (its full behavior is Batch C — see batchC.test.ts)
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useToolStore } from '../store/useToolStore';
import { INPUT_HANDLES, NODE_TITLES } from '../nodes/types';

beforeEach(() => {
  window.localStorage.clear();
  useToolStore.setState({ tool: 'select', edgeStyle: 'bezier' });
});

describe('useToolStore', () => {
  it('defaults to the select tool and bezier edges', () => {
    expect(useToolStore.getState().tool).toBe('select');
    expect(useToolStore.getState().edgeStyle).toBe('bezier');
  });

  it('switches the active tool', () => {
    useToolStore.getState().setTool('hand');
    expect(useToolStore.getState().tool).toBe('hand');
  });

  it('persists the edge style preference across store instances (Batch B acceptance)', () => {
    useToolStore.getState().setEdgeStyle('smoothstep');
    const raw = window.localStorage.getItem('fluxdoc-tools');
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw as string) as { state: { edgeStyle: string; tool?: string } };
    expect(persisted.state.edgeStyle).toBe('smoothstep');
    // The ephemeral `tool` field is excluded from the persisted partialize.
    expect(persisted.state.tool).toBeUndefined();
  });
});

describe('Note node (Batch B stub — full behavior covered in batchC.test.ts)', () => {
  it('is registered in NODE_TITLES and INPUT_HANDLES', () => {
    expect(NODE_TITLES.note).toBe('Note');
    expect(INPUT_HANDLES.note).toEqual([]);
  });
});
