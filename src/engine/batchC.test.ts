/**
 * Batch C acceptance mechanics: Notes, Image Library, Table node improvements.
 */
import { describe, expect, it } from 'vitest';
import { createNode, INPUT_HANDLES } from '../nodes/types';
import { evaluateNode, computeDocumentRender } from './evaluate';
import type { DocumentInput, NodeInput } from './evaluate';
import { serializeWorkflow, deserializeWorkflow } from '../store/workflowSchema';
import type { TableValue } from './types';

describe('Note node (first-class)', () => {
  it('creates with an empty title and text, no explicit height (auto-measured)', () => {
    const node = createNode('note', { x: 0, y: 0 });
    expect(node.type === 'note' && node.data).toEqual({ title: '', text: '' });
    expect(node.height).toBeUndefined();
  });

  it('evaluates its text as a string output, usable downstream', () => {
    const node = createNode('note', { x: 0, y: 0 });
    if (node.type === 'note') node.data.text = 'call the client Monday';
    expect(evaluateNode(node, [])).toEqual({
      out: { type: 'string', value: 'call the client Monday' },
    });
  });

  it('round-trips title and text through the .fluxdoc schema', () => {
    const note = createNode('note', { x: 10, y: 20 });
    if (note.type === 'note') {
      note.data.title = 'TODO';
      note.data.text = 'a reminder';
    }
    const file = serializeWorkflow('note test', [note], []);
    const { nodes, missingPacks } = deserializeWorkflow(file);
    expect(missingPacks).toEqual([]);
    const restored = nodes[0];
    expect(restored.type === 'note' && restored.data).toEqual({ title: 'TODO', text: 'a reminder' });
  });
});

describe('Image Library node', () => {
  it('creates in single mode with no images', () => {
    const node = createNode('imageLibrary', { x: 0, y: 0 });
    expect(node.type === 'imageLibrary' && node.data).toEqual({ images: [], mode: 'single' });
  });

  it('round-trips the mode field through the .fluxdoc schema (regression: serializeWorkflow used to drop it)', () => {
    const node = createNode('imageLibrary', { x: 0, y: 0 });
    if (node.type === 'imageLibrary') {
      node.data.mode = 'multi';
      node.data.images = [{ id: 'i1', name: 'лого', src: 'data:image/png;base64,AA==', w: 10, h: 20 }];
    }
    const file = serializeWorkflow('img test', [node], []);
    const { nodes, missingPacks } = deserializeWorkflow(file);
    expect(missingPacks).toEqual([]);
    const restored = nodes[0];
    expect(restored.type === 'imageLibrary' && restored.data.mode).toBe('multi');
    // Blob stripped by reference, everything else intact.
    expect(restored.type === 'imageLibrary' && restored.data.images[0]).toMatchObject({
      name: 'лого',
      src: '',
      w: 10,
      h: 20,
    });
  });

  it('re-renders correctly inside a connected document: {{image:name}} resolves to the asset', () => {
    const lib = createNode('imageLibrary', { x: 0, y: 0 });
    if (lib.type === 'imageLibrary') {
      lib.data.images = [{ id: 'i1', name: 'лого', src: 'data:image/png;base64,AA==', w: 40, h: 40 }];
    }
    const libOutput = evaluateNode(lib, []);
    const inputs: DocumentInput[] = [
      { edgeId: 'e1', name: 'images', targetHandle: 'port-1', value: libOutput.out! },
    ];
    const render = computeDocumentRender(inputs, {
      template: 'Печат: {{image:лого}}',
      order: [],
    });
    expect(render.segments).toContainEqual(
      expect.objectContaining({ kind: 'image', name: 'лого' }),
    );
    expect(render.segments.some((s) => s.kind === 'missing')).toBe(false);
  });
});

describe('Table node — live upstream input', () => {
  const upstreamTable: TableValue = {
    columns: [
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    rows: [['Град', 'Београд']],
  };

  it('declares an "in" input handle accepting table', () => {
    expect(INPUT_HANDLES.table).toEqual([{ id: 'in', accepts: ['table'] }]);
  });

  it('falls back to the manually-edited grid when nothing is connected', () => {
    const node = createNode('table', { x: 0, y: 0 });
    const out = evaluateNode(node, []);
    expect(out.out).toEqual({ type: 'table', value: node.type === 'table' ? node.data.table : undefined });
  });

  it('reflects a connected upstream table live, overriding manual data (Data→Table reactivity)', () => {
    const node = createNode('table', { x: 0, y: 0 });
    const input: NodeInput = {
      edgeId: 'e1',
      name: 'МЕТА',
      targetHandle: 'in',
      value: { type: 'table', value: upstreamTable },
    };
    const out = evaluateNode(node, [input]);
    expect(out.out).toEqual({ type: 'table', value: upstreamTable });
  });

  it('table→chart/document reactivity preserved: output stays a plain table value', () => {
    const node = createNode('table', { x: 0, y: 0 });
    const out = evaluateNode(node, []);
    expect(out.out?.type).toBe('table');
  });
});
