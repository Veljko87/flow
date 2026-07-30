import type { Node, NodeProps } from '@xyflow/react';
import { Languages } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { LlmConfigPanel, LlmOutputPreview } from '../shared/LlmConfigPanel';
import { useFlowStore } from '../../store/useFlowStore';
import type { TranslatorNodeData } from '../types';

const COMMON_LANGUAGES = ['српски', 'srpski (latinica)', 'English', 'Deutsch', 'français', 'italiano', 'русский'];

export function TranslatorNode({
  id,
  data,
  selected,
}: NodeProps<Node<TranslatorNodeData, 'translator'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const status = useFlowStore((s) => s.statuses[id] ?? 'idle');
  const asyncError = useFlowStore((s) => s.asyncErrors[id]);

  return (
    <NodeShell
      id={id}
      title="Translator"
      icon={Languages}
      selected={selected}
      status={status}
      error={asyncError}
      minWidth={280}
      minHeight={320}
    >
      <TypedHandle kind="target" id="in" types={['string', 'number', 'html']} style={{ top: '30%' }} />
      <TypedHandle kind="target" id="ctx" types={['context']} style={{ top: '62%' }} />
      <div className="flex gap-1.5">
        <input
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.varName}
          placeholder="variable_name"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { varName: e.target.value })}
        />
        <select
          className="field nodrag w-[110px]"
          value={COMMON_LANGUAGES.includes(data.targetLang) ? data.targetLang : ''}
          title="Target language"
          onChange={(e) => {
            if (e.target.value !== '') updateNodeData(id, { targetLang: e.target.value });
          }}
        >
          <option value="">custom…</option>
          {COMMON_LANGUAGES.map((lang) => (
            <option key={lang} value={lang}>
              {lang}
            </option>
          ))}
        </select>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">target language · free text</span>
        <input
          className="field field-mono nodrag"
          value={data.targetLang}
          placeholder="нпр. српски, формални тон"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { targetLang: e.target.value })}
        />
      </label>
      <LlmConfigPanel id={id} data={data} />
      <LlmOutputPreview id={id} cachedText={data.cachedText} />
      <TypedHandle kind="source" id="out" types={['string']} />
    </NodeShell>
  );
}
