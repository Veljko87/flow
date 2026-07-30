import type { Node, NodeProps } from '@xyflow/react';
import { CalendarDays } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore, useNodeOutput } from '../../store/useFlowStore';
import { displayValue } from '../../engine/types';
import type { DateNodeData } from '../types';

export function DateNode({ id, data, selected }: NodeProps<Node<DateNodeData, 'date'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const output = useNodeOutput(id);

  return (
    <NodeShell id={id} title="Date" icon={CalendarDays} selected={selected} minWidth={200} minHeight={160}>
      <input
        className="field field-mono nodrag"
        value={data.varName}
        placeholder="variable_name"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { varName: e.target.value })}
      />
      <div className="flex gap-1.5">
        <label className="flex w-16 flex-col gap-0.5">
          <span className="cfg-label">offset</span>
          <input
            type="number"
            className="field field-mono nodrag"
            value={data.offset}
            onChange={(e) => {
              const n = Number(e.target.value);
              updateNodeData(id, { offset: Number.isNaN(n) ? 0 : n });
            }}
          />
        </label>
        <label className="flex flex-1 min-w-0 flex-col gap-0.5">
          <span className="cfg-label">unit</span>
          <select
            className="field nodrag"
            value={data.unit}
            onChange={(e) => updateNodeData(id, { unit: e.target.value as DateNodeData['unit'] })}
          >
            <option value="days">days</option>
            <option value="months">months</option>
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">format</span>
        <input
          className="field field-mono nodrag"
          value={data.format}
          placeholder="YYYY-MM-DD"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { format: e.target.value })}
        />
      </label>
      <div className="truncate font-mono text-[11px] text-ink-2">{displayValue(output)}</div>
      <TypedHandle kind="source" id="out" types={['string']} />
    </NodeShell>
  );
}
