/**
 * Dot-path extraction for API nodes: `data.items[0].price`.
 * Supports dot segments and `[n]` array indices; returns undefined when the
 * path doesn't exist (the caller reports a visible error).
 */
export function extractPath(root: unknown, path: string): unknown {
  const trimmed = path.trim();
  if (trimmed === '') return root;
  const segments = trimmed
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((s) => s !== '');
  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}
