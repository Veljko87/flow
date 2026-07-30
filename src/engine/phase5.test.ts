import { describe, expect, it } from 'vitest';
import {
  buildInstructionPayload,
  buildTranslatorPayload,
  computeLlmHash,
  LLM_MODELS,
} from './llm';
import { isAsyncNode, nodesInGroup, orderAsyncNodes } from './batch';
import { evaluateNode } from './evaluate';
import { serializeWorkflow, deserializeWorkflow } from '../store/workflowSchema';
import type { FluxNode, InstructionNodeData } from '../nodes/types';

const pos = { x: 0, y: 0 };

const llmBase = {
  model: 'claude-sonnet-5' as const,
  temperature: 0.3,
  maxTokens: 1024,
  runMode: 'manual' as const,
  lastHash: '',
  cachedText: null,
};

function instructionNode(id: string, data: Partial<InstructionNodeData> = {}): FluxNode {
  return {
    id,
    type: 'instruction',
    position: pos,
    data: { varName: 'result', prompt: 'сажми', ...llmBase, ...data },
  };
}

describe('LLM payload builders', () => {
  it('injects context as grounding and inputs as labeled blocks', () => {
    const payload = buildInstructionPayload(
      'напиши технички опис у овом стилу: <пример>',
      [{ name: 'опис_старог', text: 'стари опис' }],
      ['--- Source: raspored.csv ---\nП,312.5'],
    );
    expect(payload.prompt).toContain('<context>');
    expect(payload.prompt).toContain('raspored.csv');
    expect(payload.prompt).toContain('<instruction>');
    expect(payload.prompt).toContain('напиши технички опис');
    expect(payload.prompt).toContain('<input>');
    expect(payload.prompt.indexOf('<context>')).toBeLessThan(payload.prompt.indexOf('<instruction>'));
    expect(payload.system).toContain('{{placeholders}}');
  });

  it('omits empty sections and labels multiple inputs', () => {
    const single = buildInstructionPayload('rewrite', [{ name: 'a', text: 'x' }], []);
    expect(single.prompt).not.toContain('<context>');
    expect(single.prompt).not.toContain('--- a ---'); // single input stays unlabeled
    const multi = buildInstructionPayload('rewrite', [
      { name: 'a', text: 'x' },
      { name: 'b', text: 'y' },
    ], []);
    expect(multi.prompt).toContain('--- a ---');
    expect(multi.prompt).toContain('--- b ---');
  });

  it('translator payload names the target language and preserves-formatting rule', () => {
    const payload = buildTranslatorPayload('српски', [{ name: 't', text: 'Hello {{name}}' }], []);
    expect(payload.prompt).toContain('Translate the following into српски');
    expect(payload.prompt).toContain('Hello {{name}}');
    expect(payload.system).toMatch(/formatting/i);
  });
});

describe('skip-if-cached hash', () => {
  const payload = { system: 's', prompt: 'p' };

  it('is stable for identical inputs', () => {
    expect(computeLlmHash(llmBase, payload)).toBe(computeLlmHash({ ...llmBase }, { ...payload }));
  });

  it('changes when model, temperature, max tokens, or prompt change', () => {
    const base = computeLlmHash(llmBase, payload);
    expect(computeLlmHash({ ...llmBase, model: LLM_MODELS[2] }, payload)).not.toBe(base);
    expect(computeLlmHash({ ...llmBase, temperature: 0.7 }, payload)).not.toBe(base);
    expect(computeLlmHash({ ...llmBase, maxTokens: 2048 }, payload)).not.toBe(base);
    expect(computeLlmHash(llmBase, { ...payload, prompt: 'other' })).not.toBe(base);
  });
});

describe('LLM node evaluation', () => {
  it('replays cached text as a string output; empty until first run', () => {
    expect(evaluateNode(instructionNode('i1'), []).out).toBeUndefined();
    expect(
      evaluateNode(instructionNode('i1', { cachedText: 'технички опис' }), []).out,
    ).toEqual({ type: 'string', value: 'технички опис' });
  });

  it('group node is a pure container with no outputs', () => {
    const group: FluxNode = {
      id: 'g',
      type: 'group',
      position: pos,
      data: { label: 'Група', collapsed: false, memberIds: [] },
    };
    expect(evaluateNode(group, [])).toEqual({});
  });
});

describe('batch execution ordering', () => {
  // chain: llm1 → llm2 → llm3, plus a sync formula and an unrelated LLM outside
  const nodes: FluxNode[] = [
    instructionNode('llm2'),
    instructionNode('llm3'),
    instructionNode('llm1'),
    { id: 'f1', type: 'formula', position: pos, data: { varName: 'x', expression: '1', ports: [] } },
    instructionNode('outside'),
  ];
  const edges = [
    { id: 'e1', source: 'llm1', target: 'llm2' },
    { id: 'e2', source: 'llm2', target: 'llm3' },
    { id: 'e3', source: 'f1', target: 'llm1' },
  ];

  it('runs chained LLM nodes in dependency order, ignoring sync nodes', () => {
    const order = orderAsyncNodes(['llm3', 'llm1', 'f1', 'llm2'], nodes, edges);
    expect(order).toEqual(['llm1', 'llm2', 'llm3']);
  });

  it('restricts to the candidate set (group membership)', () => {
    // llm2 and outside are independent — any topological order is valid
    const order = orderAsyncNodes(['llm2', 'outside'], nodes, edges);
    expect([...order].sort()).toEqual(['llm2', 'outside']);
    expect(orderAsyncNodes(['f1'], nodes, edges)).toEqual([]);
  });

  it('classifies async node types', () => {
    expect(isAsyncNode(instructionNode('x'))).toBe(true);
    expect(isAsyncNode(nodes[3])).toBe(false);
  });
});

describe('group membership (geometric)', () => {
  const group = { id: 'g', position: { x: 100, y: 100 }, width: 400, height: 300 };

  it('includes nodes whose center is inside the frame, excluding groups', () => {
    const inside = instructionNode('in1');
    inside.position = { x: 150, y: 150 };
    inside.measured = { width: 100, height: 50 };
    const outside = instructionNode('out1');
    outside.position = { x: 900, y: 900 };
    const otherGroup: FluxNode = {
      id: 'g2',
      type: 'group',
      position: { x: 120, y: 120 },
      data: { label: 'x', collapsed: false, memberIds: [] },
    };
    expect(nodesInGroup(group, [inside, outside, otherGroup])).toEqual(['in1']);
  });
});

describe('.fluxdoc round trip (phase 5 nodes)', () => {
  it('serializes LLM config but strips cached responses; keeps group frames', () => {
    const nodes: FluxNode[] = [
      instructionNode('i1', {
        prompt: 'сажми у 3 тачке',
        model: 'claude-haiku-4-5',
        temperature: 0.7,
        cachedText: 'GENERATED — must not be embedded',
        lastHash: 'xyz',
      }),
      {
        id: 'g1',
        type: 'group',
        position: { x: 10, y: 20 },
        width: 500,
        height: 380,
        zIndex: -10,
        data: { label: 'ИДР фаза', collapsed: false, memberIds: [] },
      },
    ];
    const file = serializeWorkflow('t', nodes, []);
    const restored = deserializeWorkflow(file);

    const instruction = restored.nodes.find((n) => n.id === 'i1');
    expect(instruction?.type).toBe('instruction');
    if (instruction?.type === 'instruction') {
      expect(instruction.data.prompt).toBe('сажми у 3 тачке');
      expect(instruction.data.model).toBe('claude-haiku-4-5');
      expect(instruction.data.temperature).toBe(0.7);
      expect(instruction.data.cachedText).toBeNull(); // never embed generated content
      expect(instruction.data.lastHash).toBe('');
    }
    const group = restored.nodes.find((n) => n.id === 'g1');
    expect(group?.width).toBe(500);
    expect(group?.height).toBe(380);
  });
});
