/**
 * FluxDoc server — minimal Express proxy. Jobs:
 *  1. /api/claude     — stream Claude responses (key in server/.env, never shipped to client)
 *  2. /api/fetch-url  — fetch weblinks + strip to readable text
 *  3. /api/fetch-json — CORS-free JSON GET for API nodes
 */
import express from 'express';
import { fileURLToPath } from 'node:url';
import { registerCopilotRoutes } from './copilot';

// Load server/.env if present (ANTHROPIC_API_KEY lives there).
try {
  process.loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url)));
} catch {
  // no .env file — fall back to process env / SDK credential resolution
}

const app = express();
app.use(express.json({ limit: '2mb' }));
registerCopilotRoutes(app);

app.get('/api/fetch-json', async (req, res) => {
  const url = String(req.query.url ?? '');
  if (!/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: 'Only absolute http(s) URLs are allowed.' });
    return;
  }
  try {
    const upstream = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
      redirect: 'follow',
    });
    const text = await upstream.text();
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({
        error: `Upstream responded HTTP ${upstream.status}`,
      });
      return;
    }
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(502).json({ error: 'Upstream response is not valid JSON.' });
    }
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'Upstream request timed out (15s).'
        : err instanceof Error
          ? err.message
          : 'Fetch failed.';
    res.status(502).json({ error: message });
  }
});

/** Local demo endpoint so API nodes work offline out of the box. */
app.get('/api/demo-json', (_req, res) => {
  res.json({
    project: {
      name: 'FluxDoc demo',
      floors: [
        { label: 'П', area: 312.5 },
        { label: '1', area: 298.4 },
        { label: '2', area: 298.4 },
      ],
      totals: { bruto: 1250.4, neto: 1024.75 },
    },
  });
});

/**
 * Weblink readability: fetch a page server-side (bypasses browser CORS),
 * strip boilerplate with Mozilla Readability, fall back to a plain tag-strip.
 */
app.get('/api/fetch-url', async (req, res) => {
  const url = String(req.query.url ?? '');
  if (!/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: 'Only absolute http(s) URLs are allowed.' });
    return;
  }
  try {
    const upstream = await fetch(url, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'Mozilla/5.0 (FluxDoc weblink fetcher)',
      },
      signal: AbortSignal.timeout(20_000),
      redirect: 'follow',
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Upstream responded HTTP ${upstream.status}` });
      return;
    }
    const contentType = upstream.headers.get('content-type') ?? '';
    if (!contentType.includes('html') && !contentType.includes('text/plain')) {
      res.status(415).json({ error: `Not a web page (content-type: ${contentType}).` });
      return;
    }
    const html = (await upstream.text()).slice(0, 3_000_000);
    if (contentType.includes('text/plain')) {
      res.json({ url: upstream.url, title: '', text: html.trim() });
      return;
    }

    const { JSDOM, VirtualConsole } = await import('jsdom');
    const { Readability } = await import('@mozilla/readability');
    const virtualConsole = new VirtualConsole(); // swallow CSS parse noise
    virtualConsole.on('error', () => undefined);
    const dom = new JSDOM(html, { url: upstream.url, virtualConsole });
    const article = new Readability(dom.window.document).parse();

    let title = article?.title ?? dom.window.document.title ?? '';
    let text = (article?.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
    if (text === '') {
      // Readability found no article — fall back to stripped body text.
      text = (dom.window.document.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
      title = title || url;
    }
    if (text === '') {
      res.status(422).json({ error: 'No readable text found on that page.' });
      return;
    }
    res.json({ url: upstream.url, title, text });
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'Upstream request timed out (20s).'
        : err instanceof Error
          ? err.message
          : 'Fetch failed.';
    res.status(502).json({ error: message });
  }
});

/** Models the FluxDoc UI may request, per the build spec. */
const LLM_MODELS = new Set(['claude-sonnet-5', 'claude-haiku-4-5', 'claude-opus-4-8']);
/** Only haiku still accepts a sampling temperature; sonnet-5/opus-4-8 reject it. */
const TEMPERATURE_MODELS = new Set(['claude-haiku-4-5']);

const MOCK_TEXT =
  'Предметни објекат је стамбени објекат спратности П+4+Пс, бруто површине 1250.40 m². ' +
  'Објекат је пројектован у складу са важећим прописима и правилима струке. ' +
  '[MOCK одговор — поставите ANTHROPIC_API_KEY у server/.env за праве позиве.]';

type ClaudeTurn = { role: 'user' | 'assistant'; content: string };

/** Validates a client-supplied `messages` array; `null` means "not usable, fall back to `prompt`". */
function parseTurns(raw: unknown): ClaudeTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ClaudeTurn[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    turns.push({ role, content });
  }
  return turns;
}

/**
 * Streaming Claude proxy. NDJSON out: {"text": "…"} per delta, then
 * {"done": true} — or {"error": "…"} at any point. Client abort cancels
 * the upstream stream.
 *
 * Accepts either a single-shot `prompt` (Phase 1 Instruction/Translator
 * nodes) or a multi-turn `messages` array (Topic Chat and friends, Phase 2A).
 * `system` applies either way.
 */
app.post('/api/claude', async (req, res) => {
  const body = (req.body ?? {}) as {
    model?: unknown;
    temperature?: unknown;
    maxTokens?: unknown;
    system?: unknown;
    prompt?: unknown;
    messages?: unknown;
  };
  const model = String(body.model ?? '');
  const system = typeof body.system === 'string' ? body.system : undefined;
  const temperature = typeof body.temperature === 'number' ? body.temperature : undefined;
  const maxTokens = Math.min(Math.max(Number(body.maxTokens) || 1024, 16), 64000);

  const turnsFromMessages = parseTurns(body.messages);
  const prompt = String(body.prompt ?? '');
  const turns: ClaudeTurn[] =
    turnsFromMessages ?? (prompt.trim() !== '' ? [{ role: 'user', content: prompt }] : []);

  if (!LLM_MODELS.has(model)) {
    res.status(400).json({ error: `Unknown model "${model}".` });
    return;
  }
  if (turns.length === 0) {
    res.status(400).json({ error: 'Empty prompt.' });
    return;
  }
  if (turns[turns.length - 1].role !== 'user') {
    res.status(400).json({ error: 'The last message must be from the user.' });
    return;
  }

  res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('cache-control', 'no-cache');
  const send = (obj: Record<string, unknown>) => res.write(`${JSON.stringify(obj)}\n`);

  // Keyless dev mode — clearly marked, opt-in via FLUXDOC_MOCK_CLAUDE=1.
  if (!process.env.ANTHROPIC_API_KEY && process.env.FLUXDOC_MOCK_CLAUDE?.trim() === '1') {
    for (const word of MOCK_TEXT.split(' ')) {
      send({ text: `${word} ` });
      await new Promise((r) => setTimeout(r, 25));
      if (res.closed) return;
    }
    send({ done: true });
    res.end();
    return;
  }

  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic(); // resolves ANTHROPIC_API_KEY / auth profile
    const stream = client.messages.stream({
      model,
      max_tokens: maxTokens,
      ...(system !== undefined ? { system } : {}),
      ...(temperature !== undefined && TEMPERATURE_MODELS.has(model) ? { temperature } : {}),
      messages: turns,
    });
    req.on('close', () => stream.controller.abort());

    stream.on('text', (text) => send({ text }));
    const finalMessage = await stream.finalMessage();
    if (finalMessage.stop_reason === 'refusal') {
      send({ error: 'Claude declined this request for safety reasons.' });
    } else {
      send({ done: true, stopReason: finalMessage.stop_reason });
    }
    res.end();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      res.end();
      return;
    }
    const message =
      err instanceof Error && err.message.includes('apiKey')
        ? 'No Anthropic credentials found. Put ANTHROPIC_API_KEY=... in server/.env and restart.'
        : err instanceof Error
          ? err.message
          : 'Claude request failed.';
    if (res.headersSent) {
      send({ error: message });
      res.end();
    } else {
      res.status(502).json({ error: message });
    }
  }
});

// Note: PORT is reserved for the vite dev server (preview harness sets it).
const port = Number(process.env.FLUXDOC_SERVER_PORT ?? 5175);
app.listen(port, () => {
  console.log(`[fluxdoc-server] listening on http://localhost:${port}`);
});
