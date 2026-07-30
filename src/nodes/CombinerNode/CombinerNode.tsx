import { useMemo, useState } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { GripVertical, Layers } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { MultiPortHandles, PortList } from '../shared/MultiPortHandles';
import { useDocumentInputs, useFlowStore, useNodeOutput } from '../../store/useFlowStore';
import { buildPortRows, MULTI_PORT_ACCEPTS } from '../../engine/ports';
import { TYPE_COLORS } from '../../engine/types';
import type { CombinerNodeData } from '../types';

const SEPARATORS = [
  { label: 'blank line', value: '\n\n' },
  { label: 'new line', value: '\n' },
  { label: 'space', value: ' ' },
  { label: 'comma', value: ', ' },
];

export function CombinerNode({ id, data, selected }: NodeProps<Node<CombinerNodeData, 'combiner'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const output = useNodeOutput(id);
  const inputs = useDocumentInputs(id);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const portRows = useMemo(() => buildPortRows(data.ports, inputs), [data.ports, inputs]);

  const ordered = useMemo(() => {
    const index = new Map(data.order.map((edgeId, i) => [edgeId, i]));
    return [...inputs].sort(
      (a, b) =>
        (index.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
        (index.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [inputs, data.order]);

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
      title="Combiner"
      icon={Layers}
      selected={selected}
      minWidth={220}
      minHeight={180}
      handles={
        <>
          <MultiPortHandles nodeId={id} rows={portRows} accepts={MULTI_PORT_ACCEPTS.combiner} />
          <TypedHandle kind="source" id="out" types={['string']} />
        </>
      }
    >
      <div className="flex gap-1.5">
        <input
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.varName}
          placeholder="variable_name"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { varName: e.target.value })}
        />
        <select
          className="field nodrag w-[86px]"
          value={data.separator}
          onChange={(e) => updateNodeData(id, { separator: e.target.value })}
        >
          {SEPARATORS.map((s) => (
            <option key={s.label} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {ordered.length === 0 ? (
        <div className="text-[10px] italic text-ink-3">connect inputs to stack them…</div>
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
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: TYPE_COLORS[item.value.type] }}
                title={item.value.type}
              />
            </div>
          ))}
        </div>
      )}
      <PortList nodeId={id} rows={portRows} />

      {output?.type === 'string' && output.value !== '' && (
        <div className="line-clamp-2 font-mono text-[10px] leading-relaxed break-words text-ink-3">
          {output.value.length > 140 ? `${output.value.slice(0, 140)}…` : output.value}
        </div>
      )}
    </NodeShell>
  );
}
