import { AlertTriangle, Info } from 'lucide-react';
import { useToastStore } from '../store/useToastStore';

export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`toast pointer-events-auto flex max-w-md items-center gap-2 px-4 py-2.5 text-left text-[12px] ${
            t.kind === 'error' ? 'toast-error' : ''
          }`}
        >
          {t.kind === 'error' ? (
            <AlertTriangle size={13} className="shrink-0" />
          ) : (
            <Info size={13} className="shrink-0" />
          )}
          {t.message}
        </button>
      ))}
    </div>
  );
}
