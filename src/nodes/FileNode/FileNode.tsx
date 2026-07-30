import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, Paperclip, RefreshCw } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import { extractFile } from '../../engine/extractFile';
import { toast } from '../../store/useToastStore';
import type { FileInterpretation, FileNodeData } from '../types';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function FileNode({ id, data, selected }: NodeProps<Node<FileNodeData, 'file'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const ingest = (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    extractFile(file)
      .then((extracted) => {
        updateNodeData(id, {
          fileName: extracted.fileName,
          fileSize: extracted.fileSize,
          text: extracted.text,
          parsedTable: extracted.table,
          pageCount: extracted.pageCount,
          // spreadsheets keep the user's chosen interpretation; others are context
          interpretation: extracted.table !== null ? data.interpretation : 'context',
        });
        toast.info(
          `Extracted ${extracted.text.length.toLocaleString()} chars from ${extracted.fileName}`,
        );
      })
      .catch((err: unknown) =>
        toast.error(err instanceof Error ? err.message : 'File extraction failed.'),
      )
      .finally(() => setBusy(false));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    ingest(e.dataTransfer.files?.[0]);
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    ingest(file);
  };

  const hasFile = data.text !== null;
  const needsReupload = data.fileName !== '' && data.text === null;

  return (
    <NodeShell
      id={id}
      title="File"
      icon={Paperclip}
      selected={selected}
      status={busy ? 'pending' : undefined}
      minWidth={260}
      minHeight={220}
    >
      <div
        className={`nodrag flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-3 text-center text-[10px] transition-colors ${
          dragOver ? 'border-accent bg-(--accent-soft) text-accent' : 'border-line text-ink-3'
        }`}
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {hasFile ? (
          <>
            <span className="max-w-full truncate font-mono text-[11px] text-ink">
              {data.fileName}
            </span>
            <span className="font-mono text-[9px]">
              {formatSize(data.fileSize)} · {data.text?.length.toLocaleString()} chars
              {data.pageCount !== null ? ` · ${data.pageCount} page(s)` : ''}
            </span>
            <span className="flex items-center gap-1 text-[9px]">
              <RefreshCw size={9} /> drop / click to replace
            </span>
          </>
        ) : needsReupload ? (
          <>
            <span className="chip-missing">re-upload: {data.fileName}</span>
            <span>file blobs are stored by reference</span>
          </>
        ) : (
          <>
            <span className="font-medium">drop a file here</span>
            <span>PDF · TXT · MD · CSV · XLSX</span>
          </>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.txt,.md,.markdown,.csv,.xlsx,.xls"
        className="hidden"
        onChange={onPick}
      />

      {data.parsedTable !== null && (
        <label className="flex flex-col gap-0.5">
          <span className="cfg-label">interpret spreadsheet as</span>
          <select
            className="field nodrag"
            value={data.interpretation}
            onChange={(e) =>
              updateNodeData(id, { interpretation: e.target.value as FileInterpretation })
            }
          >
            <option value="context">context (CSV text for LLMs)</option>
            <option value="table">table (grid for charts/documents)</option>
          </select>
        </label>
      )}

      {hasFile && (
        <div className="flex flex-col gap-1">
          <button
            className="nodrag flex items-center gap-1 self-start text-[10px] text-ink-3 transition-colors hover:text-accent"
            onClick={() => setPreviewOpen((open) => !open)}
          >
            {previewOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />} extracted text
          </button>
          {previewOpen && (
            <div className="nodrag nowheel max-h-40 overflow-auto rounded-lg border border-line bg-raised p-2 font-mono text-[9.5px] leading-relaxed whitespace-pre-wrap text-ink-2">
              {data.text && data.text.length > 1200 ? `${data.text.slice(0, 1200)}…` : data.text}
            </div>
          )}
        </div>
      )}

      <TypedHandle
        kind="source"
        id="out"
        types={[data.interpretation === 'table' && data.parsedTable !== null ? 'table' : 'context']}
      />
    </NodeShell>
  );
}
