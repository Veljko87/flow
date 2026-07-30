export type GraphEdgeLike = { id: string; source: string; target: string };

function buildAdjacency(edges: readonly GraphEdgeLike[]): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.source);
    if (list) list.push(e.target);
    else adj.set(e.source, [e.target]);
  }
  return adj;
}

/** True if adding source→target would create a cycle (i.e. target can already reach source). */
export function wouldCreateCycle(
  edges: readonly GraphEdgeLike[],
  source: string,
  target: string,
): boolean {
  if (source === target) return true;
  const adj = buildAdjacency(edges);
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === source) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of adj.get(current) ?? []) stack.push(next);
  }
  return false;
}

/** The changed nodes plus every node downstream of them. */
export function affectedSubgraph(
  edges: readonly GraphEdgeLike[],
  changedIds: readonly string[],
): Set<string> {
  const adj = buildAdjacency(edges);
  const affected = new Set<string>();
  const stack = [...changedIds];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (affected.has(current)) continue;
    affected.add(current);
    for (const next of adj.get(current) ?? []) stack.push(next);
  }
  return affected;
}

/**
 * Kahn topological sort restricted to `ids`, considering only edges whose
 * endpoints are both inside the subset. Throws if the subgraph has a cycle.
 */
export function topoSort(ids: ReadonlySet<string>, edges: readonly GraphEdgeLike[]): string[] {
  const indegree = new Map<string, number>();
  for (const id of ids) indegree.set(id, 0);
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
    const list = adj.get(e.source);
    if (list) list.push(e.target);
    else adj.set(e.source, [e.target]);
  }
  const queue: string[] = [];
  for (const [id, deg] of indegree) if (deg === 0) queue.push(id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    order.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }
  if (order.length !== ids.size) throw new Error('Cycle detected in graph');
  return order;
}
