/**
 * Batch execution: "Run group" and the global "Run all". Executes async nodes
 * in topological (dependency) order, sequentially — upstream LLM/API nodes
 * complete before dependents fire. Skip-if-cached still applies per node, so
 * re-running only calls the API for nodes whose inputs changed.
 */
import { orderAsyncNodes } from '../engine/batch';
import { abortApiRun, runApiNode, runWeblinkNode } from './apiRunner';
import { abortLlmRun, runLlmNode } from './llmRunner';
import { useFlowStore } from './useFlowStore';
import { toast } from './useToastStore';

export const RUN_ALL_KEY = '__all__';

const cancelled = new Set<string>();

export async function runBatch(key: string, candidateIds: readonly string[]): Promise<void> {
  const { nodes, edges, batches } = useFlowStore.getState();
  if (batches[key]?.running) return; // already in flight
  const ordered = orderAsyncNodes(candidateIds, nodes, edges);
  if (ordered.length === 0) {
    toast.info('No API/LLM nodes to run here.');
    return;
  }
  cancelled.delete(key);
  useFlowStore.getState().setBatch(key, {
    total: ordered.length,
    done: 0,
    errors: 0,
    running: true,
    memberIds: ordered,
  });

  for (const id of ordered) {
    if (cancelled.has(key)) break;
    const node = useFlowStore.getState().nodes.find((n) => n.id === id);
    if (!node) continue;
    if (node.type === 'api') await runApiNode(id);
    else if (node.type === 'weblink') await runWeblinkNode(id);
    else if (node.type === 'instruction' || node.type === 'translator') await runLlmNode(id);

    const failed = useFlowStore.getState().statuses[id] === 'error';
    const current = useFlowStore.getState().batches[key];
    if (!current) break; // batch was cleared
    useFlowStore.getState().setBatch(key, {
      ...current,
      done: current.done + 1,
      errors: current.errors + (failed ? 1 : 0),
    });
  }

  const final = useFlowStore.getState().batches[key];
  if (final) useFlowStore.getState().setBatch(key, { ...final, running: false });
  if (key === RUN_ALL_KEY && final) {
    toast.info(
      final.errors > 0
        ? `Run all finished: ${final.done}/${final.total}, ${final.errors} error(s).`
        : `Run all finished: ${final.done}/${final.total} done.`,
    );
  }
}

/** Abort the sequence and every in-flight request it started. */
export function cancelBatch(key: string): void {
  cancelled.add(key);
  const batch = useFlowStore.getState().batches[key];
  if (!batch) return;
  for (const id of batch.memberIds) {
    abortApiRun(id);
    abortLlmRun(id);
  }
  useFlowStore.getState().setBatch(key, { ...batch, running: false });
}
