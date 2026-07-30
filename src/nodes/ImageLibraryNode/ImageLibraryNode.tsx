import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { ImagePlus, Images, RefreshCw, X } from 'lucide-react';
import { NodeShell } from '../shared/NodeShell';
import { TypedHandle } from '../shared/TypedHandle';
import { useFlowStore } from '../../store/useFlowStore';
import { toast } from '../../store/useToastStore';
import { uid } from '../types';
import type { ImageEntry, ImageLibraryMode, ImageLibraryNodeData } from '../types';

const MAX_SINGLE_HEIGHT = 420;

function readImage(file: File): Promise<ImageEntry> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onerror = () => reject(new Error(`${file.name} is not a valid image`));
      img.onload = () =>
        resolve({
          id: uid(),
          name: file.name.replace(/\.[^.]+$/, ''),
          src,
          w: img.naturalWidth,
          h: img.naturalHeight,
        });
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/** width/height for the node, fit to the image's natural aspect ratio. */
function fitDims(width: number, w: number, h: number): { width: number; height: number } {
  const ratio = w > 0 ? h / w : 1;
  let height = Math.round(width * ratio);
  if (height > MAX_SINGLE_HEIGHT) {
    height = MAX_SINGLE_HEIGHT;
    width = Math.round(height / ratio);
  }
  return { width, height };
}

export function ImageLibraryNode({
  id,
  data,
  selected,
}: NodeProps<Node<ImageLibraryNodeData, 'imageLibrary'>>) {
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const resizeNode = useFlowStore((s) => s.resizeNode);
  const node = useFlowStore((s) => s.nodes.find((n) => n.id === id));
  const fileRef = useRef<HTMLInputElement>(null);
  // Defensive fallback: graphs persisted before this field existed lack it at runtime.
  const mode: ImageLibraryMode = data.mode ?? 'single';

  const setMode = (next: ImageLibraryMode) => {
    updateNodeData(id, { mode: next, images: next === 'single' ? data.images.slice(0, 1) : data.images });
  };

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    try {
      const loaded = await Promise.all(files.map(readImage));
      if (mode === 'single') {
        const entry = loaded[0];
        if (!entry) return;
        updateNodeData(id, { images: [entry] });
        const width = node?.width ?? 260;
        resizeNode(id, fitDims(width, entry.w, entry.h));
      } else {
        updateNodeData(id, { images: [...data.images, ...loaded] });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.');
    }
  };

  const setEntry = (entryId: string, patch: Partial<ImageEntry>) =>
    updateNodeData(id, {
      images: data.images.map((img) => (img.id === entryId ? { ...img, ...patch } : img)),
    });

  const single = data.images[0];

  return (
    <NodeShell
      id={id}
      title="Images"
      icon={Images}
      selected={selected}
      minWidth={180}
      minHeight={mode === 'single' ? 140 : 200}
      keepAspectRatio={mode === 'single' && single !== undefined}
      media={
        mode === 'single' ? (
          single && single.src !== '' ? (
            <img
              src={single.src}
              alt={single.name}
              className="block w-full cursor-pointer"
              style={{ aspectRatio: `${single.w} / ${single.h}` }}
              title="Click to replace"
              onClick={() => fileRef.current?.click()}
            />
          ) : (
            <button
              className="nodrag flex aspect-video w-full flex-col items-center justify-center gap-1 border-b border-line text-ink-3 transition-colors hover:text-accent"
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus size={18} />
              <span className="text-[10px]">add an image</span>
            </button>
          )
        ) : undefined
      }
    >
      <div className="flex gap-1 rounded-xl bg-(--surface-raised) p-1">
        {(['single', 'multi'] as const).map((m) => (
          <button
            key={m}
            className={`nodrag flex-1 rounded-lg py-1 text-[10px] capitalize transition-colors ${
              mode === m ? 'bg-(--surface-hover) text-accent' : 'text-ink-3 hover:text-ink-2'
            }`}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>

      {mode === 'single' ? (
        single && (
          <div className="flex items-center gap-1.5">
            <input
              className="field field-mono nodrag min-w-0 flex-1"
              value={single.name}
              placeholder="identifier"
              spellCheck={false}
              onChange={(e) => setEntry(single.id, { name: e.target.value })}
            />
            <span className="shrink-0 font-mono text-[9px] text-ink-3">
              {single.w}×{single.h}
            </span>
            <button
              className="nodrag text-ink-3 transition-colors hover:text-accent"
              title="Replace image"
              onClick={() => fileRef.current?.click()}
            >
              <RefreshCw size={11} />
            </button>
            <button
              className="nodrag text-ink-3 transition-colors hover:text-danger"
              title="Remove image"
              onClick={() => updateNodeData(id, { images: [] })}
            >
              <X size={11} />
            </button>
          </div>
        )
      ) : (
        <>
          {data.images.length === 0 && (
            <div className="text-[10px] italic text-ink-3">
              register images for {'{{image:name}}'} placeholders…
            </div>
          )}
          {data.images.map((img) => (
            <div key={img.id} className="list-item">
              {img.src !== '' ? (
                <img src={img.src} alt={img.name} className="h-6 w-6 rounded object-cover" />
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-(--warn-border)"
                  title="Blob not embedded — re-upload this image"
                />
              )}
              <input
                className="field field-mono nodrag min-w-0 flex-1 !py-0.5"
                value={img.name}
                spellCheck={false}
                onChange={(e) => setEntry(img.id, { name: e.target.value })}
              />
              <span className="shrink-0 font-mono text-[9px] text-ink-3">
                {img.w}×{img.h}
              </span>
              <button
                className="nodrag text-ink-3 transition-colors hover:text-danger"
                title="Remove image"
                onClick={() => updateNodeData(id, { images: data.images.filter((x) => x.id !== img.id) })}
              >
                <X size={11} />
              </button>
            </div>
          ))}
          <button
            className="nodrag flex items-center gap-1 self-start text-[10px] text-ink-3 transition-colors hover:text-accent"
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus size={11} /> add images
          </button>
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/bmp"
        multiple={mode === 'multi'}
        className="hidden"
        onChange={(e) => void onFiles(e)}
      />
      <TypedHandle kind="source" id="out" types={['image']} />
    </NodeShell>
  );
}
