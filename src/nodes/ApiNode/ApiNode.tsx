import type { Node, NodeProps } from '@xyflow/react';
import { Globe, Play } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore, useNodeOutput } from '../../store/useFlowStore';
import { runApiNode } from '../../store/apiRunner';
import { displayValue } from '../../engine/types';
import type { ApiNodeData, RunMode } from '../types';

export function ApiNode({ id, data, selected }: NodeProps<Node<ApiNodeData, 'api'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const status = useFlowStore((s) => s.statuses[id] ?? 'idle');
  const asyncError = useFlowStore((s) => s.asyncErrors[id]);
  const evalError = useFlowStore((s) => s.errors[id]);
  const output = useNodeOutput(id);

  return (
    <NodeShell
      id={id}
      title="API"
      icon={Globe}
      selected={selected}
      status={status}
      error={asyncError ?? evalError}
      minWidth={260}
      minHeight={220}
    >
      <TypedHandle kind="target" id="in" types={['string', 'number']} />
      <div className="flex gap-1.5">
        <input
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.varName}
          placeholder="variable_name"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { varName: e.target.value })}
        />
        <select
          className="field nodrag w-[74px]"
          value={data.runMode}
          title="Auto: debounced re-run on upstream change. Manual: run button only."
          onChange={(e) => updateNodeData(id, { runMode: e.target.value as RunMode })}
        >
          <option value="auto">auto</option>
          <option value="manual">manual</option>
        </select>
        <button
          className="nodrag flex items-center gap-1 rounded-lg border border-line bg-raised px-2 text-[10px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
          title="Run now (bypasses cache)"
          onClick={() => void runApiNode(id, true)}
        >
          <Play size={10} /> run
        </button>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">url · GET via server proxy · {'{{vars}}'} allowed</span>
        <input
          className="field field-mono nodrag"
          value={data.url}
          placeholder="https://api.example.com/data"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { url: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">extract · dot path</span>
        <input
          className="field field-mono nodrag"
          value={data.path}
          placeholder="data.items[0].price"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { path: e.target.value })}
        />
      </label>
      <div className="truncate font-mono text-[11px] text-ink-2" title={displayValue(output)}>
        = {displayValue(output)}
      </div>
      <TypedHandle kind="source" id="out" types={[output?.type ?? 'string']} />
    </NodeShell>
  );
}
