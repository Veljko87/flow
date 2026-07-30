import { useMemo, useState } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { ExternalLink, FileDown, FileText, Printer } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { MultiPortHandles, PortList } from '../shared/MultiPortHandles';
import { SourcePills } from '../shared/SourcePills';
import { PagedPreview } from './PagedPreview';
import { useDocumentInputs, useFlowStore } from '../../store/useFlowStore';
import { useEditorStore } from '../../store/useEditorStore';
import { buildPortRows, MULTI_PORT_ACCEPTS } from '../../engine/ports';
import { computeDocumentRender } from '../../engine/evaluate';
import { buildFilename } from '../../engine/filename';
import { renderTemplateHtml } from '../../engine/template';
import { exportDocumentDocx, exportDocumentPdf } from '../../export/exportDocuments';
import type { DocumentNodeData } from '../types';

type PreviewMode = '100' | 'full';

/**
 * Simplified canvas node: identity + rendered paper preview + export actions.
 * Detailed editing (rich formatting, page layout, AI assist) lives in the
 * full-page editor opened via "Open full page" — see FullPageEditor.
 */
export function DocumentNode({ id, data, selected }: NodeProps<Node<DocumentNodeData, 'document'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const openFullPage = useEditorStore((s) => s.open);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('100');
  const inputs = useDocumentInputs(id);
  const portRows = useMemo(() => buildPortRows(data.ports, inputs), [data.ports, inputs]);

  const ordered = useMemo(() => {
    const index = new Map(data.order.map((edgeId, i) => [edgeId, i]));
    return [...inputs].sort(
      (a, b) =>
        (index.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) -
        (index.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [inputs, data.order]);

  const render = useMemo(
    () => computeDocumentRender(inputs, { template: data.template, order: data.order }),
    [inputs, data.template, data.order],
  );

  const previewHtml = useMemo(() => renderTemplateHtml(render.segments), [render]);
  const filename = useMemo(
    () => buildFilename(data.filename, render.sources),
    [data.filename, render],
  );

  return (
    <NodeShell
      id={id}
      title="Document"
      icon={FileText}
      selected={selected}
      minWidth={320}
      minHeight={360}
      handles={
        <>
          <MultiPortHandles nodeId={id} rows={portRows} accepts={MULTI_PORT_ACCEPTS.document} />
          <TypedHandle kind="source" id="out" types={['html']} />
        </>
      }
    >
      <input
        className="field nodrag font-semibold"
        value={data.name}
        placeholder="Document name"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { name: e.target.value })}
      />

      <div className="flex gap-1.5">
        <button
          className="list-item nodrag flex-1 cursor-pointer justify-center transition-colors hover:text-accent"
          onClick={() => openFullPage(id)}
        >
          <ExternalLink size={11} /> Open full page
        </button>
      </div>

      <SourcePills
        items={ordered}
        template={data.template}
        onReorder={(edgeIds) => updateNodeData(id, { order: edgeIds })}
        onInsert={(ref) => updateNodeData(id, { template: `${data.template}{{${ref}}}` })}
      />
      <PortList nodeId={id} rows={portRows} />

      <div className="flex gap-1 self-start rounded-xl bg-(--surface-raised) p-1">
        {(['100', 'full'] as const).map((m) => (
          <button
            key={m}
            className={`nodrag rounded-lg px-2 py-0.5 text-[10px] transition-colors ${
              previewMode === m ? 'bg-(--surface-hover) text-accent' : 'text-ink-3 hover:text-ink-2'
            }`}
            onClick={() => setPreviewMode(m)}
          >
            {m === '100' ? '100% width' : 'Full document'}
          </button>
        ))}
      </div>
      {previewMode === '100' ? (
        <div className="doc-preview nodrag" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      ) : (
        <div className="nodrag nowheel max-h-72 overflow-auto rounded-lg bg-slate-900/20 p-3">
          <PagedPreview
            html={previewHtml}
            orientation={data.orientation}
            margins={data.margins}
            pageNumbering={data.pageNumbering}
          />
        </div>
      )}

      <label className="flex flex-col gap-0.5">
        <span className="cfg-label">filename · {filename || 'document'}</span>
        <input
          className="field field-mono nodrag"
          value={data.filename}
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { filename: e.target.value })}
        />
      </label>

      <div className="flex gap-1.5">
        <button
          className="list-item nodrag flex-1 cursor-pointer justify-center transition-colors hover:text-accent"
          onClick={() => void exportDocumentDocx(id)}
        >
          <FileDown size={11} /> DOCX
        </button>
        <button
          className="list-item nodrag flex-1 cursor-pointer justify-center transition-colors hover:text-accent"
          onClick={() => exportDocumentPdf(id)}
        >
          <Printer size={11} /> PDF
        </button>
      </div>
    </NodeShell>
  );
}
