import { resolveTemplate } from './template';
import type { ResolveSource } from './template';

/**
 * Build an export filename from a placeholder pattern, e.g.
 * `ПГД - {{Име улице}} {{Број улице}}` → `ПГД - Козарачка 15`.
 * Unresolved placeholders are dropped; illegal filename characters stripped.
 */
export function buildFilename(pattern: string, sources: readonly ResolveSource[]): string {
  const segments = resolveTemplate(pattern, sources);
  const raw = segments.map((seg) => (seg.kind === 'text' ? seg.text : '')).join('');
  return sanitizeFilename(raw) || 'document';
}

export function sanitizeFilename(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '');
}
