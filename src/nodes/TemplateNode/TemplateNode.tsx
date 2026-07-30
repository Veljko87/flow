import { useMemo } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { BookmarkPlus, LayoutTemplate } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { MultiPortHandles, PortList } from '../shared/MultiPortHandles';
import { useDocumentInputs, useFlowStore } from '../../store/useFlowStore';
import { buildDocumentSources } from '../../engine/evaluate';
import { buildPortRows, MULTI_PORT_ACCEPTS } from '../../engine/ports';
import { resolveTemplate } from '../../engine/template';
import { useLibraryStore } from '../../store/useLibraryStore';
import { toast } from '../../store/useToastStore';
import type { TemplateNodeData } from '../types';

/**
 * Reusable boilerplate block: resolves what it can from its inputs and passes
 * unresolved placeholders through, so downstream documents can finish them.
 */
export function TemplateNode({ id, data, selected }: NodeProps<Node<TemplateNodeData, 'template'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const saveTemplate = useLibraryStore((s) => s.saveTemplate);
  const inputs = useDocumentInputs(id);
  const portRows = useMemo(() => buildPortRows(data.ports, inputs), [data.ports, inputs]);

  const segments = useMemo(() => {
    const sources = buildDocumentSources(inputs, data.order);
    return resolveTemplate(data.template, sources);
  }, [inputs, data.template, data.order]);

  return (
    <NodeShell
      id={id}
      title="Template"
      icon={LayoutTemplate}
      selected={selected}
      minWidth={260}
      minHeight={220}
      handles={
        <>
          <MultiPortHandles nodeId={id} rows={portRows} accepts={MULTI_PORT_ACCEPTS.template} />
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
        <button
          className="nodrag text-ink-3 transition-colors hover:text-accent"
          title="Save to template library"
          onClick={() => {
            const name = window.prompt('Template name:', data.varName || 'template');
            if (name) {
              saveTemplate(name, data.template);
              toast.info(`Template "${name}" saved to library.`);
            }
          }}
        >
          <BookmarkPlus size={13} />
        </button>
      </div>
      <textarea
        className="field field-mono nodrag min-h-20 resize-y leading-relaxed"
        rows={5}
        value={data.template}
        placeholder={'Инвеститор {{МЕТА:Инвеститор}} из {{МЕТА:Град}}…'}
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { template: e.target.value })}
      />
      <div className="max-h-28 overflow-y-auto rounded-lg border border-line bg-raised px-2 py-1.5 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-ink-2">
        {segments.length === 0 ? (
          <span className="italic text-ink-3">empty block</span>
        ) : (
          segments.map((seg, i) =>
            seg.kind === 'text' ? (
              <span key={i}>{seg.text}</span>
            ) : (
              <span key={i} className="chip-missing">{`{{${seg.ref}}}`}</span>
            ),
          )
        )}
      </div>
      <PortList nodeId={id} rows={portRows} />
    </NodeShell>
  );
}
