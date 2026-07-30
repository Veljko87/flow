import type { Node, NodeProps } from '@xyflow/react';
import { SlidersHorizontal } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import type { InputControl, InputNodeData } from '../types';

const asNumber = (raw: string, fallback: number): number => {
  const n = Number(raw);
  return Number.isNaN(n) ? fallback : n;
};

export function InputNode({ id, data, selected }: NodeProps<Node<InputNodeData, 'input'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  return (
    <NodeShell id={id} title="Input" icon={SlidersHorizontal} selected={selected} minWidth={200} minHeight={160}>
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
          value={data.control}
          onChange={(e) => updateNodeData(id, { control: e.target.value as InputControl })}
        >
          <option value="slider">slider</option>
          <option value="number">number</option>
          <option value="text">text</option>
        </select>
      </div>

      {data.control === 'text' && (
        <input
          className="field nodrag"
          value={data.textValue}
          placeholder="text value"
          onChange={(e) => updateNodeData(id, { textValue: e.target.value })}
        />
      )}

      {data.control === 'number' && (
        <input
          type="number"
          className="field field-mono nodrag"
          value={data.numberValue}
          onChange={(e) => updateNodeData(id, { numberValue: asNumber(e.target.value, data.numberValue) })}
        />
      )}

      {data.control === 'slider' && (
        <>
          <div className="flex items-center gap-2">
            <input
              type="range"
              className="nodrag flex-1"
              style={{ accentColor: 'var(--accent)' }}
              min={data.min}
              max={data.max}
              step={data.step}
              value={data.numberValue}
              onChange={(e) => updateNodeData(id, { numberValue: Number(e.target.value) })}
            />
            <span className="w-10 text-right font-mono text-[11px] text-ink-2">
              {data.numberValue}
            </span>
          </div>
          <div className="flex gap-1.5">
            <label className="flex flex-1 min-w-0 flex-col gap-0.5">
              <span className="cfg-label">min</span>
              <input
                type="number"
                className="field field-mono nodrag"
                value={data.min}
                onChange={(e) => updateNodeData(id, { min: asNumber(e.target.value, data.min) })}
              />
            </label>
            <label className="flex flex-1 min-w-0 flex-col gap-0.5">
              <span className="cfg-label">max</span>
              <input
                type="number"
                className="field field-mono nodrag"
                value={data.max}
                onChange={(e) => updateNodeData(id, { max: asNumber(e.target.value, data.max) })}
              />
            </label>
            <label className="flex flex-1 min-w-0 flex-col gap-0.5">
              <span className="cfg-label">step</span>
              <input
                type="number"
                className="field field-mono nodrag"
                value={data.step}
                onChange={(e) => updateNodeData(id, { step: asNumber(e.target.value, data.step) })}
              />
            </label>
          </div>
        </>
      )}

      <TypedHandle kind="source" id="out" types={[data.control === 'text' ? 'string' : 'number']} />
    </NodeShell>
  );
}
