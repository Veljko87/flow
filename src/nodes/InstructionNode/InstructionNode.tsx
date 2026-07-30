import type { Node, NodeProps } from '@xyflow/react';
import { Sparkles } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { LlmConfigPanel, LlmOutputPreview } from '../shared/LlmConfigPanel';
import { useFlowStore } from '../../store/useFlowStore';
import type { InstructionNodeData } from '../types';

export function InstructionNode({
  id,
  data,
  selected,
}: NodeProps<Node<InstructionNodeData, 'instruction'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const status = useFlowStore((s) => s.statuses[id] ?? 'idle');
  const asyncError = useFlowStore((s) => s.asyncErrors[id]);

  return (
    <NodeShell
      id={id}
      title="Instruction"
      icon={Sparkles}
      selected={selected}
      status={status}
      error={asyncError}
      minWidth={280}
      minHeight={320}
    >
      <TypedHandle kind="target" id="in" types={['string', 'number', 'html']} style={{ top: '30%' }} />
      <TypedHandle kind="target" id="ctx" types={['context']} style={{ top: '62%' }} />
      <input
        className="field field-mono nodrag"
        value={data.varName}
        placeholder="variable_name"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { varName: e.target.value })}
      />
      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">instruction · left handles: text in (top) · context (bottom)</span>
        <textarea
          className="field field-mono nodrag min-h-16 resize-y leading-relaxed"
          rows={3}
          value={data.prompt}
          placeholder={'напиши технички опис у овом стилу: …'}
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
        />
      </label>
      <LlmConfigPanel id={id} data={data} />
      <LlmOutputPreview id={id} cachedText={data.cachedText} />
      <TypedHandle kind="source" id="out" types={['string']} />
    </NodeShell>
  );
}
