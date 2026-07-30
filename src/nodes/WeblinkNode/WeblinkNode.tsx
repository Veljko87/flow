import type { Node, NodeProps } from '@xyflow/react';
import { Link2, RefreshCw } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import { runWeblinkNode } from '../../store/apiRunner';
import type { RunMode, WeblinkNodeData } from '../types';

export function WeblinkNode({ id, data, selected }: NodeProps<Node<WeblinkNodeData, 'weblink'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const status = useFlowStore((s) => s.statuses[id] ?? 'idle');
  const asyncError = useFlowStore((s) => s.asyncErrors[id]);

  return (
    <NodeShell
      id={id}
      title="Weblink"
      icon={Link2}
      selected={selected}
      status={status}
      error={asyncError}
      minWidth={260}
      minHeight={220}
    >
      <div className="flex gap-1.5">
        <input
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.url}
          placeholder="https://example.com/article"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { url: e.target.value })}
        />
        <select
          className="field nodrag w-[74px]"
          value={data.runMode}
          title="Auto: debounced re-fetch on URL change. Manual: refresh button only."
          onChange={(e) => updateNodeData(id, { runMode: e.target.value as RunMode })}
        >
          <option value="auto">auto</option>
          <option value="manual">manual</option>
        </select>
        <button
          className="nodrag flex items-center gap-1 rounded-lg border border-line bg-raised px-2 text-[10px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
          title="Refresh (bypasses cache)"
          onClick={() => void runWeblinkNode(id, true)}
        >
          <RefreshCw size={10} />
        </button>
      </div>

      {data.cachedText !== null ? (
        <div className="flex flex-col gap-0.5">
          <span className="truncate text-[11px] font-medium text-ink" title={data.title}>
            {data.title || data.domain || 'untitled page'}
          </span>
          <span className="font-mono text-[9px] text-ink-3">
            {data.domain} · {data.cachedText.length.toLocaleString()} chars
          </span>
          <div className="nodrag nowheel mt-1 max-h-28 overflow-auto rounded-lg border border-line bg-raised p-2 font-mono text-[9.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
            {data.cachedText.length > 700 ? `${data.cachedText.slice(0, 700)}…` : data.cachedText}
          </div>
        </div>
      ) : (
        <div className="text-[10px] italic text-ink-3">
          paste a URL — the server fetches it and strips it to readable text
        </div>
      )}

      <TypedHandle kind="source" id="out" types={['context']} />
    </NodeShell>
  );
}
