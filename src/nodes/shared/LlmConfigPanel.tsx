import { Play } from 'lucide-react';
import { useFlowStore } from '../../store/useFlowStore';
import { runLlmNode } from '../../store/llmRunner';
import { LLM_MODELS } from '../../engine/llm';
import type { LlmConfigData, RunMode } from '../types';

/**
 * Shared config panel for all Claude-powered nodes (per spec): model select,
 * temperature slider 0.0–1.0 (step 0.1, mono value), max tokens, run mode,
 * Run button. The status badge lives in the NodeShell header.
 */
export function LlmConfigPanel({ id, data }: { id: string; data: LlmConfigData }) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const temperatureIgnored = data.model !== 'claude-haiku-4-5';

  return (
    <>
      <div className="flex gap-1.5">
        <select
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.model}
          onChange={(e) => updateNodeData(id, { model: e.target.value as LlmConfigData['model'] })}
        >
          {LLM_MODELS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          className="field nodrag w-[74px]"
          value={data.runMode}
          title="Auto: debounced re-run 1500ms after upstream settles. Manual: Run button only."
          onChange={(e) => updateNodeData(id, { runMode: e.target.value as RunMode })}
        >
          <option value="manual">manual</option>
          <option value="auto">auto</option>
        </select>
        <button
          className="nodrag flex items-center gap-1 rounded-lg border border-line bg-raised px-2 text-[10px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
          title="Run now (bypasses cache)"
          onClick={() => void runLlmNode(id, true)}
        >
          <Play size={10} /> run
        </button>
      </div>
      <div className="flex items-end gap-2">
        <label className="flex flex-1 min-w-0 flex-col gap-0.5">
          <span
            className="cfg-label"
            title={
              temperatureIgnored
                ? `${data.model} does not accept a sampling temperature — the server omits it for this model.`
                : undefined
            }
          >
            temperature{temperatureIgnored ? ' · ignored by this model' : ''}
          </span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              className="nodrag flex-1"
              style={{ accentColor: 'var(--accent)' }}
              min={0}
              max={1}
              step={0.1}
              value={data.temperature}
              onChange={(e) => updateNodeData(id, { temperature: Number(e.target.value) })}
            />
            <span className="w-7 text-right font-mono text-[11px] text-ink-2">
              {data.temperature.toFixed(1)}
            </span>
          </div>
        </label>
        <label className="flex w-[74px] flex-col gap-0.5">
          <span className="cfg-label">max tokens</span>
          <input
            type="number"
            className="field field-mono nodrag"
            value={data.maxTokens}
            min={16}
            max={64000}
            onChange={(e) => {
              const n = Number(e.target.value);
              updateNodeData(id, { maxTokens: Number.isNaN(n) ? 1024 : n });
            }}
          />
        </label>
      </div>
    </>
  );
}

/** Output preview shared by LLM nodes: live stream first, then cached result. */
export function LlmOutputPreview({ id, cachedText }: { id: string; cachedText: string | null }) {
  const stream = useFlowStore((s) => s.streams[id]);
  const text = stream ?? cachedText;
  if (text === null || text === undefined) {
    return <div className="text-[10px] italic text-ink-3">no output yet — press run</div>;
  }
  const shown = text.length > 900 ? `${text.slice(0, 900)}…` : text;
  return (
    <div className="nodrag nowheel max-h-40 overflow-auto rounded-lg border border-line bg-raised p-2 font-mono text-[9.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
      {shown}
      {stream !== undefined && <span className="animate-pulse text-accent">▌</span>}
    </div>
  );
}
