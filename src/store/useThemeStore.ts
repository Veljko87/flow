import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeMode = 'light' | 'dark' | 'system';

type ThemeState = {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
};

const media =
  typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function apply(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const dark = mode === 'dark' || (mode === 'system' && media !== null && media.matches);
  document.documentElement.classList.toggle('dark', dark);
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: 'system',
      setMode(mode) {
        set({ mode });
        apply(mode);
      },
    }),
    { name: 'fluxdoc-theme' },
  ),
);

// Apply on load (after rehydration) and track OS changes while in system mode.
apply(useThemeStore.getState().mode);
media?.addEventListener('change', () => {
  if (useThemeStore.getState().mode === 'system') apply('system');
});

export const THEME_CYCLE: ThemeMode[] = ['light', 'dark', 'system'];
