import { Plus, X } from 'lucide-react';
import { TypedHandle } from './TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import type { ValueType } from '../../engine/types';
import type { PortRow } from '../../engine/ports';

type MultiPortHandlesProps = {
  nodeId: string;
  rows: PortRow[];
  accepts: ValueType[];
};

/**
 * One distinct target handle per port, evenly spaced down the left edge —
 * no shared "one dot, many wires" handle, and no phantom empty dots beyond
 * what the user explicitly added via "Add input". Rendered in NodeShell's
 * `handles` slot so it stays visible regardless of scroll/collapse.
 */
export function MultiPortHandles({ rows, accepts }: MultiPortHandlesProps) {
  const total = rows.length;
  return (
    <>
      {rows.map((row, i) => (
        <TypedHandle
          key={row.portId}
          kind="target"
          id={row.portId}
          types={accepts}
          style={{
            top: `${((i + 1) / (total + 1)) * 100}%`,
            opacity: row.connected ? 1 : 0.55,
          }}
        />
      ))}
    </>
  );
}

/**
 * Add-input control, plus one chip per not-yet-wired port (with a remove
 * button) — connected ports are already shown by each node's existing
 * "sources" list, so this doesn't duplicate them.
 */
export function PortList({ nodeId, rows }: { nodeId: string; rows: PortRow[] }) {
  const addPort = useFlowStore((s) => s.addPort);
  const removePort = useFlowStore((s) => s.removePort);
  const empty = rows.filter((row) => !row.connected);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {empty.map((row) => (
        <span key={row.portId} className="chip-missing nodrag inline-flex items-center gap-1">
          empty port
          <button
            className="hover:text-danger"
            title="Remove this unconnected port"
            onClick={() => removePort(nodeId, row.portId)}
          >
            <X size={9} />
          </button>
        </span>
      ))}
      <button
        className="nodrag flex items-center gap-1 text-[10px] text-ink-3 transition-colors hover:text-accent"
        title="Add another input port, then drag a wire onto it"
        onClick={() => addPort(nodeId)}
      >
        <Plus size={11} /> add input
      </button>
    </div>
  );
}
