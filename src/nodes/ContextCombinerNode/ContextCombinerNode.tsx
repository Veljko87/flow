import { useMemo, useState } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { FileStack, GripVertical } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { MultiPortHandles, PortList } from '../shared/MultiPortHandles';
import { useDocumentInputs, useFlowStore } from '../../store/useFlowStore';
import { approxTokens, combineContext, CONTEXT_CHAR_BUDGET } from '../../engine/context';
import { buildPortRows, MULTI_PORT_ACCEPTS } from '../../engine/ports';
import type { ContextCombinerNodeData } from '../types';

export function ContextCombinerNode({
  id,
  data,
  selected,
}: NodeProps<Node<ContextCombinerNodeData, 'contextCombiner'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const inputs = useDocumentInputs(id);
  const portRows = useMemo(() => buildPortRows(data.ports, inputs), [data.ports, inputs]);

  const ordered = useMemo(() => {
    const index = new Map(data.order.map((edgeId, i) => [edgeId, i]));
    return [...inputs]
      .filter((i) => i.value.type === 'context' || i.value.type === 'string')
      .sort(
        (a, b) =>
          (index.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
          (index.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
      );
  }, [inputs, data.order]);

  const combined = useMemo(
    () =>
      combineContext(
        ordered.map((input) => ({ label: input.name, text: String(input.value.value) })),
      ),
    [ordered],
  );

  const drop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return;
    const next = [...ordered];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(targetIndex, 0, moved);
    updateNodeData(id, { order: next.map((item) => item.edgeId) });
    setDragIndex(null);
  };

  return (
    <NodeShell
      id={id}
      title="Context Combiner"
      icon={FileStack}
      selected={selected}
      minWidth={240}
      minHeight={180}
      handles={
        <>
          <MultiPortHandles nodeId={id} rows={portRows} accepts={MULTI_PORT_ACCEPTS.contextCombiner} />
          <TypedHandle kind="source" id="out" types={['context']} />
        </>
      }
    >
      <input
        className="field field-mono nodrag"
        value={data.varName}
        placeholder="variable_name"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { varName: e.target.value })}
      />

      {ordered.length === 0 ? (
        <div className="text-[10px] italic text-ink-3">
          connect File / Weblink nodes to build a corpus…
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {ordered.map((item, i) => (
            <div
              key={item.edgeId}
              draggable
              className={`list-item nodrag cursor-grab ${dragIndex === i ? 'opacity-40' : ''}`}
              onDragStart={() => setDragIndex(i)}
              onDragEnd={() => setDragIndex(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(i)}
            >
              <GripVertical size={10} className="text-ink-3" />
              <span className="flex-1 truncate font-mono">{item.name}</span>
              <span className="font-mono text-[9px] text-ink-3">
                {String(item.value.value).length.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
      <PortList nodeId={id} rows={portRows} />

      {ordered.length > 0 && (
        <div className="flex items-center gap-2 font-mono text-[9px] text-ink-3">
          <span>
            {Math.min(combined.text.length, combined.totalChars).toLocaleString()} /{' '}
            {CONTEXT_CHAR_BUDGET.toLocaleString()} chars · ~{approxTokens(combined.text.length).toLocaleString()} tokens
          </span>
        </div>
      )}
      {combined.truncated && (
        <span className="chip-missing self-start">
          budget exceeded — corpus truncated at {CONTEXT_CHAR_BUDGET.toLocaleString()} chars
        </span>
      )}
    </NodeShell>
  );
}
