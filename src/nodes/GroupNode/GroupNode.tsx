import { useMemo } from 'react';
import { NodeResizer } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, Loader2, Play, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from '../../store/useFlowStore';
import { cancelBatch, runBatch } from '../../store/batchRunner';
import { isAsyncNode } from '../../engine/batch';
import type { GroupNodeData } from '../types';

/**
 * Collapsible container with batch execution: "Run group" executes all async
 * nodes inside the group in dependency order (upstream complete before
 * dependents fire), with live aggregate status and a cancel button.
 * Membership is explicit (`data.memberIds`) — updated by groupSelection,
 * drag-into/out-of-bounds detection, and "Remove from group" in useFlowStore.
 */
export function GroupNode({ id, data, selected }: NodeProps<Node<GroupNodeData, 'group'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const setNodesHidden = useFlowStore((s) => s.setNodesHidden);
  const batch = useFlowStore((s) => s.batches[id]);
  const memberIds = data.memberIds;

  const asyncCount = useFlowStore(
    useShallow((s) => s.nodes.filter((n) => memberIds.includes(n.id) && isAsyncNode(n)).length),
  );

  const aggregate = useMemo(() => {
    if (!batch) return null;
    if (batch.running) return `${batch.done}/${batch.total} done`;
    return `${batch.done}/${batch.total}${batch.errors > 0 ? ` · ${batch.errors} err` : ''}`;
  }, [batch]);

  const toggleCollapse = () => {
    const collapsed = !data.collapsed;
    updateNodeData(id, { collapsed });
    setNodesHidden(memberIds, collapsed);
  };

  return (
    <div
      className={`group-shell h-full w-full rounded-2xl border-2 border-dashed border-line transition-shadow ${
        selected ? 'node-selected' : ''
      }`}
      style={{ background: 'var(--accent-soft)', minWidth: 240, minHeight: 120 }}
    >
      <NodeResizer isVisible={selected} minWidth={240} minHeight={120} />
      <div className="glass flex items-center gap-1.5 rounded-t-2xl rounded-b-none border-0 border-b border-line px-2.5 py-1.5">
        <button className="nodrag text-ink-3 hover:text-accent" onClick={toggleCollapse}>
          {data.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        </button>
        <input
          className="nodrag min-w-0 flex-1 bg-transparent text-[11px] font-semibold text-ink outline-none"
          value={data.label}
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { label: e.target.value })}
        />
        {batch?.running === true && <Loader2 size={11} className="animate-spin text-accent" />}
        {aggregate !== null && (
          <span
            className={`font-mono text-[9px] ${batch !== undefined && batch.errors > 0 ? 'text-danger' : 'text-ink-3'}`}
          >
            {aggregate}
          </span>
        )}
        {batch?.running === true ? (
          <button
            className="nodrag flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-0.5 text-[10px] text-danger transition-colors hover:border-danger"
            title="Cancel — aborts all in-flight requests in this group"
            onClick={() => cancelBatch(id)}
          >
            <X size={10} /> cancel
          </button>
        ) : (
          <button
            className="nodrag flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-0.5 text-[10px] text-ink-2 transition-colors hover:border-accent hover:text-accent"
            title={`Run ${asyncCount} async node(s) in dependency order (skip-if-cached applies)`}
            onClick={() => void runBatch(id, memberIds)}
          >
            <Play size={10} /> run group
          </button>
        )}
        <span className="font-mono text-[9px] text-ink-3">
          {data.collapsed ? `${memberIds.length} hidden` : `${memberIds.length} nodes`}
        </span>
      </div>
    </div>
  );
}
