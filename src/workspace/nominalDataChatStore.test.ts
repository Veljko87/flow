/**
 * Nominal Data Chat store wiring (brief §19): project-scoped (not tied to
 * any Topic), always grounded in the live Nominal Data snapshot, and a
 * propose-mode turn becomes a `proposal` message a human applies/rejects/
 * edits — "the chat cannot overwrite data automatically" is enforced by
 * construction: sendNominalDataChatMessage never itself calls setFieldValue.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

function activeProjectId(): string {
  return useWorkspaceStore.getState().activeProjectId;
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

let calls: { system?: string; messages: { role: string; content: string }[] }[] = [];

function stubClaude(replyLines: string[]) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const line of replyLines) controller.enqueue(new TextEncoder().encode(`${line}\n`));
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

describe('sendNominalDataChatMessage', () => {
  it('is project-scoped, not attached to any Topic', async () => {
    stubClaude([JSON.stringify({ text: 'answer' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('question', 'claude-sonnet-5');
    await flushMicrotasks();

    const messages = Object.values(useWorkspaceStore.getState().messages);
    expect(messages).toHaveLength(2);
    for (const m of messages) {
      expect(m.scopeType).toBe('nominal-data');
      expect(m.scopeId).toBe(activeProjectId());
    }
  });

  it('always includes the live Nominal Data snapshot, with no opt-in needed', async () => {
    stubClaude([JSON.stringify({ text: 'ok' })]);
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    useWorkspaceStore
      .getState()
      .setFieldValue(fieldId, { scopeType: 'project', scopeId: activeProjectId() }, { type: 'text', text: 'Београд' });

    useWorkspaceStore.getState().sendNominalDataChatMessage('x', 'claude-sonnet-5');
    await flushMicrotasks();
    expect(calls[0].system).toContain('Град: Београд');
  });

  it('does nothing for a blank prompt', () => {
    stubClaude([]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('   ', 'claude-sonnet-5');
    expect(Object.values(useWorkspaceStore.getState().messages)).toHaveLength(0);
    expect(calls).toEqual([]);
  });
});

describe('propose mode → proposal message → apply/reject/edit', () => {
  it('parses a propose-mode response into a proposal message, applied field untouched until Apply', async () => {
    const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key: 'Бруто површина', sectionKey: 'project' });
    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"Бруто површина","proposedValue":"1250.40","source":"schedule.xlsx","confidence":"high"}]}\n```' })]);

    useWorkspaceStore.getState().sendNominalDataChatMessage('фил недостајуће податке', 'claude-sonnet-5', true);
    await flushMicrotasks();

    const messages = Object.values(useWorkspaceStore.getState().messages);
    const assistant = messages.find((m) => m.role === 'assistant')!;
    expect(assistant.contentType).toBe('proposal');
    expect(assistant.content).toEqual({
      proposals: [{ key: 'Бруто површина', proposedValue: '1250.40', source: 'schedule.xlsx', confidence: 'high', currentValue: undefined }],
    });

    // Nothing written to the field yet — the whole point of a proposal.
    const values = Object.values(useWorkspaceStore.getState().fieldValues).filter((v) => v.fieldId === fieldId);
    expect(values).toHaveLength(0);

    useWorkspaceStore.getState().applyDataProposal(assistant.id, 0);
    const applied = Object.values(useWorkspaceStore.getState().fieldValues).find((v) => v.fieldId === fieldId);
    expect(applied?.value).toEqual({ type: 'text', text: '1250.40' });
    expect((useWorkspaceStore.getState().messages[assistant.id].content as { proposals: { applied?: boolean }[] }).proposals[0].applied).toBe(true);
  });

  it('falls back to a text message when the propose-mode response does not parse', async () => {
    stubClaude([JSON.stringify({ text: 'I could not find enough information to propose anything.' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('x', 'claude-sonnet-5', true);
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;
    expect(assistant.contentType).toBe('text');
  });

  it('leaves Apply a no-op when no field matches the proposed key', async () => {
    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"No Such Field","proposedValue":"x"}]}\n```' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('x', 'claude-sonnet-5', true);
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    useWorkspaceStore.getState().applyDataProposal(assistant.id, 0);
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
    const content = useWorkspaceStore.getState().messages[assistant.id].content as { proposals: { applied?: boolean }[] };
    expect(content.proposals[0].applied).toBeUndefined();
  });

  it('rejects a proposal without touching the field', async () => {
    useWorkspaceStore.getState().addFieldDefinition({ key: 'x', sectionKey: 'project' });
    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"x","proposedValue":"y"}]}\n```' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('p', 'claude-sonnet-5', true);
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    useWorkspaceStore.getState().rejectDataProposal(assistant.id, 0);
    const content = useWorkspaceStore.getState().messages[assistant.id].content as { proposals: { rejected?: boolean }[] };
    expect(content.proposals[0].rejected).toBe(true);
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
  });

  it('edits a proposal value before applying', async () => {
    useWorkspaceStore.getState().addFieldDefinition({ key: 'x', sectionKey: 'project' });
    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"x","proposedValue":"y"}]}\n```' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('p', 'claude-sonnet-5', true);
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    useWorkspaceStore.getState().setDataProposalValue(assistant.id, 0, 'edited-value');
    useWorkspaceStore.getState().applyDataProposal(assistant.id, 0);
    const applied = Object.values(useWorkspaceStore.getState().fieldValues)[0];
    expect(applied.value).toEqual({ type: 'text', text: 'edited-value' });
  });
});

describe('regenerateNominalDataChatMessage', () => {
  it('replays the same prompt and preserves propose mode', async () => {
    useWorkspaceStore.getState().addFieldDefinition({ key: 'x', sectionKey: 'project' });
    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"x","proposedValue":"first"}]}\n```' })]);
    useWorkspaceStore.getState().sendNominalDataChatMessage('p', 'claude-sonnet-5', true);
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    stubClaude([JSON.stringify({ text: '```json\n{"proposals":[{"key":"x","proposedValue":"second"}]}\n```' })]);
    useWorkspaceStore.getState().regenerateNominalDataChatMessage(assistant.id);
    await flushMicrotasks();

    expect(calls).toHaveLength(1);
    expect(calls[0].messages).toEqual([{ role: 'user', content: 'p' }]);
    const content = useWorkspaceStore.getState().messages[assistant.id].content as { proposals: { proposedValue: string }[] };
    expect(content.proposals[0].proposedValue).toBe('second');
  });
});
