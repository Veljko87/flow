import { describe, expect, it } from 'vitest';
import { buildGraphFromSpec } from './architect';
import { createNode } from '../nodes/types';
import type { FluxNode, FluxNodeType } from '../nodes/types';
import { deserializeWorkflow, serializeWorkflow } from '../store/workflowSchema';

describe('AI Architect: graph spec validation + instantiation', () => {
  const validSpec = {
    title: 'Процесор фактура',
    nodes: [
      { id: 'qty', type: 'input', x: 0, y: 0, config: { varName: 'количина', numberValue: 3 } },
      { id: 'cene', type: 'data', x: 0, y: 200, config: { namespace: 'ЦЕНЕ', rows: [{ id: 'r1', key: 'цена', value: '120' }] } },
      { id: 'total', type: 'formula', x: 300, y: 100, config: { varName: 'укупно', expression: 'количина * цена * 0.9' } },
      { id: 'doc', type: 'document', x: 600, y: 0, config: { template: 'Укупно: {{укупно}}' } },
    ],
    edges: [
      { source: 'qty', sourceHandle: 'out', target: 'total', targetHandle: 'in' },
      { source: 'cene', sourceHandle: 'r1', target: 'total', targetHandle: 'in' },
      { source: 'total', sourceHandle: 'out', target: 'doc', targetHandle: 'in' },
    ],
  };

  it('builds a wired graph with config merged onto safe defaults', () => {
    const built = buildGraphFromSpec(validSpec);
    expect(built.nodes).toHaveLength(4);
    expect(built.edges).toHaveLength(3);
    const formula = built.nodes.find((n) => n.type === 'formula');
    expect(formula?.type === 'formula' && formula.data.expression).toBe('количина * цена * 0.9');
    const doc = built.nodes.find((n) => n.type === 'document');
    expect(doc?.type === 'document' && doc.data.template).toContain('{{укупно}}');
    // defaults survive where the spec was silent
    expect(doc?.type === 'document' && doc.data.orientation).toBe('portrait');
    // data row handle remapped onto the created row id
    const dataNode = built.nodes.find((n) => n.type === 'data');
    const rowEdge = built.edges.find((e) => e.source === dataNode?.id);
    expect(dataNode?.type === 'data' && dataNode.data.rows.some((r) => r.id === rowEdge?.sourceHandle)).toBe(true);
  });

  it('ignores config keys that do not exist on the node type', () => {
    const built = buildGraphFromSpec({
      nodes: [{ id: 'a', type: 'input', x: 0, y: 0, config: { varName: 'x', evil: 'payload', numberValue: 9 } }],
      edges: [],
    });
    expect('evil' in (built.nodes[0].data as Record<string, unknown>)).toBe(false);
    expect(built.nodes[0].type === 'input' && built.nodes[0].data.numberValue).toBe(9);
  });

  it('rejects invalid specs completely — nothing partial', () => {
    expect(() => buildGraphFromSpec({ nodes: [], edges: [] })).toThrow(/invalid graph spec/i);
    expect(() =>
      buildGraphFromSpec({
        nodes: [{ id: 'a', type: 'martian', x: 0, y: 0 }],
        edges: [],
      }),
    ).toThrow(/invalid graph spec/i);
    expect(() =>
      buildGraphFromSpec({
        nodes: [{ id: 'a', type: 'formula', x: 0, y: 0 }],
        edges: [{ source: 'a', target: 'ghost' }],
      }),
    ).toThrow(/unknown node/i);
    expect(() =>
      buildGraphFromSpec({
        nodes: [
          { id: 'a', type: 'formula', x: 0, y: 0 },
          { id: 'b', type: 'formula', x: 0, y: 0 },
        ],
        edges: [
          { source: 'a', target: 'b' },
          { source: 'b', target: 'a' },
        ],
      }),
    ).toThrow(/cycle/i);
    expect(() =>
      buildGraphFromSpec({
        nodes: [
          { id: 'a', type: 'input', x: 0, y: 0 },
          { id: 'b', type: 'date', x: 0, y: 0 },
        ],
        edges: [{ source: 'a', target: 'b' }],
      }),
    ).toThrow(/no input handle/i);
  });
});

describe('workflow persistence hardening', () => {
  it('round-trips every node type intact (incl. LLM configs)', () => {
    const types: FluxNodeType[] = [
      'data', 'input', 'formula', 'date', 'combiner', 'document', 'template',
      'imageLibrary', 'table', 'chart', 'api', 'file', 'weblink',
      'contextCombiner', 'instruction', 'translator', 'group',
    ];
    const nodes: FluxNode[] = types.map((type, i) =>
      createNode(type, { x: i * 100, y: 0 }),
    );
    // customize the LLM node so we can prove config survives
    const llm = nodes.find((n) => n.type === 'instruction');
    if (llm?.type === 'instruction') {
      llm.data = {
        ...llm.data,
        prompt: 'напиши технички опис',
        model: 'claude-opus-4-8',
        temperature: 0.8,
        maxTokens: 2048,
        runMode: 'auto',
      };
    }
    const file = serializeWorkflow('све врсте', nodes, []);
    const restored = deserializeWorkflow(file);
    expect(restored.nodes).toHaveLength(types.length);
    expect(new Set(restored.nodes.map((n) => n.type))).toEqual(new Set(types));

    const restoredLlm = restored.nodes.find((n) => n.type === 'instruction');
    expect(restoredLlm?.type === 'instruction' && restoredLlm.data).toMatchObject({
      prompt: 'напиши технички опис',
      model: 'claude-opus-4-8',
      temperature: 0.8,
      maxTokens: 2048,
      runMode: 'auto',
    });
  });

  it('survives a JSON stringify/parse cycle (localStorage shape)', () => {
    const nodes = [createNode('instruction', { x: 0, y: 0 })];
    const file = serializeWorkflow('x', nodes, []);
    const restored = deserializeWorkflow(JSON.parse(JSON.stringify(file)));
    expect(restored.nodes[0].type).toBe('instruction');
  });
});
