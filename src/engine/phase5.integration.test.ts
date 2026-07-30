// @vitest-environment jsdom
/**
 * Phase 5 acceptance mechanics, run against the real store + runners with a
 * stubbed streaming /api/claude:
 *  - rapid Auto-mode edits produce exactly ONE API call (1500ms debounce)
 *  - unchanged inputs on re-run produce ZERO API calls (skip-if-cached)
 *  - "Run group" executes chained LLM nodes in dependency order with
 *    upstream output visible to dependents, and live aggregate status.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFlowStore } from '../store/useFlowStore';
import { runLlmNode } from '../store/llmRunner';
import { runBatch } from '../store/batchRunner';
import type { FluxNode, InstructionNodeData } from '../nodes/types';

const MOCK_REPLY = 'Технички опис објекта: П+4+Пс, бруто 1250.40 m².';

type RecordedCall = { model: string; prompt: string; system: string };
let calls: RecordedCall[] = [];

function ndjsonResponse(text: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const word of text.split(' ')) {
        controller.enqueue(encoder.encode(`${JSON.stringify({ text: `${word} ` })}\n`));
      }
      controller.enqueue(encoder.encode(`${JSON.stringify({ done: true })}\n`));
      controller.close();
    },
  });
  return { ok: true, body: stream, json: async () => ({}) } as unknown as Response;
}

const llmData = (prompt: string, runMode: 'auto' | 'manual'): InstructionNodeData => ({
  varName: 'result',
  prompt,
  model: 'claude-sonnet-5',
  temperature: 0.3,
  maxTokens: 1024,
  runMode,
  lastHash: '',
  cachedText: null,
});

const instruction = (id: string, prompt: string, runMode: 'auto' | 'manual', x = 0): FluxNode => ({
  id,
  type: 'instruction',
  position: { x, y: 0 },
  data: llmData(prompt, runMode),
});

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as RecordedCall);
      return ndjsonResponse(MOCK_REPLY);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LLM node streaming + caching (acceptance)', () => {
  it('streams a response, persists it, and skips the API on unchanged re-run', async () => {
    useFlowStore.getState().loadGraph(
      [
        {
          id: 'in1',
          type: 'input',
          position: { x: 0, y: 0 },
          data: { varName: 'опис', control: 'text', textValue: 'raspored etaža', numberValue: 0, min: 0, max: 1, step: 1 },
        },
        instruction('llm1', 'напиши технички опис у овом стилу', 'manual', 300),
      ],
      [{ id: 'e1', source: 'in1', sourceHandle: 'out', target: 'llm1', targetHandle: 'in' }],
    );

    await runLlmNode('llm1', true);
    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain('напиши технички опис');
    expect(calls[0].prompt).toContain('raspored etaža');

    const state = useFlowStore.getState();
    const node = state.nodes.find((n) => n.id === 'llm1');
    expect(node?.type === 'instruction' && node.data.cachedText).toContain('Технички опис');
    expect(state.outputs['llm1']?.out).toEqual({
      type: 'string',
      value: expect.stringContaining('Технички опис') as unknown as string,
    });
    expect(state.statuses['llm1']).toBe('done');

    // Unchanged inputs → zero additional API calls.
    await runLlmNode('llm1');
    await runLlmNode('llm1');
    expect(calls).toHaveLength(1);
    expect(useFlowStore.getState().statuses['llm1']).toBe('done');
  });

  it('rapid Auto-mode edits produce exactly one API call after settling', async () => {
    vi.useFakeTimers();
    useFlowStore.getState().loadGraph(
      [
        {
          id: 'in1',
          type: 'input',
          position: { x: 0, y: 0 },
          data: { varName: 'text', control: 'text', textValue: 'v0', numberValue: 0, min: 0, max: 1, step: 1 },
        },
        instruction('llm1', 'rewrite', 'auto', 300),
      ],
      [{ id: 'e1', source: 'in1', sourceHandle: 'out', target: 'llm1', targetHandle: 'in' }],
    );
    calls = []; // ignore anything from graph load

    // Five rapid edits within the debounce window.
    for (let i = 1; i <= 5; i++) {
      useFlowStore.getState().updateNodeData('in1', { textValue: `v${i}` });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(calls).toHaveLength(0); // still settling

    await vi.advanceTimersByTimeAsync(1600); // debounce fires once
    await flushMicrotasks();
    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain('v5'); // latest value, not five stale calls
  });
});

describe('Run group batch execution (acceptance)', () => {
  it('executes 3 chained LLM nodes in dependency order with aggregate status', async () => {
    useFlowStore.getState().loadGraph(
      [
        instruction('llm-b', 'STEP-TWO refine', 'manual', 300),
        instruction('llm-c', 'STEP-THREE finalize', 'manual', 600),
        instruction('llm-a', 'STEP-ONE draft', 'manual', 0),
      ],
      [
        { id: 'e-ab', source: 'llm-a', sourceHandle: 'out', target: 'llm-b', targetHandle: 'in' },
        { id: 'e-bc', source: 'llm-b', sourceHandle: 'out', target: 'llm-c', targetHandle: 'in' },
      ],
    );
    calls = [];

    // Deliberately shuffled candidate order — the runner must topo-sort.
    await runBatch('group-1', ['llm-c', 'llm-a', 'llm-b']);

    expect(calls).toHaveLength(3);
    expect(calls[0].prompt).toContain('STEP-ONE');
    expect(calls[1].prompt).toContain('STEP-TWO');
    expect(calls[2].prompt).toContain('STEP-THREE');
    // Upstream completed BEFORE the dependent fired: its streamed output is in the next prompt.
    expect(calls[1].prompt).toContain('Технички опис');
    expect(calls[2].prompt).toContain('Технички опис');

    const batch = useFlowStore.getState().batches['group-1'];
    expect(batch).toMatchObject({ total: 3, done: 3, errors: 0, running: false });
    expect(useFlowStore.getState().statuses['llm-c']).toBe('done');
  });

  it('skip-if-cached applies inside a batch re-run (zero API calls)', async () => {
    // Re-running the same group after the previous test's graph would need
    // fresh state; rebuild and run twice.
    useFlowStore.getState().loadGraph(
      [instruction('llm-x', 'solo prompt', 'manual', 0)],
      [],
    );
    calls = [];
    await runBatch('g2', ['llm-x']);
    expect(calls).toHaveLength(1);
    await runBatch('g2', ['llm-x']); // nothing changed
    expect(calls).toHaveLength(1);
    expect(useFlowStore.getState().batches['g2']).toMatchObject({ total: 1, done: 1, errors: 0 });
  });
});
