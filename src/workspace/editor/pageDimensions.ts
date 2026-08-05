import type { DocumentSettings } from '../schema';

/** A4 and friends at 96dpi, portrait, in CSS px (§8: A4 ≈ 794 × 1123). */
const PAGE_SIZES_MM: Record<DocumentSettings['pageSize'], { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
};

export const mmToPx = (mm: number): number => (mm / 25.4) * 96;

export function pageDimensions(settings: DocumentSettings): { width: number; height: number } {
  const size = PAGE_SIZES_MM[settings.pageSize] ?? PAGE_SIZES_MM.A4;
  const portrait = settings.orientation === 'portrait';
  return {
    width: mmToPx(portrait ? size.w : size.h),
    height: mmToPx(portrait ? size.h : size.w),
  };
}
