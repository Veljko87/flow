import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { FileUp, Loader2, Plus, Sparkles, Table2, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { copilotPost } from '../../engine/copilotClient';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { sourceName, useFlowStore, useNodeOutput } from '../../store/useFlowStore';
import { parseTableFile, tableFromRows } from '../../engine/importTable';
import { toast } from '../../store/useToastStore';
import type { TableValue } from '../../engine/types';
import type { TableNodeData } from '../types';

export function TableNode({ id, data, selected }: NodeProps<Node<TableNodeData, 'table'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const fileRef = useRef<HTMLInputElement>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const liveSourceName = useFlowStore(
    useShallow((s) => {
      const edge = s.edges.find((e) => e.target === id && (e.targetHandle ?? 'in') === 'in');
      if (!edge) return null;
      const source = s.nodes.find((n) => n.id === edge.source);
      return source ? sourceName(source, edge.sourceHandle ?? 'out') : null;
    }),
  );
  const output = useNodeOutput(id);
  // A connected source drives the grid live (read-only); otherwise it's manually edited.
  const table: TableValue = liveSourceName !== null && output?.type === 'table' ? output.value : data.table;
  const { columns, rows } = table;
  const connected = liveSourceName !== null;

  const generate = async () => {
    if (aiBusy || aiPrompt.trim() === '') return;
    setAiBusy(true);
    try {
      const result = await copilotPost<{ table: TableValue }>('/api/table', {
        prompt: aiPrompt,
        table: data.table,
      });
      updateNodeData(id, { table: result.table });
      toast.info(`Table updated: ${result.table.rows.length}×${result.table.columns.length}.`);
      setAiPrompt('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Smart table failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const setTable = (next: TableValue) => updateNodeData(id, { table: next });

  /** Re-infer column types after an edit by round-tripping through the importer. */
  const rebuild = (headers: string[], body: (string | number)[][]) =>
    setTable(tableFromRows([headers, ...body]));

  const setCell = (r: number, c: number, value: string) =>
    rebuild(
      columns.map((col) => col.name),
      rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row)),
    );

  const setHeader = (c: number, name: string) =>
    rebuild(columns.map((col, ci) => (ci === c ? name : col.name)), rows);

  const addRow = () =>
    rebuild(columns.map((c) => c.name), [...rows, columns.map(() => '')]);

  const addCol = () =>
    rebuild(
      [...columns.map((c) => c.name), `col${columns.length + 1}`],
      rows.map((row) => [...row, '']),
    );

  const removeRow = (r: number) =>
    rebuild(columns.map((c) => c.name), rows.filter((_, ri) => ri !== r));

  const removeCol = (c: number) =>
    rebuild(
      columns.map((col) => col.name).filter((_, ci) => ci !== c),
      rows.map((row) => row.filter((_, ci) => ci !== c)),
    );

  const onImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    parseTableFile(file)
      .then((imported) => {
        setTable(imported);
        toast.info(`Imported ${imported.rows.length}×${imported.columns.length} from ${file.name}`);
      })
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : 'Import failed.'));
  };

  return (
    <NodeShell id={id} title="Table" icon={Table2} selected={selected} minWidth={280} minHeight={220}>
      <div className="flex items-center gap-1.5">
        <input
          className="field field-mono nodrag flex-1 min-w-0"
          value={data.namespace}
          placeholder="ТАБЕЛА / TABLE"
          title="Namespace — used by {{Табела:id}} and {{NS:key}}"
          spellCheck={false}
          onChange={(e) => updateNodeData(id, { namespace: e.target.value })}
        />
        {!connected && (
          <>
            <button
              className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
              title="Import CSV / XLSX"
              onClick={() => fileRef.current?.click()}
            >
              <FileUp size={12} /> import
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.xlsx,.xls"
              className="hidden"
              onChange={onImport}
            />
          </>
        )}
      </div>

      {connected && (
        <span className="cfg-label" title="Editing is disabled while a source is connected">
          live from {liveSourceName}
        </span>
      )}

      <div className="nodrag nowheel min-h-0 flex-1 overflow-auto rounded-lg border border-line">
        <table className="w-full border-collapse text-[10px]">
          <thead>
            <tr>
              {columns.map((col, c) => (
                <th key={c} className="border-b border-line bg-raised p-0 align-middle">
                  <div className="flex items-center">
                    <input
                      className="w-full min-w-16 bg-transparent px-1.5 py-1 font-mono font-semibold text-ink-2 outline-none disabled:opacity-70"
                      value={col.name}
                      spellCheck={false}
                      disabled={connected}
                      onChange={(e) => setHeader(c, e.target.value)}
                    />
                    <span
                      className="mr-0.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        background: col.type === 'number' ? 'var(--handle-number)' : 'var(--handle-string)',
                      }}
                      title={col.type}
                    />
                    {!connected && (
                      <button
                        className="mr-1 text-ink-3 hover:text-danger"
                        title="Remove column"
                        onClick={() => removeCol(c)}
                      >
                        <X size={9} />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              {!connected && <th className="w-5 border-b border-line bg-raised" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className="border-b border-line p-0">
                    <input
                      className="w-full min-w-16 bg-transparent px-1.5 py-1 font-mono text-ink outline-none focus:bg-(--accent-soft) disabled:opacity-70"
                      value={String(cell)}
                      spellCheck={false}
                      disabled={connected}
                      onChange={(e) => setCell(r, c, e.target.value)}
                    />
                  </td>
                ))}
                {!connected && (
                  <td className="w-5 border-b border-line text-center">
                    <button
                      className="text-ink-3 hover:text-danger"
                      title="Remove row"
                      onClick={() => removeRow(r)}
                    >
                      <X size={9} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!connected && (
        <>
          <div className="flex gap-3">
            <button
              className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
              onClick={addRow}
            >
              <Plus size={11} /> row
            </button>
            <button
              className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
              onClick={addCol}
            >
              <Plus size={11} /> column
            </button>
            <span className="ml-auto font-mono text-[9px] text-ink-3">
              {rows.length}×{columns.length}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <input
              className="field nodrag flex-1 min-w-0 !text-[10px]"
              value={aiPrompt}
              placeholder="smart fill: e.g. додај колону ПДВ 20%…"
              spellCheck={false}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void generate();
              }}
            />
            <button
              className="nodrag text-ink-3 transition-colors hover:text-accent disabled:opacity-40"
              title="Generate or extend the table from natural language"
              disabled={aiBusy || aiPrompt.trim() === ''}
              onClick={() => void generate()}
            >
              {aiBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            </button>
          </div>
        </>
      )}
      {connected && (
        <span className="ml-auto font-mono text-[9px] text-ink-3">
          {rows.length}×{columns.length}
        </span>
      )}

      <TypedHandle kind="target" id="in" types={['table']} />
      <TypedHandle kind="source" id="out" types={['table']} />
    </NodeShell>
  );
}
