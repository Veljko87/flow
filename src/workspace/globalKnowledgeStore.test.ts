/**
 * Global Knowledge (brief §21): project-level source collection, each with
 * status/error surfaced, enable/disable without deletion, and — for
 * Topic Chat — inclusion only when its own checkbox is on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

function activeDocId(): string {
  const state = useWorkspaceStore.getState();
  return state.projects[state.activeProjectId].activeDocumentId;
}

function activeProjectId(): string {
  return useWorkspaceStore.getState().activeProjectId;
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('addKnowledgeSource', () => {
  it('adds a global text source, ready immediately, listed on the project', () => {
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'text',
      name: 'Site notes',
      reference: 'manual',
      content: 'South-facing lot, sloped terrain.',
    });
    expect(id).not.toBe('');
    const source = useWorkspaceStore.getState().knowledgeSources[id];
    expect(source).toMatchObject({ type: 'text', status: 'ready', enabled: true, content: 'South-facing lot, sloped terrain.' });
    expect(useWorkspaceStore.getState().projects[activeProjectId()].globalKnowledgeSourceIds).toContain(id);
  });

  it('adds a topic-scoped source onto the topic, not the project', () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'topic',
      topicId,
      type: 'text',
      name: 'Local note',
      reference: 'manual',
      content: 'x',
    });
    expect(useWorkspaceStore.getState().topics[topicId].localKnowledgeSourceIds).toContain(id);
    expect(useWorkspaceStore.getState().projects[activeProjectId()].globalKnowledgeSourceIds).not.toContain(id);
  });

  it('rejects a topic-scoped add with no valid topicId', () => {
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'topic',
      topicId: 'does-not-exist',
      type: 'text',
      name: 'x',
      reference: 'manual',
    });
    expect(id).toBe('');
  });

  it('fetches a webpage source through /api/fetch-url and lands it as ready', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ title: 'Official Gazette', text: 'Max height 12m.' }) }),
    );
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'webpage',
      name: '',
      reference: 'https://example.com/gazette',
    });
    expect(useWorkspaceStore.getState().knowledgeSources[id].status).toBe('loading');
    await flushMicrotasks();
    expect(useWorkspaceStore.getState().knowledgeSources[id]).toMatchObject({
      status: 'ready',
      content: 'Max height 12m.',
      name: 'Official Gazette',
    });
  });

  it('surfaces a webpage fetch failure as status/error, not a thrown exception', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => ({ error: 'Upstream down' }) }));
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'webpage',
      name: 'Broken link',
      reference: 'https://example.com/dead',
    });
    await flushMicrotasks();
    expect(useWorkspaceStore.getState().knowledgeSources[id]).toMatchObject({ status: 'error', error: 'Upstream down' });
  });
});

describe('toggleKnowledgeSourceEnabled / removeKnowledgeSource', () => {
  it('toggles enabled without touching content', () => {
    const id = useWorkspaceStore.getState().addKnowledgeSource({ scope: 'global', type: 'text', name: 'x', reference: 'manual', content: 'y' });
    useWorkspaceStore.getState().toggleKnowledgeSourceEnabled(id);
    expect(useWorkspaceStore.getState().knowledgeSources[id].enabled).toBe(false);
    expect(useWorkspaceStore.getState().knowledgeSources[id].content).toBe('y');
    useWorkspaceStore.getState().toggleKnowledgeSourceEnabled(id);
    expect(useWorkspaceStore.getState().knowledgeSources[id].enabled).toBe(true);
  });

  it('removes a source and detaches it from the project and every topic', () => {
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    const globalId = useWorkspaceStore.getState().addKnowledgeSource({ scope: 'global', type: 'text', name: 'g', reference: 'manual' });
    const localId = useWorkspaceStore.getState().addKnowledgeSource({ scope: 'topic', topicId, type: 'text', name: 'l', reference: 'manual' });

    useWorkspaceStore.getState().removeKnowledgeSource(globalId);
    useWorkspaceStore.getState().removeKnowledgeSource(localId);

    expect(useWorkspaceStore.getState().knowledgeSources[globalId]).toBeUndefined();
    expect(useWorkspaceStore.getState().knowledgeSources[localId]).toBeUndefined();
    expect(useWorkspaceStore.getState().projects[activeProjectId()].globalKnowledgeSourceIds).not.toContain(globalId);
    expect(useWorkspaceStore.getState().topics[topicId].localKnowledgeSourceIds).not.toContain(localId);
  });
});

describe('Global Knowledge in Topic Chat (§21: "each chat has its own checkbox")', () => {
  let calls: { system?: string }[] = [];

  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (typeof url === 'string' && url.startsWith('/api/claude')) {
          calls.push(JSON.parse(String(init?.body)));
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ text: 'ok' })}\n${JSON.stringify({ done: true })}\n`));
              controller.close();
            },
          });
          return new Response(stream, { status: 200 });
        }
        return { ok: true, json: async () => ({}) };
      }),
    );
  });

  it('includes an enabled global source only when the message opts in', async () => {
    useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'text',
      name: 'gazette',
      reference: 'manual',
      content: 'Max height 12m.',
    });
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');

    useWorkspaceStore.getState().sendTopicMessage(topicId, 'without GK', 'claude-sonnet-5', 'text', false);
    await flushMicrotasks();
    expect(calls[0].system).not.toContain('Max height 12m.');

    useWorkspaceStore.getState().sendTopicMessage(topicId, 'with GK', 'claude-sonnet-5', 'text', true);
    await flushMicrotasks();
    expect(calls[1].system).toContain('Max height 12m.');
    expect(calls[1].system).toContain('Global Knowledge');
  });

  it('never includes a disabled source, even when the message opts in (§21)', async () => {
    const id = useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'text',
      name: 'gazette',
      reference: 'manual',
      content: 'Max height 12m.',
    });
    useWorkspaceStore.getState().toggleKnowledgeSourceEnabled(id);
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');

    useWorkspaceStore.getState().sendTopicMessage(topicId, 'with GK', 'claude-sonnet-5', 'text', true);
    await flushMicrotasks();
    expect(calls[0].system).not.toContain('Max height 12m.');
  });

  it('resolves a nominal-data source live rather than from a cached snapshot', async () => {
    useWorkspaceStore.getState().addKnowledgeSource({ scope: 'global', type: 'nominal-data', name: 'Project data', reference: 'live' });
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    useWorkspaceStore.getState().setFieldValue(fieldId, { scopeType: 'project', scopeId: activeProjectId() }, { type: 'text', text: 'Београд' });
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');

    useWorkspaceStore.getState().sendTopicMessage(topicId, 'x', 'claude-sonnet-5', 'text', true);
    await flushMicrotasks();
    expect(calls[0].system).toContain('Београд');

    // Changing the field afterward means the NEXT turn reflects the new
    // value — proving this isn't a snapshot frozen when the source was added.
    useWorkspaceStore.getState().setFieldValue(fieldId, { scopeType: 'project', scopeId: activeProjectId() }, { type: 'text', text: 'Нови Сад' });
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'y', 'claude-sonnet-5', 'text', true);
    await flushMicrotasks();
    expect(calls[1].system).toContain('Нови Сад');
    expect(calls[1].system).not.toContain('Београд');
  });

  it('regenerate replays the original useGlobalKnowledge choice', async () => {
    useWorkspaceStore.getState().addKnowledgeSource({
      scope: 'global',
      type: 'text',
      name: 'gazette',
      reference: 'manual',
      content: 'Max height 12m.',
    });
    const topicId = useWorkspaceStore.getState().addTopic(activeDocId(), 'Topic');
    useWorkspaceStore.getState().sendTopicMessage(topicId, 'x', 'claude-sonnet-5', 'text', true);
    await flushMicrotasks();
    const assistantId = useWorkspaceStore.getState().topics[topicId].messageIds[1];

    useWorkspaceStore.getState().regenerateTopicMessage(assistantId);
    await flushMicrotasks();
    expect(calls[1].system).toContain('Max height 12m.');
  });
});
