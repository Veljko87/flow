import { useEffect, useRef } from 'react';
import type { ChangeEvent } from 'react';
import { useUpdateNodeInternals } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import { Database, FileUp, Plus, X } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import { inferScalar } from '../../engine/evaluate';
import { parseKeyValueRows, parseRawGrid } from '../../engine/importTable';
import { toast } from '../../store/useToastStore';
import { uid } from '../types';
import type { DataNodeData, DataRow } from '../types';

export function DataNode({ id, data, selected }: NodeProps<Node<DataNodeData, 'data'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const removeEdgesForHandle = useFlowStore((s) => s.removeEdgesForHandle);
  const updateNodeInternals = useUpdateNodeInternals();
  const fileRef = useRef<HTMLInputElement>(null);

  const onImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    parseRawGrid(file)
      .then((grid) => {
        const pairs = parseKeyValueRows(grid);
        if (pairs.length === 0) throw new Error('No key/value rows found in columns A/B.');
        updateNodeData(id, {
          rows: pairs.map((p) => ({ id: uid(), key: p.key, value: p.value })),
        });
        toast.info(`Imported ${pairs.length} key/value pairs from ${file.name}`);
      })
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : 'Import failed.'));
  };

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, data.rows.length, updateNodeInternals]);

  const setRow = (rowId: string, patch: Partial<DataRow>) =>
    updateNodeData(id, {
      rows: data.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });

  const removeRow = (rowId: string) => {
    removeEdgesForHandle(id, rowId);
    updateNodeData(id, { rows: data.rows.filter((r) => r.id !== rowId) });
  };

  return (
    <NodeShell id={id} title="Data" icon={Database} selected={selected} minWidth={220} minHeight={160}>
      <div className="relative flex flex-col gap-0.5">
        <span className="cfg-label">namespace · {'{{NS:key}}'} · aliases via /</span>
        <input
          className="field field-mono nodrag"
          value={data.namespace}
          placeholder="МЕТА / META"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { namespace: e.target.value })}
        />
        <TypedHandle kind="source" id="src" types={['table']} style={{ right: -17, top: '70%' }} />
      </div>
      {data.rows.map((row) => (
        <div key={row.id} className="relative flex items-center gap-1.5">
          <input
            className="field field-mono nodrag flex-1 min-w-0"
            value={row.key}
            placeholder="key"
            spellCheck={false}
            onChange={(e) => setRow(row.id, { key: e.target.value })}
          />
          <input
            className="field field-mono nodrag flex-1 min-w-0 text-right"
            value={row.value}
            placeholder="value"
            spellCheck={false}
            onChange={(e) => setRow(row.id, { value: e.target.value })}
          />
          <button
            className="nodrag text-ink-3 transition-colors hover:text-danger"
            title="Remove row"
            onClick={() => removeRow(row.id)}
          >
            <X size={11} />
          </button>
          <TypedHandle
            kind="source"
            id={row.id}
            types={[inferScalar(row.value).type]}
            style={{ right: -17, top: '50%' }}
          />
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button
          className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
          onClick={() => updateNodeData(id, { rows: [...data.rows, { id: uid(), key: '', value: '' }] })}
        >
          <Plus size={11} /> add row
        </button>
        <button
          className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
          title="Import key/value pairs from CSV/XLSX columns A/B"
          onClick={() => fileRef.current?.click()}
        >
          <FileUp size={11} /> import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,.xlsx,.xls"
          className="hidden"
          onChange={onImport}
        />
      </div>
    </NodeShell>
  );
}
