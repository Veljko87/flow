/**
 * Async execution for Claude-powered nodes (Instruction, Translator).
 * Engine rules (same discipline as API/Weblink nodes):
 *  - Manual by default; Auto mode debounced 1500 ms after upstream settles.
 *  - In-flight requests aborted when superseded.
 *  - Skip-if-cached: unchanged inputs never re-call the API.
 *  - Stale-while-revalidate: last output stays visible while streaming.
 *  - All calls go through the server proxy (/api/claude) — no key client-side.
 */
import { debounce } from '../engine/debounce';
import type { Debounced } from '../engine/debounce';
import {
  buildInstructionPayload,
  buildTranslatorPayload,
  computeLlmHash,
} from '../engine/llm';
import type { LlmPayload, LlmTextInput } from '../engine/llm';
import { sourceName, useFlowStore } from './useFlowStore';

const controllers = new Map<string, AbortController>();
const debouncers = new Map<string, Debounced<[]>>();

/** Gather text inputs ('in' handle) and context corpus ('ctx' handle). */
function collectLlmInputs(nodeId: string): { texts: LlmTextInput[]; contexts: string[] } {
  const { nodes, edges, outputs } = useFlowStore.getState();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const texts: LlmTextInput[] = [];
  const contexts: string[] = [];
  for (const edge of edges) {
    if (edge.target !== nodeId) continue;
    const source = byId.get(edge.source);
    if (!source) continue;
    const value = outputs[edge.source]?.[edge.sourceHandle ?? 'out'];
    if (!value) continue;
    const handle = edge.targetHandle ?? 'in';
    if (handle === 'ctx' && value.type === 'context') {
      contexts.push(String(value.value));
    } else if (
      handle === 'in' &&
      (value.type === 'string' || value.type === 'number' || value.type === 'html')
    ) {
      texts.push({ name: sourceName(source, edge.sourceHandle ?? 'out'), text: String(value.value) });
    }
  }
  return { texts, contexts };
}

function buildPayload(nodeId: string): LlmPayload | null {
  const node = useFlowStore.getState().nodes.find((n) => n.id === nodeId);
  if (node?.type !== 'instruction' && node?.type !== 'translator') return null;
  const { texts, contexts } = collectLlmInputs(nodeId);
  if (node.type === 'instruction') {
    if (node.data.prompt.trim() === '') return null;
    return buildInstructionPayload(node.data.prompt, texts, contexts);
  }
  if (texts.length === 0 && contexts.length === 0) return null;
  return buildTranslatorPayload(node.data.targetLang, texts, contexts);
}

export async function runLlmNode(id: string, force = false): Promise<void> {
  const store = useFlowStore.getState();
  const node = store.nodes.find((n) => n.id === id);
  if (node?.type !== 'instruction' && node?.type !== 'translator') return;

  const payload = buildPayload(id);
  if (payload === null) {
    store.setAsyncState(id, 'idle');
    return;
  }
  const hash = computeLlmHash(node.data, payload);
  if (!force && hash === node.data.lastHash && node.data.cachedText !== null) {
    store.setAsyncState(id, 'done'); // skip-if-cached: zero API calls
    return;
  }

  controllers.get(id)?.abort();
  const controller = new AbortController();
  controllers.set(id, controller);
  store.setAsyncState(id, 'pending');
  store.setStream(id, '');

  try {
    const response = await fetch('/api/claude', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: node.data.model,
        temperature: node.data.temperature,
        maxTokens: node.data.maxTokens,
        system: payload.system,
        prompt: payload.prompt,
      }),
      signal: controller.signal,
    });
    if (!response.ok || response.body === null) {
      const body: unknown = await response.json().catch(() => null);
      const message =
        typeof body === 'object' && body !== null && 'error' in body
          ? String((body as { error: unknown }).error)
          : `HTTP ${response.status}`;
      throw new Error(message);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let finished = false;

    const handleLine = (line: string) => {
      if (line.trim() === '') return;
      const event = JSON.parse(line) as { text?: string; error?: string; done?: boolean };
      if (event.error !== undefined) throw new Error(event.error);
      if (event.text !== undefined) {
        text += event.text;
        useFlowStore.getState().setStream(id, text);
        useFlowStore.getState().setAsyncState(id, 'streaming');
      }
      if (event.done === true) finished = true;
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    }
    if (buffer.trim() !== '') handleLine(buffer);
    if (!finished && text === '') throw new Error('Stream ended without a response.');

    // Persist → recompute cascades downstream; stream buffer cleared.
    useFlowStore.getState().updateNodeData(id, { cachedText: text.trim(), lastHash: hash });
    useFlowStore.getState().setStream(id, null);
    useFlowStore.getState().setAsyncState(id, 'done');
  } catch (err) {
    useFlowStore.getState().setStream(id, null);
    if (err instanceof DOMException && err.name === 'AbortError') return; // superseded
    useFlowStore
      .getState()
      .setAsyncState(id, 'error', err instanceof Error ? err.message : String(err));
  }
}

/** Debounced (1500 ms) Auto-mode trigger — rapid edits produce exactly one call. */
export function scheduleLlmRun(id: string): void {
  let debounced = debouncers.get(id);
  if (!debounced) {
    debounced = debounce(() => void runLlmNode(id), 1500);
    debouncers.set(id, debounced);
  }
  debounced();
}

export function cancelScheduledLlmRun(id: string): void {
  debouncers.get(id)?.cancel();
}

export function abortLlmRun(id: string): void {
  debouncers.get(id)?.cancel();
  controllers.get(id)?.abort();
}
