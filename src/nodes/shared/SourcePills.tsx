import { useState } from 'react';
import { GripVertical } from 'lucide-react';
import { isSourceReferenced, sourcePrimaryRef } from '../../engine/template';
import type { DocumentInput } from '../../engine/evaluate';

type SourcePillsProps = {
  items: readonly DocumentInput[];
  template: string;
  /** Reorders (bottom overrides top / merge priority). */
  onReorder: (edgeIdsInOrder: string[]) => void;
  /** Insert a source's primary reference — click on canvas, or drag-and-drop onto a rich editor. */
  onInsert: (ref: string) => void;
};

/**
 * One pill per connected source: blue once its placeholder appears somewhere
 * in the template, gray while still unused. Drag to reorder (merge
 * priority); click to insert; each pill is also a native HTML5 drag source
 * (`text/plain` = `{{ref}}`) so it can be dropped straight into a rich editor.
 */
export function SourcePills({ items, template, onReorder, onInsert }: SourcePillsProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  if (items.length === 0) return null;

  const drop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return;
    const next = [...items];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(targetIndex, 0, moved);
    onReorder(next.map((item) => item.edgeId));
    setDragIndex(null);
  };

  return (
    <div className="flex flex-col gap-0.5">
      <span className="cfg-label">sources · bottom overrides top</span>
      <div className="flex flex-wrap gap-1">
        {items.map((item, i) => {
          const ref = sourcePrimaryRef(item.name, item.value);
          const referenced = isSourceReferenced(item.name, item.value, template);
          return (
            <button
              key={item.edgeId}
              draggable
              className={`var-chip nodrag flex cursor-grab items-center gap-1 ${referenced ? '' : 'unreferenced'} ${
                dragIndex === i ? 'opacity-40' : ''
              }`}
              title={`{{${ref}}} — drag to reorder, click to insert`}
              onDragStart={(e) => {
                setDragIndex(i);
                e.dataTransfer.setData('text/plain', `{{${ref}}}`);
              }}
              onDragEnd={() => setDragIndex(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(i)}
              onClick={() => onInsert(ref)}
            >
              <GripVertical size={9} className="shrink-0 opacity-60" />
              {item.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
