import { useLayoutEffect, useRef } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { StickyNote } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import type { NoteNodeData } from '../types';

/**
 * Free-floating sticky note — first-class node. No explicit height is ever
 * set on it (see createNode('note')), so React Flow auto-measures the DOM;
 * this textarea auto-growing to fit its content is what drives the node's
 * height to grow with it. A manual NodeResizer drag switches to an explicit
 * size, same as any other node.
 */
export function NoteNode({ id, data, selected }: NodeProps<Node<NoteNodeData, 'note'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [data.text]);

  return (
    <NodeShell id={id} title="Note" icon={StickyNote} selected={selected} minWidth={160} minHeight={90}>
      <input
        className="field field-mono nodrag"
        value={data.title}
        placeholder="title"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { title: e.target.value })}
      />
      <textarea
        ref={textRef}
        className="field field-mono nodrag min-h-16 resize-none overflow-hidden leading-relaxed"
        value={data.text}
        placeholder="Note…"
        spellCheck={false}
        onChange={(e) => updateNodeData(id, { text: e.target.value })}
      />
      <TypedHandle kind="source" id="out" types={['string']} />
    </NodeShell>
  );
}
