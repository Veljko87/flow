/**
 * Agent mode store wiring (brief §20): create → plan → approve → operations →
 * diff → apply → undo, with the plan/operations stages as two distinct
 * Claude calls ("the Agent must not directly edit while reasoning") and
 * every proposed operation Zod-validated before it can ever be applied.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

function activeProject() {
  const s = useWorkspaceStore.getState();
  return s.projects[s.activeProjectId];
}

function activeDocumentId(): string {
  return activeProject()!.activeDocumentId;
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

let calls: { system?: string; messages: { role: string; content: string }[] }[] = [];

function stubClaude(replies: string[]) {
  calls = [];
  let call = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      const reply = replies[Math.min(call, replies.length - 1)];
      call += 1;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ text: reply })}\n`));
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ done: true })}\n`));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }),
  );
}

beforeEach(() => {
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLAN_JSON = '```json\n{"summary":"Fill in the address.","steps":["Insert a paragraph with the address."]}\n```';

describe('startAgentRun', () => {
  it('does nothing for a blank instruction or empty document scope', () => {
    stubClaude([]);
    const emptyInstruction = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: '  ', model: 'claude-sonnet-5' });
    expect(emptyInstruction).toBe('');

    const emptyScope = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [], topicIds: [], useGlobalKnowledge: false, instruction: 'do it', model: 'claude-sonnet-5' });
    expect(emptyScope).toBe('');

    expect(Object.keys(useWorkspaceStore.getState().agentRuns)).toHaveLength(0);
  });

  it('creates a run and requests a plan grounded in the live Nominal Data snapshot', async () => {
    stubClaude([PLAN_JSON]);
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    useWorkspaceStore.getState().setFieldValue(fieldId, { scopeType: 'project', scopeId: activeProject()!.id }, { type: 'text', text: 'Београд' });

    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'Fill the address', model: 'claude-sonnet-5' });
    expect(runId).not.toBe('');
    await flushMicrotasks();

    expect(calls[0].system).toContain('Град: Београд');
    expect(calls[0].messages).toEqual([{ role: 'user', content: 'Fill the address' }]);

    const run = useWorkspaceStore.getState().agentRuns[runId];
    expect(run.status).toBe('awaiting-approval');
    expect(run.plan).toEqual({ summary: 'Fill in the address.', steps: ['Insert a paragraph with the address.'] });
  });

  it('lands in error status with the raw text when the plan does not parse', async () => {
    stubClaude(['I will just do it, trust me.']);
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();
    const run = useWorkspaceStore.getState().agentRuns[runId];
    expect(run.status).toBe('error');
    expect(run.error).toContain('trust me');
  });
});

describe('approveAgentPlan → operations stage', () => {
  it('requests operations only after the plan is approved, scoped to the run documentId(s)', async () => {
    stubClaude([PLAN_JSON]);
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'Add a section', model: 'claude-sonnet-5' });
    await flushMicrotasks();
    expect(calls).toHaveLength(1); // plan stage only so far

    const opsJson = `\`\`\`json\n[{"op":"addSection","documentId":"${docId}","afterBlockIndex":-1,"title":"Overview"}]\n\`\`\``;
    stubClaude([opsJson]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('generating');
    await flushMicrotasks();

    expect(calls[0].system).toContain('Fill in the address.'); // the approved plan is carried into the operations prompt
    const run = useWorkspaceStore.getState().agentRuns[runId];
    expect(run.status).toBe('ready');
    expect(run.proposedOperations).toEqual([{ op: 'addSection', documentId: docId, afterBlockIndex: -1, title: 'Overview' }]);
  });

  it('cannot be approved before a plan exists', () => {
    stubClaude([PLAN_JSON]);
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    // Plan hasn't resolved yet (no flushMicrotasks) — still 'planning', plan is null.
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('planning');
  });

  it('surfaces invalid operations as rejected without discarding the valid ones', async () => {
    stubClaude([PLAN_JSON]);
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();

    const opsJson = JSON.stringify([
      { op: 'addPageBreak', documentId: docId, afterBlockIndex: -1 },
      { op: 'addPageBreak', documentId: docId }, // missing afterBlockIndex
    ]);
    stubClaude([opsJson]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();

    const run = useWorkspaceStore.getState().agentRuns[runId];
    expect(run.status).toBe('ready');
    expect(run.proposedOperations).toHaveLength(1);
    expect(run.rejectedOperations).toHaveLength(1);
  });
});

describe('applyAgentRun', () => {
  it('applies document-content operations to the target document', async () => {
    stubClaude([PLAN_JSON]);
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();

    const opsJson = `\`\`\`json\n[{"op":"insertBlock","documentId":"${docId}","afterBlockIndex":-1,"text":"Hello world"}]\n\`\`\``;
    stubClaude([opsJson]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();

    useWorkspaceStore.getState().applyAgentRun(runId);
    const doc = useWorkspaceStore.getState().documents[docId];
    expect(doc.editorContent).toMatchObject({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] }],
    });
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('applied');
  });

  it('applies a proposeDataUpdate op through the same path as Nominal Data Chat, matched by field key', async () => {
    stubClaude([PLAN_JSON]);
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'Спратност', sectionKey: 'project' });
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();

    stubClaude(['```json\n[{"op":"proposeDataUpdate","key":"Спратност","proposedValue":"П+2"}]\n```']);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();

    useWorkspaceStore.getState().applyAgentRun(runId);
    const value = Object.values(useWorkspaceStore.getState().fieldValues).find((v) => v.fieldId === fieldId);
    expect(value?.value).toEqual({ type: 'text', text: 'П+2' });
  });

  it('creates a Topic for a createTopic op', async () => {
    stubClaude([PLAN_JSON]);
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();

    stubClaude([`\`\`\`json\n[{"op":"createTopic","documentId":"${docId}","name":"Consistency check","instructions":"Check units."}]\n\`\`\``]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();

    useWorkspaceStore.getState().applyAgentRun(runId);
    const topics = Object.values(useWorkspaceStore.getState().topics);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ name: 'Consistency check', instructions: 'Check units.', documentIds: [docId] });
  });

  it('is a no-op unless the run status is ready', () => {
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    useWorkspaceStore.getState().applyAgentRun(runId); // still 'planning'
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('planning');
  });
});

describe('undoAgentRun', () => {
  it('restores the document content and field values from before apply', async () => {
    stubClaude([PLAN_JSON]);
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'x', sectionKey: 'project' });
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();

    stubClaude([
      `\`\`\`json\n[{"op":"insertBlock","documentId":"${docId}","afterBlockIndex":-1,"text":"New text"},{"op":"proposeDataUpdate","key":"x","proposedValue":"y"}]\n\`\`\``,
    ]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();

    useWorkspaceStore.getState().applyAgentRun(runId);
    expect(useWorkspaceStore.getState().documents[docId].editorContent).not.toBeNull();
    expect(Object.values(useWorkspaceStore.getState().fieldValues).some((v) => v.fieldId === fieldId)).toBe(true);

    useWorkspaceStore.getState().undoAgentRun(runId);
    expect(useWorkspaceStore.getState().documents[docId].editorContent).toBeNull();
    expect(Object.values(useWorkspaceStore.getState().fieldValues).some((v) => v.fieldId === fieldId)).toBe(false);
    expect(useWorkspaceStore.getState().agentRuns[runId].undone).toBe(true);
  });

  it('is a no-op when called twice', async () => {
    stubClaude([PLAN_JSON]);
    const docId = activeDocumentId();
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [docId], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();
    stubClaude([`\`\`\`json\n[{"op":"insertBlock","documentId":"${docId}","afterBlockIndex":-1,"text":"New text"}]\n\`\`\``]);
    useWorkspaceStore.getState().approveAgentPlan(runId, 'claude-sonnet-5');
    await flushMicrotasks();
    useWorkspaceStore.getState().applyAgentRun(runId);

    useWorkspaceStore.getState().undoAgentRun(runId);
    const afterFirstUndo = useWorkspaceStore.getState().documents[docId];
    useWorkspaceStore.getState().undoAgentRun(runId); // already undone — must not throw or change anything further
    expect(useWorkspaceStore.getState().documents[docId]).toBe(afterFirstUndo);
  });
});

describe('discardAgentRun', () => {
  it('removes the run entirely', async () => {
    stubClaude([PLAN_JSON]);
    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    await flushMicrotasks();
    useWorkspaceStore.getState().discardAgentRun(runId);
    expect(useWorkspaceStore.getState().agentRuns[runId]).toBeUndefined();
  });
});

describe('cancelAgentRun', () => {
  it('leaves a resolvable terminal state instead of a frozen spinner, for a request genuinely still in flight', async () => {
    // Mirrors topicChatStore.test.ts's cancelTopicMessage test: a stream that
    // never sends `done` simulates a still-in-flight request, since a mock
    // that resolves immediately (like stubClaude above) wouldn't actually be
    // "in flight" by the time cancel runs — real fetch() rejects on abort,
    // which this deliberately-held-open stream stands in for.
    let resolveFetch: (() => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            resolveFetch = () => controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }),
    );

    const runId = useWorkspaceStore
      .getState()
      .startAgentRun({ scope: 'active-document', documentIds: [activeDocumentId()], topicIds: [], useGlobalKnowledge: false, instruction: 'x', model: 'claude-sonnet-5' });
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('planning');

    useWorkspaceStore.getState().cancelAgentRun(runId);
    expect(useWorkspaceStore.getState().agentRuns[runId].status).toBe('error');
    expect(useWorkspaceStore.getState().agentRuns[runId].error).toBe('Cancelled.');

    resolveFetch?.();
    await flushMicrotasks();
  });
});
