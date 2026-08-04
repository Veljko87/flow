/**
 * Topic Chat store wiring (Phase 2A §16): sending a message streams a real
 * (stubbed) /api/claude turn into a new assistant message, regenerate replays
 * the same prompt in place, cancel keeps the partial text, and inserting into
 * the document reaches the active TipTap instance. The streaming mechanics
 * themselves (NDJSON parsing) are covered in data/claudeClient.test.ts; this
 * file is about what the store does with a stream, not how it reads one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

function ndjsonResponse(words: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const word of words) controller.enqueue(encoder.encode(`${JSON.stringify({ text: word })}\n`));
      controller.enqueue(encoder.encode(`${JSON.stringify({ done: true })}\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

let calls: { model: string; system?: string; messages: { role: string; content: string }[] }[] = [];

beforeEach(() => {
  calls = [];
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      return ndjsonResponse(['Здраво', ', свете']);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function activeDocId(): string {
  const state = useWorkspaceStore.getState();
  return state.projects[state.activeProjectId].activeDocumentId;
}

describe('sendTopicMessage', () => {
  it('appends a user turn and streams the assistant reply into a new message', async () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'Hi there', 'claude-sonnet-5');

    const topic = useWorkspaceStore.getState().topics[topicId];
    expect(topic.messageIds).toHaveLength(2);
    const [userId, assistantId] = topic.messageIds;
    expect(useWorkspaceStore.getState().messages[userId]).toMatchObject({ role: 'user', content: 'Hi there' });
    expect(useWorkspaceStore.getState().chatStreamState[assistantId]?.status).toBe('pending');

    await flushMicrotasks();

    expect(useWorkspaceStore.getState().messages[assistantId].content).toBe('Здраво, свете');
    expect(useWorkspaceStore.getState().chatStreamState[assistantId]).toEqual({
      status: 'done',
      text: 'Здраво, свете',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].messages).toEqual([{ role: 'user', content: 'Hi there' }]);
  });

  it('does nothing for a blank prompt — no message, no API call', () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, '   ', 'claude-sonnet-5');
    expect(useWorkspaceStore.getState().topics[topicId].messageIds).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('replays prior turns as history on the next message', async () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'first', 'claude-sonnet-5');
    await flushMicrotasks();
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'second', 'claude-sonnet-5');
    await flushMicrotasks();

    expect(calls).toHaveLength(2);
    expect(calls[1].messages).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'Здраво, свете' },
      { role: 'user', content: 'second' },
    ]);
  });
});

describe('regenerateTopicMessage', () => {
  it('re-streams the same preceding prompt into the same assistant message id', async () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'first', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().regenerateTopicMessage(assistantId);
    // Cleared immediately so the UI reads as regenerating, not stuck on the old answer.
    expect(useWorkspaceStore.getState().messages[assistantId].content).toBe('');
    await flushMicrotasks();

    expect(useWorkspaceStore.getState().topics[topicId].messageIds).toHaveLength(2); // no new messages created
    expect(useWorkspaceStore.getState().messages[assistantId].content).toBe('Здраво, свете');
    expect(calls).toHaveLength(2);
    expect(calls[1].messages).toEqual([{ role: 'user', content: 'first' }]);
  });
});

describe('cancelTopicMessage', () => {
  it('keeps whatever text streamed so far as the final answer, not an error', async () => {
    let resolveFetch: (() => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(`${JSON.stringify({ text: 'partial' })}\n`));
            resolveFetch = () => controller.close(); // never sends {done:true} — simulates an in-flight stream
          },
        });
        return new Response(stream, { status: 200 });
      }),
    );

    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'go', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];
    expect(useWorkspaceStore.getState().chatStreamState[assistantId]?.text).toBe('partial');

    useWorkspaceStore.getState().cancelTopicMessage(assistantId);
    expect(useWorkspaceStore.getState().messages[assistantId].content).toBe('partial');
    expect(useWorkspaceStore.getState().chatStreamState[assistantId]).toEqual({ status: 'done', text: 'partial' });

    resolveFetch?.();
  });
});

describe('insertTopicMessageIntoDocument', () => {
  it('does nothing when no editor is mounted', () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.setState((s) => ({
      messages: {
        ...s.messages,
        m1: { id: 'm1', scopeType: 'topic', scopeId: topicId, role: 'assistant', contentType: 'text', content: 'Hello', createdAt: '2026-01-01T00:00:00Z' },
      },
    }));
    // No throw is the assertion — there's nothing to observe without an editor.
    expect(() => useWorkspaceStore.getState().insertTopicMessageIntoDocument('m1')).not.toThrow();
  });

  it('inserts the message text into the active editor at the cursor', () => {
    const run = vi.fn();
    const insertContent = vi.fn(() => ({ run }));
    const focus = vi.fn(() => ({ insertContent }));
    const chain = vi.fn(() => ({ focus }));
    const fakeEditor = { isDestroyed: false, chain } as unknown as Parameters<
      ReturnType<typeof useWorkspaceStore.getState>['setActiveEditor']
    >[0];

    useWorkspaceStore.getState().setActiveEditor(fakeEditor);
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.setState((s) => ({
      messages: {
        ...s.messages,
        m1: { id: 'm1', scopeType: 'topic', scopeId: topicId, role: 'assistant', contentType: 'text', content: 'Hello world', createdAt: '2026-01-01T00:00:00Z' },
      },
    }));

    useWorkspaceStore.getState().insertTopicMessageIntoDocument('m1');
    expect(chain).toHaveBeenCalled();
    expect(insertContent).toHaveBeenCalledWith([{ type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] }]);
    expect(run).toHaveBeenCalled();
  });
});

describe('insertTopicMessageAtPosition (drag-and-drop, §16)', () => {
  it('drops as an editable copy at the given position, not the cursor', () => {
    const run = vi.fn();
    const insertContentAt = vi.fn(() => ({ run }));
    const focus = vi.fn(() => ({ insertContentAt }));
    const chain = vi.fn(() => ({ focus }));
    const fakeEditor = { isDestroyed: false, chain } as unknown as Parameters<
      ReturnType<typeof useWorkspaceStore.getState>['setActiveEditor']
    >[0];

    useWorkspaceStore.getState().setActiveEditor(fakeEditor);
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.setState((s) => ({
      messages: {
        ...s.messages,
        m1: { id: 'm1', scopeType: 'topic', scopeId: topicId, role: 'assistant', contentType: 'text', content: 'Dropped text', createdAt: '2026-01-01T00:00:00Z' },
      },
    }));

    useWorkspaceStore.getState().insertTopicMessageAtPosition('m1', 42);
    expect(insertContentAt).toHaveBeenCalledWith(42, [{ type: 'paragraph', content: [{ type: 'text', text: 'Dropped text' }] }]);
    expect(run).toHaveBeenCalled();
  });

  it('does nothing without an active editor', () => {
    useWorkspaceStore.getState().setActiveEditor(null);
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.setState((s) => ({
      messages: {
        ...s.messages,
        m1: { id: 'm1', scopeType: 'topic', scopeId: topicId, role: 'assistant', contentType: 'text', content: 'x', createdAt: '2026-01-01T00:00:00Z' },
      },
    }));
    expect(() => useWorkspaceStore.getState().insertTopicMessageAtPosition('m1', 0)).not.toThrow();
  });
});

describe('insertTopicMessageAsLinkedContent', () => {
  it('wraps the response with provenance carrying its topic, preceding prompt, model, and timestamp', async () => {
    const run = vi.fn();
    const insertResponseBlock = vi.fn(() => ({ run }));
    const focus = vi.fn(() => ({ insertResponseBlock }));
    const chain = vi.fn(() => ({ focus }));
    const fakeEditor = { isDestroyed: false, chain } as unknown as Parameters<
      ReturnType<typeof useWorkspaceStore.getState>['setActiveEditor']
    >[0];
    useWorkspaceStore.getState().setActiveEditor(fakeEditor);

    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'напиши опис', 'claude-haiku-4-5');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().insertTopicMessageAsLinkedContent(assistantId);

    expect(insertResponseBlock).toHaveBeenCalledWith(
      {
        topicId,
        responseId: assistantId,
        prompt: 'напиши опис',
        createdAt: expect.any(String),
        model: 'claude-haiku-4-5',
      },
      [{ type: 'paragraph', content: [{ type: 'text', text: 'Здраво, свете' }] }],
    );
    expect(run).toHaveBeenCalled();
  });
});

describe('table-format responses (§16 "must remain a real editable table")', () => {
  function stubTableFetch(json: string) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push(JSON.parse(String(init?.body)));
        return ndjsonResponse([`\`\`\`json\n${json}\n\`\`\``]);
      }),
    );
  }

  it('parses a fenced table response into contentType "table"', async () => {
    stubTableFetch('[["Материјал","Количина"],["Бетон","12"]]');
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'листа материјала', 'claude-sonnet-5', 'table');
    await flushMicrotasks();

    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];
    const message = useWorkspaceStore.getState().messages[assistantId];
    expect(message.contentType).toBe('table');
    expect(message.content).toEqual({
      rows: [
        ['Материјал', 'Количина'],
        ['Бетон', '12'],
      ],
    });
    // The table instruction reached the system prompt.
    expect(calls[0].system).toContain('```json');
  });

  it('falls back to text when the response does not parse as a table — never fails silently', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ndjsonResponse(['Sorry', ', I cannot do that.'])),
    );
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'листа материјала', 'claude-sonnet-5', 'table');
    await flushMicrotasks();

    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];
    const message = useWorkspaceStore.getState().messages[assistantId];
    expect(message.contentType).toBe('text');
    expect(message.content).toBe('Sorry, I cannot do that.');
  });

  it('regenerate replays the original table request, not a plain text one', async () => {
    stubTableFetch('[["a","b"]]');
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'листа материјала', 'claude-sonnet-5', 'table');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().regenerateTopicMessage(assistantId);
    await flushMicrotasks();

    expect(calls).toHaveLength(2);
    expect(calls[1].system).toContain('```json');
    expect(useWorkspaceStore.getState().messages[assistantId].contentType).toBe('table');
  });

  it('setTableMessageRows edits the table in place ("edit before insertion")', async () => {
    stubTableFetch('[["a","b"]]');
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'x', 'claude-sonnet-5', 'table');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().setTableMessageRows(assistantId, [['a', 'edited']]);
    expect(useWorkspaceStore.getState().messages[assistantId].content).toEqual({ rows: [['a', 'edited']] });
  });

  it('inserts a table message as a real TipTap table node, not flattened text', async () => {
    stubTableFetch('[["Материјал","Количина"],["Бетон","12"]]');
    const run = vi.fn();
    const insertContent = vi.fn(() => ({ run }));
    const focus = vi.fn(() => ({ insertContent }));
    const chain = vi.fn(() => ({ focus }));
    const fakeEditor = { isDestroyed: false, chain } as unknown as Parameters<
      ReturnType<typeof useWorkspaceStore.getState>['setActiveEditor']
    >[0];
    useWorkspaceStore.getState().setActiveEditor(fakeEditor);

    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'листа материјала', 'claude-sonnet-5', 'table');
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().insertTopicMessageIntoDocument(assistantId);

    expect(insertContent).toHaveBeenCalledWith([
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Материјал' }] }] },
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Количина' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Бетон' }] }] },
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '12' }] }] },
            ],
          },
        ],
      },
    ]);
    expect(run).toHaveBeenCalled();
  });
});
