import { useCallback, useEffect, useRef, useState } from 'react';

type ResizablePanelProps = {
  side: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  onWidthChange: (width: number) => void;
  label: string;
  children: React.ReactNode;
};

/**
 * A fixed-width side panel with a draggable edge.
 *
 * Keyboard-operable as well as draggable: the separator is focusable and
 * responds to arrow keys, because §27 forbids relying on drag alone.
 */
export function ResizablePanel({
  side,
  width,
  min,
  max,
  onWidthChange,
  label,
  children,
}: ResizablePanelProps) {
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const clamp = useCallback((next: number) => Math.max(min, Math.min(max, next)), [min, max]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const el = panelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const next = side === 'left' ? e.clientX - rect.left : rect.right - e.clientX;
      onWidthChange(clamp(next));
    };
    const onUp = () => setDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    // Keep the resize cursor while dragging even if the pointer leaves the handle.
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragging, side, clamp, onWidthChange]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 12;
    // "Wider" is outward: left panel grows rightward, right panel grows leftward.
    const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === grow) {
      e.preventDefault();
      onWidthChange(clamp(width + step));
    } else if (e.key === shrink) {
      e.preventDefault();
      onWidthChange(clamp(width - step));
    }
  };

  const handle = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onMouseDown={() => setDragging(true)}
      onKeyDown={onKeyDown}
      className={`w-1 shrink-0 cursor-col-resize transition-colors ${
        dragging ? 'bg-accent' : 'bg-transparent hover:bg-(--accent-border)'
      }`}
    />
  );

  return (
    <>
      {side === 'right' && handle}
      <div
        ref={panelRef}
        style={{ width }}
        className="flex h-full shrink-0 flex-col overflow-hidden"
        aria-label={label}
      >
        {children}
      </div>
      {side === 'left' && handle}
    </>
  );
}
