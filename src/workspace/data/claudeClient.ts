/**
 * Client for the server-side `/api/claude` proxy (Phase 2A: Topic Chat,
 * Nominal Data Chat, Rule Chat, Agent). Never touches an API key — the proxy
 * holds it (`server/index.ts`), same discipline as the Phase 1 LLM nodes'
 * runner (`src/store/llmRunner.ts`), whose NDJSON parsing this mirrors.
 *
 * §22: "Do not create fake model responses… If the server is not available,
 * clearly label a development fallback." The proxy itself handles the
 * keyless mock fallback; this module only surfaces whatever it sends.
 */

export type ClaudeTurn = { role: 'user' | 'assistant'; content: string };

export type ClaudeRequest = {
  model: string;
  temperature?: number;
  maxTokens: number;
  system?: string;
  messages: ClaudeTurn[];
};

export type ClaudeStreamHandlers = {
  /** Called with the full accumulated text after each delta. */
  onText: (accumulated: string) => void;
};

/**
 * Streams a Claude turn, resolving with the final text or rejecting with a
 * user-facing message. Rejects with `AbortError` (not swallowed) when
 * `signal` fires — the caller decides whether that's a real error or an
 * intentional supersede.
 */
export async function streamClaude(
  request: ClaudeRequest,
  handlers: ClaudeStreamHandlers,
  signal: AbortSignal,
): Promise<string> {
  const response = await fetch('/api/claude', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal,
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
  let streamError: string | null = null;

  const handleLine = (line: string) => {
    if (line.trim() === '') return;
    const event = JSON.parse(line) as { text?: string; error?: string; done?: boolean };
    if (event.error !== undefined) {
      streamError = event.error;
      return;
    }
    if (event.text !== undefined) {
      text += event.text;
      handlers.onText(text);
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

  if (streamError !== null) throw new Error(streamError);
  if (!finished && text === '') throw new Error('Stream ended without a response.');
  return text;
}
