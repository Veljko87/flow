import type { Edge } from '@xyflow/react';
import { topoSort } from './graph';
import type { FluxNode, FluxNodeType } from '../nodes/types';

/** Node types executed by the batch runner ("Run group" / "Run all"). */
export const ASYNC_NODE_TYPES: readonly FluxNodeType[] = [
  'api',
  'weblink',
  'instruction',
  'translator',
];

export function isAsyncNode(node: FluxNode): boolean {
  return node.type !== undefined && ASYNC_NODE_TYPES.includes(node.type);
}

/**
 * Restrict `candidateIds` to async nodes, ordered so that upstream nodes come
 * before their dependents (topological order over the whole graph).
 */
export function orderAsyncNodes(
  candidateIds: readonly string[],
  nodes: readonly FluxNode[],
  edges: readonly Edge[],
): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const wanted = new Set(
    candidateIds.filter((id) => {
      const node = byId.get(id);
      return node !== undefined && isAsyncNode(node);
    }),
  );
  const fullOrder = topoSort(new Set(nodes.map((n) => n.id)), edges);
  return fullOrder.filter((id) => wanted.has(id));
}

type GroupLike = {
  id: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  measured?: { width?: number; height?: number };
};

const DEFAULT_GROUP = { width: 460, height: 340 };
const DEFAULT_NODE = { width: 220, height: 120 };

/** Nodes whose center lies inside the group's rectangle (geometric membership). */
export function nodesInGroup(group: GroupLike, nodes: readonly FluxNode[]): string[] {
  const gw = group.width ?? group.measured?.width ?? DEFAULT_GROUP.width;
  const gh = group.height ?? group.measured?.height ?? DEFAULT_GROUP.height;
  const left = group.position.x;
  const top = group.position.y;
  const right = left + gw;
  const bottom = top + gh;
  const members: string[] = [];
  for (const node of nodes) {
    if (node.id === group.id || node.type === 'group') continue;
    const nw = node.measured?.width ?? node.width ?? DEFAULT_NODE.width;
    const nh = node.measured?.height ?? node.height ?? DEFAULT_NODE.height;
    const cx = node.position.x + nw / 2;
    const cy = node.position.y + nh / 2;
    if (cx >= left && cx <= right && cy >= top && cy <= bottom) members.push(node.id);
  }
  return members;
}

export const GROUP_PAD = 44;
/** Extra top padding so the frame's header bar doesn't overlap the first member. */
export const GROUP_HEADER = 20;

export type GroupBounds = { position: { x: number; y: number }; width: number; height: number };

/**
 * Tight bounding box around a group's current members, with the same
 * padding groupSelection() uses when first framing a selection. Falls back
 * to the group's own current bounds when it has no members (never collapses
 * an empty frame to nothing).
 */
export function refitGroupBounds(
  memberIds: readonly string[],
  nodes: readonly FluxNode[],
  fallback: GroupBounds,
): GroupBounds {
  const members = nodes.filter((n) => memberIds.includes(n.id));
  if (members.length === 0) return fallback;
  const lefts = members.map((n) => n.position.x);
  const tops = members.map((n) => n.position.y);
  const rights = members.map((n) => n.position.x + (n.measured?.width ?? n.width ?? DEFAULT_NODE.width));
  const bottoms = members.map((n) => n.position.y + (n.measured?.height ?? n.height ?? DEFAULT_NODE.height));
  const minX = Math.min(...lefts) - GROUP_PAD;
  const minY = Math.min(...tops) - GROUP_PAD - GROUP_HEADER;
  const maxX = Math.max(...rights) + GROUP_PAD;
  const maxY = Math.max(...bottoms) + GROUP_PAD;
  return { position: { x: minX, y: minY }, width: maxX - minX, height: maxY - minY };
}
