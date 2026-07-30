import { useState } from 'react';
import { Loader2, Send, Wand2, X } from 'lucide-react';
import { buildGraphFromSpec, offsetGraph } from '../engine/architect';
import { useFlowStore } from '../store/useFlowStore';
import { toast } from '../store/useToastStore';

type HistoryEntry = { role: 'user' | 'architect'; text: string };

/**
 * AI Architect: natural-language prompt → Claude structured graph spec →
 * Zod-validated → instantiated on the canvas. Invalid specs create nothing.
 */
export function ArchitectPanel({ onClose }: { onClose: () => void }) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const addGraph = useFlowStore((s) => s.addGraph);

  const submit = async () => {
    const text = prompt.trim();
    if (text === '' || busy) return;
    setBusy(true);
    setHistory((h) => [...h, { role: 'user', text }]);
    setPrompt('');
    try {
      const response = await fetch('/api/architect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === 'object' && body !== null && 'error' in body
            ? String((body as { error: unknown }).error)
            : `HTTP ${response.status}`;
        throw new Error(message);
      }
      const { spec, mock } = body as { spec: unknown; mock?: boolean };
      // Validate + build; throws on any problem — nothing partial is created.
      const built = offsetGraph(buildGraphFromSpec(spec), useFlowStore.getState().nodes);
      addGraph(built.nodes, built.edges);
      const summary = `${mock === true ? '[MOCK] ' : ''}Created "${built.title ?? 'graph'}": ${built.nodes.length} nodes, ${built.edges.length} edges — wired and live.`;
      setHistory((h) => [...h, { role: 'architect', text: summary }]);
      toast.info(summary);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Architect failed.';
      setHistory((h) => [...h, { role: 'architect', text: `⚠ ${message}` }]);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass absolute top-16 right-4 bottom-4 z-20 flex w-[340px] flex-col rounded-2xl" data-testid="architect-panel">
      <header className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
        <Wand2 size={13} className="text-accent" />
        <span className="text-[12px] font-semibold">AI Architect</span>
        <button className="icon-btn ml-auto !p-1" onClick={onClose}>
          <X size={13} />
        </button>
      </header>
      <div className="flex-1 overflow-auto p-3">
        {history.length === 0 ? (
          <p className="text-[11px] leading-relaxed text-ink-3">
            Describe a pipeline in plain language — e.g.{' '}
            <button
              className="var-chip"
              onClick={() => setPrompt('направи процесор фактура са 10% попуста')}
            >
              направи процесор фактура са 10% попуста
            </button>{' '}
            — and the architect builds a wired, working graph on the canvas.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {history.map((entry, i) => (
              <div
                key={i}
                className={`max-w-[92%] rounded-xl px-2.5 py-1.5 text-[11px] leading-relaxed whitespace-pre-wrap ${
                  entry.role === 'user'
                    ? 'self-end bg-(--accent-soft) text-ink'
                    : 'self-start border border-line bg-raised text-ink-2'
                }`}
              >
                {entry.text}
              </div>
            ))}
          </div>
        )}
      </div>
      <footer className="border-t border-line p-2.5">
        <div className="flex items-end gap-1.5">
          <textarea
            className="field field-mono min-h-14 flex-1 resize-none leading-relaxed"
            rows={2}
            placeholder="направи…"
            value={prompt}
            spellCheck={false}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <button
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-raised text-ink-2 transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            disabled={busy || prompt.trim() === ''}
            onClick={() => void submit()}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
          </button>
        </div>
      </footer>
    </div>
  );
}
