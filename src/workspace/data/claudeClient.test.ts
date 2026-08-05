/**
 * streamClaude() NDJSON parsing, mirroring the proven logic in
 * src/store/llmRunner.ts (already covered for the Phase 1 nodes) — this is
 * the Phase 2A entry point new chat surfaces call instead.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamClaude } from './claudeClient';

function ndjsonResponse(lines: string[], init: { ok?: boolean; status?: number } = {}): Response {
  const body = new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(`${line}\n`));
      controller.close();
    },
  });
  return new Response(body, { status: init.status ?? 200 });
}

describe('streamClaude', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('accumulates streamed text deltas and resolves with the final text', async () => {
    const chunks: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(ndjsonResponse(['{"text":"Hello"}', '{"text":", world"}', '{"done":true}'])),
    );
    const result = await streamClaude(
      { model: 'claude-sonnet-5', maxTokens: 100, messages: [{ role: 'user', content: 'hi' }] },
      { onText: (acc) => chunks.push(acc) },
      new AbortController().signal,
    );
    expect(result).toBe('Hello, world');
    expect(chunks).toEqual(['Hello', 'Hello, world']);
  });

  it('rejects with the server error message rather than resolving partial text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ndjsonResponse(['{"text":"partial"}', '{"error":"Claude declined this request."}'])));
    await expect(
      streamClaude(
        { model: 'claude-sonnet-5', maxTokens: 100, messages: [{ role: 'user', content: 'hi' }] },
        { onText: () => {} },
        new AbortController().signal,
      ),
    ).rejects.toThrow('Claude declined this request.');
  });

  it('rejects with the JSON error body on a non-ok response with no stream', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Unknown model "x".' }), { status: 400 }),
      ),
    );
    await expect(
      streamClaude(
        { model: 'x', maxTokens: 100, messages: [{ role: 'user', content: 'hi' }] },
        { onText: () => {} },
        new AbortController().signal,
      ),
    ).rejects.toThrow('Unknown model "x".');
  });

  it('handles the last line arriving without a trailing newline', async () => {
    // Deliberately no \n after the final chunk — the reader's `done` fires
    // with an unterminated line still in the buffer.
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"text":"a"}\n{"text":"b"}'));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const result = await streamClaude(
      { model: 'claude-sonnet-5', maxTokens: 100, messages: [{ role: 'user', content: 'hi' }] },
      { onText: () => {} },
      new AbortController().signal,
    );
    expect(result).toBe('ab');
  });
});
