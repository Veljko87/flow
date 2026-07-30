import { useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import {
  CalendarDays,
  ChartColumn,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Database,
  FileStack,
  FileText,
  Frame,
  Globe,
  Images,
  Languages,
  Layers,
  LayoutTemplate,
  Link2,
  Paperclip,
  Sigma,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Table2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useFlowStore } from '../store/useFlowStore';
import type { FluxNodeType } from '../nodes/types';

export const NODE_DEFS: { type: FluxNodeType; label: string; icon: LucideIcon }[] = [
  { type: 'data', label: 'Data — static key/value constants', icon: Database },
  { type: 'input', label: 'Input — live text / number / slider', icon: SlidersHorizontal },
  { type: 'formula', label: 'Formula — JS expression over upstream vars', icon: Sigma },
  { type: 'date', label: 'Date — dynamic date with offset', icon: CalendarDays },
  { type: 'table', label: 'Table — editable grid, CSV/XLSX import', icon: Table2 },
  { type: 'chart', label: 'Chart — bar/line/pie/area from a Table', icon: ChartColumn },
  { type: 'api', label: 'API — GET JSON via proxy, dot-path extract', icon: Globe },
  { type: 'file', label: 'File — PDF/TXT/MD/CSV/XLSX → context', icon: Paperclip },
  { type: 'weblink', label: 'Weblink — URL → readable text via server', icon: Link2 },
  { type: 'contextCombiner', label: 'Context Combiner — labeled corpus for LLMs', icon: FileStack },
  { type: 'instruction', label: 'Instruction — Claude transformer with custom prompt', icon: Sparkles },
  { type: 'translator', label: 'Translator — Claude translation, formatting preserved', icon: Languages },
  { type: 'group', label: 'Group — container with batch Run group', icon: Frame },
  { type: 'note', label: 'Note — free-floating sticky annotation', icon: StickyNote },
  { type: 'combiner', label: 'Combiner — stack values into one feed', icon: Layers },
  { type: 'template', label: 'Template — reusable boilerplate block', icon: LayoutTemplate },
  { type: 'imageLibrary', label: 'Images — register {{image:…}} assets', icon: Images },
  { type: 'document', label: 'Document — template with {{variables}}', icon: FileText },
];

/** Node launcher, expandable single-column list (icon-only ↔ icon+label). */
export function Palette() {
  const addNode = useFlowStore((s) => s.addNode);
  const { screenToFlowPosition } = useReactFlow();
  const [expanded, setExpanded] = useState(false);

  const spawn = (type: FluxNodeType) => {
    const position = screenToFlowPosition({
      x: window.innerWidth / 2 + (Math.random() * 120 - 60),
      y: window.innerHeight / 2 + (Math.random() * 120 - 60),
    });
    addNode(type, position);
  };

  return (
    <div
      className="glass absolute top-1/2 left-4 z-10 flex -translate-y-1/2 flex-col gap-0.5 rounded-2xl p-1.5"
      data-testid="palette"
    >
      <button
        className="icon-btn"
        title={expanded ? 'Collapse launcher' : 'Expand launcher'}
        onClick={() => setExpanded((e) => !e)}
      >
        {expanded ? <ChevronsRightLeft size={15} strokeWidth={1.9} /> : <ChevronsLeftRight size={15} strokeWidth={1.9} />}
      </button>
      <span className="mx-1.5 my-0.5 h-px bg-(--border)" />
      {NODE_DEFS.map(({ type, label, icon: Icon }) => (
        <button
          key={type}
          title={label}
          onClick={() => spawn(type)}
          className="icon-btn flex items-center gap-2 whitespace-nowrap"
        >
          <Icon size={15} strokeWidth={1.9} className="shrink-0" />
          {expanded && <span className="text-[11px]">{label.split('—')[0].trim()}</span>}
        </button>
      ))}
    </div>
  );
}
