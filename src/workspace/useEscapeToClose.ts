import { useEffect } from 'react';

/**
 * Escape closes any open dialog/popover (spec §27: "Escape to close" —
 * accessibility must not rely only on hover or a mouse click on the
 * backdrop). Attached to `window` rather than a specific element, so it
 * fires no matter which control inside the panel currently has focus.
 *
 * `active` lets a component that renders unconditionally (e.g. a popover
 * trigger button that's always mounted, only sometimes open) call this hook
 * unconditionally too — the listener itself only attaches while `active`.
 */
export function useEscapeToClose(onClose: () => void, active = true): void {
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, active]);
}
