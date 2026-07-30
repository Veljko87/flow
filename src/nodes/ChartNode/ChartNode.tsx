import { useMemo } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { ChartColumn } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useShallow } from 'zustand/react/shallow';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import type { TableValue } from '../../engine/types';
import type { ChartNodeData, ChartType } from '../types';

const PIE_COLORS = [
  'var(--handle-string)',
  'var(--handle-number)',
  'var(--handle-table)',
  'var(--handle-image)',
  'var(--handle-html)',
  'var(--handle-context)',
];

export function ChartNode({ id, data, selected }: NodeProps<Node<ChartNodeData, 'chart'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);

  // First connected table input (JSON-encoded for shallow equality).
  const tableJson = useFlowStore(
    useShallow((s) => {
      for (const e of s.edges) {
        if (e.target !== id) continue;
        const value = s.outputs[e.source]?.[e.sourceHandle ?? 'out'];
        if (value?.type === 'table') return JSON.stringify(value.value);
      }
      return null;
    }),
  );

  const table = useMemo<TableValue | null>(
    () => (tableJson === null ? null : (JSON.parse(tableJson) as TableValue)),
    [tableJson],
  );

  const xCol =
    data.xCol !== '' && table?.columns.some((c) => c.name === data.xCol)
      ? data.xCol
      : (table?.columns.find((c) => c.type === 'string')?.name ?? table?.columns[0]?.name ?? '');
  const yCol =
    data.yCol !== '' && table?.columns.some((c) => c.name === data.yCol)
      ? data.yCol
      : (table?.columns.find((c) => c.type === 'number')?.name ?? '');

  const chartData = useMemo(() => {
    if (!table || xCol === '' || yCol === '') return [];
    const xi = table.columns.findIndex((c) => c.name === xCol);
    const yi = table.columns.findIndex((c) => c.name === yCol);
    return table.rows.map((row) => ({
      x: String(row[xi] ?? ''),
      y: Number(row[yi] ?? 0) || 0,
    }));
  }, [table, xCol, yCol]);

  const axisStyle = { fontSize: 9, fill: 'var(--text-faint)', fontFamily: 'var(--font-mono)' };

  const chart = (() => {
    if (chartData.length === 0) return null;
    switch (data.chartType) {
      case 'bar':
        return (
          <BarChart data={chartData}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="x" tick={axisStyle} tickLine={false} axisLine={false} />
            <YAxis tick={axisStyle} tickLine={false} axisLine={false} width={34} />
            <Tooltip cursor={{ fill: 'var(--accent-soft)' }} contentStyle={{ fontSize: 10 }} />
            <Bar dataKey="y" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart>
        );
      case 'line':
        return (
          <LineChart data={chartData}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="x" tick={axisStyle} tickLine={false} axisLine={false} />
            <YAxis tick={axisStyle} tickLine={false} axisLine={false} width={34} />
            <Tooltip contentStyle={{ fontSize: 10 }} />
            <Line dataKey="y" stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        );
      case 'area':
        return (
          <AreaChart data={chartData}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="x" tick={axisStyle} tickLine={false} axisLine={false} />
            <YAxis tick={axisStyle} tickLine={false} axisLine={false} width={34} />
            <Tooltip contentStyle={{ fontSize: 10 }} />
            <Area
              dataKey="y"
              stroke="var(--accent)"
              fill="var(--accent-soft)"
              strokeWidth={2}
              isAnimationActive={false}
            />
          </AreaChart>
        );
      case 'pie':
        return (
          <PieChart>
            <Tooltip contentStyle={{ fontSize: 10 }} />
            <Pie data={chartData} dataKey="y" nameKey="x" outerRadius="80%" isAnimationActive={false}>
              {chartData.map((_, i) => (
                <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
              ))}
            </Pie>
          </PieChart>
        );
    }
  })();

  return (
    <NodeShell id={id} title="Chart" icon={ChartColumn} selected={selected} minWidth={260} minHeight={240}>
      <TypedHandle kind="target" id="in" types={['table']} />
      <div className="flex gap-1.5">
        <select
          className="field nodrag w-[70px]"
          value={data.chartType}
          onChange={(e) => updateNodeData(id, { chartType: e.target.value as ChartType })}
        >
          <option value="bar">bar</option>
          <option value="line">line</option>
          <option value="area">area</option>
          <option value="pie">pie</option>
        </select>
        <select
          className="field nodrag flex-1 min-w-0"
          value={xCol}
          title="X / label column"
          onChange={(e) => updateNodeData(id, { xCol: e.target.value })}
        >
          {(table?.columns ?? []).map((c) => (
            <option key={c.name} value={c.name}>
              x: {c.name}
            </option>
          ))}
        </select>
        <select
          className="field nodrag flex-1 min-w-0"
          value={yCol}
          title="Y / value column"
          onChange={(e) => updateNodeData(id, { yCol: e.target.value })}
        >
          {(table?.columns ?? []).map((c) => (
            <option key={c.name} value={c.name}>
              y: {c.name}
            </option>
          ))}
        </select>
      </div>
      {chart === null ? (
        <div className="flex h-24 items-center justify-center text-[10px] italic text-ink-3">
          connect a table with a numeric column…
        </div>
      ) : (
        <div className="nodrag nowheel h-44" data-testid="chart-plot">
          <ResponsiveContainer width="100%" height="100%">
            {chart}
          </ResponsiveContainer>
        </div>
      )}
    </NodeShell>
  );
}
