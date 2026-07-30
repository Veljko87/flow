import { createNode } from '../nodes/types';
import type { FluxNode } from '../nodes/types';

/**
 * Backfill any top-level `data` fields missing from a node with the defaults
 * `createNode` would assign a brand-new node of the same type — existing
 * values always win. This is the general form of the lesson learned twice
 * now (Batch A's port normalization, Batch C's `.fluxdoc` `mode` field): a
 * canvas persisted to localStorage before a new required field existed is
 * NOT Zod-validated on rehydration (only `.fluxdoc` import/export is), so a
 * component reading that field unconditionally crashes at runtime. Run this
 * at every graph-load boundary, same as `normalizePorts`.
 */
export function withNodeDefaults(nodes: readonly FluxNode[]): FluxNode[] {
  return nodes.map((n) => {
    if (!n.type) return n;
    const defaults = createNode(n.type, n.position).data as Record<string, unknown>;
    const current = n.data as Record<string, unknown>;
    let changed = false;
    const merged = { ...current };
    for (const key of Object.keys(defaults)) {
      if (!(key in current)) {
        merged[key] = defaults[key];
        changed = true;
      }
    }
    return changed ? ({ ...n, data: merged } as FluxNode) : n;
  });
}
