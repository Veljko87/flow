import type { ReactNode } from 'react';
import { NodeResizer } from '@xyflow/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useFlowStore } from '../../store/useFlowStore';

type NodeShellProps = {
  /** Node id — used to look up/toggle this node's collapsed view-mode. */
  id: string;
  title: string;
  icon: LucideIcon;
  selected?: boolean;
  /** Inline evaluation error, rendered under the body in mono. */
  error?: string;
  /** Async lifecycle badge (idle | pending | streaming | done | error). */
  status?: string;
  /** Resize floor — content below this starts clipping. */
  minWidth?: number;
  minHeight?: number;
  /** Lock the node's aspect ratio while manually resizing (e.g. an image at its natural ratio). */
  keepAspectRatio?: boolean;
  /**
   * Rendered as a direct child of the shell root, outside the scrollable/
   * collapsible body — for connection handles that must stay positionable
   * (percentage `top`) and visible regardless of scroll or collapse state.
   */
  handles?: ReactNode;
  /**
   * Full-bleed content between the header and the padded body — no horizontal
   * padding, so images or other edge-to-edge media touch the node's sides.
   */
  media?: ReactNode;
  children: ReactNode;
};

/**
 * Shared node chrome: header + collapsible/resizable body + inline error.
 * Collapsing hides the whole body (ports included) — the simplest, lowest-risk
 * collapse mode; expand to reconnect. Resizing uses React Flow's own
 * `node.width`/`height` (set per node type in `createNode`), so content just
 * needs to fill `h-full w-full` and reflow via flex/overflow, no measuring.
 */
export function NodeShell({
  id,
  title,
  icon: Icon,
  selected,
  error,
  status,
  minWidth = 200,
  minHeight = 90,
  keepAspectRatio = false,
  handles,
  media,
  children,
}: NodeShellProps) {
  const collapsed = useFlowStore((s) => s.collapsedIds[id] === true);
  const toggleCollapse = useFlowStore((s) => s.toggleCollapse);

  return (
    <div
      className={`glass node-shell relative flex h-full w-full flex-col rounded-2xl transition-shadow duration-150 ${
        selected ? 'node-selected' : ''
      }`}
    >
      <NodeResizer
        isVisible={selected && !collapsed}
        minWidth={minWidth}
        minHeight={minHeight}
        keepAspectRatio={keepAspectRatio}
      />
      {handles}
      <header className="flex shrink-0 items-center gap-1.5 px-3 pt-2.5 pb-1.5">
        <button
          className="nodrag icon-btn -m-1 !p-1"
          title={collapsed ? 'Expand' : 'Collapse'}
          onClick={() => toggleCollapse(id)}
        >
          {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
        </button>
        <Icon size={12} className="text-ink-3" strokeWidth={2.2} />
        <span className="text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-2">
          {title}
        </span>
        {status && <span className="ml-auto font-mono text-[9px] text-ink-3">{status}</span>}
      </header>
      {!collapsed && media && <div className="shrink-0 overflow-hidden">{media}</div>}
      {!collapsed && (
        <div className="nowheel flex flex-1 flex-col gap-2 overflow-auto px-3 pb-3">{children}</div>
      )}
      {!collapsed && error && <div className="error-box mx-3 mb-3">{error}</div>}
    </div>
  );
}
